/**
 * View 05: Kontrol Irigasi & Nutrisi (`#controls`)
 * Referensi: UiUx/05 - Kontrol Irigrasi & Nutrisi.png, UiUx/00.png & PRD v3.0 (S5, 7.2)
 *
 * Menerapkan pola Device Shadow 4 langkah (Konfirmasi -> Perintah terkirim -> Balasan ESP32
 * -> Status diperbarui), perintah siram berdurasi (1-3 menit), Stop Darurat, timeout 15 detik,
 * guardrails safety_lock, serta placeholder Pemberian Nutrisi (DFRobot SEN0244 monitoring-only).
 */

import {
  WORKSPACE_NAME,
  db,
  ref,
  update,
  push,
  serverTimestamp,
} from "../firebase-config.js";
import {
  GUARDRAILS,
  formatSensorValue,
  tdsToEc,
} from "../config-thresholds.js";
import {
  demoCancelPendingControl,
  demoConfirmPendingControl,
  demoDispatchControl,
  demoToggleOnline,
  getEstimatedServerNow,
  getState,
  isDemoMode,
  subscribe,
} from "../store.js";
import {
  FIGMA_ICONS,
  ICONS,
  escapeHtml,
  formatActivityTimeWIB,
  formatDuration,
  showConfirmModal,
  showPendingCommandModal,
  showTimeoutModal,
  showToast,
} from "../ui-components.js";

let rootEl = null;
let unsubscribeStore = null;
let selectedDurationSec = GUARDRAILS.DEFAULT_MANUAL_DURATION_SECONDS;
let activePendingModal = null;

/**
 * State transaksi Device Shadow yang sedang berjalan.
 * phase: 'idle' | 'confirming' | 'pending' | 'confirmed' | 'error'
 */
let shadowState = {
  phase: "idle",
  message: "Jika balasan belum diterima, status pompa tidak berubah. Timeout 15 detik akan ditampilkan sebagai gagal.",
  commandId: null,
  type: null, // 'PUMP_ON' | 'PUMP_OFF' | 'MODE'
  expectedPump: null,
  expectedMode: null,
  durationSeconds: 0,
  timerId: null,
};

function closeActivePendingModal() {
  if (activePendingModal) {
    activePendingModal.close();
    activePendingModal = null;
  }
}

function clearPendingTimer() {
  if (shadowState.timerId) {
    clearTimeout(shadowState.timerId);
    shadowState.timerId = null;
  }
}

function resetShadowState() {
  clearPendingTimer();
  closeActivePendingModal();
  if (isDemoMode()) {
    demoCancelPendingControl();
  }
  shadowState = {
    phase: "idle",
    message: "Jika balasan belum diterima, status pompa tidak berubah. Timeout 15 detik akan ditampilkan sebagai gagal.",
    commandId: null,
    type: null,
    expectedPump: null,
    expectedMode: null,
    durationSeconds: 0,
    timerId: null,
  };
}

function generateCommandId() {
  return `cmd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function getActorEmail(state) {
  return state.user?.email || state.userProfile?.email || "pengelola@smartfarming.local";
}

function renderTemplate(container) {
  container.innerHTML = `
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p class="sf-eyebrow m-0">DEVICE CONTROL</p>
          <h1 class="text-2xl sm:text-[28px] font-bold text-dark-green tracking-tight mt-1.5 mb-1">
            Kontrol Irigasi &amp; Nutrisi
          </h1>
          <p class="text-sm text-sf-secondary m-0">
            Kendali penuh, dengan konfirmasi di setiap langkah.
          </p>
        </div>
        <button
          type="button"
          id="ctrl-online-pill"
          class="sf-badge sf-badge-muted self-start sm:self-auto border-0 cursor-default"
          title="Status koneksi perangkat ESP32"
        >
          <span id="ctrl-online-dot" class="sf-dot sf-dot-offline"></span>
          <span id="ctrl-online-text">Memeriksa perangkat...</span>
        </button>
      </div>

      <!-- Alert Banner (Safety Lock / Offline — tampil hanya saat Safety Lock agar state offline tetap bersih sesuai Figma) -->
      <div id="ctrl-alert-banner" class="hidden rounded-2xl px-5 py-3.5 border flex items-start gap-3" role="alert">
        <span class="mt-0.5 shrink-0">${ICONS.alert}</span>
        <div class="text-xs sm:text-sm leading-relaxed">
          <strong id="ctrl-alert-title" class="font-semibold block"></strong>
          <span id="ctrl-alert-message"></span>
        </div>
      </div>

      <!-- Mode Sistem (Manual / Otomatis) -->
      <section class="sf-card px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 class="text-[15px] font-semibold text-dark-green m-0">Mode sistem</h2>
          <p id="ctrl-mode-desc" class="text-xs text-sf-secondary mt-1 mb-0">
            Otomatis mengikuti jadwal yang Anda tetapkan.
          </p>
        </div>
        <div class="grid grid-cols-2 items-center p-1 rounded-[10px] bg-off-white w-full sm:w-[296px] shrink-0">
          <button
            type="button"
            id="ctrl-mode-manual-btn"
            data-mode="MANUAL"
            class="h-9 px-4 rounded-[8px] text-xs font-medium border-0 cursor-pointer transition-colors"
          >
            Manual
          </button>
          <button
            type="button"
            id="ctrl-mode-auto-btn"
            data-mode="AUTO"
            class="h-9 px-4 rounded-[8px] text-xs font-semibold border-0 cursor-pointer transition-colors"
          >
            Otomatis
          </button>
        </div>
      </section>

      <!-- Grid 2 Kartu Aktuator -->
      <section class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <!-- Kartu 1: Pompa Air (Aktif) -->
        <article class="sf-card p-6 flex flex-col justify-between gap-5 min-h-[348px]">
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-lg font-semibold text-dark-green m-0">Pompa air</h2>
            <span id="ctrl-pump-confirm-badge" class="sf-badge sf-badge-muted">Menunggu</span>
          </div>

          <div class="flex items-center gap-6 py-2">
            <div
              id="ctrl-pump-icon-wrap"
              class="w-16 h-16 flex items-center justify-center shrink-0"
            >
              ${FIGMA_ICONS.pumpDrop}
            </div>
            <div>
              <div id="ctrl-pump-state-text" class="text-[40px] leading-tight font-semibold text-dark-green tracking-tight sf-tabular">
                OFF
              </div>
              <p id="ctrl-pump-state-sub" class="text-xs text-sf-secondary mt-1 mb-0">
                Pompa sedang tidak beroperasi
              </p>
            </div>
          </div>

          <div class="space-y-4">
            <div class="flex items-center justify-between gap-3">
              <label for="ctrl-duration-select" class="text-xs text-sf-secondary font-normal">
                Durasi penyiraman manual
              </label>
              <select
                id="ctrl-duration-select"
                class="sf-select !w-auto !rounded-[13px] !border-transparent !bg-off-white text-[11px] py-1.5 pl-3 pr-7 font-medium text-dark-green"
              >
                <option value="60">1 menit</option>
                <option value="120" selected>2 menit</option>
                <option value="180">3 menit</option>
              </select>
            </div>

            <div class="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                id="ctrl-pump-action-btn"
                class="sf-btn sf-btn-primary w-full h-11 rounded-[10px] text-[13px]"
              >
                Siram 2 menit
              </button>
              <button
                type="button"
                id="ctrl-pump-stop-btn"
                class="hidden sf-btn sf-btn-primary w-full h-11 rounded-[10px] text-[13px]"
              >
                Hentikan pompa
              </button>
            </div>

            <p id="ctrl-pump-footnote" class="text-[11px] text-sf-secondary m-0">
              Perintah sekali jalan. Mode otomatis tetap aktif.
            </p>
          </div>
        </article>

        <!-- Kartu 2: Pemberian Nutrisi (Placeholder Fase 1 sesuai Figma) -->
        <article class="sf-card p-6 flex flex-col justify-between gap-5 min-h-[348px]">
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-lg font-semibold text-dark-green m-0">Pemberian nutrisi</h2>
            <span class="sf-badge bg-off-white text-sf-secondary font-medium">Belum tersedia</span>
          </div>

          <div class="space-y-2.5 py-2">
            <h3 class="text-[22px] font-semibold text-dark-green m-0 tracking-tight">
              Perangkat belum terpasang
            </h3>
            <p class="text-[13px] text-sf-secondary m-0 leading-relaxed max-w-md">
              Hubungkan pompa nutrisi dan sensor pendukung untuk mengaktifkan kontrol dosis yang aman.
            </p>
            <p id="ctrl-tds-summary" class="hidden text-xs text-forest font-medium pt-1 m-0 sf-tabular"></p>
          </div>

          <div class="space-y-4">
            <button
              type="button"
              disabled
              class="sf-btn sf-btn-primary w-full h-11 rounded-[10px] text-[13px]"
            >
              Nutrisi tidak tersedia
            </button>
            <p class="text-[11px] text-sf-secondary m-0">
              AI tidak menentukan dosis tanpa data pendukung.
            </p>
          </div>
        </article>
      </section>

      <!-- Panel Device Shadow 4 Langkah -->
      <section class="sf-card-soft px-6 py-4 space-y-3">
        <div class="flex items-center justify-between gap-3 flex-wrap">
          <h2 class="text-base font-semibold text-forest m-0">Kontrol yang dapat Anda percaya</h2>
          <span id="ctrl-shadow-pill" class="text-[11px] font-medium text-forest/80"></span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div id="ctrl-step-1" class="sf-step-item text-[13px] font-medium text-forest">
            <span class="sf-step-num">1</span>
            <span>Konfirmasi Anda</span>
          </div>
          <div id="ctrl-step-2" class="sf-step-item text-[13px] font-medium text-forest">
            <span class="sf-step-num">2</span>
            <span>Perintah terkirim</span>
          </div>
          <div id="ctrl-step-3" class="sf-step-item text-[13px] font-medium text-forest">
            <span class="sf-step-num">3</span>
            <span>Balasan ESP32</span>
          </div>
          <div id="ctrl-step-4" class="sf-step-item text-[13px] font-medium text-forest">
            <span class="sf-step-num">4</span>
            <span>Status diperbarui</span>
          </div>
        </div>

        <p id="ctrl-shadow-msg" class="text-[11px] text-forest m-0">
          Jika balasan belum diterima, status pompa tidak berubah. Timeout akan ditampilkan sebagai gagal.
        </p>
      </section>

      <!-- Tabel Aktivitas Terakhir -->
      <section class="sf-card p-6">
        <div class="flex items-center justify-between gap-3 mb-3">
          <h2 class="text-base font-semibold text-dark-green m-0">Aktivitas terakhir</h2>
          <button
            type="button"
            id="ctrl-view-history-btn"
            class="text-xs font-medium text-forest hover:text-dark-green bg-transparent border-0 p-0 cursor-pointer"
          >
            Lihat semua riwayat &rarr;
          </button>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="text-[11px] font-normal text-sf-secondary">
                <th class="py-2 pr-4 font-normal">Waktu</th>
                <th class="py-2 pr-4 font-normal">Perintah</th>
                <th class="py-2 pr-4 font-normal">Mode</th>
                <th class="py-2 font-normal">Balasan perangkat</th>
              </tr>
            </thead>
            <tbody id="ctrl-activity-tbody" class="divide-y divide-sf-border/60 text-xs"></tbody>
          </table>
        </div>
      </section>

      <p id="ctrl-page-footer" class="text-[10px] text-sf-secondary m-0">
        Kontrol perangkat menggunakan pola Device Shadow. Kontrol diblokir saat perangkat offline.
      </p>
    </div>
  `;
}

function updateStepBarUI() {
  if (!rootEl) return;
  const s1 = rootEl.querySelector("#ctrl-step-1");
  const s2 = rootEl.querySelector("#ctrl-step-2");
  const s3 = rootEl.querySelector("#ctrl-step-3");
  const s4 = rootEl.querySelector("#ctrl-step-4");
  const pill = rootEl.querySelector("#ctrl-shadow-pill");
  const msgEl = rootEl.querySelector("#ctrl-shadow-msg");

  const steps = [s1, s2, s3, s4];
  steps.forEach((el) => {
    if (el) el.className = "sf-step-item";
  });

  switch (shadowState.phase) {
    case "confirming":
      s1?.classList.add("is-active");
      if (pill) pill.textContent = "Menunggu konfirmasi pengguna";
      break;
    case "pending":
      s1?.classList.add("is-done");
      s2?.classList.add("is-done");
      s3?.classList.add("is-active");
      if (pill) pill.textContent = "Menunggu balasan ESP32 (maks 15 dtk)...";
      break;
    case "confirmed":
      steps.forEach((el) => el?.classList.add("is-done"));
      if (pill) pill.textContent = "Terkonfirmasi ESP32";
      break;
    case "error":
      s1?.classList.add("is-done");
      s2?.classList.add("is-done");
      s3?.classList.add("is-error");
      if (pill) pill.textContent = "Gagal / Timeout";
      break;
    default:
      if (pill) pill.textContent = "Device Shadow aktif";
      break;
  }

  if (msgEl) {
    msgEl.textContent = shadowState.message;
    msgEl.className =
      shadowState.phase === "error"
        ? "text-xs text-sf-error-text font-medium m-0"
        : "text-xs text-forest/90 m-0";
  }
}

function updateActivityTable(logs) {
  const tbody = rootEl?.querySelector("#ctrl-activity-tbody");
  if (!tbody) return;

  const recent = (logs || []).slice(0, 8);
  if (recent.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4" class="py-6 text-center text-xs text-sf-muted">
          Belum ada catatan aktivitas penyiraman. Jalankan perintah pompa untuk melihat log terkonfirmasi.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = recent
    .map((item) => {
      const actionText =
        item.action === "ON"
          ? `Penyiraman${item.duration_seconds ? ` · ${formatDuration(item.duration_seconds)}` : ""}`
          : "Pompa dimatikan";
      const modeText =
        item.trigger === "AUTO"
          ? "Otomatis"
          : item.trigger === "SAFETY_LOCK"
            ? "Safety Lock"
            : "Manual";
      const statusText =
        item.trigger === "SAFETY_LOCK"
          ? `<span class="text-sf-error-text font-medium">Dihentikan paksa · Safety Lock</span>`
          : item.confirmed !== false
            ? `<span class="text-forest font-medium">Selesai · dikonfirmasi ESP32</span>`
            : `<span class="text-sf-warning-text font-medium">Menunggu konfirmasi</span>`;

      return `
        <tr>
          <td class="py-3 pr-4 text-xs font-medium text-dark-green sf-tabular whitespace-nowrap">
            ${escapeHtml(formatActivityTimeWIB(item.timestamp))}
          </td>
          <td class="py-3 pr-4 text-xs font-medium text-dark-green whitespace-nowrap">
            ${escapeHtml(actionText)}
          </td>
          <td class="py-3 pr-4 text-xs font-medium text-dark-green whitespace-nowrap">
            ${escapeHtml(modeText)}
          </td>
          <td class="py-3 text-xs whitespace-nowrap">${statusText}</td>
        </tr>
      `;
    })
    .join("");
}

function updateControlsUI(state) {
  if (!rootEl) return;
  const nowMs = getEstimatedServerNow();
  const isOnline = Boolean(state.isOnline);
  const actuator = state.actuatorStatus || {};
  const pumpOn = Boolean(actuator.irrigation_pump);
  const safetyLocked = Boolean(actuator.safety_lock);
  const activeMode = actuator.active_mode || state.controls?.mode || "AUTO";
  const isPending = shadowState.phase === "pending";

  // Header Online Badge (pada Mode Demo dapat diklik untuk uji state ESP32 Offline)
  const onlinePill = rootEl.querySelector("#ctrl-online-pill");
  const onlineDot = rootEl.querySelector("#ctrl-online-dot");
  const onlineText = rootEl.querySelector("#ctrl-online-text");
  if (onlinePill && onlineDot && onlineText) {
    const demoCursor = isDemoMode() ? "cursor-pointer hover:opacity-90" : "cursor-default";
    onlinePill.className = `sf-badge ${isOnline ? "sf-badge-normal" : "sf-badge-normal"} self-start sm:self-auto border-0 ${demoCursor}`;
    onlineDot.className = `sf-dot ${isOnline ? "sf-dot-online" : "sf-dot-offline"}`;
    onlineText.textContent = isOnline ? "ESP32 Online" : "ESP32 Offline";
    if (isDemoMode()) {
      onlinePill.title = "Klik untuk simulasi ESP32 Online / Offline";
    }
  }

  // Alert Banner (hanya untuk Safety Lock; state offline direfleksikan langsung pada kartu pompa sesuai Figma 2:17588)
  const alertBanner = rootEl.querySelector("#ctrl-alert-banner");
  const alertTitle = rootEl.querySelector("#ctrl-alert-title");
  const alertMsg = rootEl.querySelector("#ctrl-alert-message");
  if (alertBanner && alertTitle && alertMsg) {
    if (safetyLocked) {
      const cooldownUntil = Number(actuator.cooldown_until) || 0;
      const remainSec = Math.max(0, Math.ceil((cooldownUntil - nowMs) / 1000));
      alertBanner.className =
        "rounded-2xl px-5 py-3.5 border flex items-start gap-3 bg-sf-error border-[#F5C6C0] text-sf-error-text";
      alertTitle.textContent = "Safety Lock Aktif — Cooldown berjalan";
      alertMsg.textContent =
        remainSec > 0
          ? `Pompa mencapai batas maksimum 180 detik dan dimatikan otomatis. Tombol penyiraman dibuka kembali dalam ${formatDuration(remainSec)}.`
          : "Pompa mencapai batas maksimum 180 detik. Menunggu masa cooldown 5 menit selesai sebelum perintah ON diizinkan kembali.";
    } else {
      alertBanner.classList.add("hidden");
    }
  }

  // Toggle Mode Sistem
  const manualBtn = rootEl.querySelector("#ctrl-mode-manual-btn");
  const autoBtn = rootEl.querySelector("#ctrl-mode-auto-btn");
  const modeDesc = rootEl.querySelector("#ctrl-mode-desc");
  if (manualBtn && autoBtn) {
    const modeDisabled = !isOnline || isPending;
    manualBtn.disabled = modeDisabled;
    autoBtn.disabled = modeDisabled;

    manualBtn.className =
      activeMode === "MANUAL"
        ? "h-9 px-4 rounded-[8px] text-xs font-semibold border-0 cursor-pointer transition-colors bg-forest text-white disabled:opacity-75"
        : "h-9 px-4 rounded-[8px] text-xs font-medium border-0 cursor-pointer transition-colors bg-transparent text-sf-secondary hover:text-dark-green disabled:opacity-50";

    autoBtn.className =
      activeMode === "AUTO"
        ? "h-9 px-4 rounded-[8px] text-xs font-semibold border-0 cursor-pointer transition-colors bg-forest text-white disabled:opacity-75"
        : "h-9 px-4 rounded-[8px] text-xs font-medium border-0 cursor-pointer transition-colors bg-transparent text-sf-secondary hover:text-dark-green disabled:opacity-50";
  }
  if (modeDesc) {
    modeDesc.textContent =
      activeMode === "AUTO"
        ? "Otomatis mengikuti jadwal yang Anda tetapkan."
        : "Manual: jalankan setiap penyiraman setelah konfirmasi.";
  }

  // Kartu Pompa Air
  const confirmBadge = rootEl.querySelector("#ctrl-pump-confirm-badge");
  const iconWrap = rootEl.querySelector("#ctrl-pump-icon-wrap");
  const stateText = rootEl.querySelector("#ctrl-pump-state-text");
  const stateSub = rootEl.querySelector("#ctrl-pump-state-sub");
  const durationSelect = rootEl.querySelector("#ctrl-duration-select");
  const actionBtn = rootEl.querySelector("#ctrl-pump-action-btn");
  const stopBtn = rootEl.querySelector("#ctrl-pump-stop-btn");
  const footnoteEl = rootEl.querySelector("#ctrl-pump-footnote");

  if (confirmBadge) {
    if (isPending) {
      confirmBadge.className = "sf-badge sf-badge-warning";
      confirmBadge.textContent = "Menunggu ESP32...";
    } else if (safetyLocked) {
      confirmBadge.className = "sf-badge sf-badge-critical";
      confirmBadge.textContent = "Safety Lock";
    } else if (!isOnline) {
      confirmBadge.className = "sf-badge sf-badge-normal";
      confirmBadge.textContent = "Status terakhir";
    } else {
      confirmBadge.className = "sf-badge sf-badge-normal";
      confirmBadge.textContent = "Terkonfirmasi";
    }
  }

  if (iconWrap) {
    iconWrap.className = "w-16 h-16 flex items-center justify-center shrink-0";
  }

  if (stateText) stateText.textContent = pumpOn ? "ON" : "OFF";
  if (stateSub) {
    if (safetyLocked) {
      stateSub.textContent = "Pompa terkunci sementara (Safety Lock)";
    } else if (pumpOn) {
      const rem = Number(actuator.remaining_seconds) || 0;
      stateSub.textContent = isDemoMode()
        ? "Menyiram · balasan ESP32 diterima (demo)"
        : rem > 0
          ? `Menyiram · balasan ESP32 diterima (sisa ${formatDuration(rem)})`
          : "Menyiram · balasan ESP32 diterima";
    } else {
      stateSub.textContent = "Pompa sedang tidak beroperasi";
    }
  }

  if (durationSelect) {
    durationSelect.disabled = !isOnline || isPending || pumpOn || safetyLocked;
  }

  if (actionBtn && stopBtn) {
    const minutesLabel = formatDuration(selectedDurationSec);
    if (!isOnline) {
      stopBtn.classList.add("hidden");
      actionBtn.classList.remove("hidden");
      actionBtn.disabled = true;
      actionBtn.textContent = "Kontrol dinonaktifkan";
    } else if (pumpOn) {
      actionBtn.classList.add("hidden");
      stopBtn.classList.remove("hidden");
      stopBtn.disabled = isPending;
      stopBtn.innerHTML =
        isPending && shadowState.type === "PUMP_OFF"
          ? `<span class="sf-spinner" aria-hidden="true"></span><span>Menunggu konfirmasi perangkat...</span>`
          : "Hentikan pompa";
    } else {
      stopBtn.classList.add("hidden");
      actionBtn.classList.remove("hidden");
      actionBtn.disabled = safetyLocked || isPending;
      actionBtn.innerHTML =
        isPending && shadowState.type === "PUMP_ON"
          ? `<span class="sf-spinner" aria-hidden="true"></span><span>Menunggu konfirmasi perangkat...</span>`
          : `Siram ${escapeHtml(minutesLabel)}`;
    }
  }

  if (footnoteEl) {
    if (safetyLocked) {
      footnoteEl.textContent =
        "Safety Lock aktif — tombol siram dinonaktifkan sampai cooldown 300 detik selesai.";
    } else if (!isOnline) {
      footnoteEl.textContent = `Offline: status terakhir ${pumpOn ? "ON" : "OFF"}, bukan status aktual.`;
    } else {
      footnoteEl.textContent =
        activeMode === "AUTO"
          ? "Perintah sekali jalan. Mode otomatis tetap aktif."
          : "Perintah sekali jalan. Mode manual aktif setelah konfirmasi.";
    }
  }

  // Ringkasan TDS opsional (hanya tampil halus di live mode jika tersedia)
  const tdsSummary = rootEl.querySelector("#ctrl-tds-summary");
  if (tdsSummary) {
    if (!isDemoMode() && state.sensors) {
      const tdsText = formatSensorValue("tds", state.sensors.tds);
      const ecVal = tdsToEc(Number(state.sensors.tds));
      tdsSummary.textContent = `Sensor TDS aktif: ${tdsText} ppm${ecVal !== null ? ` · EC ${ecVal.toFixed(2)} mS/cm` : ""}`;
      tdsSummary.classList.remove("hidden");
    } else {
      tdsSummary.classList.add("hidden");
    }
  }

  const footerEl = rootEl.querySelector("#ctrl-page-footer");
  if (footerEl) {
    footerEl.textContent = isDemoMode()
      ? "SIMULASI UI • Tidak mengirim perintah ke perangkat nyata. Klik status ESP32 di kanan atas untuk simulasi Offline."
      : "Kontrol perangkat menggunakan pola Device Shadow. Kontrol diblokir saat perangkat offline.";
  }

  updateStepBarUI();
  updateActivityTable(state.activityLogs);
}

/**
 * Mengevaluasi apakah balasan dari `actuator_status` sudah mengonfirmasi perintah pending.
 */
async function checkPendingConfirmation(state) {
  if (shadowState.phase !== "pending" || !shadowState.commandId) return;
  const actuator = state.actuatorStatus;
  if (!actuator) return;

  const commandMatched = actuator.last_command_id === shadowState.commandId;
  const modeMatched =
    shadowState.type === "MODE" && actuator.active_mode === shadowState.expectedMode;

  if (!commandMatched && !modeMatched) return;

  const completedCmd = { ...shadowState };
  clearPendingTimer();
  closeActivePendingModal();

  // Cek jika perangkat menolak perintah ON karena safety_lock
  if (completedCmd.type === "PUMP_ON" && actuator.safety_lock && !actuator.irrigation_pump) {
    shadowState.phase = "error";
    shadowState.message =
      "Perintah ditolak ESP32 karena Safety Lock sedang aktif (masa cooldown berjalan).";
    updateControlsUI(state);
    showToast(shadowState.message, "error");
    return;
  }

  shadowState.phase = "confirmed";
  shadowState.commandId = null;

  if (completedCmd.type === "PUMP_ON") {
    shadowState.message = `ESP32 mengonfirmasi penyiraman selama ${formatDuration(
      completedCmd.durationSeconds
    )}. Status pompa diperbarui ke ON.`;
    showToast("Pompa berhasil dinyalakan dan dikonfirmasi ESP32.", "success");
    await recordManualActivityLog(state, "ON", completedCmd.durationSeconds);
  } else if (completedCmd.type === "PUMP_OFF") {
    shadowState.message = "ESP32 mengonfirmasi penghentian pompa. Status pompa diperbarui ke OFF.";
    showToast("Pompa berhasil dihentikan (Stop Darurat terkonfirmasi).", "success");
    await recordManualActivityLog(state, "OFF", 0);
  } else if (completedCmd.type === "MODE") {
    const label = completedCmd.expectedMode === "AUTO" ? "Otomatis" : "Manual";
    shadowState.message = `Mode sistem berhasil diubah ke ${label} dan dikonfirmasi ESP32.`;
    showToast(`Mode sistem beralih ke ${label}.`, "success");
  }

  updateControlsUI(state);
}

async function recordManualActivityLog(state, action, durationSeconds) {
  if (isDemoMode()) return;
  try {
    await push(ref(db, "activity_logs"), {
      actuator: "irrigation_pump",
      action,
      duration_seconds: durationSeconds,
      trigger: "MANUAL",
      actor: getActorEmail(state),
      confirmed: true,
      timestamp: serverTimestamp(),
    });
  } catch (err) {
    console.warn("[Controls] Gagal mencatat activity_logs manual:", err);
  }
}

async function handleCommandTimeout(commandId, showModal = true) {
  if (shadowState.phase !== "pending" || shadowState.commandId !== commandId) return;
  clearPendingTimer();
  closeActivePendingModal();
  if (isDemoMode()) {
    demoCancelPendingControl();
  }
  shadowState.phase = "error";
  shadowState.commandId = null;
  shadowState.timerId = null;
  shadowState.message =
    "Timeout 15 detik: ESP32 tidak mengirim konfirmasi. Status pompa dikembalikan ke kondisi aktual terakhir.";
  updateControlsUI(getState());
  showToast("Perangkat tidak merespons dalam 15 detik.", "error", 5000);
  if (showModal) {
    await showTimeoutModal();
  }
}

async function dispatchControlCommand({ type, payload, expectedPump = null, expectedMode = null, durationSeconds = 0 }) {
  const state = getState();
  if (!state.isOnline) {
    showToast("Perangkat ESP32 sedang OFFLINE. Perintah dibatalkan.", "warning");
    return;
  }

  clearPendingTimer();
  closeActivePendingModal();
  const commandId = generateCommandId();
  const isPumpCommand = type === "PUMP_ON" || type === "PUMP_OFF";
  const currentPumpStatus = state.actuatorStatus?.irrigation_pump ? "ON" : "OFF";

  shadowState = {
    phase: "pending",
    message: "Perintah terkirim ke Firebase RTDB. Menunggu balasan konfirmasi dari ESP32...",
    commandId,
    type,
    expectedPump,
    expectedMode,
    durationSeconds,
    timerId: isDemoMode() && isPumpCommand
      ? null
      : setTimeout(() => {
          handleCommandTimeout(commandId, isPumpCommand);
        }, GUARDRAILS.PENDING_TIMEOUT_MS),
  };

  updateControlsUI(state);

  if (isPumpCommand) {
    activePendingModal = showPendingCommandModal({
      currentStatus: currentPumpStatus,
      isDemo: isDemoMode(),
      onSimulateReply: () => {
        demoConfirmPendingControl();
      },
      onSimulateTimeout: () => {
        handleCommandTimeout(commandId, true);
      },
    });
  }

  if (isDemoMode()) {
    demoDispatchControl(payload, commandId, { autoConfirm: !isPumpCommand });
    return;
  }

  try {
    await update(ref(db, "controls"), {
      ...payload,
      command_id: commandId,
      updated_by: getActorEmail(state),
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    clearPendingTimer();
    closeActivePendingModal();
    shadowState.phase = "error";
    shadowState.commandId = null;
    shadowState.message = `Gagal mengirim perintah ke Firebase: ${err?.message || "kesalahan jaringan"}.`;
    updateControlsUI(getState());
    showToast("Gagal menulis perintah ke Firebase RTDB.", "error");
  }
}

async function handleWateringClick() {
  const state = getState();
  if (!state.isOnline || state.actuatorStatus?.safety_lock || shadowState.phase === "pending") {
    return;
  }

  const durationSec = Math.min(
    GUARDRAILS.MAX_MANUAL_DURATION_SECONDS,
    Math.max(GUARDRAILS.MIN_MANUAL_DURATION_SECONDS, Number(selectedDurationSec) || 120)
  );
  const workspaceName = state.device?.name || WORKSPACE_NAME;

  shadowState.phase = "confirming";
  shadowState.message = "Menunggu konfirmasi Anda sebelum mengirim perintah ke perangkat.";
  updateStepBarUI();

  const confirmed = await showConfirmModal({
    eyebrow: "SIRAM KEBUN",
    title: "Jalankan pompa air?",
    description: [
      `Kirim perintah penyiraman manual selama ${formatDuration(durationSec)}`,
      `ke ESP32-01 di ${workspaceName}.`,
    ],
    safetyNote: [
      "Status tidak berubah sebelum balasan ESP32.",
      isDemoMode()
        ? "Ini simulasi UI, bukan perintah ke perangkat nyata."
        : "Perintah dikirim ke Firebase RTDB dan dibatasi guardrail keselamatan.",
    ],
    confirmLabel: "Ya, kirim perintah",
    cancelLabel: "Batal",
  });

  if (!confirmed) {
    resetShadowState();
    updateControlsUI(getState());
    return;
  }

  await dispatchControlCommand({
    type: "PUMP_ON",
    expectedPump: true,
    durationSeconds: durationSec,
    payload: {
      irrigation_pump: true,
      duration_seconds: durationSec,
    },
  });
}

async function handleEmergencyStop() {
  const state = getState();
  if (!state.isOnline || shadowState.phase === "pending") return;

  shadowState.phase = "confirming";
  shadowState.message = "Menunggu konfirmasi Anda sebelum mengirim perintah hentikan pompa.";
  updateStepBarUI();

  const confirmed = await showConfirmModal({
    eyebrow: "HENTIKAN IRIGASI",
    title: "Hentikan pompa air?",
    description: [
      "Kirim perintah OFF ke ESP32-01. Status tetap ON",
      "sampai balasan perangkat diterima.",
    ],
    safetyNote: [
      "Status tidak berubah sebelum balasan ESP32.",
      isDemoMode()
        ? "Ini simulasi UI, bukan perintah ke perangkat nyata."
        : "Perintah OFF dikirim ke Firebase RTDB sampai balasan diterima.",
    ],
    confirmLabel: "Ya, hentikan pompa",
    cancelLabel: "Batal",
  });

  if (!confirmed) {
    resetShadowState();
    updateControlsUI(getState());
    return;
  }

  await dispatchControlCommand({
    type: "PUMP_OFF",
    expectedPump: false,
    durationSeconds: 0,
    payload: {
      irrigation_pump: false,
      duration_seconds: 0,
    },
  });
}

async function handleModeSwitch(nextMode) {
  const state = getState();
  const currentMode = state.actuatorStatus?.active_mode || state.controls?.mode || "AUTO";
  if (!state.isOnline || shadowState.phase === "pending" || nextMode === currentMode) return;

  await dispatchControlCommand({
    type: "MODE",
    expectedMode: nextMode,
    payload: { mode: nextMode },
  });
}

/**
 * Mount Kontrol Irigasi & Nutrisi view ke App Shell.
 */
export function mount(container, { navigateTo }) {
  rootEl = container;
  resetShadowState();
  renderTemplate(container);

  const durationSelect = rootEl.querySelector("#ctrl-duration-select");
  if (durationSelect) {
    durationSelect.value = String(selectedDurationSec);
    durationSelect.addEventListener("change", () => {
      selectedDurationSec = Number(durationSelect.value) || GUARDRAILS.DEFAULT_MANUAL_DURATION_SECONDS;
      updateControlsUI(getState());
    });
  }

  rootEl.querySelector("#ctrl-online-pill")?.addEventListener("click", () => {
    if (isDemoMode()) {
      demoToggleOnline();
    }
  });
  rootEl.querySelector("#ctrl-pump-action-btn")?.addEventListener("click", handleWateringClick);
  rootEl.querySelector("#ctrl-pump-stop-btn")?.addEventListener("click", handleEmergencyStop);
  rootEl.querySelector("#ctrl-mode-manual-btn")?.addEventListener("click", () => handleModeSwitch("MANUAL"));
  rootEl.querySelector("#ctrl-mode-auto-btn")?.addEventListener("click", () => handleModeSwitch("AUTO"));
  rootEl.querySelector("#ctrl-view-history-btn")?.addEventListener("click", () => navigateTo("history"));

  updateControlsUI(getState());

  unsubscribeStore = subscribe((nextState, slice) => {
    if (slice === "actuatorStatus") {
      checkPendingConfirmation(nextState);
    }
    updateControlsUI(nextState);
  });

  return { unmount };
}

/**
 * Unmount Kontrol view: bersihkan pending timeout & subscriber.
 */
export function unmount() {
  resetShadowState();
  if (typeof unsubscribeStore === "function") {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  rootEl = null;
}
