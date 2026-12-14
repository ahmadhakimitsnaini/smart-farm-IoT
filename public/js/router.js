/**
 * Hash Router & App Shell Controller — Smart Farming Cabai
 * Mengelola navigasi 7 menu sidebar tanpa reload halaman, mobile drawer,
 * sinkronisasi topbar/sidebar, dan siklus mount/unmount setiap view.
 */

import { WORKSPACE_NAME } from "./firebase-config.js";
import { logoutUser } from "./auth.js";
import { destroyStore, getState, subscribe } from "./store.js";
import { FIGMA_ICONS, ICONS, escapeHtml } from "./ui-components.js";

export const ROUTES = {
  dashboard: {
    key: "dashboard",
    title: "Dashboard",
    icon: "grid",
    loader: () => import("./views/dashboard-view.js"),
  },
  monitoring: {
    key: "monitoring",
    title: "Monitoring Sensor",
    icon: "pulse",
    loader: () => import("./views/monitoring-view.js"),
  },
  controls: {
    key: "controls",
    title: "Kontrol Irigasi & Nutrisi",
    icon: "water",
    loader: () => import("./views/controls-view.js"),
  },
  history: {
    key: "history",
    title: "Riwayat Data",
    icon: "history",
    loader: () => import("./views/history-view.js"),
  },
  ai: {
    key: "ai",
    title: "AI Assistant",
    icon: "ai",
    loader: () => import("./views/ai-view.js"),
  },
  notifications: {
    key: "notifications",
    title: "Notifikasi",
    icon: "bell",
    loader: () => import("./views/notifications-view.js"),
  },
  settings: {
    key: "settings",
    title: "Pengaturan",
    icon: "settings",
    loader: () => import("./views/settings-view.js"),
  },
};

let currentRouteKey = null;
let activeViewInstance = null;
let navigationSeq = 0;

/**
 * Mengambil nama route aktif dari location.hash (default: "dashboard").
 */
export function getRouteFromHash() {
  const raw = (window.location.hash || "").replace(/^#\/?/, "").split("?")[0].trim().toLowerCase();
  return ROUTES[raw] ? raw : "dashboard";
}

/**
 * Navigasi programatik antar view.
 * @param {keyof typeof ROUTES} routeKey
 */
export function navigateTo(routeKey) {
  const target = ROUTES[routeKey] ? routeKey : "dashboard";
  if (window.location.hash === `#${target}`) {
    renderRoute(target);
  } else {
    window.location.hash = `#${target}`;
  }
}

function closeMobileDrawer() {
  document.getElementById("app-sidebar")?.classList.remove("is-open");
  document.getElementById("drawer-backdrop")?.classList.remove("is-open");
}

function openMobileDrawer() {
  document.getElementById("app-sidebar")?.classList.add("is-open");
  document.getElementById("drawer-backdrop")?.classList.add("is-open");
}

function updateActiveNav(routeKey) {
  document.querySelectorAll("[data-route]").forEach((el) => {
    const isMatch = el.getAttribute("data-route") === routeKey;
    el.classList.toggle("is-active", isMatch);
    if (isMatch) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
}

function renderShellState(state) {
  const workspaceName = state.device?.name || WORKSPACE_NAME;
  const userName =
    state.userProfile?.name ||
    state.user?.displayName ||
    state.user?.email?.split("@")[0] ||
    "Pengelola Kebun";
  const userRole = state.userProfile?.role || "Pengelola kebun";
  const userEmail = state.userProfile?.email || state.user?.email || "";

  // Topbar workspace & profil
  const breadcrumbEl = document.getElementById("topbar-workspace");
  if (breadcrumbEl) breadcrumbEl.textContent = `Workspace / ${workspaceName}`;

  const topbarName = document.getElementById("topbar-user-name");
  if (topbarName) topbarName.textContent = userName;

  const topbarRole = document.getElementById("topbar-user-role");
  if (topbarRole) topbarRole.textContent = userRole;

  const popoverName = document.getElementById("popover-user-name");
  if (popoverName) popoverName.textContent = userName;

  const popoverEmail = document.getElementById("popover-user-email");
  if (popoverEmail) popoverEmail.textContent = userEmail;

  // Indikator notifikasi unread
  const unread = state.unreadCount || 0;
  const bellDot = document.getElementById("topbar-notif-dot");
  if (bellDot) bellDot.classList.toggle("hidden", unread <= 0);

  const sidebarNotifBadge = document.getElementById("sidebar-notif-badge");
  if (sidebarNotifBadge) {
    if (unread > 0) {
      sidebarNotifBadge.textContent = unread > 99 ? "99+" : String(unread);
      sidebarNotifBadge.classList.remove("hidden");
    } else {
      sidebarNotifBadge.classList.add("hidden");
    }
  }

  // Kartu status perangkat di Sidebar bawah
  const devNameEl = document.getElementById("sidebar-device-name");
  if (devNameEl) devNameEl.textContent = workspaceName;

  const devSubEl = document.getElementById("sidebar-device-sub");
  if (devSubEl) {
    devSubEl.textContent = state.isOnline ? "ESP32 terhubung" : "ESP32 terputus";
  }

  const devDotEl = document.getElementById("sidebar-device-dot");
  if (devDotEl) {
    devDotEl.className = `sf-dot ${state.isOnline ? "sf-dot-online" : "sf-dot-offline"}`;
  }

  const devMetaEl = document.getElementById("sidebar-device-meta");
  if (devMetaEl) {
    devMetaEl.textContent = state.isOnline
      ? "Online · sinkron 5 dtk"
      : "Offline · data tidak terbaru";
    devMetaEl.className = `text-xs font-medium ${
      state.isOnline ? "text-forest" : "text-sf-error-text"
    }`;
  }
}

function renderPlaceholderView(container, route) {
  container.innerHTML = `
    <div class="sf-card p-8 sm:p-10 text-center max-w-xl mx-auto my-8">
      <div class="w-12 h-12 rounded-2xl bg-light-green text-forest flex items-center justify-center mx-auto mb-4">
        ${ICONS[route.icon] || ICONS.grid}
      </div>
      <p class="sf-eyebrow m-0">SEDANG DALAM TAHAP IMPLEMENTASI</p>
      <h2 class="text-2xl font-bold text-dark-green mt-2 mb-2">${escapeHtml(route.title)}</h2>
      <p class="text-sm text-sf-secondary m-0 leading-relaxed">
        Modul tampilan <strong>${escapeHtml(route.title)}</strong> akan diaktifkan pada fase implementasi berikutnya.
        Koneksi data real-time Firebase RTDB tetap aktif di latar belakang.
      </p>
      <button type="button" id="placeholder-back-btn" class="sf-btn sf-btn-primary mt-6">
        Kembali ke Dashboard
      </button>
    </div>
  `;
  container.querySelector("#placeholder-back-btn")?.addEventListener("click", () => {
    navigateTo("dashboard");
  });
}

async function renderRoute(routeKey) {
  const route = ROUTES[routeKey] || ROUTES.dashboard;
  const container = document.getElementById("view-container");
  if (!container) return;

  const seq = ++navigationSeq;
  currentRouteKey = route.key;
  updateActiveNav(route.key);
  closeMobileDrawer();
  document.title = `${route.title} — Smart Farming Cabai`;

  // Unmount view sebelumnya agar Chart.js & subscriber tidak bocor
  if (activeViewInstance && typeof activeViewInstance.unmount === "function") {
    try {
      activeViewInstance.unmount();
    } catch (err) {
      console.warn("[Router] Unmount warning:", err);
    }
    activeViewInstance = null;
  }

  container.innerHTML = `
    <div class="py-16 flex flex-col items-center justify-center gap-3 text-sf-secondary">
      <span class="sf-spinner text-forest" style="width:24px;height:24px"></span>
      <span class="text-xs font-medium">Memuat ${escapeHtml(route.title)}...</span>
    </div>
  `;

  try {
    const viewModule = await route.loader();
    if (seq !== navigationSeq) return; // Dibatalkan oleh navigasi lebih baru

    if (typeof viewModule.mount === "function") {
      activeViewInstance = viewModule.mount(container, { navigateTo }) || viewModule;
    } else {
      renderPlaceholderView(container, route);
    }
  } catch (err) {
    if (seq !== navigationSeq) return;
    console.info(`[Router] View "${route.key}" belum tersedia atau gagal dimuat:`, err?.message);
    renderPlaceholderView(container, route);
  }
}

function bindShellControls() {
  // Pasang ikon SVG statis dari Figma pada sidebar & topbar
  const iconTargets = {
    "shell-brand-icon": FIGMA_ICONS.leaf,
    "nav-icon-dashboard": FIGMA_ICONS.grid,
    "nav-icon-monitoring": FIGMA_ICONS.pulse,
    "nav-icon-controls": FIGMA_ICONS.water,
    "nav-icon-history": FIGMA_ICONS.history,
    "nav-icon-ai": FIGMA_ICONS.ai,
    "nav-icon-notifications": FIGMA_ICONS.bellNav,
    "nav-icon-settings": FIGMA_ICONS.settings,
    "sidebar-wifi-icon": FIGMA_ICONS.wifi,
    "sidebar-logout-icon": FIGMA_ICONS.logout,
    "topbar-bell-icon": FIGMA_ICONS.bell,
    "topbar-user-icon": FIGMA_ICONS.user,
    "topbar-chevron-icon": FIGMA_ICONS.chevron,
    "mobile-menu-icon": ICONS.menu,
    "drawer-close-icon": ICONS.close,
  };
  for (const [id, svg] of Object.entries(iconTargets)) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = svg;
  }

  // Navigasi Sidebar
  document.querySelectorAll("[data-route]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const target = btn.getAttribute("data-route");
      if (target) navigateTo(target);
    });
  });

  // Mobile Drawer
  document.getElementById("mobile-menu-btn")?.addEventListener("click", openMobileDrawer);
  document.getElementById("drawer-close-btn")?.addEventListener("click", closeMobileDrawer);
  document.getElementById("drawer-backdrop")?.addEventListener("click", closeMobileDrawer);

  // Topbar Notifikasi
  document.getElementById("topbar-notif-btn")?.addEventListener("click", () => {
    navigateTo("notifications");
  });

  // Popover Profil User
  const profileBtn = document.getElementById("topbar-profile-btn");
  const profilePopover = document.getElementById("profile-popover");

  profileBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = profilePopover?.classList.toggle("hidden");
    profileBtn.setAttribute("aria-expanded", String(!isHidden));
  });

  document.addEventListener("click", (e) => {
    if (
      profilePopover &&
      !profilePopover.classList.contains("hidden") &&
      !profilePopover.contains(e.target) &&
      !profileBtn?.contains(e.target)
    ) {
      profilePopover.classList.add("hidden");
      profileBtn?.setAttribute("aria-expanded", "false");
    }
  });

  document.getElementById("popover-settings-btn")?.addEventListener("click", () => {
    profilePopover?.classList.add("hidden");
    navigateTo("settings");
  });

  // Logout (Sidebar & Popover)
  const handleLogout = async () => {
    destroyStore();
    await logoutUser();
  };
  document.getElementById("sidebar-logout-btn")?.addEventListener("click", handleLogout);
  document.getElementById("popover-logout-btn")?.addEventListener("click", handleLogout);

  // Escape menutup drawer & popover
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeMobileDrawer();
      profilePopover?.classList.add("hidden");
    }
  });
}

/**
 * Inisialisasi Router & App Shell setelah autentikasi terverifikasi.
 */
export function initRouter() {
  bindShellControls();

  // Tampilkan shell utama & sembunyikan auth-gate loader
  document.getElementById("auth-loading-gate")?.classList.add("hidden");
  document.getElementById("app-shell")?.classList.remove("hidden");

  // Sinkronisasi awal & berlangganan perubahan state shell
  renderShellState(getState());
  subscribe((nextState, slice) => {
    if (
      slice === "auth" ||
      slice === "userProfile" ||
      slice === "device" ||
      slice === "connectivity" ||
      slice === "notifications"
    ) {
      renderShellState(nextState);
    }
  });

  // Dengarkan perubahan hash
  window.addEventListener("hashchange", () => {
    const nextRoute = getRouteFromHash();
    if (nextRoute !== currentRouteKey) {
      renderRoute(nextRoute);
    }
  });

  // Render route awal
  const initialRoute = getRouteFromHash();
  if (!window.location.hash) {
    window.history.replaceState(null, "", `#${initialRoute}`);
  }
  renderRoute(initialRoute);
}
