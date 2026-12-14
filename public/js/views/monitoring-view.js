/**
 * View 04: Monitoring Sensor (`#monitoring`)
 * Referensi: UiUx/04 - Monitoring Sensor.png & PRD v3.0 (S4)
 *
 * Menampilkan 4 kartu sensor real-time (DHT22, Soil Moisture, DFRobot SEN0244 TDS),
 * filter rentang waktu (Hari Ini / 7 Hari / 30 Hari), dan grid 2x2 grafik Chart.js.
 */

import {
  SENSOR_KEYS,
  SENSOR_META,
  formatSensorValue,
  tdsToEc,
} from "../config-thresholds.js";
import {
  fetchHistoryRange,
  getEstimatedServerNow,
  getState,
  subscribe,
} from "../store.js";
import {
  FIGMA_ICONS,
  escapeHtml,
  formatDateRangeWIB,
  formatHourMinuteWIB,
  formatIsoDateWIB,
  formatShortDayMonthWIB,
  formatShortTimeWIB,
  formatTimeWIB,
  showToast,
} from "../ui-components.js";

const SENSOR_FIGMA_ICON = {
  temperature: FIGMA_ICONS.sensorThermo,
  humidity: FIGMA_ICONS.sensorHumidity,
  soil_moisture: FIGMA_ICONS.sensorSoil,
  tds: FIGMA_ICONS.sensorFlask,
};

const CHART_UNIT_LABEL = {
  temperature: "Suhu (°C)",
  humidity: "Kelembapan (%)",
  soil_moisture: "Kelembapan (%)",
  tds: "TDS (ppm)",
};

const RANGE_OPTIONS = [
  { key: "1d", label: "Hari Ini" },
  { key: "7d", label: "7 Hari" },
  { key: "30d", label: "30 Hari" },
];

let rootEl = null;
let unsubscribeStore = null;
let activeRange = "1d";
let rangeHistory = [];
let fetchSeq = 0;
const charts = {};

function computeRangeStartMs(rangeKey, nowMs) {
  if (rangeKey === "1d") {
    const todayIso = formatIsoDateWIB(nowMs);
    if (todayIso) {
      const startOfDayWib = Date.parse(`${todayIso}T00:00:00+07:00`);
      if (Number.isFinite(startOfDayWib)) return startOfDayWib;
    }
    return nowMs - 24 * 60 * 60 * 1000;
  }
  if (rangeKey === "7d") return nowMs - 6 * 24 * 60 * 60 * 1000;
  return nowMs - 29 * 24 * 60 * 60 * 1000;
}

function formatAxisLabel(ts, rangeKey) {
  if (rangeKey === "1d") return formatHourMinuteWIB(ts);
  return formatShortDayMonthWIB(ts);
}

function buildMetricCardHtml(key) {
  const meta = SENSOR_META[key];
  return `
    <article class="sf-card p-5 flex flex-col justify-between gap-4">
      <div class="flex items-start gap-3">
        <div class="w-9 h-9 rounded-[11px] bg-light-green flex items-center justify-center shrink-0">
          ${SENSOR_FIGMA_ICON[key] || FIGMA_ICONS.sensorThermo}
        </div>
        <div class="min-w-0">
          <h3 class="text-xs font-medium text-sf-secondary m-0 truncate">${escapeHtml(meta.label)}</h3>
          <p class="text-[10px] text-sf-muted m-0 mt-0.5">Real-time</p>
        </div>
      </div>

      <div class="flex items-center justify-between gap-2 flex-wrap pt-1">
        <div class="flex items-baseline gap-1.5">
          <span id="mon-val-${key}" class="text-[34px] leading-none font-bold text-dark-green sf-tabular tracking-tight">—</span>
          <span class="text-xs font-medium text-sf-secondary">${escapeHtml(meta.unit)}</span>
        </div>
        <span id="mon-badge-${key}" class="sf-badge sf-badge-muted">Menunggu</span>
      </div>

      <div class="flex items-center justify-between text-[10px] text-sf-secondary pt-0.5">
        <span id="mon-updated-${key}" class="sf-tabular">Pembaruan —</span>
        ${
          key === "tds"
            ? `<span id="mon-tds-ec" class="sf-tabular text-sf-muted">EC — mS/cm</span>`
            : `<span id="mon-range-${key}" class="hidden"></span>`
        }
      </div>
    </article>
  `;
}

function buildChartCardHtml(key) {
  const meta = SENSOR_META[key];
  return `
    <article class="sf-card p-6 flex flex-col justify-between">
      <div class="mb-4">
        <h3 class="text-[15px] font-semibold text-dark-green m-0">${escapeHtml(meta.label)}</h3>
        <p id="mon-chart-sub-${key}" class="text-[11px] text-sf-secondary mt-1 mb-0">
          ${escapeHtml(CHART_UNIT_LABEL[key] || meta.label)} &bull; Memuat data...
        </p>
      </div>

      <div class="relative h-[200px] w-full">
        <canvas id="mon-canvas-${key}" aria-label="Grafik ${escapeHtml(meta.label)}"></canvas>
        <div
          id="mon-empty-${key}"
          class="hidden absolute inset-0 flex flex-col items-center justify-center text-center bg-off-white/75 rounded-xl border border-dashed border-sf-border px-4"
        >
          <p class="text-sm font-medium text-dark-green m-0">Belum ada data pada rentang ini</p>
          <p class="text-xs text-sf-secondary mt-1 mb-0">
            Coba pilih rentang waktu lain atau jalankan simulator untuk mengirim data historis.
          </p>
        </div>
      </div>
    </article>
  `;
}

function renderTemplate(container) {
  container.innerHTML = `
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p class="sf-eyebrow m-0">DATA REAL-TIME</p>
          <h1 class="text-2xl sm:text-[28px] font-bold text-dark-green tracking-tight mt-1.5 mb-1">
            Monitoring Sensor
          </h1>
          <p class="text-sm text-sf-secondary m-0">
            Pantau setiap perubahan. Pahami apa yang dibutuhkan kebun Anda.
          </p>
        </div>
        <span id="mon-active-pill" class="sf-badge sf-badge-muted self-start sm:self-auto">
          <span id="mon-active-dot" class="sf-dot sf-dot-offline"></span>
          <span id="mon-active-text">Memeriksa sensor...</span>
        </span>
      </div>

      <!-- 4 Kartu Sensor Real-Time -->
      <section aria-label="Ringkasan 4 sensor aktif" class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        ${SENSOR_KEYS.map(buildMetricCardHtml).join("")}
      </section>

      <!-- Bar Filter Rentang Waktu & Refresh -->
      <section class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="sf-segmented self-start" role="tablist" aria-label="Filter rentang waktu grafik">
          ${RANGE_OPTIONS.map(
            (opt) => `
              <button
                type="button"
                role="tab"
                data-range="${opt.key}"
                aria-selected="${opt.key === activeRange ? "true" : "false"}"
                class="sf-segmented-btn ${opt.key === activeRange ? "is-active" : ""}"
              >
                ${escapeHtml(opt.label)}
              </button>
            `
          ).join("")}
        </div>

        <div class="flex items-center gap-2 text-[11px] text-sf-secondary">
          <button
            type="button"
            id="mon-refresh-btn"
            class="inline-flex items-center gap-1.5 text-[11px] font-normal text-sf-secondary hover:text-dark-green bg-transparent border-0 p-0 cursor-pointer"
            title="Muat ulang data grafik"
          >
            <span id="mon-refresh-spinner" class="hidden sf-spinner" style="width:12px;height:12px"></span>
            <span aria-hidden="true">&#8635;</span>
            <span id="mon-last-sync-text" class="sf-tabular">Terakhir diperbarui — · interval 5 detik</span>
          </button>
        </div>
      </section>

      <!-- Grid 2x2 Grafik Chart.js -->
      <section aria-label="Grafik tren 4 sensor" class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        ${SENSOR_KEYS.map(buildChartCardHtml).join("")}
      </section>

      <!-- Footnote Metadata Sensor -->
      <p class="text-[11px] text-sf-muted m-0">
        Sensor aktif: DHT22 (Suhu &amp; Kelembapan Udara), Soil Moisture (Kelembapan Tanah), dan DFRobot SEN0244 (TDS 0–1000 ppm / EC).
      </p>
    </div>
  `;
}

function initCharts() {
  if (typeof window.Chart === "undefined" || !rootEl) return;

  for (const key of SENSOR_KEYS) {
    const canvas = rootEl.querySelector(`#mon-canvas-${key}`);
    if (!canvas) continue;
    const meta = SENSOR_META[key];

    charts[key] = new window.Chart(canvas.getContext("2d"), {
      type: "line",
      data: {
        labels: [],
        datasets: [
          {
            label: meta.label,
            data: [],
            borderColor: meta.chartColor,
            backgroundColor: "transparent",
            borderWidth: 2,
            fill: false,
            tension: 0.18,
            pointRadius: 0,
            pointHoverRadius: 5,
            pointBackgroundColor: meta.chartColor,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 220 },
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
              maxTicksLimit: 6,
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
}

function updateCardsUI(state) {
  if (!rootEl) return;

  const activePill = rootEl.querySelector("#mon-active-pill");
  const activeDot = rootEl.querySelector("#mon-active-dot");
  const activeText = rootEl.querySelector("#mon-active-text");
  if (activePill && activeDot && activeText) {
    activePill.className = `sf-badge ${state.isOnline ? "sf-badge-normal" : "sf-badge-critical"}`;
    activeDot.className = `sf-dot ${state.isOnline ? "sf-dot-online" : "sf-dot-offline"}`;
    activeText.textContent = state.isOnline ? "3 sensor · 4 parameter" : "Perangkat offline";
  }

  const syncText = rootEl.querySelector("#mon-last-sync-text");
  if (syncText) {
    const ts = state.sensors?.timestamp || state.lastSeenMs;
    syncText.textContent = ts
      ? `Terakhir diperbarui ${formatTimeWIB(ts)} · interval 5 detik`
      : "Menunggu data perangkat · interval 5 detik";
  }

  const sensorTs = state.sensors?.timestamp;
  for (const key of SENSOR_KEYS) {
    const valEl = rootEl.querySelector(`#mon-val-${key}`);
    const badgeEl = rootEl.querySelector(`#mon-badge-${key}`);
    const updatedEl = rootEl.querySelector(`#mon-updated-${key}`);
    const rangeEl = rootEl.querySelector(`#mon-range-${key}`);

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
      const ecEl = rootEl.querySelector("#mon-tds-ec");
      const ecVal = state.sensors ? tdsToEc(Number(rawVal)) : null;
      if (ecEl) ecEl.textContent = ecVal !== null ? `EC ${ecVal.toFixed(2)} mS/cm` : "EC — mS/cm";
    } else if (rangeEl) {
      const t = state.thresholds[key];
      rangeEl.textContent = `Target ${t.min}–${t.max}${SENSOR_META[key].unit}`;
    }
  }
}

function bucketDailyPointsWIB(points, key) {
  const byDay = new Map();
  for (const item of points) {
    const dayKey = formatIsoDateWIB(item.timestamp);
    if (!dayKey) continue;
    const entry = byDay.get(dayKey) || { sum: 0, count: 0, timestamp: Number(item.timestamp) };
    entry.sum += Number(item[key]);
    entry.count += 1;
    entry.timestamp = Math.max(entry.timestamp, Number(item.timestamp));
    byDay.set(dayKey, entry);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, entry]) => ({
      timestamp: entry.timestamp,
      [key]: Number((entry.sum / entry.count).toFixed(2)),
    }));
}

function updateAllCharts(records) {
  if (!rootEl) return;
  const nowMs = getEstimatedServerNow();
  const startMs = computeRangeStartMs(activeRange, nowMs);
  const rangeLabel = formatDateRangeWIB(startMs, nowMs);

  for (const key of SENSOR_KEYS) {
    const meta = SENSOR_META[key];
    const unitLabel = CHART_UNIT_LABEL[key] || `${meta.label} (${meta.unit})`;
    const subEl = rootEl.querySelector(`#mon-chart-sub-${key}`);
    const emptyEl = rootEl.querySelector(`#mon-empty-${key}`);
    const rawValid = records.filter(
      (item) => item && Number.isFinite(Number(item[key])) && Number(item.timestamp) > 0
    );
    const validPoints =
      activeRange === "1d" ? rawValid : bucketDailyPointsWIB(rawValid, key);

    if (subEl) {
      subEl.textContent = `${unitLabel} • ${rangeLabel}`;
    }
    if (emptyEl) {
      emptyEl.classList.toggle("hidden", validPoints.length > 0);
    }

    const chart = charts[key];
    if (!chart) continue;
    chart.data.labels = validPoints.map((item) => formatAxisLabel(item.timestamp, activeRange));
    chart.data.datasets[0].data = validPoints.map((item) => Number(item[key]));
    chart.update("none");
  }
}

async function loadRangeHistory(rangeKey, showFeedback = false) {
  activeRange = rangeKey;
  const seq = ++fetchSeq;

  // Update visual tombol tab
  rootEl?.querySelectorAll("[data-range]").forEach((btn) => {
    const isActive = btn.getAttribute("data-range") === rangeKey;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  });

  const spinner = rootEl?.querySelector("#mon-refresh-spinner");
  spinner?.classList.remove("hidden");

  try {
    const nowMs = getEstimatedServerNow();
    const startMs = computeRangeStartMs(rangeKey, nowMs);
    const fetched = await fetchHistoryRange(startMs, 500);
    if (seq !== fetchSeq || !rootEl) return;

    rangeHistory = fetched;
    updateAllCharts(rangeHistory);
    if (showFeedback) {
      showToast(`Data grafik (${fetched.length} titik) berhasil diperbarui.`, "success", 2500);
    }
  } catch (err) {
    if (seq !== fetchSeq || !rootEl) return;
    console.warn("[Monitoring] Gagal memuat history rentang waktu:", err);
    // Fallback ke 50 data terakhir yang sudah tersedia di store
    rangeHistory = getState().history || [];
    updateAllCharts(rangeHistory);
    if (showFeedback) {
      showToast("Gagal memuat rentang penuh; menampilkan data terakhir.", "warning");
    }
  } finally {
    if (seq === fetchSeq) {
      spinner?.classList.add("hidden");
    }
  }
}

function mergeLiveHistoryIfToday(storeHistory) {
  if (activeRange !== "1d" || !Array.isArray(storeHistory) || storeHistory.length === 0) return;
  const startMs = computeRangeStartMs("1d", getEstimatedServerNow());
  const byId = new Map();
  for (const item of rangeHistory) {
    if (Number(item.timestamp) >= startMs) byId.set(item.id, item);
  }
  for (const item of storeHistory) {
    if (Number(item.timestamp) >= startMs) byId.set(item.id, item);
  }
  rangeHistory = [...byId.values()].sort(
    (a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0)
  );
  updateAllCharts(rangeHistory);
}

/**
 * Mount Monitoring Sensor view ke App Shell.
 */
export function mount(container) {
  rootEl = container;
  activeRange = "1d";
  rangeHistory = [];

  renderTemplate(container);
  initCharts();

  // Bind tab rentang waktu
  rootEl.querySelectorAll("[data-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetRange = btn.getAttribute("data-range");
      if (targetRange && targetRange !== activeRange) {
        loadRangeHistory(targetRange, false);
      }
    });
  });

  // Bind tombol muat ulang
  rootEl.querySelector("#mon-refresh-btn")?.addEventListener("click", () => {
    loadRangeHistory(activeRange, true);
  });

  // Render awal kartu + ambil history rentang aktif
  const current = getState();
  updateCardsUI(current);
  loadRangeHistory(activeRange, false);

  unsubscribeStore = subscribe((nextState, slice) => {
    updateCardsUI(nextState);
    if (slice === "history") {
      mergeLiveHistoryIfToday(nextState.history);
    }
  });

  return { unmount };
}

/**
 * Unmount Monitoring Sensor view: bersihkan 4 instance Chart.js & subscriber.
 */
export function unmount() {
  fetchSeq += 1;
  if (typeof unsubscribeStore === "function") {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  for (const key of SENSOR_KEYS) {
    if (charts[key]) {
      charts[key].destroy();
      delete charts[key];
    }
  }
  rangeHistory = [];
  rootEl = null;
}
