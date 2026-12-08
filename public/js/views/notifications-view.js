/**
 * View 08: Notifikasi (`#notifications`)
 * Referensi: UiUx/08 - Notifikasi.png & PRD v3.0 (S8, 4.2)
 *
 * Menampilkan ringkasan notifikasi belum dibaca, tombol "Tandai semua dibaca",
 * filter kategori (Semua / Informasi / Peringatan / Error), dan daftar notifikasi
 * real-time dari RTDB (`limitToLast(50)`). Frontend tidak membuat entri notifikasi baru.
 */

import { db, ref, update } from "../firebase-config.js";
import { getEstimatedServerNow, getState, subscribe } from "../store.js";
import {
  ICONS,
  escapeHtml,
  formatSmartDateTimeWIB,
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
          class="sf-btn sf-btn-secondary self-start sm:self-auto"
          disabled
        >
          <span class="inline-flex text-forest">${ICONS.check}</span>
          <span>Tandai semua dibaca</span>
        </button>
      </div>

      <!-- Banner Ringkasan Unread -->
      <section class="sf-card-soft px-6 py-5">
        <h2 id="notif-unread-title" class="text-lg font-bold text-dark-green m-0">
          0 notifikasi belum dibaca
        </h2>
        <p class="text-xs sm:text-sm text-forest/90 mt-1 mb-0">
          Peringatan membantu Anda memeriksa kondisi, bukan menjalankan tindakan otomatis.
        </p>
      </section>

      <!-- Tab Filter Kategori -->
      <div
        class="sf-card p-1.5 flex flex-wrap items-center gap-1.5"
        role="tablist"
        aria-label="Filter kategori notifikasi"
      >
        <button
          type="button"
          role="tab"
          data-notif-filter="ALL"
          aria-selected="true"
          class="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border-0 cursor-pointer transition-colors"
        >
          Semua <span id="notif-count-all" class="ml-1 sf-tabular opacity-75">0</span>
        </button>
        <button
          type="button"
          role="tab"
          data-notif-filter="INFO"
          aria-selected="false"
          class="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border-0 cursor-pointer transition-colors"
        >
          Informasi <span id="notif-count-info" class="ml-1 sf-tabular opacity-75">0</span>
        </button>
        <button
          type="button"
          role="tab"
          data-notif-filter="WARNING"
          aria-selected="false"
          class="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border-0 cursor-pointer transition-colors"
        >
          Peringatan <span id="notif-count-warning" class="ml-1 sf-tabular opacity-75">0</span>
        </button>
        <button
          type="button"
          role="tab"
          data-notif-filter="ERROR"
          aria-selected="false"
          class="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border-0 cursor-pointer transition-colors"
        >
          Error <span id="notif-count-error" class="ml-1 sf-tabular opacity-75">0</span>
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
      ? "px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border-0 cursor-pointer transition-colors bg-light-green text-dark-green"
      : "px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium border-0 cursor-pointer transition-colors bg-transparent text-sf-secondary hover:text-dark-green hover:bg-off-white";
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

  listEl.innerHTML = filtered
    .map((item) => {
      const type = normalizeNotifType(item.type);
      const vis = getNotifVisual(type);
      const isUnread = item.read === false;
      const title = item.title || `${vis.label}${item.parameter ? ` · ${item.parameter}` : ""}`;
      const timeLabel = formatSmartDateTimeWIB(item.timestamp, nowMs);

      return `
        <article
          class="rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
            isUnread
              ? "bg-light-green/55 border-forest/20"
              : "bg-white border-sf-border"
          }"
        >
          <div class="flex items-start gap-3.5 min-w-0">
            <div class="w-9 h-9 rounded-xl ${vis.iconBg} flex items-center justify-center shrink-0 mt-0.5">
              ${vis.iconSvg}
            </div>
            <div class="min-w-0">
              <h3 class="text-sm font-semibold text-dark-green m-0">${escapeHtml(title)}</h3>
              <p class="text-xs sm:text-sm text-sf-secondary mt-1 mb-0 leading-relaxed">
                ${escapeHtml(item.message || "")}
              </p>
            </div>
          </div>

          <div class="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pl-12 sm:pl-0">
            <span class="text-xs text-sf-muted sf-tabular whitespace-nowrap">
              ${escapeHtml(timeLabel)}
            </span>
            ${
              isUnread
                ? `<button
                    type="button"
                    data-mark-read="${escapeHtml(item.id)}"
                    class="inline-flex items-center gap-1.5 text-xs font-semibold text-forest hover:text-dark-green bg-transparent border-0 p-0 cursor-pointer"
                  >
                    <span class="sf-dot sf-dot-online"></span>
                    <span>Tandai dibaca</span>
                  </button>`
                : `<span class="text-xs text-sf-muted">Sudah dibaca</span>`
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
