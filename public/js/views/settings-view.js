/**
 * View 09: Pengaturan (`#settings`)
 * Referensi: UiUx/09 - Pengaturan.png & PRD v3.0 (S9)
 *
 * Mengelola profil pengguna (`users/{uid}`), 3 toggle preferensi notifikasi,
 * ubah password & logout, konfigurasi ambang batas 4 sensor dinamis ke RTDB
 * (`settings/thresholds`), serta informasi status Perangkat IoT ESP32-01.
 */

import {
  WORKSPACE_NAME,
  auth,
  db,
  ref,
  set,
  update,
  updateProfile,
  serverTimestamp,
} from "../firebase-config.js";
import {
  changeUserPassword,
  logoutUser,
  mapAuthError,
} from "../auth.js";
import {
  DEFAULT_THRESHOLDS,
  SENSOR_KEYS,
  SENSOR_META,
  validateThresholdSettings,
} from "../config-thresholds.js";
import {
  demoSaveSettings,
  destroyStore,
  getState,
  isDemoMode,
  subscribe,
} from "../store.js";
import {
  ICONS,
  escapeHtml,
  formatDateTimeWIB,
  showSettingsSavedModal,
  showToast,
} from "../ui-components.js";

let rootEl = null;
let unsubscribeStore = null;
let isSaving = false;
let formHydrated = false;

function buildThresholdRowHtml(key) {
  const meta = SENSOR_META[key];
  const step = key === "temperature" ? "0.5" : key === "tds" ? "10" : "1";
  return `
    <div class="grid grid-cols-1 sm:grid-cols-12 items-center gap-2.5 sm:gap-3">
      <div class="sm:col-span-5">
        <label for="set-min-${key}" class="block text-sm font-medium text-dark-green">
          ${escapeHtml(meta.label)} (${escapeHtml(meta.unit)})
        </label>
        <span class="block text-[11px] text-sf-muted">
          ${escapeHtml(meta.hardware)} &middot; batas fisik ${meta.physicalMin}–${meta.physicalMax}
        </span>
      </div>
      <div class="sm:col-span-7 grid grid-cols-2 gap-2.5">
        <div class="relative">
          <span class="absolute inset-y-0 left-3 flex items-center text-xs text-sf-muted pointer-events-none">Min</span>
          <input
            id="set-min-${key}"
            type="number"
            step="${step}"
            min="${meta.physicalMin}"
            max="${meta.physicalMax}"
            class="sf-input !pl-11 sf-tabular text-right font-medium"
            aria-label="Minimum ${escapeHtml(meta.label)}"
          />
        </div>
        <div class="relative">
          <span class="absolute inset-y-0 left-3 flex items-center text-xs text-sf-muted pointer-events-none">Max</span>
          <input
            id="set-max-${key}"
            type="number"
            step="${step}"
            min="${meta.physicalMin}"
            max="${meta.physicalMax}"
            class="sf-input !pl-12 sf-tabular text-right font-medium"
            aria-label="Maksimum ${escapeHtml(meta.label)}"
          />
        </div>
      </div>
    </div>
  `;
}

function renderTemplate(container) {
  container.innerHTML = `
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p class="sf-eyebrow m-0">PREFERENSI WORKSPACE</p>
          <h1 class="text-2xl sm:text-[28px] font-bold text-dark-green tracking-tight mt-1.5 mb-1">
            Pengaturan
          </h1>
          <p class="text-sm text-sf-secondary m-0">
            Sesuaikan akun, perangkat, dan cara kebun memberi kabar.
          </p>
        </div>
        <button
          type="button"
          id="set-save-btn"
          class="sf-btn sf-btn-primary self-start sm:self-auto px-6"
        >
          Simpan perubahan
        </button>
      </div>

      <!-- Pesan Error Validasi -->
      <div
        id="set-error-box"
        class="hidden rounded-2xl px-5 py-3.5 bg-sf-error border border-[#F5C6C0] text-sf-error-text text-xs sm:text-sm leading-relaxed"
        role="alert"
      ></div>

      <!-- Layout 2 Kolom -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <!-- Kolom Kiri (6 col): Profil, Preferensi Notifikasi, Akun & Keamanan -->
        <div class="lg:col-span-6 space-y-5">
          <!-- Profil Pengguna -->
          <section class="sf-card p-6 space-y-4">
            <h2 class="text-base font-semibold text-dark-green m-0">Profil pengguna</h2>
            <div>
              <label for="set-profile-name" class="block text-xs font-medium text-sf-secondary mb-1.5">
                Nama lengkap
              </label>
              <input
                id="set-profile-name"
                type="text"
                class="sf-input"
                placeholder="Nama lengkap pengelola kebun"
                autocomplete="name"
              />
            </div>
            <div>
              <label for="set-profile-email" class="block text-xs font-medium text-sf-secondary mb-1.5">
                Email
              </label>
              <input
                id="set-profile-email"
                type="email"
                class="sf-input"
                disabled
                readonly
              />
            </div>
          </section>

          <!-- Preferensi Notifikasi -->
          <section class="sf-card p-6 space-y-4">
            <h2 class="text-base font-semibold text-dark-green m-0">Preferensi notifikasi</h2>

            <div class="space-y-4 pt-1">
              <div class="flex items-center justify-between gap-4">
                <div>
                  <span class="block text-sm font-medium text-dark-green">Peringatan kondisi sensor</span>
                  <span class="block text-xs text-sf-muted">Tampilkan banner kritis jika sensor di luar batas aman.</span>
                </div>
                <label class="sf-toggle">
                  <input id="set-pref-sensor" type="checkbox" checked />
                  <span class="sf-toggle-track"></span>
                  <span class="sf-toggle-thumb"></span>
                </label>
              </div>

              <div class="flex items-center justify-between gap-4 pt-3 border-t border-sf-border/60">
                <div>
                  <span class="block text-sm font-medium text-dark-green">Perangkat terputus</span>
                  <span class="block text-xs text-sf-muted">Tampilkan peringatan saat ESP32-01 offline &gt; 30 detik.</span>
                </div>
                <label class="sf-toggle">
                  <input id="set-pref-offline" type="checkbox" checked />
                  <span class="sf-toggle-track"></span>
                  <span class="sf-toggle-thumb"></span>
                </label>
              </div>

              <div class="flex items-center justify-between gap-4 pt-3 border-t border-sf-border/60">
                <div>
                  <span class="block text-sm font-medium text-dark-green">Aktivitas irigasi</span>
                  <span class="block text-xs text-sf-muted">Catat dan tampilkan pemberitahuan saat pompa beroperasi.</span>
                </div>
                <label class="sf-toggle">
                  <input id="set-pref-irrigation" type="checkbox" checked />
                  <span class="sf-toggle-track"></span>
                  <span class="sf-toggle-thumb"></span>
                </label>
              </div>
            </div>
          </section>

          <!-- Akun & Keamanan -->
          <section class="sf-card p-6 space-y-3">
            <h2 class="text-base font-semibold text-dark-green m-0">Akun &amp; keamanan</h2>
            <div class="divide-y divide-sf-border/70 pt-1">
              <div class="py-3 text-center">
                <button
                  type="button"
                  id="set-change-password-btn"
                  class="text-sm font-semibold text-forest hover:text-dark-green bg-transparent border-0 p-1 cursor-pointer transition-colors"
                >
                  Ubah password
                </button>
              </div>
              <div class="pt-3 pb-1 text-center">
                <button
                  type="button"
                  id="set-logout-btn"
                  class="text-sm font-semibold text-dark-green hover:text-sf-error-text bg-transparent border-0 p-1 cursor-pointer transition-colors"
                >
                  Logout
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- Kolom Kanan (6 col): Ambang Batas Sensor, Perangkat IoT, Info Kendali -->
        <div class="lg:col-span-6 space-y-5">
          <!-- Ambang Batas Sensor -->
          <section class="sf-card p-6 space-y-5">
            <div class="flex items-start justify-between gap-3">
              <div>
                <h2 class="text-base font-semibold text-dark-green m-0">Ambang batas sensor</h2>
                <p class="text-[11px] font-semibold tracking-wider text-sf-warning-text uppercase mt-1 mb-0">
                  RENTANG NORMAL (MIN – MAX) &middot; DISINKRONKAN KE RTDB
                </p>
              </div>
              <button
                type="button"
                id="set-reset-thresholds-btn"
                class="text-xs font-medium text-forest hover:text-dark-green bg-transparent border-0 p-0 cursor-pointer shrink-0"
              >
                Kembalikan default
              </button>
            </div>

            <div class="space-y-4">
              ${SENSOR_KEYS.map(buildThresholdRowHtml).join("")}
            </div>

            <p class="text-xs text-sf-warning-text m-0 pt-2 border-t border-sf-border/60">
              Validasikan ambang bersama agronom sebelum digunakan. Rentang Pantau &amp; Kritis diturunkan otomatis secara kontinu.
            </p>
          </section>

          <!-- Perangkat IoT -->
          <section class="sf-card p-6 space-y-3">
            <div class="flex items-center justify-between gap-3">
              <h2 class="text-base font-semibold text-dark-green m-0">Perangkat IoT</h2>
              <span id="set-dev-badge" class="sf-badge sf-badge-muted">
                <span id="set-dev-dot" class="sf-dot sf-dot-offline"></span>
                <span id="set-dev-text">Offline</span>
              </span>
            </div>

            <div>
              <p class="text-xl font-bold text-dark-green m-0">ESP32-01</p>
              <p id="set-dev-firmware" class="text-xs sm:text-sm text-sf-secondary mt-1 mb-0">
                ${escapeHtml(WORKSPACE_NAME)} &middot; Firmware v1.2.0
              </p>
              <p class="text-xs text-sf-secondary mt-1.5 mb-0">
                3 sensor aktif (DHT22 GPIO 4, Soil Moisture GPIO 34, TDS GPIO 35) &middot; Kontrol aktuator dalam tahap pengembangan
              </p>
            </div>

            <p id="set-dev-last-sync" class="text-xs text-forest font-medium pt-2 border-t border-sf-border/60 m-0 sf-tabular">
              Sinkron terakhir: —
            </p>
          </section>

          <!-- Info Kendali -->
          <section class="sf-card-soft p-6 space-y-1.5">
            <h3 class="text-sm font-semibold text-dark-green m-0">Ambang batas pemantauan dinamis</h3>
            <p class="text-xs sm:text-sm text-forest/90 m-0 leading-relaxed">
              Perubahan ambang batas langsung memperbarui klasifikasi Normal, Pantau, dan Kritis pada dashboard serta peringatan notifikasi.
            </p>
          </section>
        </div>
      </div>

      <p class="text-[11px] text-sf-muted m-0">
        Perubahan profil &amp; preferensi disimpan ke <code class="font-mono">users/{uid}</code>; ambang batas sensor disimpan ke <code class="font-mono">settings/thresholds</code>.
      </p>
    </div>
  `;
}

function hydrateFormFields(state) {
  if (!rootEl) return;
  const profile = state.userProfile || {};
  const userName =
    profile.name || state.user?.displayName || state.user?.email?.split("@")[0] || "";
  const userEmail = profile.email || state.user?.email || "";
  const prefs = profile.notification_prefs || {};

  const nameInput = rootEl.querySelector("#set-profile-name");
  const emailInput = rootEl.querySelector("#set-profile-email");
  if (nameInput) nameInput.value = userName;
  if (emailInput) emailInput.value = userEmail;

  const prefSensor = rootEl.querySelector("#set-pref-sensor");
  const prefOffline = rootEl.querySelector("#set-pref-offline");
  const prefIrrigation = rootEl.querySelector("#set-pref-irrigation");
  if (prefSensor) prefSensor.checked = prefs.sensor_alert !== false;
  if (prefOffline) prefOffline.checked = prefs.device_offline !== false;
  if (prefIrrigation) prefIrrigation.checked = prefs.irrigation_activity !== false;

  for (const key of SENSOR_KEYS) {
    const t = state.thresholds?.[key] || DEFAULT_THRESHOLDS[key];
    const minEl = rootEl.querySelector(`#set-min-${key}`);
    const maxEl = rootEl.querySelector(`#set-max-${key}`);
    if (minEl) minEl.value = String(t.min);
    if (maxEl) maxEl.value = String(t.max);
  }

  formHydrated = true;
}

function updateDeviceCardUI(state) {
  if (!rootEl) return;
  const badge = rootEl.querySelector("#set-dev-badge");
  const dot = rootEl.querySelector("#set-dev-dot");
  const text = rootEl.querySelector("#set-dev-text");
  const fwEl = rootEl.querySelector("#set-dev-firmware");
  const syncEl = rootEl.querySelector("#set-dev-last-sync");

  if (badge && dot && text) {
    badge.className = `sf-badge ${state.isOnline ? "sf-badge-normal" : "sf-badge-critical"}`;
    dot.className = `sf-dot ${state.isOnline ? "sf-dot-online" : "sf-dot-offline"}`;
    text.textContent = state.isOnline ? "Online" : "Offline";
  }

  const wsName = state.device?.name || WORKSPACE_NAME;
  const fwVer = state.device?.firmware_version || "1.2.0";
  if (fwEl) fwEl.textContent = `${wsName} · Firmware v${fwVer}`;

  if (syncEl) {
    const ts = state.lastSeenMs || state.sensors?.timestamp;
    syncEl.textContent = ts
      ? `Sinkron terakhir: ${formatDateTimeWIB(ts)} WIB`
      : "Sinkron terakhir: Belum ada data";
  }
}

function showErrorBox(messages) {
  const box = rootEl?.querySelector("#set-error-box");
  if (!box) return;
  if (!messages || messages.length === 0) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  box.innerHTML = `<ul class="m-0 pl-4 space-y-1">${messages
    .map((m) => `<li>${escapeHtml(m)}</li>`)
    .join("")}</ul>`;
  box.classList.remove("hidden");
}

async function handleSaveSettings() {
  if (isSaving || !rootEl) return;
  showErrorBox([]);

  const state = getState();
  const user = state.user || auth.currentUser;
  if (!user?.uid) {
    showToast("Sesi pengguna tidak ditemukan. Silakan login kembali.", "error");
    return;
  }

  const nameVal = String(rootEl.querySelector("#set-profile-name")?.value || "").trim();
  const errors = [];
  if (nameVal.length < 2) {
    errors.push("Nama lengkap minimal 2 karakter.");
  }

  const candidateThresholds = {};
  for (const key of SENSOR_KEYS) {
    candidateThresholds[key] = {
      min: rootEl.querySelector(`#set-min-${key}`)?.value,
      max: rootEl.querySelector(`#set-max-${key}`)?.value,
    };
  }

  const thresholdCheck = validateThresholdSettings(candidateThresholds);
  if (!thresholdCheck.valid) {
    errors.push(...thresholdCheck.errors);
  }

  if (errors.length > 0) {
    showErrorBox(errors);
    showToast("Periksa kembali input pengaturan yang belum valid.", "warning");
    return;
  }

  const notificationPrefs = {
    sensor_alert: Boolean(rootEl.querySelector("#set-pref-sensor")?.checked),
    device_offline: Boolean(rootEl.querySelector("#set-pref-offline")?.checked),
    irrigation_activity: Boolean(rootEl.querySelector("#set-pref-irrigation")?.checked),
  };

  isSaving = true;
  const saveBtn = rootEl.querySelector("#set-save-btn");
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = `<span class="sf-spinner" aria-hidden="true"></span><span>Menyimpan...</span>`;
  }

  try {
    if (isDemoMode()) {
      demoSaveSettings({
        name: nameVal,
        notificationPrefs,
        thresholds: thresholdCheck.sanitized,
      });
      await showSettingsSavedModal({ isDemo: true });
      return;
    }

    // 1. Update displayName di Firebase Auth jika berubah
    if (auth.currentUser && auth.currentUser.displayName !== nameVal) {
      await updateProfile(auth.currentUser, { displayName: nameVal });
    }

    // 2. Simpan profil & preferensi notifikasi ke `users/{uid}`
    await update(ref(db, `users/${user.uid}`), {
      name: nameVal,
      email: user.email || "",
      role: state.userProfile?.role || "Pengelola kebun",
      notification_prefs: notificationPrefs,
    });

    // 3. Simpan ambang batas ke `settings/thresholds`
    await set(ref(db, "settings/thresholds"), {
      ...thresholdCheck.sanitized,
      updated_by: user.email || user.uid,
      updated_at: serverTimestamp(),
    });

    await showSettingsSavedModal({ isDemo: false });
  } catch (err) {
    console.error("[Settings] Gagal menyimpan pengaturan:", err);
    showErrorBox([`Gagal menyimpan perubahan: ${err?.message || "kesalahan jaringan"}.`]);
    showToast("Gagal menyimpan perubahan pengaturan.", "error");
  } finally {
    isSaving = false;
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = "Simpan perubahan";
    }
  }
}

function openChangePasswordModal() {
  const backdrop = document.createElement("div");
  backdrop.className = "sf-modal-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-labelledby", "chg-pw-title");

  backdrop.innerHTML = `
    <div class="sf-modal-card">
      <div class="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 id="chg-pw-title" class="text-lg font-semibold text-dark-green m-0">Ubah password</h3>
          <p class="text-xs text-sf-secondary mt-1 mb-0">
            Masukkan password saat ini dan password baru minimal 8 karakter.
          </p>
        </div>
        <button type="button" data-close-pw class="p-1.5 rounded-lg text-sf-secondary hover:bg-off-white bg-transparent border-0 cursor-pointer" aria-label="Tutup">
          ${ICONS.close}
        </button>
      </div>

      <form id="chg-pw-form" class="space-y-4" novalidate>
        <div id="chg-pw-error" class="hidden px-3.5 py-2.5 rounded-xl bg-sf-error text-sf-error-text text-xs font-medium" role="alert"></div>

        <div>
          <label for="chg-pw-current" class="block text-xs font-medium text-dark-green mb-1.5">Password saat ini</label>
          <input id="chg-pw-current" type="password" class="sf-input" autocomplete="current-password" required />
        </div>
        <div>
          <label for="chg-pw-new" class="block text-xs font-medium text-dark-green mb-1.5">Password baru</label>
          <input id="chg-pw-new" type="password" class="sf-input" placeholder="Minimal 8 karakter" minlength="8" autocomplete="new-password" required />
        </div>
        <div>
          <label for="chg-pw-confirm" class="block text-xs font-medium text-dark-green mb-1.5">Konfirmasi password baru</label>
          <input id="chg-pw-confirm" type="password" class="sf-input" placeholder="Ulangi password baru" minlength="8" autocomplete="new-password" required />
        </div>

        <div class="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" data-close-pw class="sf-btn sf-btn-secondary">Batal</button>
          <button type="submit" id="chg-pw-submit" class="sf-btn sf-btn-primary">Simpan password</button>
        </div>
      </form>
    </div>
  `;

  const closeModal = () => {
    document.removeEventListener("keydown", onEsc);
    backdrop.remove();
  };
  const onEsc = (e) => {
    if (e.key === "Escape") closeModal();
  };

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal();
  });
  backdrop.querySelectorAll("[data-close-pw]").forEach((btn) => {
    btn.addEventListener("click", closeModal);
  });
  document.addEventListener("keydown", onEsc);

  const form = backdrop.querySelector("#chg-pw-form");
  const errEl = backdrop.querySelector("#chg-pw-error");
  const submitBtn = backdrop.querySelector("#chg-pw-submit");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl?.classList.add("hidden");

    const cur = backdrop.querySelector("#chg-pw-current")?.value || "";
    const next = backdrop.querySelector("#chg-pw-new")?.value || "";
    const conf = backdrop.querySelector("#chg-pw-confirm")?.value || "";

    if (!cur) {
      if (errEl) {
        errEl.textContent = "Password saat ini wajib diisi.";
        errEl.classList.remove("hidden");
      }
      return;
    }
    if (next.length < 8) {
      if (errEl) {
        errEl.textContent = "Password baru minimal 8 karakter.";
        errEl.classList.remove("hidden");
      }
      return;
    }
    if (next !== conf) {
      if (errEl) {
        errEl.textContent = "Konfirmasi password baru tidak cocok.";
        errEl.classList.remove("hidden");
      }
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<span class="sf-spinner" aria-hidden="true"></span><span>Menyimpan...</span>`;
    }

    try {
      await changeUserPassword(cur, next);
      showToast("Password berhasil diperbarui.", "success");
      closeModal();
    } catch (err) {
      if (errEl) {
        errEl.textContent = mapAuthError(err);
        errEl.classList.remove("hidden");
      }
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Simpan password";
      }
    }
  });

  document.body.appendChild(backdrop);
  backdrop.querySelector("#chg-pw-current")?.focus();
}

/**
 * Mount Pengaturan view ke App Shell.
 */
export function mount(container) {
  rootEl = container;
  isSaving = false;
  formHydrated = false;

  renderTemplate(container);

  const state = getState();
  hydrateFormFields(state);
  updateDeviceCardUI(state);

  // Bind Aksi
  rootEl.querySelector("#set-save-btn")?.addEventListener("click", handleSaveSettings);
  rootEl.querySelector("#set-reset-thresholds-btn")?.addEventListener("click", () => {
    for (const key of SENSOR_KEYS) {
      const minEl = rootEl.querySelector(`#set-min-${key}`);
      const maxEl = rootEl.querySelector(`#set-max-${key}`);
      if (minEl) minEl.value = String(DEFAULT_THRESHOLDS[key].min);
      if (maxEl) maxEl.value = String(DEFAULT_THRESHOLDS[key].max);
    }
    showErrorBox([]);
    showToast('Nilai default dikembalikan. Klik "Simpan perubahan" untuk menerapkan ke RTDB.', "info");
  });

  rootEl.querySelector("#set-change-password-btn")?.addEventListener("click", openChangePasswordModal);
  rootEl.querySelector("#set-logout-btn")?.addEventListener("click", async () => {
    destroyStore();
    await logoutUser();
  });

  unsubscribeStore = subscribe((nextState, slice) => {
    updateDeviceCardUI(nextState);
    // Hanya re-hydrate jika data awal userProfile / thresholds baru datang saat pertama load
    if (!formHydrated && (slice === "userProfile" || slice === "thresholds")) {
      hydrateFormFields(nextState);
    }
  });

  return { unmount };
}

/**
 * Unmount Pengaturan view.
 */
export function unmount() {
  if (typeof unsubscribeStore === "function") {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  rootEl = null;
}
