/**
 * Firebase Web SDK v10+ Modular Configuration — Smart Farming Cabai
 *
 * PENTING:
 * - Ganti nilai placeholder di bawah dengan konfigurasi Firebase Web App proyek Anda
 *   (Firebase Console -> Project Settings -> General -> Your apps -> Web app).
 * - LARANGAN KERAS: Jangan pernah menaruh API Key LLM, Database Secret, atau
 *   Service Account Key di file ini atau kode frontend mana pun.
 */

// https://smart-farm-iot-27561-default-rtdb.asia-southeast1.firebasedatabase.app/

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  push,
  onValue,
  off,
  query,
  orderByChild,
  startAt,
  endAt,
  limitToLast,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

export const FIREBASE_SDK_VERSION = "10.14.1";
export const DEFAULT_DEVICE_ID = "esp32_01";
export const WORKSPACE_NAME = "Kebun Cabai 01";

/**
 * Konfigurasi publik Firebase Web App (aman untuk frontend, dilindungi database.rules.json).
 * Ganti seluruh string "YOUR_..." sebelum menjalankan aplikasi secara live.
 */
export const firebaseConfig = {
  apiKey: "AIzaSyCA5BPP35Y7eUXyTJA4XBI6CeizlaZjKVQ",
  authDomain: "smart-farm-iot-27561.firebaseapp.com",
  databaseURL:
    "https://smart-farm-iot-27561-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "smart-farm-iot-27561",
  storageBucket: "smart-farm-iot-27561.firebasestorage.app",
  messagingSenderId: "575071176465",
  appId: "1:575071176465:web:31aaffd5b09ef798c36eb0",
  measurementId: "G-N4JMGE24NR",
};

/**
 * Memeriksa apakah konfigurasi Firebase sudah diisi (tidak lagi memakai placeholder).
 * @returns {boolean}
 */
export function isFirebaseConfigured() {
  const required = [
    "apiKey",
    "authDomain",
    "databaseURL",
    "projectId",
    "appId",
  ];
  return required.every((key) => {
    const val = firebaseConfig[key];
    return (
      typeof val === "string" && val.trim().length > 0 && !val.includes("YOUR_")
    );
  });
}

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);

// Re-export modular SDK helpers agar seluruh modul aplikasi memakai versi SDK yang konsisten
export {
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
  update,
  push,
  onValue,
  off,
  query,
  orderByChild,
  startAt,
  endAt,
  limitToLast,
  serverTimestamp,
};
