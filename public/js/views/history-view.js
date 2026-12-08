/**
 * View 06: Riwayat Data (`#history`)
 * Referensi: UiUx/06 - Riwayat Data.png & PRD v3.0 (S6)
 *
 * Menyediakan 3 kartu KPI, 3 tab (Pembacaan sensor / Penyiraman / Nutrisi),
 * pencarian, filter tanggal WIB, pagination, dan Ekspor CSV aman.
 */

import {
  formatSensorValue,
  tdsToEc,
  validateSensorPayload,
} from "../config-thresholds.js";
import {
  fetchHistoryRange,
  getEstimatedServerNow,
  getState,
  subscribe,
} from "../store.js";
import {
  ICONS,
  escapeHtml,
  exportToCsv,
  formatDateTimeWIB,
  formatDuration,
  formatIsoDateWIB,
  showToast,
} from "../ui-components.js";

const PAGE_SIZE = 10;

let rootEl = null;
let unsubscribeStore = null;
let activeTab = "sensors"; // 'sensors' | 'watering' | 'nutrition'
let searchQuery = "";
let selectedDateIso = "";
let currentPage = 1;
let allHistoryDesc = [];
let fetchSeq = 0;

function renderTemplate(container) {
  container.innerHTML = `
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p class="sf-eyebrow m-0">CATATAN KEBUN</p>
          <h1 class="text-2xl sm:text-[28px] font-bold text-dark-green tracking-tight mt-1.5 mb-1">
            Riwayat Data
          </h1>
          <p class="text-sm text-sf-secondary m-0">
            Setiap pembacaan, penyiraman, dan nutrisi tercatat di sini.
          </p>
        </div>
        <button
          type="button"
          id="hist-export-btn"
          class="sf-btn sf-btn-secondary self-start sm:self-auto"
        >
          <span class="inline-flex">${ICONS.download}</span>
          <span>Ekspor CSV</span>
        </button>
      </div>

      <!-- 3 Kartu KPI -->
      <section class="grid grid-cols-1 md:grid-cols-3 gap-4" aria-label="Ringkasan riwayat hari ini">
        <article class="sf-card p-5">
          <p class="text-xs font-medium text-sf-secondary m-0">Pembacaan hari ini</p>
          <p id="hist-kpi-readings" class="text-3xl font-bold text-dark-green sf-tabular mt-2 mb-1">0</p>
          <p class="text-xs text-sf-muted m-0">4 sensor aktif (DHT22, Tanah, SEN0244)</p>
        </article>

        <article class="sf-card p-5">
          <p class="text-xs font-medium text-sf-secondary m-0">Penyiraman</p>
          <p id="hist-kpi-watering" class="text-3xl font-bold text-dark-green sf-tabular mt-2 mb-1">0 kali</p>
          <p id="hist-kpi-watering-sub" class="text-xs text-sf-muted m-0">Total durasi 0 menit</p>
        </article>

        <article class="sf-card p-5">
          <p class="text-xs font-medium text-sf-secondary m-0">Pemberian nutrisi</p>
          <p class="text-3xl font-bold text-dark-green sf-tabular mt-2 mb-1">—</p>
          <p class="text-xs text-sf-muted m-0">Perangkat belum tersedia</p>
        </article>
      </section>

      <!-- Tab Kategori -->
      <div
        class="sf-card p-1.5 flex flex-wrap items-center gap-1.5"
        role="tablist"
        aria-label="Kategori riwayat data"
      >
        <button
          type="button"
          role="tab"
          data-hist-tab="sensors"
          aria-selected="true"
          class="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border-0 cursor-pointer transition-colors"
        >
          Pembacaan sensor
        </button>
        <button
          type="button"
          role="tab"
          data-hist-tab="watering"
          aria-selected="false"
          class="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border-0 cursor-pointer transition-colors"
        >
          Penyiraman
        </button>
        <button
          type="button"
          role="tab"
          data-hist-tab="nutrition"
          aria-selected="false"
          class="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border-0 cursor-pointer transition-colors"
        >
          Nutrisi
        </button>
      </div>

      <!-- Bar Pencarian & Filter Tanggal -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="relative w-full sm:max-w-sm">
          <span class="absolute inset-y-0 left-0 pl-3.5 flex items-center text-sf-muted pointer-events-none">
            ${ICONS.search}
          </span>
          <input
            id="hist-search-input"
            type="search"
            class="sf-input !pl-10 bg-white"
            placeholder="Cari aktivitas, status, atau tanggal..."
          />
        </div>

        <div class="flex items-center gap-2 flex-wrap">
          <div class="relative">
            <label for="hist-date-input" class="sr-only">Filter tanggal</label>
            <input
              id="hist-date-input"
              type="date"
              class="sf-input !w-auto bg-white text-xs sm:text-sm py-2.5"
            />
          </div>
          <button
            type="button"
            id="hist-date-today-btn"
            class="sf-btn sf-btn-soft !py-2.5 !px-3.5 text-xs"
          >
            Hari ini
          </button>
          <button
            type="button"
            id="hist-date-clear-btn"
            class="hidden sf-btn sf-btn-ghost !py-2.5 !px-3 text-xs"
          >
            Reset
          </button>
        </div>
      </div>

      <!-- Kontainer Tabel & Pagination -->
      <section class="sf-card overflow-hidden">
        <div id="hist-table-wrap" class="overflow-x-auto"></div>

        <div
          id="hist-pagination-bar"
          class="px-6 py-4 border-t border-sf-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-sf-secondary"
        >
          <span id="hist-range-summary">Menampilkan 0 data</span>
          <div id="hist-page-buttons" class="flex items-center gap-1 flex-wrap"></div>
        </div>
      </section>

      <p class="text-[11px] text-sf-muted m-0">
        Zona waktu WIB (UTC+7) &middot; Validasi fisik sensor diterapkan otomatis pada setiap pembacaan (maks. 500 catatan terakhir dalam 30 hari).
      </p>
    </div>
  `;
}

function getFilteredSensorRows() {
  const q = searchQuery.trim().toLowerCase();
  return allHistoryDesc.filter((item) => {
    const iso = formatIsoDateWIB(item.timestamp);
    if (selectedDateIso && iso !== selectedDateIso) return false;
    if (!q) return true;
    const isValid = item.status_valid !== false && validateSensorPayload(item).valid;
    const haystack = [
      formatDateTimeWIB(item.timestamp),
      iso,
      formatSensorValue("temperature", item.temperature),
      formatSensorValue("humidity", item.humidity),
      formatSensorValue("soil_moisture", item.soil_moisture),
      formatSensorValue("tds", item.tds),
      isValid ? "valid" : "tidak valid",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

function getFilteredWateringRows(state) {
  const q = searchQuery.trim().toLowerCase();
  const logs = state.activityLogs || [];
  return logs.filter((item) => {
    const iso = formatIsoDateWIB(item.timestamp);
    if (selectedDateIso && iso !== selectedDateIso) return false;
    if (!q) return true;
    const triggerLabel =
      item.trigger === "AUTO"
        ? "otomatis"
        : item.trigger === "SAFETY_LOCK"
          ? "safety lock"
          : "manual";
    const haystack = [
      formatDateTimeWIB(item.timestamp),
      iso,
      item.actuator,
      item.action,
      triggerLabel,
      item.actor,
      formatDuration(item.duration_seconds),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

function updateKpiCards(state) {
  if (!rootEl) return;
  const todayIso = formatIsoDateWIB(getEstimatedServerNow());

  const todayReadings = allHistoryDesc.filter(
    (item) => formatIsoDateWIB(item.timestamp) === todayIso
  );

  const wateringLogs = (state.activityLogs || []).filter(
    (log) => log.actuator === "irrigation_pump" && log.action === "ON"
  );
  const todayWaterings = wateringLogs.filter(
    (log) => formatIsoDateWIB(log.timestamp) === todayIso
  );
  const targetWaterings = todayWaterings.length > 0 ? todayWaterings : wateringLogs;
  const totalSec = targetWaterings.reduce(
    (sum, item) => sum + (Number(item.duration_seconds) || 0),
    0
  );

  const readingsEl = rootEl.querySelector("#hist-kpi-readings");
  if (readingsEl) {
    readingsEl.textContent = todayReadings.length.toLocaleString("id-ID");
  }

  const wateringEl = rootEl.querySelector("#hist-kpi-watering");
  const wateringSubEl = rootEl.querySelector("#hist-kpi-watering-sub");
  if (wateringEl && wateringSubEl) {
    wateringEl.textContent = `${targetWaterings.length} kali`;
    const scopeText = todayWaterings.length > 0 ? "hari ini" : "tercatat";
    wateringSubEl.textContent = `Total durasi ${formatDuration(totalSec)} (${scopeText})`;
  }
}

function updateTabStyles() {
  rootEl?.querySelectorAll("[data-hist-tab]").forEach((btn) => {
    const isSelected = btn.getAttribute("data-hist-tab") === activeTab;
    btn.setAttribute("aria-selected", String(isSelected));
    btn.className = isSelected
      ? "px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border-0 cursor-pointer transition-colors bg-light-green text-dark-green"
      : "px-5 py-2.5 rounded-xl text-xs sm:text-sm font-medium border-0 cursor-pointer transition-colors bg-transparent text-sf-secondary hover:text-dark-green hover:bg-off-white";
  });
}

function renderPagination(totalItems, totalPages) {
  const bar = rootEl?.querySelector("#hist-pagination-bar");
  const summaryEl = rootEl?.querySelector("#hist-range-summary");
  const buttonsEl = rootEl?.querySelector("#hist-page-buttons");
  if (!bar || !summaryEl || !buttonsEl) return;

  if (activeTab === "nutrition") {
    bar.classList.add("hidden");
    return;
  }
  bar.classList.remove("hidden");

  if (totalItems === 0) {
    summaryEl.textContent = "Menampilkan 0 data";
    buttonsEl.innerHTML = "";
    return;
  }

  const startIdx = (currentPage - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(totalItems, currentPage * PAGE_SIZE);
  summaryEl.textContent = `Menampilkan ${startIdx}–${endIdx} dari ${totalItems.toLocaleString("id-ID")} catatan`;

  const pages = [];
  if (totalPages <= 5) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (currentPage > 3) pages.push("...");
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (currentPage < totalPages - 2) pages.push("...");
    pages.push(totalPages);
  }

  buttonsEl.innerHTML = `
    <button
      type="button"
      data-page="${currentPage - 1}"
      ${currentPage <= 1 ? "disabled" : ""}
      class="px-2.5 py-1.5 rounded-lg border border-sf-border bg-white text-dark-green disabled:opacity-40 cursor-pointer"
      aria-label="Halaman sebelumnya"
    >&lsaquo;</button>
    ${pages
      .map((p) =>
        p === "..."
          ? `<span class="px-1.5 text-sf-muted">&hellip;</span>`
          : `<button
              type="button"
              data-page="${p}"
              class="min-w-[32px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                p === currentPage
                  ? "bg-forest text-white border-forest"
                  : "bg-white text-dark-green border-sf-border hover:bg-off-white"
              }"
            >${p}</button>`
      )
      .join("")}
    <button
      type="button"
      data-page="${currentPage + 1}"
      ${currentPage >= totalPages ? "disabled" : ""}
      class="px-2.5 py-1.5 rounded-lg border border-sf-border bg-white text-dark-green disabled:opacity-40 cursor-pointer"
      aria-label="Halaman berikutnya"
    >&rsaquo;</button>
  `;

  buttonsEl.querySelectorAll("[data-page]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = Number(btn.getAttribute("data-page"));
      if (next >= 1 && next <= totalPages && next !== currentPage) {
        currentPage = next;
        renderTable(getState());
      }
    });
  });
}

function renderTable(state) {
  const wrap = rootEl?.querySelector("#hist-table-wrap");
  if (!wrap) return;

  updateTabStyles();

  // Tab 3: Nutrisi (Placeholder Fase 1)
  if (activeTab === "nutrition") {
    wrap.innerHTML = `
      <div class="p-10 text-center max-w-lg mx-auto">
        <div class="w-12 h-12 rounded-2xl bg-light-green text-forest flex items-center justify-center mx-auto mb-4">
          ${ICONS.flask}
        </div>
        <h3 class="text-base font-semibold text-dark-green m-0">
          Perangkat pemberian nutrisi belum terpasang
        </h3>
        <p class="text-sm text-sf-secondary mt-2 mb-0 leading-relaxed">
          Riwayat injeksi/dosis nutrisi akan muncul di sini setelah pompa/katup nutrisi terhubung.
          Sementara ini, riwayat kadar nutrisi air (<strong>TDS DFRobot SEN0244</strong>) tetap tercatat pada tab
          <strong>Pembacaan sensor</strong>.
        </p>
      </div>
    `;
    renderPagination(0, 1);
    return;
  }

  // Tab 1: Pembacaan Sensor
  if (activeTab === "sensors") {
    const filtered = getFilteredSensorRows();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    wrap.innerHTML = `
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-off-white border-b border-sf-border text-[11px] font-semibold text-sf-muted uppercase tracking-wider">
            <th class="px-6 py-3.5">Tanggal &amp; waktu</th>
            <th class="px-4 py-3.5">Suhu udara</th>
            <th class="px-4 py-3.5">Kelembapan udara</th>
            <th class="px-4 py-3.5">Kelembapan tanah</th>
            <th class="px-4 py-3.5">Nutrisi (TDS)</th>
            <th class="px-6 py-3.5">Status data</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-sf-border/60 text-sm">
          ${
            pageRows.length === 0
              ? `<tr><td colspan="6" class="px-6 py-10 text-center text-xs text-sf-muted">
                  Tidak ada catatan pembacaan sensor yang cocok dengan filter saat ini.
                </td></tr>`
              : pageRows
                  .map((row) => {
                    const isValid =
                      row.status_valid !== false && validateSensorPayload(row).valid;
                    const ecVal = tdsToEc(Number(row.tds));
                    return `
                      <tr class="hover:bg-off-white/60 transition-colors">
                        <td class="px-6 py-3.5 text-xs text-sf-secondary sf-tabular whitespace-nowrap">
                          ${escapeHtml(formatDateTimeWIB(row.timestamp))}
                        </td>
                        <td class="px-4 py-3.5 font-medium text-dark-green sf-tabular whitespace-nowrap">
                          ${escapeHtml(formatSensorValue("temperature", row.temperature))} &deg;C
                        </td>
                        <td class="px-4 py-3.5 font-medium text-dark-green sf-tabular whitespace-nowrap">
                          ${escapeHtml(formatSensorValue("humidity", row.humidity))} %
                        </td>
                        <td class="px-4 py-3.5 font-medium text-dark-green sf-tabular whitespace-nowrap">
                          ${escapeHtml(formatSensorValue("soil_moisture", row.soil_moisture))} %
                        </td>
                        <td class="px-4 py-3.5 font-medium text-dark-green sf-tabular whitespace-nowrap">
                          ${escapeHtml(formatSensorValue("tds", row.tds))} ppm
                          ${
                            ecVal !== null
                              ? `<span class="text-[11px] text-sf-muted ml-1">(${ecVal.toFixed(2)} mS/cm)</span>`
                              : ""
                          }
                        </td>
                        <td class="px-6 py-3.5 whitespace-nowrap">
                          <span class="sf-badge ${isValid ? "sf-badge-normal" : "sf-badge-critical"}">
                            ${isValid ? "Valid" : "Tidak valid"}
                          </span>
                        </td>
                      </tr>
                    `;
                  })
                  .join("")
          }
        </tbody>
      </table>
    `;
    renderPagination(filtered.length, totalPages);
    return;
  }

  // Tab 2: Penyiraman (`activity_logs`)
  const filteredLogs = getFilteredWateringRows(state);
  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;
  const pageLogs = filteredLogs.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  wrap.innerHTML = `
    <table class="w-full text-left border-collapse">
      <thead>
        <tr class="bg-off-white border-b border-sf-border text-[11px] font-semibold text-sf-muted uppercase tracking-wider">
          <th class="px-6 py-3.5">Tanggal &amp; waktu</th>
          <th class="px-4 py-3.5">Perintah</th>
          <th class="px-4 py-3.5">Durasi</th>
          <th class="px-4 py-3.5">Mode</th>
          <th class="px-4 py-3.5">Pelaku</th>
          <th class="px-6 py-3.5">Status</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-sf-border/60 text-sm">
        ${
          pageLogs.length === 0
            ? `<tr><td colspan="6" class="px-6 py-10 text-center text-xs text-sf-muted">
                Belum ada riwayat aktivitas penyiraman yang cocok dengan filter saat ini.
              </td></tr>`
            : pageLogs
                .map((log) => {
                  const cmdLabel = log.action === "ON" ? "Pompa ON (Penyiraman)" : "Pompa OFF";
                  const modeLabel =
                    log.trigger === "AUTO"
                      ? "Otomatis"
                      : log.trigger === "SAFETY_LOCK"
                        ? "Safety Lock"
                        : "Manual";
                  const badgeClass =
                    log.trigger === "SAFETY_LOCK"
                      ? "sf-badge-critical"
                      : log.confirmed !== false
                        ? "sf-badge-normal"
                        : "sf-badge-warning";
                  const badgeText =
                    log.trigger === "SAFETY_LOCK"
                      ? "Dihentikan Paksa"
                      : log.confirmed !== false
                        ? "Terkonfirmasi"
                        : "Pending";
                  return `
                    <tr class="hover:bg-off-white/60 transition-colors">
                      <td class="px-6 py-3.5 text-xs text-sf-secondary sf-tabular whitespace-nowrap">
                        ${escapeHtml(formatDateTimeWIB(log.timestamp))}
                      </td>
                      <td class="px-4 py-3.5 font-medium text-dark-green whitespace-nowrap">
                        ${escapeHtml(cmdLabel)}
                      </td>
                      <td class="px-4 py-3.5 text-xs text-sf-secondary sf-tabular whitespace-nowrap">
                        ${log.duration_seconds ? escapeHtml(formatDuration(log.duration_seconds)) : "—"}
                      </td>
                      <td class="px-4 py-3.5 text-xs text-sf-secondary whitespace-nowrap">
                        ${escapeHtml(modeLabel)}
                      </td>
                      <td class="px-4 py-3.5 text-xs text-sf-secondary whitespace-nowrap">
                        ${escapeHtml(log.actor || "system")}
                      </td>
                      <td class="px-6 py-3.5 whitespace-nowrap">
                        <span class="sf-badge ${badgeClass}">${badgeText}</span>
                      </td>
                    </tr>
                  `;
                })
                .join("")
        }
      </tbody>
    </table>
  `;
  renderPagination(filteredLogs.length, totalPages);
}

function handleExportCsv() {
  const state = getState();
  const dateSuffix = selectedDateIso || formatIsoDateWIB(getEstimatedServerNow()) || "data";

  if (activeTab === "nutrition") {
    showToast("Perangkat nutrisi belum terpasang; tidak ada data nutrisi untuk diekspor.", "warning");
    return;
  }

  if (activeTab === "sensors") {
    const rows = getFilteredSensorRows();
    if (rows.length === 0) {
      showToast("Tidak ada data pembacaan sensor untuk diekspor.", "warning");
      return;
    }
    const headers = [
      "Tanggal & Waktu (WIB)",
      "Suhu Udara (°C)",
      "Kelembapan Udara (%)",
      "Kelembapan Tanah (%)",
      "TDS (ppm)",
      "EC (mS/cm)",
      "Status Data",
    ];
    const data = rows.map((r) => [
      formatDateTimeWIB(r.timestamp),
      formatSensorValue("temperature", r.temperature),
      formatSensorValue("humidity", r.humidity),
      formatSensorValue("soil_moisture", r.soil_moisture),
      formatSensorValue("tds", r.tds),
      tdsToEc(Number(r.tds)) ?? "",
      r.status_valid !== false && validateSensorPayload(r).valid ? "Valid" : "Tidak valid",
    ]);
    exportToCsv(`riwayat-sensor-${dateSuffix}.csv`, headers, data);
    showToast(`Berhasil mengekspor ${rows.length} baris pembacaan sensor ke CSV.`, "success");
    return;
  }

  const logs = getFilteredWateringRows(state);
  if (logs.length === 0) {
    showToast("Tidak ada data aktivitas penyiraman untuk diekspor.", "warning");
    return;
  }
  const headers = [
    "Tanggal & Waktu (WIB)",
    "Aktuator",
    "Aksi",
    "Durasi (detik)",
    "Pemicu",
    "Pelaku",
    "Terkonfirmasi",
  ];
  const data = logs.map((l) => [
    formatDateTimeWIB(l.timestamp),
    l.actuator || "irrigation_pump",
    l.action || "",
    Number(l.duration_seconds) || 0,
    l.trigger || "MANUAL",
    l.actor || "",
    l.confirmed !== false ? "Ya" : "Tidak",
  ]);
  exportToCsv(`riwayat-penyiraman-${dateSuffix}.csv`, headers, data);
  showToast(`Berhasil mengekspor ${logs.length} baris log penyiraman ke CSV.`, "success");
}

function mergeHistoryRecords(records) {
  const map = new Map();
  for (const r of allHistoryDesc) {
    if (r?.id) map.set(r.id, r);
  }
  for (const r of records || []) {
    if (r?.id) map.set(r.id, r);
  }
  allHistoryDesc = [...map.values()].sort(
    (a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0)
  );
}

async function loadInitialHistory() {
  const seq = ++fetchSeq;
  const nowMs = getEstimatedServerNow();
  const thirtyDaysAgo = nowMs - 30 * 24 * 60 * 60 * 1000;
  try {
    const fetched = await fetchHistoryRange(thirtyDaysAgo, 500);
    if (seq !== fetchSeq || !rootEl) return;
    allHistoryDesc = [...fetched].sort(
      (a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0)
    );
  } catch (err) {
    if (seq !== fetchSeq || !rootEl) return;
    console.warn("[History] Gagal memuat rentang 30 hari; menggunakan cache store:", err);
    mergeHistoryRecords(getState().history);
  }
  const current = getState();
  updateKpiCards(current);
  renderTable(current);
}

/**
 * Mount Riwayat Data view ke App Shell.
 */
export function mount(container) {
  rootEl = container;
  activeTab = "sensors";
  searchQuery = "";
  selectedDateIso = "";
  currentPage = 1;
  allHistoryDesc = [...(getState().history || [])].sort(
    (a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0)
  );

  renderTemplate(container);

  // Bind Tab
  rootEl.querySelectorAll("[data-hist-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.getAttribute("data-hist-tab") || "sensors";
      currentPage = 1;
      renderTable(getState());
    });
  });

  // Bind Search
  const searchInput = rootEl.querySelector("#hist-search-input");
  searchInput?.addEventListener("input", () => {
    searchQuery = searchInput.value || "";
    currentPage = 1;
    renderTable(getState());
  });

  // Bind Date Filter
  const dateInput = rootEl.querySelector("#hist-date-input");
  const clearBtn = rootEl.querySelector("#hist-date-clear-btn");
  const syncDateUI = () => {
    if (dateInput) dateInput.value = selectedDateIso;
    clearBtn?.classList.toggle("hidden", !selectedDateIso);
  };

  dateInput?.addEventListener("change", () => {
    selectedDateIso = dateInput.value || "";
    currentPage = 1;
    syncDateUI();
    renderTable(getState());
  });

  rootEl.querySelector("#hist-date-today-btn")?.addEventListener("click", () => {
    selectedDateIso = formatIsoDateWIB(getEstimatedServerNow());
    currentPage = 1;
    syncDateUI();
    renderTable(getState());
  });

  clearBtn?.addEventListener("click", () => {
    selectedDateIso = "";
    currentPage = 1;
    syncDateUI();
    renderTable(getState());
  });

  // Bind Ekspor CSV
  rootEl.querySelector("#hist-export-btn")?.addEventListener("click", handleExportCsv);

  // Render awal & muat 30 hari dari RTDB
  const state = getState();
  updateKpiCards(state);
  renderTable(state);
  loadInitialHistory();

  unsubscribeStore = subscribe((nextState, slice) => {
    if (slice === "history") {
      mergeHistoryRecords(nextState.history);
    }
    if (slice === "history" || slice === "activityLogs") {
      updateKpiCards(nextState);
      renderTable(nextState);
    }
  });

  return { unmount };
}

/**
 * Unmount Riwayat Data view.
 */
export function unmount() {
  fetchSeq += 1;
  if (typeof unsubscribeStore === "function") {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  rootEl = null;
}
