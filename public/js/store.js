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
  SENSOR_META,
  STATUS_LEVELS,
  evaluateAllSensors,
  mergeThresholds,
  tdsToEc,
} from "./config-thresholds.js";

const listeners = new Set();
const activeUnsubscribers = [];
let heartbeatTimer = null;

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

  // 6. Desired state kontrol (`controls`)
  attachListener(ref(db, "controls"), (val) => {
    state.controls = val || null;
    notify("controls");
  });

  // 7. Actual state aktuator (`actuator_status`)
  attachListener(ref(db, "actuator_status"), (val) => {
    state.actuatorStatus = val || null;
    notify("actuatorStatus");
  });

  // 8. 50 data historis terakhir (`history`) untuk grafik ringkas dashboard
  const historyQuery = query(ref(db, "history"), orderByChild("timestamp"), limitToLast(50));
  attachListener(historyQuery, (val) => {
    state.history = toSortedList(val, "asc");
    notify("history");
  });

  // 9. 50 log aktivitas terakhir (`activity_logs`)
  const logsQuery = query(ref(db, "activity_logs"), orderByChild("timestamp"), limitToLast(50));
  attachListener(logsQuery, (val) => {
    state.activityLogs = toSortedList(val, "desc");
    notify("activityLogs");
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
}

/**
 * Mengambil data `history` berdasarkan rentang waktu (`Hari Ini / 7 Hari / 30 Hari`)
 * dengan batas aman maksimal 500 record agar kuota RTDB tetap terkendali.
 * @param {number} startMs
 * @param {number} [limit=500]
 */
export async function fetchHistoryRange(startMs, limit = 500) {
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
      summary: `Kelembapan tanah berada di ${Math.round(moist)}% (di bawah batas aman ${thresholds.soil_moisture.min}%). Verifikasi kondisi media tanam sebelum menjalankan pompa 1–2 menit.`,
      wateringAdvice: `Disarankan menyiram 2 menit setelah memeriksa kondisi fisik tanah (saat ini ${Math.round(moist)}%).`,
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
    summary: `Seluruh 4 sensor berada pada rentang normal (Suhu ${temp.toFixed(1)}°C, Tanah ${Math.round(moist)}%, TDS ${Math.round(tds)} ppm).`,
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
    return `TDS terukur ${Math.round(tds)} ppm (EC ${ec} mS/cm) dalam rentang normal (${tdsThreshold.min}–${tdsThreshold.max} ppm). Pompa nutrisi belum terpasang; pertahankan pemupukan rutin.`;
  }
  if (tdsEval.direction === "low") {
    return `TDS terukur ${Math.round(tds)} ppm (EC ${ec} mS/cm), di bawah target ${tdsThreshold.min} ppm. Pertimbangkan penambahan larutan nutrisi secara manual.`;
  }
  return `TDS terukur ${Math.round(tds)} ppm (EC ${ec} mS/cm), di atas batas ${tdsThreshold.max} ppm. Pertimbangkan pengenceran air baku sebelum pemupukan berikutnya.`;
}
