/**
 * View 08: Notifikasi (`#notifications`)
 * Referensi: UiUx/08 - Notifikasi.png & PRD v3.0 (S8, 4.2)
 *
 * Menampilkan ringkasan notifikasi belum dibaca, tombol "Tandai semua dibaca",
 * filter kategori (Semua / Informasi / Peringatan / Error), dan daftar notifikasi
 * real-time dari RTDB (`limitToLast(50)`). Frontend tidak membuat entri notifikasi baru.
 */

import { db, ref, update } from "../firebase-config.js";
import {
  demoMarkAllNotificationsRead,
  demoMarkNotificationRead,
  getEstimatedServerNow,
  getState,
  isDemoMode,
  subscribe,
} from "../store.js";
import {
  ICONS,
  escapeHtml,
  formatIsoDateWIB,
  formatNotifTimeWIB,
  showToast,
} from "../ui-components.js";

let rootEl = null;
let unsubscribeStore = null;
let activeFilter = "ALL"; // 'ALL' | 'INFO' | 'WARNING' | 'ERROR'
let isMarkingAll = false;

function normalizeNotifType(rawType) {
  const upper = String(rawType || "INFO").toUpperCase();
  if (upper === "CRITICAL" || upper === "ERROR") return "ERROR";
  if (upper === "WARNING") return "WARNING";
  return "INFO";
}

function getNotifVisual(type) {
  switch (type) {
    case "ERROR":
      return {
        iconBg: "bg-sf-error text-sf-error-text",
        iconSvg: `<span class="text-sm font-bold leading-none">!</span>`,
        label: "Error",
      };
    case "WARNING":
      return {
        iconBg: "bg-sf-warning text-sf-warning-text",
        iconSvg: `<span class="text-sm font-bold leading-none">!</span>`,
        label: "Peringatan",
      };
    default:
      return {
        iconBg: "bg-light-green text-forest",
        iconSvg: ICONS.check,
        label: "Informasi",
      };
  }
}

function renderTemplate(container) {
  container.innerHTML = `
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p class="sf-eyebrow m-0">TETAP TERINFORMASI</p>
          <h1 class="text-2xl sm:text-[28px] font-bold text-dark-green tracking-tight mt-1.5 mb-1">
            Notifikasi
          </h1>
          <p class="text-sm text-sf-secondary m-0">
            Yang penting dari kebun Anda, tanpa kehilangan konteks.
          </p>
        </div>
        <button
          type="button"
          id="notif-mark-all-btn"
          class="sf-btn bg-white border border-sf-border text-forest hover:bg-off-white rounded-[12px] px-4 py-2.5 text-xs font-semibold self-start sm:self-auto"
          disabled
        >
          <span class="inline-flex text-forest">${ICONS.check}</span>
          <span>Tandai semua dibaca</span>
        </button>
      </div>

      <!-- Banner Ringkasan Unread -->
      <section class="sf-card-soft px-6 py-5">
        <h2 id="notif-unread-title" class="text-xl font-semibold text-dark-green m-0 tracking-tight">
          Semua notifikasi sudah dibaca
        </h2>
        <p class="text-xs text-forest mt-1.5 mb-0">
          Peringatan membantu Anda memeriksa kondisi, bukan menjalankan tindakan otomatis.
        </p>
      </section>

      <!-- Tab Filter Kategori -->
      <div
        class="sf-card p-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5"
        role="tablist"
        aria-label="Filter kategori notifikasi"
      >
        <button
          type="button"
          role="tab"
          data-notif-filter="ALL"
          aria-selected="true"
          class="px-4 py-2.5 rounded-[10px] text-xs font-semibold border-0 cursor-pointer transition-colors text-left sm:text-center"
        >
          Semua <span id="notif-count-all" class="ml-1.5 sf-tabular">0</span>
        </button>
        <button
          type="button"
          role="tab"
          data-notif-filter="INFO"
          aria-selected="false"
          class="px-4 py-2.5 rounded-[10px] text-xs font-medium border-0 cursor-pointer transition-colors text-left sm:text-center"
        >
          Informasi <span id="notif-count-info" class="ml-1.5 sf-tabular">0</span>
        </button>
        <button
          type="button"
          role="tab"
          data-notif-filter="WARNING"
          aria-selected="false"
          class="px-4 py-2.5 rounded-[10px] text-xs font-medium border-0 cursor-pointer transition-colors text-left sm:text-center"
        >
          Peringatan <span id="notif-count-warning" class="ml-1.5 sf-tabular">0</span>
        </button>
        <button
          type="button"
          role="tab"
          data-notif-filter="ERROR"
          aria-selected="false"
          class="px-4 py-2.5 rounded-[10px] text-xs font-medium border-0 cursor-pointer transition-colors text-left sm:text-center"
        >
          Error <span id="notif-count-error" class="ml-1.5 sf-tabular">0</span>
        </button>
      </div>

      <!-- Daftar Notifikasi Terbaru -->
      <section class="space-y-3" aria-label="Daftar notifikasi">
        <p class="text-[11px] font-semibold tracking-[0.08em] text-sf-muted uppercase m-0">
          TERBARU
        </p>
        <div id="notif-list" class="space-y-3"></div>
      </section>

      <p class="text-[11px] text-sf-muted m-0">
        Semua notifikasi ditampilkan dalam WIB. Kejadian lampau tidak menggantikan status perangkat saat ini.
      </p>
    </div>
  `;
}

async function markSingleAsRead(notifId) {
  if (!notifId) return;
  if (isDemoMode()) {
    demoMarkNotificationRead(notifId);
    return;
  }
  try {
    await update(ref(db, `notifications/${notifId}`), { read: true });
  } catch (err) {
    console.warn("[Notifications] Gagal menandai dibaca:", err);
    showToast("Gagal memperbarui status baca notifikasi.", "error");
  }
}

async function markAllAsRead() {
  if (isMarkingAll) return;
  const unreadItems = (getState().notifications || []).filter((n) => n.read === false && n.id);
  if (unreadItems.length === 0) return;

  if (isDemoMode()) {
    demoMarkAllNotificationsRead();
    showToast("Semua notifikasi ditandai sudah dibaca.", "success");
    return;
  }

  isMarkingAll = true;
  const btn = rootEl?.querySelector("#notif-mark-all-btn");
  if (btn) btn.disabled = true;

  try {
    const patch = {};
    for (const item of unreadItems) {
      patch[`${item.id}/read`] = true;
    }
    await update(ref(db, "notifications"), patch);
    showToast(`${unreadItems.length} notifikasi ditandai sudah dibaca.`, "success");
  } catch (err) {
    console.warn("[Notifications] Gagal menandai semua dibaca:", err);
    showToast("Gagal memperbarui notifikasi di Firebase RTDB.", "error");
  } finally {
    isMarkingAll = false;
    updateNotificationsUI(getState());
  }
}

function updateFilterTabStyles() {
  rootEl?.querySelectorAll("[data-notif-filter]").forEach((btn) => {
    const isSelected = btn.getAttribute("data-notif-filter") === activeFilter;
    btn.setAttribute("aria-selected", String(isSelected));
    btn.className = isSelected
      ? "px-4 py-2.5 rounded-[10px] text-xs font-semibold border-0 cursor-pointer transition-colors text-left sm:text-center bg-light-green text-forest"
      : "px-4 py-2.5 rounded-[10px] text-xs font-medium border-0 cursor-pointer transition-colors text-left sm:text-center bg-transparent text-sf-secondary hover:text-dark-green hover:bg-off-white";
  });
}

function updateNotificationsUI(state) {
  if (!rootEl) return;
  const nowMs = getEstimatedServerNow();
  const items = state.notifications || [];

  const counts = { ALL: items.length, INFO: 0, WARNING: 0, ERROR: 0 };
  for (const item of items) {
    const t = normalizeNotifType(item.type);
    counts[t] += 1;
  }

  const unreadCount = items.filter((n) => n.read === false).length;

  const titleEl = rootEl.querySelector("#notif-unread-title");
  if (titleEl) {
    titleEl.textContent =
      unreadCount > 0
        ? `${unreadCount} notifikasi belum dibaca`
        : "Semua notifikasi sudah dibaca";
  }

  const markAllBtn = rootEl.querySelector("#notif-mark-all-btn");
  if (markAllBtn) {
    markAllBtn.disabled = isMarkingAll || unreadCount === 0;
  }

  const countMap = {
    "notif-count-all": counts.ALL,
    "notif-count-info": counts.INFO,
    "notif-count-warning": counts.WARNING,
    "notif-count-error": counts.ERROR,
  };
  for (const [id, val] of Object.entries(countMap)) {
    const el = rootEl.querySelector(`#${id}`);
    if (el) el.textContent = String(val);
  }

  updateFilterTabStyles();

  const filtered =
    activeFilter === "ALL"
      ? items
      : items.filter((item) => normalizeNotifType(item.type) === activeFilter);

  const listEl = rootEl.querySelector("#notif-list");
  if (!listEl) return;

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="sf-card p-10 text-center">
        <div class="w-11 h-11 rounded-2xl bg-light-green text-forest flex items-center justify-center mx-auto mb-3">
          ${ICONS.bell}
        </div>
        <h3 class="text-sm font-semibold text-dark-green m-0">Tidak ada notifikasi</h3>
        <p class="text-xs text-sf-secondary mt-1.5 mb-0">
          ${
            activeFilter === "ALL"
              ? "Belum ada peringatan atau informasi baru yang dikirim perangkat ESP32-01."
              : "Tidak ada notifikasi pada kategori ini."
          }
        </p>
      </div>
    `;
    return;
  }

  const todayIso = formatIsoDateWIB(nowMs);
  listEl.innerHTML = filtered
    .map((item, idx) => {
      const type = normalizeNotifType(item.type);
      const vis = getNotifVisual(type);
      const isUnread = item.read === false;
      const isRecentHighlight = isUnread || (idx < 2 && formatIsoDateWIB(item.timestamp) === todayIso);
      const title = item.title || `${vis.label}${item.parameter ? ` · ${item.parameter}` : ""}`;
      const timeLabel = formatNotifTimeWIB(item.timestamp, nowMs);

      return `
        <article
          class="rounded-[16px] border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
            isRecentHighlight
              ? "bg-[#F2F8F3] border-[#DCE8DF]"
              : "bg-white border-sf-border"
          }"
        >
          <div class="flex items-start gap-3.5 min-w-0">
            <div class="w-9 h-9 rounded-[10px] ${vis.iconBg} flex items-center justify-center shrink-0 mt-0.5">
              ${vis.iconSvg}
            </div>
            <div class="min-w-0">
              <h3 class="text-[13px] font-semibold text-dark-green m-0">${escapeHtml(title)}</h3>
              <p class="text-xs text-sf-secondary mt-1 mb-0 leading-relaxed">
                ${escapeHtml(item.message || "")}
              </p>
            </div>
          </div>

          <div class="flex sm:flex-col items-center sm:items-end justify-between gap-1.5 shrink-0 pl-12 sm:pl-0">
            <span class="text-[11px] text-sf-secondary sf-tabular whitespace-nowrap">
              ${escapeHtml(timeLabel)}
            </span>
            ${
              isUnread
                ? `<button
                    type="button"
                    data-mark-read="${escapeHtml(item.id)}"
                    class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-forest hover:text-dark-green bg-transparent border-0 p-0 cursor-pointer"
                  >
                    <span class="sf-dot sf-dot-online"></span>
                    <span>Tandai dibaca</span>
                  </button>`
                : `<span class="text-[11px] font-medium ${isRecentHighlight ? "text-forest" : "text-sf-secondary"}">Sudah dibaca</span>`
            }
          </div>
        </article>
      `;
    })
    .join("");

  listEl.querySelectorAll("[data-mark-read]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-mark-read");
      if (id) markSingleAsRead(id);
    });
  });
}

/**
 * Mount Notifikasi view ke App Shell.
 */
export function mount(container) {
  rootEl = container;
  activeFilter = "ALL";
  isMarkingAll = false;

  renderTemplate(container);

  rootEl.querySelectorAll("[data-notif-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeFilter = btn.getAttribute("data-notif-filter") || "ALL";
      updateNotificationsUI(getState());
    });
  });

  rootEl.querySelector("#notif-mark-all-btn")?.addEventListener("click", markAllAsRead);

  updateNotificationsUI(getState());
  unsubscribeStore = subscribe((nextState, slice) => {
    if (slice === "notifications" || slice === "tick") {
      updateNotificationsUI(nextState);
    }
  });

  return { unmount };
}

/**
 * Unmount Notifikasi view.
 */
export function unmount() {
  if (typeof unsubscribeStore === "function") {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  rootEl = null;
}
