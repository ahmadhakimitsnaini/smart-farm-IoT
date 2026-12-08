/**
 * Komponen UI Reusable, Formatter Waktu WIB, Export CSV, Modal Konfirmasi & Aset SVG
 * Mengikuti Design System UiUx/00.png ("Botanical Calm")
 */

const WIB_TIMEZONE = "Asia/Jakarta";

const DAYS_ID = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];
const MONTHS_SHORT_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

/**
 * Mencegah XSS saat merender string dinamis ke innerHTML.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Mengambil bagian tanggal/waktu dalam zona waktu WIB (UTC+7) secara konsisten lintas perangkat.
 * @param {number|Date} input
 */
function getWibParts(input) {
  const date = input instanceof Date ? input : new Date(Number(input));
  if (Number.isNaN(date.getTime())) return null;

  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: WIB_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hour12: false,
  });

  const map = {};
  for (const part of formatter.formatToParts(date)) {
    map[part.type] = part.value;
  }

  const weekdayIndexMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const hour = map.hour === "24" ? "00" : map.hour;

  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    dayPad: map.day,
    hour,
    minute: map.minute,
    second: map.second,
    weekdayIndex: weekdayIndexMap[map.weekday] ?? 0,
  };
}

/**
 * Contoh: "10.30.05 WIB"
 */
export function formatTimeWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "—";
  return `${p.hour}.${p.minute}.${p.second} WIB`;
}

/**
 * Contoh: "10.30.05"
 */
export function formatShortTimeWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "—";
  return `${p.hour}.${p.minute}.${p.second}`;
}

/**
 * Contoh: "10.30"
 */
export function formatHourMinuteWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "—";
  return `${p.hour}.${p.minute}`;
}

/**
 * Contoh: "Selasa, 1 Desember 2026"
 */
export function formatDateLongWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "—";
  return `${DAYS_ID[p.weekdayIndex]}, ${p.day} ${MONTHS_ID[p.month - 1]} ${p.year}`;
}

/**
 * Contoh: "01 Des 2026 · 10.30.05"
 */
export function formatDateTimeWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "—";
  return `${p.dayPad} ${MONTHS_SHORT_ID[p.month - 1]} ${p.year} · ${p.hour}.${p.minute}.${p.second}`;
}

/**
 * Contoh: "01 Des 2026 · 08.00" (format tabel Riwayat Penyiraman sesuai Figma)
 */
export function formatDateHourMinuteWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "—";
  return `${p.dayPad} ${MONTHS_SHORT_ID[p.month - 1]} ${p.year} · ${p.hour}.${p.minute}`;
}

/**
 * Contoh: "01 Des 2026, 08.00" (format tabel Aktivitas Terakhir di Kontrol sesuai Figma)
 */
export function formatActivityTimeWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "—";
  return `${p.dayPad} ${MONTHS_SHORT_ID[p.month - 1]} ${p.year}, ${p.hour}.${p.minute}`;
}

/**
 * Contoh: "Hari ini · 09.15" atau "30 Nov · 14.15" (format kartu Notifikasi sesuai Figma)
 */
export function formatNotifTimeWIB(ts, nowMs = Date.now()) {
  const p = getWibParts(ts);
  const nowP = getWibParts(nowMs);
  if (!p) return "—";
  if (nowP && p.year === nowP.year && p.month === nowP.month && p.day === nowP.day) {
    return `Hari ini · ${p.hour}.${p.minute}`;
  }
  return `${p.day} ${MONTHS_SHORT_ID[p.month - 1]} · ${p.hour}.${p.minute}`;
}

/**
 * Contoh: "25 Nov" atau "1 Des" (label sumbu X grafik 7 Hari / 30 Hari sesuai Figma)
 */
export function formatShortDayMonthWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "";
  return `${p.day} ${MONTHS_SHORT_ID[p.month - 1]}`;
}

/**
 * Contoh: "25 Nov–1 Des 2026" atau "2 Nov–1 Des 2026" (subjudul grafik Monitoring 7/30 Hari)
 */
export function formatDateRangeWIB(startMs, endMs) {
  const s = getWibParts(startMs);
  const e = getWibParts(endMs);
  if (!s || !e) return "—";
  if (s.year === e.year && s.month === e.month && s.day === e.day) {
    return `${e.day} ${MONTHS_SHORT_ID[e.month - 1]} ${e.year}`;
  }
  if (s.year === e.year) {
    return `${s.day} ${MONTHS_SHORT_ID[s.month - 1]}–${e.day} ${MONTHS_SHORT_ID[e.month - 1]} ${e.year}`;
  }
  return `${s.day} ${MONTHS_SHORT_ID[s.month - 1]} ${s.year}–${e.day} ${MONTHS_SHORT_ID[e.month - 1]} ${e.year}`;
}

/**
 * Contoh: "1 Des 2026" (label filter tanggal Riwayat Data)
 */
export function formatShortDateWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "Semua tanggal";
  return `${p.day} ${MONTHS_SHORT_ID[p.month - 1]} ${p.year}`;
}

/**
 * Contoh: "2026-12-01" (untuk kecocokan <input type="date"> di zona WIB)
 */
export function formatIsoDateWIB(ts) {
  const p = getWibParts(ts);
  if (!p) return "";
  const mm = String(p.month).padStart(2, "0");
  return `${p.year}-${mm}-${p.dayPad}`;
}

/**
 * Contoh: "Hari ini, 08.00 WIB" atau "01 Des 2026, 08.00 WIB"
 */
export function formatSmartDateTimeWIB(ts, nowMs = Date.now()) {
  const p = getWibParts(ts);
  const nowP = getWibParts(nowMs);
  if (!p) return "Belum ada data";
  if (nowP && p.year === nowP.year && p.month === nowP.month && p.day === nowP.day) {
    return `Hari ini, ${p.hour}.${p.minute} WIB`;
  }
  return `${p.dayPad} ${MONTHS_SHORT_ID[p.month - 1]} ${p.year}, ${p.hour}.${p.minute} WIB`;
}

/**
 * Contoh: "5 detik lalu", "2 menit lalu", "1 jam lalu"
 */
export function formatRelativeTime(ts, nowMs = Date.now()) {
  if (!ts || !Number.isFinite(Number(ts))) return "belum tersinkron";
  const diffSec = Math.max(0, Math.floor((nowMs - Number(ts)) / 1000));
  if (diffSec < 5) return "baru saja";
  if (diffSec < 60) return `${diffSec} detik lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} hari lalu`;
}

/**
 * Sapaan sesuai jam WIB.
 */
export function getGreetingWIB(nowMs = Date.now()) {
  const p = getWibParts(nowMs);
  const hour = p ? Number(p.hour) : 9;
  if (hour >= 4 && hour < 11) return "Selamat pagi";
  if (hour >= 11 && hour < 15) return "Selamat siang";
  if (hour >= 15 && hour < 18) return "Selamat sore";
  return "Selamat malam";
}

/**
 * Contoh: 120 -> "2 menit", 90 -> "1 menit 30 detik", 45 -> "45 detik"
 */
export function formatDuration(seconds) {
  const sec = Math.max(0, Math.round(Number(seconds) || 0));
  if (sec < 60) return `${sec} detik`;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem === 0 ? `${mins} menit` : `${mins} menit ${rem} detik`;
}

/**
 * Menghasilkan konten CSV aman (dengan UTF-8 BOM untuk Excel) dan memicu unduhan di browser.
 * @param {string} filename
 * @param {string[]} headers
 * @param {Array<Array<unknown>>} rows
 */
export function buildCsvString(headers, rows) {
  const escapeCell = (cell) => {
    const str = cell === null || cell === undefined ? "" : String(cell);
    // Lindungi terhadap CSV formula injection & koma/kutip/newline
    const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
    if (/[",\n\r]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  };

  const lines = [headers.map(escapeCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

export function exportToCsv(filename, headers, rows) {
  const csvContent = buildCsvString(headers, rows);
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Menampilkan notifikasi toast non-blocking.
 * @param {string} message
 * @param {'info'|'success'|'warning'|'error'} [type='info']
 * @param {number} [durationMs=4000]
 */
export function showToast(message, type = "info", durationMs = 4000) {
  if (typeof document === "undefined") return;
  let container = document.getElementById("sf-toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "sf-toast-container";
    container.className = "sf-toast-container";
    container.setAttribute("aria-live", "polite");
    document.body.appendChild(container);
  }

  const toast = document.createElement("div");
  const variantClass = type !== "info" ? `sf-toast-${type}` : "";
  toast.className = `sf-toast ${variantClass}`.trim();
  toast.setAttribute("role", "status");
  toast.innerHTML = `<span class="leading-snug">${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 180ms ease";
    setTimeout(() => toast.remove(), 200);
  }, durationMs);
}

/**
 * Helper untuk merender baris teks aman (mendukung string atau array baris).
 */
function renderParagraphLines(linesOrText) {
  const lines = Array.isArray(linesOrText) ? linesOrText : [String(linesOrText || "")];
  return lines
    .filter((line) => line !== null && line !== undefined && String(line).length > 0)
    .map((line) => `<p class="m-0 leading-[1.5]">${escapeHtml(line)}</p>`)
    .join("");
}

/**
 * Menampilkan modal konfirmasi sesuai desain Figma:
 * - State · Konfirmasi penyiraman (2:17465)
 * - State · Konfirmasi hentikan pompa (2:17485)
 * Mengembalikan Promise<boolean>.
 */
export function showConfirmModal({
  eyebrow = "SIRAM KEBUN",
  title = "Jalankan pompa air?",
  description = "",
  safetyNote = "",
  targetMeta = "",
  confirmLabel = "Ya, kirim perintah",
  cancelLabel = "Batal",
} = {}) {
  return new Promise((resolve) => {
    if (typeof document === "undefined") {
      resolve(false);
      return;
    }

    const titleId = `sf-confirm-title-${Date.now()}`;
    const backdrop = document.createElement("div");
    backdrop.className = "sf-modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-labelledby", titleId);

    const noteContent = safetyNote || targetMeta;

    backdrop.innerHTML = `
      <div class="sf-modal-card-figma">
        ${
          eyebrow
            ? `<p class="m-0 text-[10px] font-semibold leading-[1.5] tracking-[0.04em] uppercase text-[#246B45]">${escapeHtml(eyebrow)}</p>`
            : ""
        }
        <h3 id="${titleId}" class="m-0 mt-[19px] text-[25px] font-semibold leading-[1.5] text-[#18392B]">${escapeHtml(title)}</h3>
        ${
          description
            ? `<div class="mt-[16px] text-[13px] font-normal text-[#5E7064]">${renderParagraphLines(description)}</div>`
            : ""
        }
        ${
          noteContent
            ? `<div class="mt-[28px] rounded-[10px] bg-[#E8F3E9] px-[14px] py-[13px] text-[11px] font-normal text-[#246B45]">${renderParagraphLines(noteContent)}</div>`
            : ""
        }
        <div class="mt-[37px] flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-[16px]">
          <button type="button" data-modal-cancel class="sf-btn-figma-secondary w-full sm:w-[130px] shrink-0">${escapeHtml(cancelLabel)}</button>
          <button type="button" data-modal-confirm class="sf-btn-figma-primary w-full sm:flex-1">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;

    const cleanup = (result) => {
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") cleanup(false);
    };

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cleanup(false);
    });
    backdrop.querySelector("[data-modal-cancel]")?.addEventListener("click", () => cleanup(false));
    backdrop.querySelector("[data-modal-confirm]")?.addEventListener("click", () => cleanup(true));
    document.addEventListener("keydown", onKeyDown);

    document.body.appendChild(backdrop);
    backdrop.querySelector("[data-modal-confirm]")?.focus();
  });
}

/**
 * Menampilkan modal menunggu balasan ESP32 sesuai desain Figma:
 * - State · Menunggu ESP32 ON (2:17475, currentStatus = "OFF")
 * - State · Menunggu ESP32 OFF (2:17495, currentStatus = "ON")
 * Mengembalikan controller `{ close() }` agar caller dapat menutup modal saat balasan diterima.
 */
export function showPendingCommandModal({
  currentStatus = "OFF",
  isDemo = false,
  onSimulateReply = null,
  onSimulateTimeout = null,
} = {}) {
  if (typeof document === "undefined") {
    return { close: () => {} };
  }

  const titleId = `sf-pending-title-${Date.now()}`;
  const backdrop = document.createElement("div");
  backdrop.className = "sf-modal-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-labelledby", titleId);

  const safeStatus = currentStatus === "ON" ? "ON" : "OFF";

  backdrop.innerHTML = `
    <div class="sf-modal-card-figma">
      <p class="m-0 text-[11px] font-semibold leading-[1.5] text-[#9A640C] whitespace-pre">\u25CC  MENUNGGU BALASAN ESP32</p>
      <h3 id="${titleId}" class="m-0 mt-[24px] text-[25px] font-semibold leading-[1.5] text-[#18392B]">Perintah telah dikirim</h3>
      <div class="mt-[14px] text-[14px] font-normal text-[#5E7064]">
        <p class="m-0 leading-[1.5]">Status aktual tetap ${safeStatus}. Jangan kirim ulang.</p>
        <p class="m-0 leading-[1.5]">Perintah belum boleh dianggap berhasil.</p>
      </div>
      ${
        isDemo
          ? `
            <p class="m-0 mt-[39px] text-[10px] font-semibold leading-[1.5] tracking-[0.04em] uppercase text-[#5E7064]">
              ALUR DEMO \u00B7 PILIH SIMULASI BALASAN
            </p>
            <div class="mt-[20px] flex flex-col gap-[14px]">
              <button type="button" data-sim-reply class="sf-btn-figma-primary w-full">Simulasikan balasan ESP32</button>
              <button type="button" data-sim-timeout class="sf-btn-figma-secondary w-full">Simulasikan timeout</button>
            </div>
            <p class="m-0 mt-[26px] text-[11px] font-normal leading-[1.5] text-[#5E7064]">
              Tidak terhubung ke perangkat nyata.
            </p>
          `
          : `
            <div class="mt-[32px] rounded-[10px] bg-[#FFF8EA] border border-[#F5DFB0] px-[14px] py-[13px] flex items-center gap-3 text-[12px] text-[#9A640C]">
              <span class="sf-spinner shrink-0" aria-hidden="true"></span>
              <span class="leading-[1.5]">Menunggu konfirmasi ESP32-01 melalui Firebase RTDB (batas waktu 15 detik)...</span>
            </div>
          `
      }
    </div>
  `;

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.remove();
  };

  if (isDemo) {
    backdrop.querySelector("[data-sim-reply]")?.addEventListener("click", () => {
      if (typeof onSimulateReply === "function") onSimulateReply();
    });
    backdrop.querySelector("[data-sim-timeout]")?.addEventListener("click", () => {
      if (typeof onSimulateTimeout === "function") onSimulateTimeout();
    });
  }

  document.body.appendChild(backdrop);
  (backdrop.querySelector("[data-sim-reply]") || backdrop.querySelector(".sf-modal-card-figma"))?.focus?.();

  return { close };
}

/**
 * Menampilkan modal timeout perintah sesuai desain Figma:
 * - State · Timeout perintah (2:17505)
 * Mengembalikan Promise<void>.
 */
export function showTimeoutModal() {
  return new Promise((resolve) => {
    if (typeof document === "undefined") {
      resolve();
      return;
    }

    const titleId = `sf-timeout-title-${Date.now()}`;
    const backdrop = document.createElement("div");
    backdrop.className = "sf-modal-backdrop";
    backdrop.setAttribute("role", "alertdialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-labelledby", titleId);

    backdrop.innerHTML = `
      <div class="sf-modal-card-figma">
        <p class="m-0 text-[11px] font-semibold leading-[1.5] text-[#9A640C] whitespace-pre">!  BALASAN TIDAK DITERIMA</p>
        <h3 id="${titleId}" class="m-0 mt-[24px] text-[23px] font-semibold leading-[1.5] text-[#18392B]">Status perangkat belum pasti</h3>
        <div class="mt-[14px] text-[13px] font-normal text-[#5E7064]">
          <p class="m-0 leading-[1.5]">Periksa koneksi dan kondisi pompa di lapangan.</p>
          <p class="m-0 leading-[1.5]">Jangan menyimpulkan perintah berhasil atau gagal.</p>
        </div>
        <div class="mt-[64px]">
          <button type="button" data-timeout-close class="sf-btn-figma-secondary w-full">Kembali ke kontrol</button>
        </div>
      </div>
    `;

    const cleanup = () => {
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
      resolve();
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") cleanup();
    };

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cleanup();
    });
    backdrop.querySelector("[data-timeout-close]")?.addEventListener("click", cleanup);
    document.addEventListener("keydown", onKeyDown);

    document.body.appendChild(backdrop);
    backdrop.querySelector("[data-timeout-close]")?.focus();
  });
}

/**
 * Menampilkan modal konfirmasi pengaturan tersimpan sesuai desain Figma:
 * - Overlay · Pengaturan tersimpan (2:17526)
 * Mengembalikan Promise<void>.
 */
export function showSettingsSavedModal({ isDemo = false } = {}) {
  return new Promise((resolve) => {
    if (typeof document === "undefined") {
      resolve();
      return;
    }

    const titleId = `sf-saved-title-${Date.now()}`;
    const backdrop = document.createElement("div");
    backdrop.className = "sf-modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-labelledby", titleId);

    const firstLine = isDemo
      ? "Konfigurasi demo telah diperbarui."
      : "Pengaturan dan ambang batas telah diperbarui.";

    backdrop.innerHTML = `
      <div class="sf-modal-card-figma">
        <h3 id="${titleId}" class="m-0 text-[23px] font-semibold leading-[1.5] text-[#246B45] whitespace-pre">\u2713  Perubahan tersimpan</h3>
        <div class="mt-[21px] text-[13px] font-normal text-[#5E7064]">
          <p class="m-0 leading-[1.5]">${escapeHtml(firstLine)}</p>
          <p class="m-0 leading-[1.5]">Tidak mengaktifkan pompa secara langsung.</p>
        </div>
        <div class="mt-[39px]">
          <button type="button" data-saved-close class="sf-btn-figma-primary w-full">Tutup</button>
        </div>
      </div>
    `;

    const cleanup = () => {
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
      resolve();
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") cleanup();
    };

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cleanup();
    });
    backdrop.querySelector("[data-saved-close]")?.addEventListener("click", cleanup);
    document.addEventListener("keydown", onKeyDown);

    document.body.appendChild(backdrop);
    backdrop.querySelector("[data-saved-close]")?.focus();
  });
}

/**
 * Koleksi ikon monoline (07 · Iconography pada UiUx/00.png + ikon sensor & aksi)
 */
export const ICONS = {
  leaf: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>`,
  grid: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
  pulse: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>`,
  water: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>`,
  history: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>`,
  ai: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/></svg>`,
  bell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  thermo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5"><path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/></svg>`,
  droplet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>`,
  sprout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5"><path d="M7 20h10"/><path d="M10 20c5.5-2.5.8-6.4 3-10"/><path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"/><path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"/></svg>`,
  flask: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5"><path d="M9 3h6"/><path d="M10 3v6.2L4.7 18.4A2 2 0 0 0 6.4 21h11.2a2 2 0 0 0 1.7-2.6L14 9.2V3"/><path d="M7.5 15h9"/></svg>`,
  wifi: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="20" r="1" fill="currentColor"/></svg>`,
  logout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`,
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><polyline points="20 6 9 17 4 12"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`,
  close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="w-5 h-5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  send: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>`,
  user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="w-4 h-4"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
};

/**
 * Aset SVG statis yang diunduh langsung dari Figma (public/assets/icons/*.svg)
 * Mempertahankan dimensi & rasio asli setiap aset tanpa mengubah struktur SVG.
 */
export const FIGMA_ICONS = {
  leaf: `<img src="./assets/icons/icon-leaf.svg" alt="" width="22" height="22" class="block shrink-0" aria-hidden="true" />`,
  grid: `<img src="./assets/icons/icon-grid.svg" alt="" width="20" height="20" class="block shrink-0" aria-hidden="true" />`,
  pulse: `<img src="./assets/icons/icon-pulse.svg" alt="" width="20" height="20" class="nav-icon-default shrink-0" aria-hidden="true" /><img src="./assets/icons/icon-pulse-active.svg" alt="" width="20" height="20" class="nav-icon-active shrink-0" aria-hidden="true" />`,
  water: `<img src="./assets/icons/icon-water.svg" alt="" width="20" height="20" class="nav-icon-default shrink-0" aria-hidden="true" /><img src="./assets/icons/icon-water-active.svg" alt="" width="20" height="20" class="nav-icon-active shrink-0" aria-hidden="true" />`,
  history: `<img src="./assets/icons/icon-history.svg" alt="" width="20" height="20" class="nav-icon-default shrink-0" aria-hidden="true" /><img src="./assets/icons/icon-history-active.svg" alt="" width="20" height="20" class="nav-icon-active shrink-0" aria-hidden="true" />`,
  ai: `<img src="./assets/icons/icon-ai.svg" alt="" width="20" height="20" class="nav-icon-default shrink-0" aria-hidden="true" /><img src="./assets/icons/icon-ai-active.svg" alt="" width="20" height="20" class="nav-icon-active shrink-0" aria-hidden="true" />`,
  bellNav: `<img src="./assets/icons/icon-bell.svg" alt="" width="20" height="20" class="nav-icon-default shrink-0" aria-hidden="true" /><img src="./assets/icons/icon-bell-active.svg" alt="" width="20" height="20" class="nav-icon-active shrink-0" aria-hidden="true" />`,
  bell: `<img src="./assets/icons/icon-bell.svg" alt="" width="20" height="20" class="block shrink-0" aria-hidden="true" />`,
  settings: `<img src="./assets/icons/icon-settings.svg" alt="" width="20" height="20" class="block shrink-0" aria-hidden="true" />`,
  wifi: `<img src="./assets/icons/icon-wifi.svg" alt="" width="20" height="20" class="block shrink-0" aria-hidden="true" />`,
  logout: `<img src="./assets/icons/icon-logout.svg" alt="" width="20" height="20" class="block shrink-0" aria-hidden="true" />`,
  user: `<img src="./assets/icons/icon-user.svg" alt="" width="20" height="20" class="block shrink-0" aria-hidden="true" />`,
  chevron: `<img src="./assets/icons/icon-chevron.svg" alt="" width="18" height="18" class="block shrink-0" aria-hidden="true" />`,
  pumpDrop: `<img src="./assets/icons/icon-pump-drop.svg" alt="" width="64" height="64" class="block shrink-0" aria-hidden="true" />`,
  calendar: `<img src="./assets/icons/icon-calendar.svg" alt="" width="20" height="20" class="block shrink-0" aria-hidden="true" />`,
  search: `<img src="./assets/icons/icon-search.svg" alt="" width="20" height="20" class="block shrink-0" aria-hidden="true" />`,
  sensorThermo: `<span class="relative block w-5 h-5" aria-hidden="true"><img src="./assets/icons/icon-thermo.svg" alt="" width="20" height="20" class="block max-w-none w-5 h-5" /></span>`,
  sensorHumidity: `<span class="relative block w-5 h-5" aria-hidden="true"><span class="absolute inset-[-31.04%_-32.71%_-55.21%_-32.71%]"><img src="./assets/icons/icon-humidity.svg" alt="" class="block max-w-none w-full h-full" /></span></span>`,
  sensorSoil: `<span class="relative block w-5 h-5" aria-hidden="true"><span class="absolute inset-[-31.04%_-41.04%_-42.71%_-41.04%]"><img src="./assets/icons/icon-soil.svg" alt="" class="block max-w-none w-full h-full" /></span></span>`,
  sensorFlask: `<span class="relative block w-5 h-5" aria-hidden="true"><span class="absolute inset-[-31.04%_-37.92%_-51.04%_-37.92%]"><img src="./assets/icons/icon-flask.svg" alt="" class="block max-w-none w-full h-full" /></span></span>`,
};

/**
 * Ilustrasi vektor "Kebun cabai terhubung" (04 · Botanical asset pada UiUx/00.png, 01.png, 02.png)
 */
export const BOTANICAL_ILLUSTRATION_SVG = `
<svg viewBox="0 0 560 420" fill="none" xmlns="http://www.w3.org/2000/svg" class="w-full h-auto max-w-[440px] mx-auto" role="img" aria-label="Ilustrasi kebun cabai terhubung sensor IoT">
  <!-- Matahari -->
  <circle cx="430" cy="76" r="28" fill="#E6C77D"/>
  <!-- Lahan cabai belakang -->
  <ellipse cx="385" cy="316" rx="135" ry="52" fill="#DCECE0"/>
  <path d="M295 352 L345 256 M365 358 L385 256 M425 356 L422 258 M482 344 L455 262" stroke="#ABC7A5" stroke-width="7" stroke-linecap="round"/>

  <!-- Tanaman cabai kecil di lahan -->
  <g stroke="#143D2A" stroke-width="2.5" stroke-linecap="round">
    <path d="M324 282 L324 328"/>
    <path d="M385 280 L385 330"/>
    <path d="M446 286 L446 332"/>
    <path d="M482 308 L482 344"/>
  </g>
  <g fill="#246B45">
    <ellipse cx="312" cy="288" rx="14" ry="7" transform="rotate(-24 312 288)"/>
    <ellipse cx="336" cy="292" rx="14" ry="7" transform="rotate(24 336 292)"/>
    <ellipse cx="373" cy="288" rx="14" ry="7" transform="rotate(-24 373 288)"/>
    <ellipse cx="397" cy="292" rx="14" ry="7" transform="rotate(24 397 292)"/>
    <ellipse cx="434" cy="294" rx="14" ry="7" transform="rotate(-24 434 294)"/>
    <ellipse cx="458" cy="298" rx="14" ry="7" transform="rotate(24 458 298)"/>
    <ellipse cx="472" cy="316" rx="12" ry="6" transform="rotate(-20 472 316)"/>
    <ellipse cx="494" cy="320" rx="12" ry="6" transform="rotate(22 494 320)"/>
  </g>
  <g fill="#B74736">
    <path d="M332 302 C336 312 334 322 328 326 C324 318 326 308 332 302 Z"/>
    <path d="M393 302 C397 312 395 322 389 326 C385 318 387 308 393 302 Z"/>
    <path d="M454 308 C458 318 456 328 450 332 C446 324 448 314 454 308 Z"/>
  </g>

  <!-- Node Sensor IoT di tengah lahan -->
  <g>
    <line x1="385" y1="242" x2="385" y2="292" stroke="#143D2A" stroke-width="4" stroke-linecap="round"/>
    <rect x="371" y="216" width="28" height="30" rx="6" fill="#F8FAF8" stroke="#246B45" stroke-width="2.5"/>
    <circle cx="385" cy="227" r="3.5" fill="#246B45"/>
    <line x1="378" y1="237" x2="392" y2="237" stroke="#ABC7A5" stroke-width="2.5" stroke-linecap="round"/>
    <!-- Sinyal WiFi -->
    <path d="M373 206 C380 200 390 200 397 206" stroke="#246B45" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M366 196 C377 187 393 187 404 196" stroke="#ABC7A5" stroke-width="2.5" stroke-linecap="round"/>
  </g>

  <!-- Tanaman Cabai Utama (Hero Plant di Pot) -->
  <!-- Bayangan pot -->
  <ellipse cx="182" cy="368" rx="68" ry="12" fill="#DCECE0"/>
  <!-- Batang utama -->
  <path d="M182 284 C180 232 182 174 186 112" stroke="#143D2A" stroke-width="6" stroke-linecap="round"/>
  <path d="M182 224 C154 206 132 192 114 176" stroke="#246B45" stroke-width="4" stroke-linecap="round"/>
  <path d="M182 204 C210 186 232 170 248 148" stroke="#246B45" stroke-width="4" stroke-linecap="round"/>
  <path d="M182 158 C162 142 146 128 134 114" stroke="#246B45" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M184 146 C206 132 224 120 236 106" stroke="#246B45" stroke-width="3.5" stroke-linecap="round"/>

  <!-- Daun Hero -->
  <ellipse cx="186" cy="96" rx="14" ry="28" fill="#246B45"/>
  <ellipse cx="144" cy="126" rx="28" ry="13" transform="rotate(24 144 126)" fill="#143D2A"/>
  <ellipse cx="228" cy="120" rx="28" ry="13" transform="rotate(-28 228 120)" fill="#246B45"/>
  <ellipse cx="112" cy="166" rx="30" ry="14" transform="rotate(14 112 166)" fill="#246B45"/>
  <ellipse cx="250" cy="162" rx="30" ry="14" transform="rotate(-22 250 162)" fill="#143D2A"/>
  <ellipse cx="148" cy="212" rx="28" ry="13" transform="rotate(-18 148 212)" fill="#143D2A"/>
  <ellipse cx="226" cy="222" rx="28" ry="13" transform="rotate(22 226 222)" fill="#246B45"/>
  <ellipse cx="106" cy="238" rx="26" ry="12" transform="rotate(-12 106 238)" fill="#246B45"/>
  <ellipse cx="198" cy="166" rx="18" ry="10" transform="rotate(-35 198 166)" fill="#ABC7A5"/>

  <!-- Buah Cabai Merah -->
  <g>
    <!-- Cabai kiri atas -->
    <path d="M148 162 C158 176 156 202 144 218 C134 202 134 176 148 162 Z" fill="#B74736"/>
    <path d="M147 176 C149 186 148 198 144 206" stroke="#D77A5A" stroke-width="2.5" stroke-linecap="round"/>
    <!-- Cabai kanan atas -->
    <path d="M236 164 C248 178 244 206 230 220 C222 204 224 178 236 164 Z" fill="#B74736"/>
    <path d="M235 178 C236 188 235 200 231 208" stroke="#D77A5A" stroke-width="2.5" stroke-linecap="round"/>
    <!-- Cabai tengah bawah -->
    <path d="M204 216 C216 232 212 260 198 274 C190 256 192 230 204 216 Z" fill="#B74736"/>
    <path d="M203 230 C205 242 203 254 199 262" stroke="#D77A5A" stroke-width="2.5" stroke-linecap="round"/>
    <!-- Cabai kanan luar -->
    <path d="M254 238 C264 252 260 278 248 292 C240 276 242 252 254 238 Z" fill="#B74736"/>
  </g>

  <!-- Pot Tanaman -->
  <ellipse cx="182" cy="288" rx="56" ry="11" fill="#18392B"/>
  <path d="M126 288 L140 364 C142 372 222 372 224 364 L238 288 Z" fill="#F0E8D9" stroke="#D3E0D7" stroke-width="2"/>
  <rect x="120" y="282" width="124" height="16" rx="8" fill="#F8FAF8" stroke="#D3E0D7" stroke-width="2"/>
</svg>
`;
