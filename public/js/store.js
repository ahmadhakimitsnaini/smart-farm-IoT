/**
 * Pusat State & Koordinator Listener RTDB Tunggal — Smart Farming Cabai
 *
 * Mendaftarkan seluruh listener RTDB sekali saja pada saat pengguna terautentikasi
 * agar perpindahan antar 7 menu sidebar tidak menyebabkan duplikasi listener atau reload.
 */

import {
  DEFAULT_DEVICE_ID,
  db,
  ref,
  get,
  onValue,
  off,
  query,
  orderByChild,
  startAt,
  limitToLast,
} from "./firebase-config.js";
import {
  DEFAULT_THRESHOLDS,
  GUARDRAILS,
  HARDWARE_CAPABILITIES,
  SENSOR_META,
  STATUS_LEVELS,
  evaluateAllSensors,
  mergeThresholds,
  tdsToEc,
} from "./config-thresholds.js";

const listeners = new Set();
const activeUnsubscribers = [];
let heartbeatTimer = null;
let demoModeActive = false;
let demoFullHistory = [];
let demoPumpTimer = null;
let demoPendingCommand = null;

export function isDemoMode() {
  return demoModeActive;
}

const state = {
  ready: false,
  user: null,
  userProfile: null,
  serverTimeOffset: 0,
  device: null,
  isOnline: false,
  lastSeenMs: null,
  sensors: null,
  evaluation: evaluateAllSensors(null, DEFAULT_THRESHOLDS),
  controls: null,
  actuatorStatus: null,
  thresholds: { ...DEFAULT_THRESHOLDS },
  history: [],
  activityLogs: [],
  notifications: [],
  unreadCount: 0,
  aiInsights: null,
};

function notify(slice) {
  for (const fn of listeners) {
    try {
      fn(state, slice);
    } catch (err) {
      console.error("[Store] Subscriber error:", err);
    }
  }
}

export function getState() {
  return state;
}

export function getEstimatedServerNow() {
  return Date.now() + (Number(state.serverTimeOffset) || 0);
}

/**
 * Mendaftarkan subscriber perubahan state. Mengembalikan fungsi unsubscribe.
 * @param {(state: typeof state, slice: string) => void} callback
 */
export function subscribe(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function recomputeOnlineStatus(emit = true) {
  const lastSeen = Number(state.device?.last_seen);
  const hasValidLastSeen = Number.isFinite(lastSeen) && lastSeen > 0;
  state.lastSeenMs = hasValidLastSeen ? lastSeen : null;

  const nextOnline =
    hasValidLastSeen && getEstimatedServerNow() - lastSeen <= GUARDRAILS.OFFLINE_THRESHOLD_MS;

  const changed = nextOnline !== state.isOnline;
  state.isOnline = nextOnline;
  if (emit && changed) {
    notify("connectivity");
  }
}

function recomputeEvaluation() {
  state.evaluation = evaluateAllSensors(state.sensors, state.thresholds);
}

function toSortedList(snapshotVal, direction = "desc") {
  if (!snapshotVal || typeof snapshotVal !== "object") return [];
  const items = Object.entries(snapshotVal).map(([id, value]) => ({
    id,
    ...(value && typeof value === "object" ? value : {}),
  }));
  items.sort((a, b) => {
    const ta = Number(a.timestamp) || 0;
    const tb = Number(b.timestamp) || 0;
    return direction === "asc" ? ta - tb : tb - ta;
  });
  return items;
}

function attachListener(dbQueryOrRef, onSnapshot) {
  const unsub = onValue(
    dbQueryOrRef,
    (snap) => onSnapshot(snap.val()),
    (err) => console.warn("[Store] RTDB listener warning:", err?.message || err)
  );
  activeUnsubscribers.push(() => {
    if (typeof unsub === "function") unsub();
    else off(dbQueryOrRef);
  });
}

/**
 * Inisialisasi seluruh listener RTDB tunggal setelah pengguna lolos Route Guard.
 * @param {import("firebase/auth").User} user
 */
export function initStore(user) {
  if (user?.isDemo) {
    initDemoStore(user);
    return;
  }
  demoModeActive = false;
  destroyStore();

  state.user = user;
  state.ready = true;
  notify("auth");

  // 1. Offset waktu server Firebase untuk deteksi ONLINE/OFFLINE anti clock-skew
  attachListener(ref(db, ".info/serverTimeOffset"), (val) => {
    state.serverTimeOffset = Number(val) || 0;
    recomputeOnlineStatus(true);
  });

  // 2. Profil pengguna (`users/{uid}`)
  if (user?.uid) {
    attachListener(ref(db, `users/${user.uid}`), (val) => {
      state.userProfile = val || {
        name: user.displayName || user.email?.split("@")[0] || "Pengelola Kebun",
        email: user.email || "",
        role: "Pengelola kebun",
        notification_prefs: {
          sensor_alert: true,
          device_offline: true,
          irrigation_activity: true,
        },
      };
      notify("userProfile");
    });
  }

  // 3. Metadata & heartbeat perangkat (`devices/esp32_01`)
  attachListener(ref(db, `devices/${DEFAULT_DEVICE_ID}`), (val) => {
    state.device = val || null;
    recomputeOnlineStatus(false);
    notify("device");
  });

  // 4. Ambang batas dinamis (`settings/thresholds`)
  attachListener(ref(db, "settings/thresholds"), (val) => {
    state.thresholds = mergeThresholds(val);
    recomputeEvaluation();
    notify("thresholds");
  });

  // 5. Data sensor real-time (`sensors/latest`)
  attachListener(ref(db, "sensors/latest"), (val) => {
    if (val && typeof val === "object") {
      const tdsVal = Number(val.tds);
      const ecVal = Number.isFinite(Number(val.ec)) ? Number(val.ec) : tdsToEc(tdsVal);
      state.sensors = { ...val, ec: ecVal };
    } else {
      state.sensors = null;
    }
    recomputeEvaluation();
    notify("sensors");
  });

  // 6-7 & 9. Listener aktuator & log irigasi hanya didaftarkan bila pompa terpasang
  if (HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP) {
    attachListener(ref(db, "controls"), (val) => {
      state.controls = val || null;
      notify("controls");
    });

    attachListener(ref(db, "actuator_status"), (val) => {
      state.actuatorStatus = val || null;
      notify("actuatorStatus");
    });

    const logsQuery = query(ref(db, "activity_logs"), orderByChild("timestamp"), limitToLast(50));
    attachListener(logsQuery, (val) => {
      state.activityLogs = toSortedList(val, "desc");
      notify("activityLogs");
    });
  } else {
    state.controls = null;
    state.actuatorStatus = null;
    state.activityLogs = [];
  }

  // 8. 50 data historis terakhir (`history`) untuk grafik ringkas dashboard
  const historyQuery = query(ref(db, "history"), orderByChild("timestamp"), limitToLast(50));
  attachListener(historyQuery, (val) => {
    state.history = toSortedList(val, "asc");
    notify("history");
  });

  // 10. 50 notifikasi terakhir (`notifications`)
  const notifQuery = query(ref(db, "notifications"), orderByChild("timestamp"), limitToLast(50));
  attachListener(notifQuery, (val) => {
    state.notifications = toSortedList(val, "desc");
    state.unreadCount = state.notifications.filter((n) => n.read === false).length;
    notify("notifications");
  });

  // 11. Rekomendasi AI (`ai_insights/latest`)
  attachListener(ref(db, "ai_insights/latest"), (val) => {
    state.aiInsights = val || null;
    notify("aiInsights");
  });

  // 12. Evaluasi periodik status ONLINE/OFFLINE setiap 5 detik
  heartbeatTimer = setInterval(() => {
    recomputeOnlineStatus(true);
    notify("tick");
  }, GUARDRAILS.HEARTBEAT_CHECK_MS);
}

/**
 * Membersihkan seluruh listener dan timer saat logout / unmount.
 */
export function destroyStore() {
  while (activeUnsubscribers.length > 0) {
    const unsub = activeUnsubscribers.pop();
    try {
      unsub();
    } catch {
      // Abaikan error cleanup
    }
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (demoPumpTimer) {
    clearTimeout(demoPumpTimer);
    demoPumpTimer = null;
  }
}

/**
 * Inisialisasi store interaktif Mode Simulasi UI (hanya aktif saat Firebase belum dikonfigurasi
 * & dibuka lewat `?demo=1`), menyediakan data 30 hari, log penyiraman, 6 notifikasi, dan
 * simulasi Device Shadow untuk menguji seluruh 11 state desain Figma di browser lokal.
 */
export function initDemoStore(user) {
  destroyStore();
  demoModeActive = true;

  const now = Date.now();
  const hourMs = 3600 * 1000;
  const dayMs = 24 * hourMs;

  state.user = user || {
    uid: "demo_budi",
    displayName: "Budi Santoso",
    email: "budi@kebuncabai.id",
    isDemo: true,
  };
  state.userProfile = {
    name: "Budi Santoso",
    email: "budi@kebuncabai.id",
    role: "Pengelola kebun",
    notification_prefs: {
      sensor_alert: true,
      device_offline: true,
      irrigation_activity: true,
    },
  };
  state.ready = true;
  state.serverTimeOffset = 0;
  state.device = {
    name: "Kebun Cabai 01",
    firmware_version: "2.0.0",
    sensors_installed: [...HARDWARE_CAPABILITIES.SENSORS_INSTALLED],
    actuators_installed: [...HARDWARE_CAPABILITIES.ACTUATORS_INSTALLED],
    last_seen: now,
  };
  state.isOnline = true;
  state.lastSeenMs = now;
  state.thresholds = { ...DEFAULT_THRESHOLDS };

  // Data sensor aktual (suhu 29°C, udara 75%, tanah 42% [Pantau/batas bawah], TDS 680 ppm)
  state.sensors = {
    device_id: DEFAULT_DEVICE_ID,
    temperature: 29,
    humidity: 75,
    soil_moisture: 42,
    tds: 680,
    ec: tdsToEc(680),
    timestamp: now,
  };
  recomputeEvaluation();

  state.controls = {
    mode: "AUTO",
    irrigation_pump: false,
    duration_seconds: 120,
    nutrition_pump: false,
    nutrition_duration_seconds: 30,
    command_id: "demo_init",
    updated_at: now - 2 * hourMs,
  };
  state.actuatorStatus = {
    irrigation_pump: false,
    nutrition_pump: false,
    active_mode: "AUTO",
    remaining_seconds: 0,
    nutrition_remaining_seconds: 0,
    last_watering_at: now - 2 * hourMs,
    last_watering_duration: 120,
    last_watering_mode: "AUTO",
    last_nutrition_at: now - 6 * hourMs,
    last_nutrition_duration: 30,
    last_nutrition_mode: "MANUAL",
    safety_lock: false,
    cooldown_until: 0,
    last_command_id: "demo_init",
    last_updated: now - 2 * hourMs,
  };

  // Bangun 30 hari riwayat sensor + titik detail hari ini (tren tanah turun 48% -> 42%)
  const hist = [];
  for (let d = 29; d >= 1; d--) {
    const baseTs = now - d * dayMs;
    const temp = Number((26 + Math.sin(d * 0.45) * 2.2 + (d % 3) * 0.4).toFixed(1));
    const hum = Math.round(78 + Math.cos(d * 0.35) * 5 - (29 - d) * 0.12);
    const soil = Math.round(48 - ((29 - d) % 7) * 0.9);
    const tds = Math.round(640 + Math.sin(d * 0.5) * 45);
    hist.push({
      id: `demo_d_${d}`,
      temperature: temp,
      humidity: Math.min(95, Math.max(55, hum)),
      soil_moisture: Math.min(72, Math.max(38, soil)),
      tds,
      ec: tdsToEc(tds),
      status_valid: true,
      timestamp: baseTs,
    });
  }
  const todayOffsets = [
    { hrsAgo: 6, temp: 26, hum: 83, soil: 48, tds: 650 },
    { hrsAgo: 5, temp: 27, hum: 80, soil: 47, tds: 660 },
    { hrsAgo: 4, temp: 27.5, hum: 81, soil: 46, tds: 665 },
    { hrsAgo: 3, temp: 28.4, hum: 79, soil: 45, tds: 670 },
    { hrsAgo: 2, temp: 29.2, hum: 77, soil: 44, tds: 675 },
    { hrsAgo: 1, temp: 29, hum: 76, soil: 43, tds: 678 },
    { hrsAgo: 0.05, temp: 29, hum: 75, soil: 42, tds: 680 },
  ];
  todayOffsets.forEach((pt, idx) => {
    hist.push({
      id: `demo_t_${idx}`,
      temperature: pt.temp,
      humidity: pt.hum,
      soil_moisture: pt.soil,
      tds: pt.tds,
      ec: tdsToEc(pt.tds),
      status_valid: true,
      timestamp: Math.round(now - pt.hrsAgo * hourMs),
    });
  });
  demoFullHistory = hist.sort((a, b) => a.timestamp - b.timestamp);
  state.history = demoFullHistory.slice(-50);

  // Riwayat demo Relay 1 (Pompa Irigasi) & Relay 2 (Pompa Nutrisi)
  state.activityLogs = [
    {
      id: "demo_act_1",
      actuator: "irrigation_pump",
      action: "ON",
      duration_seconds: 120,
      trigger: "AUTO",
      actor: "esp32_01",
      confirmed: true,
      timestamp: now - 2 * hourMs,
    },
    {
      id: "demo_act_2",
      actuator: "nutrition_pump",
      action: "ON",
      duration_seconds: 30,
      trigger: "MANUAL",
      actor: "budi@kebuncabai.id",
      confirmed: true,
      timestamp: now - 6 * hourMs,
    },
    {
      id: "demo_act_3",
      actuator: "irrigation_pump",
      action: "ON",
      duration_seconds: 120,
      trigger: "AUTO",
      actor: "esp32_01",
      confirmed: true,
      timestamp: now - dayMs - 2 * hourMs,
    },
  ];

  // Notifikasi demo (2 unread awal)
  state.notifications = [
    {
      id: "demo_n_1",
      type: "WARNING",
      title: "Suhu udara sempat tinggi",
      message: "Sensor DHT22 mencatat 34°C pada 09.15. Kini 29°C; lanjutkan pemantauan.",
      read: false,
      timestamp: now - 45 * 60 * 1000,
    },
    {
      id: "demo_n_2",
      type: "INFO",
      title: "Penyiraman otomatis selesai",
      message: "Relay 1 (Pompa air) beroperasi selama 2 menit. Balasan ESP32 diterima.",
      read: false,
      timestamp: now - 2 * hourMs,
    },
    {
      id: "demo_n_3",
      type: "ERROR",
      title: "Perangkat sempat offline · sudah pulih",
      message: "ESP32-01 terputus pukul 07.40 dan kembali online pukul 07.43.",
      read: true,
      timestamp: now - 2.5 * hourMs,
    },
    {
      id: "demo_n_4",
      type: "WARNING",
      title: "Kelembapan tanah rendah",
      message: "Pembacaan 31% kemarin. Periksa kebun sebelum menyiram.",
      read: true,
      timestamp: now - dayMs,
    },
    {
      id: "demo_n_5",
      type: "INFO",
      title: "Perangkat berhasil terhubung",
      message: "ESP32-01 (3 sensor + 2 relay) terdaftar pada Kebun Cabai 01.",
      read: true,
      timestamp: now - 2 * dayMs,
    },
  ];
  state.unreadCount = state.notifications.filter((n) => n.read === false).length;
  state.aiInsights = null;

  notify("auth");
  notify("userProfile");
  notify("device");
  notify("sensors");
  notify("controls");
  notify("actuatorStatus");
  notify("history");
  notify("activityLogs");
  notify("notifications");
}

export function demoToggleOnline() {
  if (!demoModeActive) return;
  state.isOnline = !state.isOnline;
  const now = Date.now();
  if (state.device) {
    state.device = {
      ...state.device,
      last_seen: state.isOnline ? now : now - 5 * 60 * 1000,
    };
  }
  state.lastSeenMs = state.device?.last_seen || null;
  notify("connectivity");
  notify("device");
}

function applyDemoActuatorConfirmation(payload, commandId) {
  if (!demoModeActive || !state.isOnline) return;
  const prev = state.actuatorStatus || {};
  const nextPump =
    typeof payload.irrigation_pump === "boolean" ? payload.irrigation_pump : prev.irrigation_pump;
  const nextNutr =
    typeof payload.nutrition_pump === "boolean" ? payload.nutrition_pump : prev.nutrition_pump;
  const nextMode = payload.mode || prev.active_mode || "AUTO";
  const nextDur = Number(payload.duration_seconds) || 0;
  const nextNutrDur = Number(payload.nutrition_duration_seconds) || 0;

  state.actuatorStatus = {
    ...prev,
    irrigation_pump: Boolean(nextPump),
    nutrition_pump: Boolean(nextNutr),
    active_mode: nextMode,
    remaining_seconds:
      typeof payload.irrigation_pump === "boolean" ? (nextPump ? nextDur : 0) : prev.remaining_seconds || 0,
    nutrition_remaining_seconds:
      typeof payload.nutrition_pump === "boolean"
        ? nextNutr
          ? nextNutrDur
          : 0
        : prev.nutrition_remaining_seconds || 0,
    last_command_id: commandId,
    last_updated: Date.now(),
  };

  if (typeof payload.irrigation_pump === "boolean") {
    state.activityLogs = [
      {
        id: `demo_act_${Date.now()}`,
        actuator: "irrigation_pump",
        action: nextPump ? "ON" : "OFF",
        duration_seconds: nextPump ? nextDur : 0,
        trigger: "MANUAL",
        actor: state.userProfile?.email || "budi@kebuncabai.id",
        confirmed: true,
        timestamp: Date.now(),
      },
      ...state.activityLogs,
    ];
    notify("activityLogs");
  }

  if (typeof payload.nutrition_pump === "boolean") {
    state.activityLogs = [
      {
        id: `demo_nutr_${Date.now()}`,
        actuator: "nutrition_pump",
        action: nextNutr ? "ON" : "OFF",
        duration_seconds: nextNutr ? nextNutrDur : 0,
        trigger: "MANUAL",
        actor: state.userProfile?.email || "budi@kebuncabai.id",
        confirmed: true,
        timestamp: Date.now(),
      },
      ...state.activityLogs,
    ];
    notify("activityLogs");
  }

  notify("actuatorStatus");
}

export function demoDispatchControl(payload, commandId, { autoConfirm = true } = {}) {
  if (!demoModeActive || !state.isOnline) return;
  const now = Date.now();
  state.controls = {
    ...(state.controls || {}),
    ...payload,
    command_id: commandId,
    updated_at: now,
  };
  demoPendingCommand = { payload, commandId };
  notify("controls");

  if (autoConfirm) {
    if (demoPumpTimer) clearTimeout(demoPumpTimer);
    demoPumpTimer = setTimeout(() => {
      demoPumpTimer = null;
      if (demoPendingCommand?.commandId === commandId) {
        demoPendingCommand = null;
        applyDemoActuatorConfirmation(payload, commandId);
      }
    }, 450);
  }
}

export function demoConfirmPendingControl() {
  if (!demoModeActive || !demoPendingCommand) return;
  const { payload, commandId } = demoPendingCommand;
  demoPendingCommand = null;
  if (demoPumpTimer) {
    clearTimeout(demoPumpTimer);
    demoPumpTimer = null;
  }
  applyDemoActuatorConfirmation(payload, commandId);
}

export function demoCancelPendingControl() {
  demoPendingCommand = null;
  if (demoPumpTimer) {
    clearTimeout(demoPumpTimer);
    demoPumpTimer = null;
  }
}

export function demoSaveSettings({ name, notificationPrefs, thresholds } = {}) {
  if (!demoModeActive) return;
  if (name) {
    state.user = { ...(state.user || {}), displayName: name };
    state.userProfile = {
      ...(state.userProfile || {}),
      name,
      notification_prefs: notificationPrefs || state.userProfile?.notification_prefs,
    };
    notify("userProfile");
  }
  if (thresholds) {
    state.thresholds = mergeThresholds(thresholds);
    if (state.sensors) {
      state.evaluation = evaluateAllSensors(state.sensors, state.thresholds);
    }
    notify("thresholds");
    notify("sensors");
  }
}

export function demoMarkNotificationRead(notifId) {
  if (!demoModeActive) return;
  state.notifications = state.notifications.map((n) =>
    n.id === notifId ? { ...n, read: true } : n
  );
  state.unreadCount = state.notifications.filter((n) => n.read === false).length;
  notify("notifications");
}

export function demoMarkAllNotificationsRead() {
  if (!demoModeActive) return;
  state.notifications = state.notifications.map((n) => ({ ...n, read: true }));
  state.unreadCount = 0;
  notify("notifications");
}

/**
 * Mengambil data `history` berdasarkan rentang waktu (`Hari Ini / 7 Hari / 30 Hari`)
 * dengan batas aman maksimal 500 record agar kuota RTDB tetap terkendali.
 * @param {number} startMs
 * @param {number} [limit=500]
 */
export async function fetchHistoryRange(startMs, limit = 500) {
  if (demoModeActive) {
    const minTs = Number(startMs) || 0;
    return demoFullHistory.filter((item) => item.timestamp >= minTs).slice(-limit);
  }
  const q = query(
    ref(db, "history"),
    orderByChild("timestamp"),
    startAt(Number(startMs) || 0),
    limitToLast(limit)
  );
  const snap = await get(q);
  return toSortedList(snap.val(), "asc");
}

/**
 * Generator ringkasan analisis lokal berbasis aturan (Rule-Based Fallback Fase 1)
 * saat node `ai_insights/latest` kosong atau belum terisi backend AI Fase 2.
 */
export function getRuleBasedInsight(currentState = state) {
  const sensors = currentState.sensors;
  const evaluation = currentState.evaluation;
  const thresholds = currentState.thresholds;

  if (!sensors) {
    return {
      source: "RULE_BASED",
      headline: "Menunggu data sensor aktual.",
      summary:
        "Belum ada pembacaan sensor dari ESP32-01. Jalankan simulator atau nyalakan perangkat untuk melihat analisis kondisi kebun.",
      wateringAdvice: "Belum cukup data sensor untuk merekomendasikan penyiraman.",
      nutritionAdvice: "Menunggu pembacaan sensor TDS (DFRobot SEN0244).",
    };
  }

  const moist = Number(sensors.soil_moisture);
  const temp = Number(sensors.temperature);
  const tds = Number(sensors.tds);
  const moistEval = evaluation.results.soil_moisture;
  const tempEval = evaluation.results.temperature;
  const tdsEval = evaluation.results.tds;

  // Prioritas 1: Kondisi Kritis kelembapan tanah rendah
  if (moistEval.level === STATUS_LEVELS.CRITICAL && moistEval.direction === "low") {
    return {
      source: "RULE_BASED",
      headline: "Kelembapan tanah kritis, pertimbangkan penyiraman.",
      summary: `Kelembapan tanah berada di ${Math.round(moist)}% (di bawah batas aman ${thresholds.soil_moisture.min}%). Verifikasi kondisi media tanam sebelum menjalankan Relay 1 (Pompa air) 1–2 menit.`,
      wateringAdvice: `Disarankan menyiram 2 menit via Kontrol Irigasi setelah memeriksa kondisi fisik tanah (saat ini ${Math.round(moist)}%).`,
      nutritionAdvice: buildNutritionAdvice(tds, tdsEval, thresholds.tds),
    };
  }

  // Prioritas 2: Suhu udara kritis tinggi
  if (tempEval.level === STATUS_LEVELS.CRITICAL && tempEval.direction === "high") {
    return {
      source: "RULE_BASED",
      headline: "Suhu udara tinggi, pantau penguapan tanah.",
      summary: `Suhu tercatat ${temp.toFixed(1)}°C (di atas batas ${thresholds.temperature.max}°C). Pastikan naungan dan kelembapan media tanam tetap terjaga.`,
      wateringAdvice: `Tanah di ${Math.round(moist)}%. Pantau penurunan kelembapan akibat suhu tinggi.`,
      nutritionAdvice: buildNutritionAdvice(tds, tdsEval, thresholds.tds),
    };
  }

  // Prioritas 3: Parameter di zona Pantau / Kritis lainnya
  if (evaluation.attentionCount > 0) {
    const flagged = Object.entries(evaluation.results)
      .filter(([, r]) => r.level === STATUS_LEVELS.CRITICAL || r.level === STATUS_LEVELS.WARNING)
      .map(([k]) => SENSOR_META[k]?.label || k);

    if (moistEval.level === STATUS_LEVELS.WARNING && moistEval.direction === "low") {
      return {
        source: "RULE_BASED",
        headline: "Pantau kelembapan sebelum menyiram.",
        summary: `Tanah berada di ${Math.round(moist)}%. Periksa tren dan kondisi fisik sebelum menambah irigasi.`,
        wateringAdvice: `Periksa kembali dalam 30 menit. Kelembapan tanah ${Math.round(moist)}% mulai mendekati batas bawah.`,
        nutritionAdvice: buildNutritionAdvice(tds, tdsEval, thresholds.tds),
      };
    }

    return {
      source: "RULE_BASED",
      headline: "Kebun terpantau. Perhatikan area waspada.",
      summary: `Parameter yang perlu dipantau: ${flagged.join(", ")}. Cek tren grafik di Monitoring Sensor sebelum mengubah pengaturan.`,
      wateringAdvice: `Kelembapan tanah saat ini ${Math.round(moist)}% (${moistEval.label}). Belum perlu penyiraman darurat.`,
      nutritionAdvice: buildNutritionAdvice(tds, tdsEval, thresholds.tds),
    };
  }

  // Semua Normal
  return {
    source: "RULE_BASED",
    headline: "Pertahankan jadwal, kondisi kebun optimal.",
    summary: `Seluruh 3 sensor (4 parameter) berada pada rentang normal (Suhu ${temp.toFixed(1)}°C, Tanah ${Math.round(moist)}%, TDS ${Math.round(tds)} ppm).`,
    wateringAdvice: `Kelembapan tanah optimal (${Math.round(moist)}%). Tidak perlu penyiraman tambahan saat ini.`,
    nutritionAdvice: buildNutritionAdvice(tds, tdsEval, thresholds.tds),
  };
}

function buildNutritionAdvice(tds, tdsEval, tdsThreshold) {
  if (!Number.isFinite(tds)) {
    return "Data sensor TDS (DFRobot SEN0244) belum terbaca.";
  }
  const ec = tdsToEc(tds);
  if (tdsEval.level === STATUS_LEVELS.NORMAL) {
    return `TDS terukur ${Math.round(tds)} ppm (EC ${ec} mS/cm) dalam rentang normal (${tdsThreshold.min}–${tdsThreshold.max} ppm). Pertahankan dosis nutrisi saat ini.`;
  }
  if (tdsEval.direction === "low") {
    return `TDS terukur ${Math.round(tds)} ppm (EC ${ec} mS/cm), di bawah target ${tdsThreshold.min} ppm. Pertimbangkan menjalankan Relay 2 (Pompa nutrisi) 15–30 detik melalui menu Kontrol.`;
  }
  return `TDS terukur ${Math.round(tds)} ppm (EC ${ec} mS/cm), di atas batas ${tdsThreshold.max} ppm. Tunda pemberian nutrisi dan pertimbangkan pengenceran air baku.`;
}
