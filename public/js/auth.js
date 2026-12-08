/**
 * Modul Autentikasi, Registrasi, Lupa Password, Ubah Password & Route Guard
 * Referensi: PRD v3.0 (S1, S2, S9) & UiUx/01 - Login, UiUx/02 - Register
 */

import {
  auth,
  db,
  isFirebaseConfigured,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  signOut,
  ref,
  get,
  set,
} from "./firebase-config.js";
import {
  BOTANICAL_ILLUSTRATION_SVG,
  ICONS,
  escapeHtml,
  showToast,
} from "./ui-components.js";

const DEFAULT_USER_ROLE = "Pengelola kebun";
const DEFAULT_NOTIFICATION_PREFS = {
  sensor_alert: true,
  device_offline: true,
  irrigation_activity: true,
};

// Flag untuk mencegah redirect prematur dari onAuthStateChanged saat proses registrasi menyimpan profil ke RTDB
let isRegisteringInProgress = false;

/**
 * Memetakan kode error Firebase Auth ke pesan Bahasa Indonesia yang jelas bagi pengguna.
 * @param {unknown} error
 * @returns {string}
 */
export function mapAuthError(error) {
  const code = error?.code || "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Email atau password salah. Periksa kembali data masuk Anda.";
    case "auth/invalid-email":
      return "Format alamat email tidak valid.";
    case "auth/email-already-in-use":
      return "Email ini sudah terdaftar. Silakan masuk atau gunakan email lain.";
    case "auth/weak-password":
      return "Password terlalu lemah. Gunakan minimal 8 karakter.";
    case "auth/missing-password":
      return "Password wajib diisi.";
    case "auth/too-many-requests":
      return "Terlalu banyak percobaan gagal. Tunggu beberapa saat lalu coba lagi.";
    case "auth/network-request-failed":
      return "Gagal terhubung ke server. Periksa koneksi internet Anda.";
    case "auth/user-disabled":
      return "Akun ini sedang dinonaktifkan. Hubungi pengelola sistem.";
    case "auth/requires-recent-login":
      return "Demi keamanan, silakan logout lalu login kembali sebelum mengubah password.";
    case "auth/operation-not-allowed":
      return "Metode login Email/Password belum diaktifkan di Firebase Console.";
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
      return "Konfigurasi Firebase API Key belum valid. Periksa public/js/firebase-config.js.";
    default:
      return error?.message || "Terjadi kesalahan autentikasi. Silakan coba lagi.";
  }
}

/**
 * Validasi input form Login di sisi klien.
 */
export function validateLoginInput(email, password) {
  const cleanEmail = String(email || "").trim();
  const cleanPassword = String(password || "");
  if (!cleanEmail) return "Alamat email wajib diisi.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return "Format alamat email tidak valid.";
  if (!cleanPassword) return "Password wajib diisi.";
  return null;
}

/**
 * Validasi input form Register di sisi klien.
 */
export function validateRegisterInput({ name, email, password, confirmPassword }) {
  const cleanName = String(name || "").trim();
  const cleanEmail = String(email || "").trim();
  const cleanPassword = String(password || "");
  const cleanConfirm = String(confirmPassword || "");

  if (cleanName.length < 2) return "Nama lengkap minimal 2 karakter.";
  if (!cleanEmail) return "Alamat email wajib diisi.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return "Format alamat email tidak valid.";
  if (cleanPassword.length < 8) return "Password minimal 8 karakter.";
  if (cleanPassword !== cleanConfirm) return "Konfirmasi password tidak cocok.";
  return null;
}

/**
 * Memastikan profil user tersedia di node RTDB `users/{uid}`.
 * @param {import("firebase/auth").User} user
 * @param {string} [overrideName]
 */

export async function ensureUserProfileInRTDB(user, overrideName) {
  if (!user?.uid) return null;
  const userRef = ref(db, `users/${user.uid}`);
  try {
    const snap = await get(userRef);
    if (snap.exists()) {
      return snap.val();
    }
    const fallbackName =
      (overrideName || user.displayName || user.email?.split("@")[0] || "Pengelola Kebun").trim();
    const profile = {
      name: fallbackName,
      email: user.email || "",
      role: DEFAULT_USER_ROLE,
      notification_prefs: { ...DEFAULT_NOTIFICATION_PREFS },
    };
    await set(userRef, profile);
    return profile;
  } catch (err) {
    console.warn("[Auth] Gagal sinkronisasi profil users/{uid}:", err);
    return null;
  }
}

/**
 * Login menggunakan Email & Password.
 */
export async function loginWithEmail(email, password) {
  if (!isFirebaseConfigured()) {
    throw new Error("Konfigurasi Firebase belum diisi pada public/js/firebase-config.js.");
  }
  const cleanEmail = String(email || "").trim();
  const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
  await ensureUserProfileInRTDB(credential.user);
  return credential.user;
}

/**
 * Registrasi akun baru, simpan displayName di Auth, dan inisialisasi node `users/{uid}` di RTDB.
 */

export async function registerWithEmail({ name, email, password }) {
  if (!isFirebaseConfigured()) {
    throw new Error("Konfigurasi Firebase belum diisi pada public/js/firebase-config.js.");
  }
  const cleanName = String(name || "").trim();
  const cleanEmail = String(email || "").trim();

  isRegisteringInProgress = true;
  try {
    const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
    const user = credential.user;
    await updateProfile(user, { displayName: cleanName });
    await ensureUserProfileInRTDB(user, cleanName);
    return user;
  } finally {
    isRegisteringInProgress = false;
  }
}

/**
 * Mengirim email reset password via Firebase Auth.
 */
export async function requestPasswordReset(email) {
  if (!isFirebaseConfigured()) {
    throw new Error("Konfigurasi Firebase belum diisi pada public/js/firebase-config.js.");
  }
  const cleanEmail = String(email || "").trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error("Masukkan alamat email yang valid terlebih dahulu.");
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

/**
 * Mengubah password pengguna yang sedang login (dipakai pada Layar 09 - Pengaturan).
 */
export async function changeUserPassword(currentPassword, newPassword) {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error("Sesi pengguna tidak ditemukan. Silakan login kembali.");
  }
  if (!currentPassword) {
    throw new Error("Password saat ini wajib diisi.");
  }
  if (String(newPassword || "").length < 8) {
    throw new Error("Password baru minimal 8 karakter.");
  }
  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, newPassword);
}

/**
 * Logout dan arahkan ke halaman Login.
 */
export async function logoutUser() {
  try {
    sessionStorage.removeItem("sf_demo_mode");
  } catch {
    // ignore storage errors
  }
  try {
    if (isFirebaseConfigured()) {
      await signOut(auth);
    }
  } finally {
    window.location.replace("index.html");
  }
}

/**
 * Route Guard untuk halaman publik (index.html & register.html).
 * Jika pengguna sudah login, arahkan langsung ke dashboard.html.
 */
export function guardPublicAuthPage() {
  if (!isFirebaseConfigured()) return () => {};
  return onAuthStateChanged(auth, (user) => {
    if (user && !isRegisteringInProgress) {
      window.location.replace("dashboard.html");
    }
  });
}

/**
 * Route Guard untuk halaman terproteksi (dashboard.html).
 * Jika pengguna belum login, arahkan langsung ke index.html.
 * @param {(user: import("firebase/auth").User) => void} onAuthenticated
 */
export function guardProtectedPage(onAuthenticated) {
  const params = new URLSearchParams(window.location.search);
  const explicitDemo = params.get("demo") === "1";
  const wantsDemo = explicitDemo || (!isFirebaseConfigured() && sessionStorage.getItem("sf_demo_mode") === "1");

  if (wantsDemo) {
    try {
      sessionStorage.setItem("sf_demo_mode", "1");
    } catch {
      // ignore storage errors
    }
    if (typeof onAuthenticated === "function") {
      onAuthenticated({
        uid: "demo_budi",
        displayName: "Budi Santoso",
        email: "budi@kebuncabai.id",
        isDemo: true,
      });
    }
    return () => {};
  }

  if (!isFirebaseConfigured()) {
    window.location.replace("index.html");
    return () => {};
  }
  let initialized = false;
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.replace("index.html");
      return;
    }
    if (!initialized) {
      initialized = true;
      await ensureUserProfileInRTDB(user);
      if (typeof onAuthenticated === "function") {
        onAuthenticated(user);
      }
    }
  });
}

/* ==========================================================================
   Helper UI untuk Halaman Auth (index.html & register.html)
   ========================================================================== */

function mountSharedAuthVisuals() {
  const illusEl = document.getElementById("botanical-illustration");
  if (illusEl) {
    illusEl.innerHTML = BOTANICAL_ILLUSTRATION_SVG;
  }

  const brandIconEl = document.getElementById("brand-leaf-icon");
  if (brandIconEl) {
    brandIconEl.innerHTML = ICONS.leaf;
  }

  // Tampilkan banner pengingat jika firebase-config.js masih menggunakan placeholder
  const configBanner = document.getElementById("firebase-config-banner");
  if (configBanner && !isFirebaseConfigured()) {
    configBanner.classList.remove("hidden");
  }

  // Bind seluruh tombol toggle show/hide password
  document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
    const targetId = btn.getAttribute("data-toggle-password");
    const input = document.getElementById(targetId);
    if (!input) return;

    const renderEye = (visible) => {
      btn.innerHTML = visible ? ICONS.eyeOff : ICONS.eye;
      btn.setAttribute("aria-label", visible ? "Sembunyikan password" : "Tampilkan password");
      btn.setAttribute("aria-pressed", String(visible));
    };

    renderEye(false);
    btn.addEventListener("click", () => {
      const nextVisible = input.type === "password";
      input.type = nextVisible ? "text" : "password";
      renderEye(nextVisible);
    });
  });
}

function setFormError(errorEl, message) {
  if (!errorEl) return;
  if (!message) {
    errorEl.classList.add("hidden");
    errorEl.textContent = "";
    return;
  }
  errorEl.textContent = message;
  errorEl.classList.remove("hidden");
}

function setButtonLoading(button, isLoading, defaultLabel, loadingLabel) {
  if (!button) return;
  button.disabled = isLoading;
  button.innerHTML = isLoading
    ? `<span class="sf-spinner" aria-hidden="true"></span><span>${escapeHtml(loadingLabel)}</span>`
    : escapeHtml(defaultLabel);
}

/**
 * Menampilkan modal Lupa Password di halaman Login (Figma 2:17518 — Overlay · Reset password).
 * @param {string} [prefillEmail]
 */
function openForgotPasswordModal(prefillEmail = "") {
  const isDemoPreview =
    !isFirebaseConfigured() || new URLSearchParams(window.location.search).get("demo") === "1";
  const backdrop = document.createElement("div");
  backdrop.className = "sf-modal-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-labelledby", "forgot-modal-title");

  backdrop.innerHTML = `
    <div class="sf-modal-card-figma">
      <h3 id="forgot-modal-title" class="m-0 text-[24px] font-semibold leading-[1.5] text-[#18392B]">
        Pulihkan akses akun
      </h3>
      <div class="mt-[21px] text-[13px] font-normal text-[#5E7064]">
        <p class="m-0 leading-[1.5]">Masukkan email yang terdaftar untuk menerima</p>
        <p class="m-0 leading-[1.5]">tautan reset password.</p>
      </div>
      <form id="forgot-password-form" class="mt-[27px]" novalidate>
        <div id="forgot-error" class="hidden mb-4 px-3.5 py-2.5 rounded-xl bg-sf-error text-sf-error-text text-xs font-medium" role="alert"></div>
        <div id="forgot-success" class="hidden mb-4 px-3.5 py-2.5 rounded-xl bg-light-green text-forest text-xs font-medium" role="status"></div>
        <div>
          <label for="forgot-email" class="sr-only">Email terdaftar</label>
          <input
            id="forgot-email"
            type="email"
            class="w-full h-[48px] bg-[#F8FAF8] border border-transparent focus:border-[#246B45] focus:bg-white rounded-[9px] px-[14px] text-[13px] text-[#18392B] placeholder:text-[#5E7064] outline-none transition-colors"
            placeholder="budi@kebuncabai.id"
            value="${escapeHtml(prefillEmail)}"
            required
          />
        </div>
        <div class="mt-[29px]">
          <button type="submit" id="forgot-submit-btn" class="sf-btn-figma-primary w-full">
            Kirim tautan reset
          </button>
        </div>
      </form>
      <p class="m-0 mt-[32px] text-[11px] font-normal leading-[1.5] text-[#5E7064]">
        ${
          isDemoPreview
            ? "Demo: email tidak benar-benar dikirim."
            : "Tautan pemulihan akan dikirim ke alamat email terdaftar."
        }
      </p>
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
  document.addEventListener("keydown", onEsc);

  const form = backdrop.querySelector("#forgot-password-form");
  const emailInput = backdrop.querySelector("#forgot-email");
  const errEl = backdrop.querySelector("#forgot-error");
  const okEl = backdrop.querySelector("#forgot-success");
  const submitBtn = backdrop.querySelector("#forgot-submit-btn");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setFormError(errEl, "");
    okEl?.classList.add("hidden");

    const cleanEmail = String(emailInput?.value || "").trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError(errEl, "Masukkan alamat email yang valid.");
      return;
    }

    if (isDemoPreview) {
      if (okEl) {
        okEl.textContent = "Simulasi berhasil: tautan reset password siap dikirim ke email Anda.";
        okEl.classList.remove("hidden");
      }
      showToast("Simulasi reset password berhasil.", "success");
      return;
    }

    setButtonLoading(submitBtn, true, "Kirim tautan reset", "Mengirim...");
    try {
      await requestPasswordReset(cleanEmail);
      if (okEl) {
        okEl.textContent = "Tautan reset password telah dikirim. Periksa kotak masuk atau folder spam email Anda.";
        okEl.classList.remove("hidden");
      }
      showToast("Tautan reset password berhasil dikirim.", "success");
    } catch (err) {
      setFormError(errEl, mapAuthError(err));
    } finally {
      setButtonLoading(submitBtn, false, "Kirim tautan reset", "Mengirim...");
    }
  });

  document.body.appendChild(backdrop);
  emailInput?.focus();
}

/**
 * Inisialisasi halaman Login (`public/index.html`).
 */
export function initLoginPage() {
  mountSharedAuthVisuals();
  guardPublicAuthPage();

  const form = document.getElementById("login-form");
  const emailInput = document.getElementById("login-email");
  const passwordInput = document.getElementById("login-password");
  const errorEl = document.getElementById("login-error");
  const submitBtn = document.getElementById("login-submit-btn");
  const forgotBtn = document.getElementById("forgot-password-btn");

  forgotBtn?.addEventListener("click", () => {
    openForgotPasswordModal(emailInput?.value || "");
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setFormError(errorEl, "");

    const email = emailInput?.value || "";
    const password = passwordInput?.value || "";
    const validationError = validateLoginInput(email, password);
    if (validationError) {
      setFormError(errorEl, validationError);
      return;
    }

    setButtonLoading(submitBtn, true, "Login", "Memproses...");
    try {
      await loginWithEmail(email, password);
      window.location.replace("dashboard.html");
    } catch (err) {
      setFormError(errorEl, mapAuthError(err));
      setButtonLoading(submitBtn, false, "Login", "Memproses...");
    }
  });
}

/**
 * Inisialisasi halaman Register (`public/register.html`).
 */
export function initRegisterPage() {
  mountSharedAuthVisuals();
  guardPublicAuthPage();

  const form = document.getElementById("register-form");
  const nameInput = document.getElementById("register-name");
  const emailInput = document.getElementById("register-email");
  const passwordInput = document.getElementById("register-password");
  const confirmInput = document.getElementById("register-confirm-password");
  const errorEl = document.getElementById("register-error");
  const submitBtn = document.getElementById("register-submit-btn");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    setFormError(errorEl, "");

    const payload = {
      name: nameInput?.value || "",
      email: emailInput?.value || "",
      password: passwordInput?.value || "",
      confirmPassword: confirmInput?.value || "",
    };

    const validationError = validateRegisterInput(payload);
    if (validationError) {
      setFormError(errorEl, validationError);
      return;
    }

    setButtonLoading(submitBtn, true, "Register", "Mendaftarkan...");
    try {
      await registerWithEmail(payload);
      window.location.replace("dashboard.html");
    } catch (err) {
      setFormError(errorEl, mapAuthError(err));
      setButtonLoading(submitBtn, false, "Register", "Mendaftarkan...");
    }
  });
}
