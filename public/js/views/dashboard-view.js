/**
 * View 03: Dashboard Overview (`#dashboard`)
 * Referensi: UiUx/03 - Dashboard.png & PRD v3.0 (S3)
 *
 * Menampilkan ringkasan kebun, 4 kartu sensor nyata (DHT22, Soil Moisture, DFRobot SEN0244 TDS),
 * grafik tren Chart.js, kartu Rekomendasi AI, status perangkat & irigasi, dan penyiraman terakhir.
 */

import { WORKSPACE_NAME } from "../firebase-config.js";
import {
  HARDWARE_CAPABILITIES,
  SENSOR_KEYS,
  SENSOR_META,
  STATUS_LEVELS,
  formatSensorValue,
  tdsToEc,
} from "../config-thresholds.js";
import {
  getEstimatedServerNow,
  getRuleBasedInsight,
  getState,
  subscribe,
} from "../store.js";
import {
  ICONS,
  escapeHtml,
  formatDateLongWIB,
  formatDuration,
  formatHourMinuteWIB,
  formatRelativeTime,
  formatShortTimeWIB,
  formatSmartDateTimeWIB,
  formatTimeWIB,
  getGreetingWIB,
} from "../ui-components.js";

let trendChart = null;
let selectedChartParam = "soil_moisture";
let unsubscribeStore = null;
let rootEl = null;

function buildSensorCardHtml(key) {
  const meta = SENSOR_META[key];
  return `
    <article class="sf-card p-5 flex flex-col justify-between gap-4" data-sensor-card="${key}">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-xl bg-light-green text-forest flex items-center justify-center shrink-0">
          ${ICONS[meta.icon] || ICONS.pulse}
        </div>
        <div class="min-w-0">
          <h3 class="text-sm font-medium text-dark-green m-0 truncate">${escapeHtml(meta.label)}</h3>
          <p class="text-[11px] text-sf-muted m-0 mt-0.5">Real-time &middot; ${escapeHtml(meta.hardware)}</p>
        </div>
      </div>

      <div class="flex items-baseline justify-between gap-2 flex-wrap">
        <div class="flex items-baseline gap-1.5">
          <span id="dash-val-${key}" class="text-3xl font-bold text-dark-green sf-tabular tracking-tight">—</span>
          <span class="text-sm font-medium text-sf-secondary">${escapeHtml(meta.unit)}</span>
        </div>
        <span id="dash-badge-${key}" class="sf-badge sf-badge-muted">Menunggu</span>
      </div>

      <div class="flex items-center justify-between text-[11px] text-sf-muted pt-1 border-t border-sf-border/60">
        <span id="dash-updated-${key}">Pembaruan —</span>
        ${
          key === "tds"
            ? `<span id="dash-tds-ec" class="sf-tabular font-medium text-sf-secondary">EC — mS/cm</span>`
            : `<span id="dash-range-${key}" class="sf-tabular"></span>`
        }
      </div>
    </article>
  `;
}

function renderTemplate(container) {
  container.innerHTML = `
    <div class="space-y-6">
      <!-- Header Greeting & Status -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p class="sf-eyebrow m-0">OVERVIEW KEBUN</p>
          <h1 id="dash-greeting" class="text-2xl sm:text-[28px] font-bold text-dark-green tracking-tight mt-1.5 mb-1">
            Selamat pagi
          </h1>
          <p class="text-sm text-sf-secondary m-0">
            Kondisi kebun dalam satu pandangan. Keputusan lebih tenang, hasil lebih terjaga.
          </p>
        </div>
        <div class="flex flex-col sm:items-end gap-1.5 shrink-0">
          <span id="dash-online-pill" class="sf-badge sf-badge-muted">
            <span id="dash-online-dot" class="sf-dot sf-dot-offline"></span>
            <span id="dash-online-text">Memeriksa perangkat...</span>
          </span>
          <span id="dash-date-label" class="text-xs text-sf-secondary"></span>
        </div>
      </div>

      <!-- Banner Alert Reaktif (Offline / Safety Lock / Kritis) -->
      <div id="dash-alert-banner" class="hidden rounded-2xl px-5 py-3.5 border flex items-start gap-3" role="alert">
        <span id="dash-alert-icon" class="mt-0.5 shrink-0">${ICONS.alert}</span>
        <div class="text-xs sm:text-sm leading-relaxed">
          <strong id="dash-alert-title" class="font-semibold block"></strong>
          <span id="dash-alert-message"></span>
        </div>
      </div>

      <!-- Banner Ringkasan Kebun -->
      <section class="sf-card-soft px-6 py-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 id="dash-workspace-title" class="text-lg font-bold text-dark-green m-0">${escapeHtml(WORKSPACE_NAME)}</h2>
          <p id="dash-summary-line" class="text-sm text-forest font-medium mt-1 mb-0">
            3 sensor aktif (4 parameter) / Mode Monitoring / Tanpa aktuator
          </p>
          <p id="dash-sync-line" class="text-xs text-sf-secondary mt-1 mb-0">
            Menunggu sinkronisasi data sensor...
          </p>
        </div>
        <div class="flex flex-col md:items-end gap-1.5 shrink-0">
          <span
            id="dash-condition-pill"
            class="inline-flex items-center px-4 py-1.5 rounded-full bg-white text-xs font-semibold tracking-wide text-dark-green border border-sf-border/80"
          >
            MENUNGGU DATA
          </span>
          <span id="dash-attention-text" class="text-xs text-sf-secondary">
            Memeriksa status 3 sensor (4 parameter)
          </span>
        </div>
      </section>

      <!-- 4 Kartu Sensor Real-Time -->
      <section aria-label="Pembacaan sensor real-time" class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        ${SENSOR_KEYS.map(buildSensorCardHtml).join("")}
      </section>

      <!-- Baris Tengah: Grafik Tren (8 col) + Rekomendasi AI (4 col) -->
      <section class="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <!-- Grafik Tren -->
        <div class="lg:col-span-8 sf-card p-6 flex flex-col justify-between">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h3 id="dash-chart-title" class="text-base font-semibold text-dark-green m-0">
                Tren kelembapan tanah
              </h3>
              <p id="dash-chart-subtitle" class="text-xs text-sf-secondary mt-1 mb-0">
                Kelembapan (%) &middot; 50 pembacaan terakhir
              </p>
            </div>
            <div class="flex items-center gap-2">
              <label for="dash-chart-select" class="sr-only">Pilih parameter grafik</label>
              <select
                id="dash-chart-select"
                class="sf-select !w-auto text-xs py-2 pl-3 pr-8 bg-off-white font-medium"
              >
                <option value="soil_moisture">Kelembapan tanah</option>
                <option value="temperature">Suhu udara</option>
                <option value="humidity">Kelembapan udara</option>
                <option value="tds">Nutrisi (TDS)</option>
              </select>
            </div>
          </div>

          <div class="relative h-[230px] w-full">
            <canvas id="dash-trend-canvas" aria-label="Grafik tren sensor"></canvas>
            <div
              id="dash-chart-empty"
              class="hidden absolute inset-0 flex flex-col items-center justify-center text-center bg-off-white/75 rounded-xl border border-dashed border-sf-border px-4"
            >
              <p class="text-sm font-medium text-dark-green m-0">Belum ada data riwayat</p>
              <p class="text-xs text-sf-secondary mt-1 mb-0">
                Grafik akan terisi otomatis setelah perangkat/simulator mengirim data ke node <code class="font-mono">history</code>.
              </p>
            </div>
          </div>
        </div>

        <!-- Kartu Rekomendasi AI -->
        <aside class="lg:col-span-4 sf-card-soft p-6 flex flex-col justify-between gap-5">
          <div>
            <div class="flex items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-forest">
                <span class="w-4 h-4 inline-flex">${ICONS.ai}</span>
                <span>Rekomendasi AI</span>
              </span>
              <span id="dash-ai-source" class="text-[10px] font-semibold uppercase tracking-wider text-sf-secondary">
                Rule-Based
              </span>
            </div>
            <h3 id="dash-ai-headline" class="text-xl font-bold text-dark-green leading-snug mt-3 mb-2">
              Memuat analisis kebun...
            </h3>
            <p id="dash-ai-summary" class="text-sm text-sf-secondary leading-relaxed m-0">
              Mengambil data sensor terkini untuk menyusun saran tindakan.
            </p>
          </div>

          <div>
            <button
              type="button"
              id="dash-open-ai-btn"
              class="sf-btn sf-btn-primary w-full py-3"
            >
              <span>Tanya AI Assistant</span>
              <span aria-hidden="true">&rarr;</span>
            </button>
            <p class="text-[11px] text-sf-secondary text-center mt-2.5 mb-0">
              Saran AI &middot; bukan keputusan otomatis
            </p>
          </div>
        </aside>
      </section>

      <!-- Baris Bawah: Perangkat & Irigasi + Penyiraman Terakhir -->
      <section class="grid grid-cols-1 md:grid-cols-2 gap-5">
        <article class="sf-card p-6 flex flex-col justify-between gap-4">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="text-base font-semibold text-dark-green m-0">Perangkat &amp; aktuator</h3>
              <span class="sf-badge sf-badge-warning !text-[10px] !py-0.5 !px-2">Aktuator: Tahap Pengembangan</span>
            </div>
            <button
              type="button"
              id="dash-open-controls-btn"
              class="text-xs font-semibold text-forest hover:text-dark-green bg-transparent border-0 p-0 cursor-pointer"
            >
              Kelola kontrol &rarr;
            </button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 py-1">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-xs font-semibold text-dark-green">ESP32-01</span>
              <span id="dash-dev-badge" class="sf-badge sf-badge-muted">
                <span id="dash-dev-dot" class="sf-dot sf-dot-offline"></span>
                <span id="dash-dev-text">Offline</span>
              </span>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-xs font-semibold text-dark-green">Relay 1 (Air)</span>
              <span id="dash-pump-badge" class="sf-badge sf-badge-muted">OFF</span>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-xs font-semibold text-dark-green">Relay 2 (Nutrisi)</span>
              <span id="dash-nutr-badge" class="sf-badge sf-badge-muted">OFF</span>
            </div>
          </div>

          <p id="dash-dev-footer" class="text-xs text-sf-secondary m-0">
            Menunggu heartbeat perangkat...
          </p>
        </article>

        <article class="sf-card p-6 flex flex-col justify-between gap-4">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="text-base font-semibold text-dark-green m-0">Penyiraman terakhir</h3>
              <span class="sf-badge sf-badge-warning !text-[10px] !py-0.5 !px-2">Tahap Pengembangan</span>
            </div>
            <span id="dash-watering-badge" class="sf-badge sf-badge-muted">Belum ada</span>
          </div>

          <div>
            <p id="dash-watering-time" class="text-lg font-bold text-dark-green m-0">
              Belum ada riwayat
            </p>
            <p id="dash-watering-meta" class="text-xs text-sf-secondary mt-1.5 mb-0">
              Riwayat penyiraman tercatat otomatis setelah ESP32 mengonfirmasi perintah.
            </p>
          </div>
        </article>
      </section>
    </div>
  `;
}

function initTrendChart() {
  const canvas = rootEl?.querySelector("#dash-trend-canvas");
  if (!canvas || typeof window.Chart === "undefined") return;

  const ctx = canvas.getContext("2d");
  trendChart = new window.Chart(ctx, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        {
          label: SENSOR_META[selectedChartParam].label,
          data: [],
          borderColor: SENSOR_META[selectedChartParam].chartColor,
          backgroundColor: "rgba(36, 107, 69, 0.08)",
          borderWidth: 2.25,
          fill: true,
          tension: 0.3,
          pointRadius: 2,
          pointHoverRadius: 5,
          pointBackgroundColor: "#246B45",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#18392B",
          titleFont: { family: "Inter", size: 12 },
          bodyFont: { family: "Inter", size: 12 },
          padding: 10,
          cornerRadius: 10,
          callbacks: {
            label: (item) => {
              const meta = SENSOR_META[selectedChartParam];
              const v = item.parsed.y;
              return ` ${meta.label}: ${meta.decimals > 0 ? v.toFixed(meta.decimals) : Math.round(v)} ${meta.unit}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: "#84968A",
            font: { family: "Inter", size: 11 },
            maxTicksLimit: 7,
          },
        },
        y: {
          grid: { color: "#EEF3EF" },
          border: { display: false },
          ticks: {
            color: "#84968A",
            font: { family: "Inter", size: 11 },
          },
        },
      },
    },
  });
}

function updateTrendChart(state) {
  if (!rootEl) return;
  const meta = SENSOR_META[selectedChartParam];
  const titleEl = rootEl.querySelector("#dash-chart-title");
  const subEl = rootEl.querySelector("#dash-chart-subtitle");
  const emptyEl = rootEl.querySelector("#dash-chart-empty");

  if (titleEl) titleEl.textContent = `Tren ${meta.label.toLowerCase()}`;
  if (subEl) {
    subEl.textContent = `${meta.label} (${meta.unit}) · ${state.history.length} pembacaan terakhir`;
  }

  const validPoints = state.history.filter(
    (item) => item && Number.isFinite(Number(item[selectedChartParam])) && Number(item.timestamp) > 0
  );

  if (emptyEl) {
    emptyEl.classList.toggle("hidden", validPoints.length > 0);
  }

  if (!trendChart) return;
  trendChart.data.labels = validPoints.map((item) => formatHourMinuteWIB(item.timestamp));
  trendChart.data.datasets[0].label = meta.label;
  trendChart.data.datasets[0].borderColor = meta.chartColor;
  trendChart.data.datasets[0].pointBackgroundColor = meta.chartColor;
  trendChart.data.datasets[0].data = validPoints.map((item) => Number(item[selectedChartParam]));
  trendChart.update("none");
}

function updateAlertBanner(state) {
  const banner = rootEl?.querySelector("#dash-alert-banner");
  const titleEl = rootEl?.querySelector("#dash-alert-title");
  const msgEl = rootEl?.querySelector("#dash-alert-message");
  if (!banner || !titleEl || !msgEl) return;

  const prefs = state.userProfile?.notification_prefs || {};
  const safetyLocked = Boolean(state.actuatorStatus?.safety_lock);
  const criticalKeys = SENSOR_KEYS.filter(
    (k) => state.evaluation.results[k]?.level === STATUS_LEVELS.CRITICAL
  );

  if (HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP && safetyLocked) {
    banner.className =
      "rounded-2xl px-5 py-3.5 border flex items-start gap-3 bg-sf-error border-[#F5C6C0] text-sf-error-text";
    titleEl.textContent = "Safety Lock Aktif — Pompa dihentikan otomatis";
    msgEl.textContent =
      "Batas durasi maksimum (180 detik) tercapai. Perintah pompa diblokir selama masa cooldown 5 menit untuk keamanan perangkat.";
    return;
  }

  if (!state.isOnline && state.device && prefs.device_offline !== false) {
    banner.className =
      "rounded-2xl px-5 py-3.5 border flex items-start gap-3 bg-sf-warning border-[#F5DFB0] text-sf-warning-text";
    titleEl.textContent = "Perangkat ESP32-01 sedang OFFLINE (Data mungkin tidak mutakhir)";
    msgEl.textContent =
      "Tidak ada sinyal dalam > 30 detik terakhir. Periksa catu daya atau koneksi Wi-Fi ESP32 hingga data kembali tersinkron.";
    return;
  }

  if (criticalKeys.length > 0 && state.sensors && prefs.sensor_alert !== false) {
    const names = criticalKeys.map((k) => SENSOR_META[k].label).join(", ");
    banner.className =
      "rounded-2xl px-5 py-3.5 border flex items-start gap-3 bg-sf-error border-[#F5C6C0] text-sf-error-text";
    titleEl.textContent = `Peringatan Kritis: ${names}`;
    msgEl.textContent =
      "Satu atau lebih parameter berada di luar batas aman. Periksa kondisi lapangan dan tinjau rekomendasi AI.";
    return;
  }

  banner.classList.add("hidden");
}

function updateDashboardUI(state) {
  if (!rootEl) return;
  const nowMs = getEstimatedServerNow();
  const userName =
    state.userProfile?.name ||
    state.user?.displayName ||
    state.user?.email?.split("@")[0] ||
    "Pengelola Kebun";

  // Header greeting & tanggal
  const greetingEl = rootEl.querySelector("#dash-greeting");
  if (greetingEl) greetingEl.textContent = `${getGreetingWIB(nowMs)}, ${userName}`;

  const dateEl = rootEl.querySelector("#dash-date-label");
  if (dateEl) dateEl.textContent = formatDateLongWIB(nowMs);

  // Badge Online/Offline Header
  const onlinePill = rootEl.querySelector("#dash-online-pill");
  const onlineDot = rootEl.querySelector("#dash-online-dot");
  const onlineText = rootEl.querySelector("#dash-online-text");
  if (onlinePill && onlineDot && onlineText) {
    onlinePill.className = `sf-badge ${state.isOnline ? "sf-badge-normal" : "sf-badge-critical"}`;
    onlineDot.className = `sf-dot ${state.isOnline ? "sf-dot-online" : "sf-dot-offline"}`;
    onlineText.textContent = state.isOnline ? "ESP32 Online" : "ESP32 Offline";
  }

  // Banner Alert Reaktif
  updateAlertBanner(state);

  // Banner Ringkasan Kebun
  const workspaceName = state.device?.name || WORKSPACE_NAME;
  const wsTitle = rootEl.querySelector("#dash-workspace-title");
  if (wsTitle) wsTitle.textContent = workspaceName;

  const hasPump = HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP;
  const hasNutr = HARDWARE_CAPABILITIES.HAS_NUTRITION_VALVE;
  const activeMode =
    state.actuatorStatus?.active_mode || state.controls?.mode || "AUTO";
  const modeLabel = activeMode === "AUTO" ? "Mode otomatis" : "Mode manual";
  const pumpOn = hasPump && Boolean(state.actuatorStatus?.irrigation_pump);
  const nutrOn = hasNutr && Boolean(state.actuatorStatus?.nutrition_pump);
  const summaryLine = rootEl.querySelector("#dash-summary-line");
  if (summaryLine) {
    summaryLine.textContent = hasPump
      ? `3 sensor (4 parameter) / ${modeLabel} / Air ${pumpOn ? "ON" : "OFF"} · Nutrisi ${nutrOn ? "ON" : "OFF"}`
      : "3 sensor aktif (4 parameter) / Mode Monitoring / Tanpa aktuator";
  }

  const syncLine = rootEl.querySelector("#dash-sync-line");
  if (syncLine) {
    const syncTs = state.sensors?.timestamp || state.lastSeenMs;
    syncLine.textContent = syncTs
      ? `Data tersinkron pada ${formatTimeWIB(syncTs)}`
      : "Belum ada data sensor masuk. Jalankan simulator atau perangkat ESP32.";
  }

  const condPill = rootEl.querySelector("#dash-condition-pill");
  const attText = rootEl.querySelector("#dash-attention-text");
  if (condPill && attText) {
    if (!state.sensors) {
      condPill.textContent = "MENUNGGU DATA";
      condPill.className =
        "inline-flex items-center px-4 py-1.5 rounded-full bg-white text-xs font-semibold tracking-wide text-sf-secondary border border-sf-border/80";
      attText.textContent = "Belum ada pembacaan sensor";
    } else if (state.evaluation.criticalCount > 0) {
      condPill.textContent = "PERLU TINDAKAN";
      condPill.className =
        "inline-flex items-center px-4 py-1.5 rounded-full bg-sf-error text-xs font-semibold tracking-wide text-sf-error-text border border-[#F5C6C0]";
      attText.textContent = `${state.evaluation.criticalCount} parameter kritis · ${state.evaluation.warningCount} dipantau`;
    } else if (state.evaluation.warningCount > 0) {
      condPill.textContent = "KONDISI TERPANTAU";
      condPill.className =
        "inline-flex items-center px-4 py-1.5 rounded-full bg-white text-xs font-semibold tracking-wide text-dark-green border border-sf-border/80";
      attText.textContent = `${state.evaluation.warningCount} area perlu dipantau`;
    } else {
      condPill.textContent = "KONDISI OPTIMAL";
      condPill.className =
        "inline-flex items-center px-4 py-1.5 rounded-full bg-white text-xs font-semibold tracking-wide text-forest border border-sf-border/80";
      attText.textContent = "Seluruh 3 sensor (4 parameter) dalam batas normal";
    }
  }

  // 4 Kartu Sensor Real-Time
  const sensorTs = state.sensors?.timestamp;
  for (const key of SENSOR_KEYS) {
    const valEl = rootEl.querySelector(`#dash-val-${key}`);
    const badgeEl = rootEl.querySelector(`#dash-badge-${key}`);
    const updatedEl = rootEl.querySelector(`#dash-updated-${key}`);
    const rangeEl = rootEl.querySelector(`#dash-range-${key}`);

    const rawVal = state.sensors?.[key];
    const evalRes = state.evaluation.results[key];

    if (valEl) valEl.textContent = state.sensors ? formatSensorValue(key, rawVal) : "—";
    if (badgeEl) {
      if (!state.sensors) {
        badgeEl.className = "sf-badge sf-badge-muted";
        badgeEl.textContent = "Menunggu";
      } else {
        badgeEl.className = evalRes.badgeClass;
        badgeEl.textContent = evalRes.label;
      }
    }
    if (updatedEl) {
      updatedEl.textContent = sensorTs ? `Pembaruan ${formatShortTimeWIB(sensorTs)}` : "Pembaruan —";
    }
    if (key === "tds") {
      const ecEl = rootEl.querySelector("#dash-tds-ec");
      const ecVal = state.sensors ? tdsToEc(Number(rawVal)) : null;
      if (ecEl) ecEl.textContent = ecVal !== null ? `EC ${ecVal.toFixed(2)} mS/cm` : "EC — mS/cm";
    } else if (rangeEl) {
      const t = state.thresholds[key];
      rangeEl.textContent = `Target ${t.min}–${t.max}${SENSOR_META[key].unit}`;
    }
  }

  // Kartu Rekomendasi AI (baca ai_insights/latest atau rule-based fallback)
  const fallbackInsight = getRuleBasedInsight(state);
  const remoteAi = state.aiInsights;
  const useRemote = Boolean(remoteAi && remoteAi.summary);

  const aiSourceEl = rootEl.querySelector("#dash-ai-source");
  const aiHeadlineEl = rootEl.querySelector("#dash-ai-headline");
  const aiSummaryEl = rootEl.querySelector("#dash-ai-summary");
  if (aiSourceEl) {
    aiSourceEl.textContent = useRemote && remoteAi.source !== "RULE_BASED" ? "Agentic AI" : "Rule-Based";
  }
  if (aiHeadlineEl) {
    aiHeadlineEl.textContent = useRemote ? remoteAi.summary : fallbackInsight.headline;
  }
  if (aiSummaryEl) {
    aiSummaryEl.textContent = useRemote
      ? remoteAi.watering_advice || remoteAi.recommendation || fallbackInsight.summary
      : fallbackInsight.summary;
  }

  // Kartu Perangkat & Irigasi
  const devBadge = rootEl.querySelector("#dash-dev-badge");
  const devDot = rootEl.querySelector("#dash-dev-dot");
  const devText = rootEl.querySelector("#dash-dev-text");
  if (devBadge && devDot && devText) {
    devBadge.className = `sf-badge ${state.isOnline ? "sf-badge-normal" : "sf-badge-critical"}`;
    devDot.className = `sf-dot ${state.isOnline ? "sf-dot-online" : "sf-dot-offline"}`;
    devText.textContent = state.isOnline ? "Online" : "Offline";
  }

  const pumpBadge = rootEl.querySelector("#dash-pump-badge");
  if (pumpBadge) {
    if (!hasPump) {
      pumpBadge.className = "sf-badge sf-badge-muted";
      pumpBadge.textContent = "Belum terpasang";
    } else if (state.actuatorStatus?.safety_lock) {
      pumpBadge.className = "sf-badge sf-badge-critical";
      pumpBadge.textContent = "Safety Lock";
    } else if (pumpOn) {
      pumpBadge.className = "sf-badge sf-badge-normal";
      const rem = Number(state.actuatorStatus?.remaining_seconds) || 0;
      pumpBadge.textContent = rem > 0 ? `ON · ${rem} dtk` : "ON";
    } else {
      pumpBadge.className = "sf-badge sf-badge-muted";
      pumpBadge.textContent = "OFF";
    }
  }

  const nutrBadge = rootEl.querySelector("#dash-nutr-badge");
  if (nutrBadge) {
    if (!hasNutr) {
      nutrBadge.className = "sf-badge sf-badge-muted";
      nutrBadge.textContent = "Belum terpasang";
    } else if (state.actuatorStatus?.safety_lock) {
      nutrBadge.className = "sf-badge sf-badge-critical";
      nutrBadge.textContent = "Safety Lock";
    } else if (nutrOn) {
      nutrBadge.className = "sf-badge sf-badge-normal";
      const rem = Number(state.actuatorStatus?.nutrition_remaining_seconds) || 0;
      nutrBadge.textContent = rem > 0 ? `ON · ${rem} dtk` : "ON";
    } else {
      nutrBadge.className = "sf-badge sf-badge-muted";
      nutrBadge.textContent = "OFF";
    }
  }

  const devFooter = rootEl.querySelector("#dash-dev-footer");
  if (devFooter) {
    devFooter.textContent = state.isOnline
      ? `Sinyal stabil · Terakhir sinkron ${formatRelativeTime(state.lastSeenMs, nowMs)}`
      : state.lastSeenMs
        ? `Koneksi terputus · Terakhir terlihat ${formatRelativeTime(state.lastSeenMs, nowMs)}`
        : "Belum ada koneksi perangkat ESP32-01.";
  }

  // Kartu Penyiraman Terakhir
  const wateringBadge = rootEl.querySelector("#dash-watering-badge");
  const wateringTime = rootEl.querySelector("#dash-watering-time");
  const wateringMeta = rootEl.querySelector("#dash-watering-meta");

  const lastLog = state.activityLogs.find(
    (log) => log.actuator === "irrigation_pump" && log.action === "ON"
  );
  const lastAt = state.actuatorStatus?.last_watering_at || lastLog?.timestamp || null;
  const lastDuration =
    state.actuatorStatus?.last_watering_duration || lastLog?.duration_seconds || 0;
  const lastModeRaw =
    state.actuatorStatus?.last_watering_mode || lastLog?.trigger || "MANUAL";
  const lastModeLabel =
    lastModeRaw === "AUTO"
      ? "Otomatis"
      : lastModeRaw === "SAFETY_LOCK"
        ? "Safety Lock"
        : "Manual";

  if (wateringBadge && wateringTime && wateringMeta) {
    if (!hasPump) {
      wateringBadge.className = "sf-badge sf-badge-muted";
      wateringBadge.textContent = "Monitoring-Only";
      wateringTime.textContent = "Pompa & nutrisi belum terpasang";
      wateringMeta.textContent =
        "Sistem aktif memantau DHT22, Soil Moisture, dan TDS SEN0244 secara real-time.";
    } else if (pumpOn) {
      wateringBadge.className = "sf-badge sf-badge-normal";
      wateringBadge.textContent = "Berjalan";
      wateringTime.textContent = "Sedang menyiram...";
      const rem = Number(state.actuatorStatus?.remaining_seconds) || 0;
      wateringMeta.textContent =
        rem > 0
          ? `Sisa waktu ${formatDuration(rem)} · ${modeLabel} · Dikonfirmasi ESP32`
          : `${modeLabel} · Dikonfirmasi ESP32`;
    } else if (lastAt) {
      wateringBadge.className = "sf-badge sf-badge-normal";
      wateringBadge.textContent = "Selesai";
      wateringTime.textContent = formatSmartDateTimeWIB(lastAt, nowMs);
      wateringMeta.textContent = `${
        lastDuration > 0 ? `${formatDuration(lastDuration)} · ` : ""
      }${lastModeLabel} · Dikonfirmasi ESP32`;
    } else {
      wateringBadge.className = "sf-badge sf-badge-muted";
      wateringBadge.textContent = "Belum ada";
      wateringTime.textContent = "Belum ada penyiraman";
      wateringMeta.textContent =
        "Riwayat penyiraman tercatat otomatis setelah ESP32 mengonfirmasi perintah.";
    }
  }

  // Grafik Tren
  updateTrendChart(state);
}

/**
 * Mount Dashboard view ke dalam container App Shell.
 */
export function mount(container, { navigateTo }) {
  rootEl = container;
  renderTemplate(container);
  initTrendChart();

  // Bind interaksi tombol & dropdown
  const selectEl = rootEl.querySelector("#dash-chart-select");
  if (selectEl) {
    selectEl.value = selectedChartParam;
    selectEl.addEventListener("change", () => {
      selectedChartParam = selectEl.value;
      updateTrendChart(getState());
    });
  }

  rootEl.querySelector("#dash-open-ai-btn")?.addEventListener("click", () => {
    navigateTo("ai");
  });

  rootEl.querySelector("#dash-open-controls-btn")?.addEventListener("click", () => {
    navigateTo(HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP ? "controls" : "monitoring");
  });

  // Render awal & berlangganan store
  updateDashboardUI(getState());
  unsubscribeStore = subscribe((nextState) => {
    updateDashboardUI(nextState);
  });

  return { unmount };
}

/**
 * Unmount Dashboard view: bersihkan Chart.js & subscriber store.
 */
export function unmount() {
  if (typeof unsubscribeStore === "function") {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  if (trendChart) {
    trendChart.destroy();
    trendChart = null;
  }
  rootEl = null;
}
