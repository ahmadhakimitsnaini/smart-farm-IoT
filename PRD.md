# PRODUCT REQUIREMENTS DOCUMENT (PRD) — AI CODING AGENT BLUEPRINT
**Proyek:** Sistem Pertanian Cerdas (Smart Farming) Berbasis IoT, ESP32, Firebase, dan Agentic AI untuk Optimalisasi Irigasi & Pemantauan Nutrisi Perkebunan Cabai  
**Tim:** Kelompok 1 — D3 Teknologi Informasi, Politeknik Negeri Madiun  
**Versi Dokumen:** 3.0 (UI/UX & Hardware Aligned Specification)  
**Target Pembaca:** AI Coding Agent & Tim Pengembang  
**Referensi Desain:** Folder `UiUx/` (`00.png` – `09 - Pengaturan.png` & `designSystem.md`)

---

## 1. Ringkasan Eksekutif, Inventaris Hardware & Tujuan Sistem

Sistem ini adalah aplikasi web monitoring dan kontrol *real-time* untuk perkebunan cabai yang terintegrasi dengan mikrokontroler ESP32 melalui Firebase Realtime Database (RTDB). Dokumen ini menyelaraskan seluruh spesifikasi teknis dengan **perangkat keras fisik yang digunakan** serta **seluruh 9 layar desain UI/UX** di folder `UiUx/`.

### 1.1 Inventaris Hardware Aktual (Fase 1 / MVP)
* **Sensor (3 Modul Fisik → 4 Parameter Terukur):**
  1. **DHT22:** Mengukur **Suhu Udara** (`temperature`, °C) dan **Kelembapan Udara** (`humidity`, %).
  2. **Soil Moisture Sensor:** Mengukur **Kelembapan Tanah** (`soil_moisture`, %).
  3. **DFRobot SEN0244 (Gravity Analog TDS Sensor):** Mengukur **Nutrisi / TDS Air** (`tds`, ppm; rentang spesifikasi sensor `0–1000 ppm`, disertai nilai turunan `ec = tds / 500` dalam mS/cm).
  * *Catatan Penyelarasan UI/UX:* Karena sensor pH tidak digunakan pada hardware aktual, seluruh kartu, grafik, kolom tabel, dan field pengaturan ke-4 pada mockup UI/UX (yang sebelumnya tertulis `pH tanah`) **disesuaikan menjadi `Nutrisi (TDS)` (`ppm`)**.
* **Aktuator:**
  1. **Pompa Irigasi (`irrigation_pump`):** Aktif penuh, dikendalikan via pola *Device Shadow* dengan perintah siram berdurasi (*one-shot timed command*), tombol *Stop Darurat*, dan mode `AUTO` / `MANUAL`.
  2. **Pemberian Nutrisi (`nutrition_valve`):** Belum terpasang pada Fase 1 — ditampilkan sebagai *placeholder* (`"Perangkat belum terpasang"`) pada halaman Kontrol & Riwayat sesuai mockup `05` dan `06`. Data TDS dari SEN0244 tetap aktif untuk monitoring, grafik, peringatan dini, dan rekomendasi manual pada AI Assistant.

### 1.2 Tujuan Utama Implementasi (Fase 1 / MVP — Adopsi Penuh UI/UX)
1. Menyediakan autentikasi lengkap (Login, Register, Lupa Password, Ubah Password, & Route Guard) melalui Firebase Authentication.
2. Memantau 4 parameter agronomi (`temperature`, `humidity`, `soil_moisture`, `tds`/`ec`) secara *real-time* dalam App Shell SPA ringan dengan 7 menu sidebar dan dukungan responsif mobile.
3. Mengendalikan Pompa Irigasi dengan perintah berdurasi (1–3 menit), modal konfirmasi, tombol *Stop Darurat*, serta verifikasi *Device Shadow* 4 langkah (*Konfirmasi Anda → Perintah terkirim → Balasan ESP32 → Status diperbarui*).
4. Menyediakan halaman Monitoring Sensor (4 grafik 2×2 + filter rentang waktu), Riwayat Data (KPI, 3 tab, pencarian, filter tanggal, pagination, & Ekspor CSV), Notifikasi (filter tipe + *Tandai semua dibaca*), dan Pengaturan (profil, preferensi notifikasi, & ambang batas sensor dinamis tersimpan di RTDB).
5. Menyediakan antarmuka **AI Assistant** berbasis chat interaktif menggunakan *rule-based intent engine* lokal pada Fase 1 (tanpa mengekspos *API Key* di klien), sekaligus menyiapkan kontrak data `ai_insights` untuk integrasi **Agentic AI + RAG** pada Fase 2.
6. Menyediakan skrip Python simulator (`esp32_simulator.py`) yang mereplikasi 3 sensor fisik + 1 aktuator pompa + seluruh *guardrails* untuk pengujian *end-to-end* sebelum hardware ESP32 terpasang.

---

## 2. Tech Stack, Design System & Batasan Teknis

### 2.1 Tumpukan Teknologi Wajib
* **Frontend:** HTML5, Tailwind CSS (via CDN dengan `tailwind.config` kustom mengikuti Design System, atau CLI build), Vanilla JavaScript (ES6 Modules), Chart.js (v4.x).
* **Backend as a Service (BaaS):** Firebase Web SDK (v10+ Modular SDK, diimpor konsisten via ESM CDN resmi `gstatic.com` karena tanpa bundler):
  * Firebase Authentication (Email/Password).
  * Firebase Realtime Database (RTDB).
  * Firebase Hosting.
* **Simulator (Fase 1):** Python 3.9+ (`requests`, `python-dotenv`) berkomunikasi via Firebase Auth & RTDB REST API.
* **Hardware (Integrasi Fase 1 Akhir):** ESP32 (Arduino Framework / C++) berkomunikasi via HTTPS REST API.
* **AI Service (Fase 2):** Backend terpisah (Firebase Cloud Functions / Cloud Run). **LARANGAN KERAS:** Jangan pernah menaruh API Key LLM, Service Account Key, atau kredensial rahasia di kode frontend.

### 2.2 Token Design System (`UiUx/00.png` & `UiUx/designSystem.md`)
Seluruh halaman **WAJIB** menerapkan estetika *Botanical Calm* sesuai panduan desain:
* **Palet Warna:**
  * Primary / Forest Green: `#246B45` (tombol utama, ikon aktif, garis grafik utama)
  * Dark Green: `#18392B` (judul utama, hover tombol primer, teks penekanan)
  * Light Green / Soft Surface: `#E8F3E9` (menu sidebar aktif, kartu rekomendasi AI, badge status `Normal`)
  * Canvas Background (Off White): `#F8FAF8`
  * Card Surface: `#FFFFFF` dengan border halus `#E5ECE7`
  * Secondary Text: `#5E7064`
  * Warning / Pantau Surface: `#FFF3D9` (teks/ikon `#9A6700`, badge `Pantau`/`Waspada` & peringatan)
  * Critical / Error / Chili Accent: `#B74736` (surface lembut `#FDECEB`, status `Kritis`/`Error`/`Offline`)
* **Tipografi & Dimensi:**
  * Font utama: `Inter` (Google Fonts) — Heading `28px / 42px`, Body `14px / 21px`, Label `12px / 18px`.
  * Sistem spasi: `8px` grid. Border radius kartu/panel: `12px – 20px`.
* **Responsivitas:** Layout acuan desktop `1440px` (sidebar kiri tetap `~260px` + topbar) wajib beradaptasi menjadi *collapsible drawer* (tombol hamburger) dan grid 1–2 kolom pada perangkat tablet/mobile.

---

## 3. Struktur Direktori Proyek & Arsitektur App Shell

Aplikasi menggunakan pola **App Shell SPA Ringan**: halaman autentikasi terpisah (`index.html`, `register.html`), sedangkan seluruh 7 menu utama berjalan di dalam satu file `dashboard.html` berbasis *hash routing* (`#dashboard`, `#monitoring`, `#controls`, `#history`, `#ai`, `#notifications`, `#settings`) agar **1 set listener RTDB tetap aktif tanpa reload halaman**.

```text
smart-farming-cabai/
├── public/                         # Direktori yang di-deploy ke Firebase Hosting
│   ├── index.html                  # Layar 01: Login + Modal Lupa Password
│   ├── register.html               # Layar 02: Registrasi Akun Baru
│   ├── dashboard.html              # App Shell SPA (Sidebar, Topbar, Container 7 View)
│   ├── css/
│   │   └── styles.css              # CSS Variables Design System, custom scrollbar & animasi
│   └── js/
│       ├── firebase-config.js      # Inisialisasi Firebase Modular SDK v10+ (Auth & RTDB)
│       ├── auth.js                 # Login, Register, Forgot Password, Change Password, Route Guard
│       ├── config-thresholds.js    # Default ambang batas 4 sensor (incl. SEN0244) & evaluator 3-tier
│       ├── store.js                # Pusat state & listener RTDB tunggal (anti-duplikasi)
│       ├── router.js               # Hash router (#dashboard .. #settings) & mobile drawer
│       ├── ui-components.js        # Helper toast, modal konfirmasi, format WIB, ilustrasi SVG
│       └── views/
│           ├── dashboard-view.js   # Layar 03: Dashboard Overview
│           ├── monitoring-view.js  # Layar 04: Monitoring Sensor (4 grafik 2×2 + filter waktu)
│           ├── controls-view.js    # Layar 05: Kontrol Irigasi & Nutrisi (Device Shadow 4 langkah)
│           ├── history-view.js     # Layar 06: Riwayat Data (KPI, 3 tab, filter, pagination, CSV)
│           ├── ai-view.js          # Layar 07: AI Assistant (Rule-based Chat + 3 kartu analisis)
│           ├── notifications-view.js # Layar 08: Notifikasi (Filter tipe + tandai semua dibaca)
│           └── settings-view.js    # Layar 09: Pengaturan (Profil, preferensi, ambang batas RTDB)
├── simulator/
│   ├── esp32_simulator.py          # Skrip Python simulasi DHT22, Soil Moisture, SEN0244 & Pompa
│   └── requirements.txt            # Dependensi Python (requests, python-dotenv)
├── firmware/                       # Placeholder kode ESP32 (C++/Arduino)
│   └── esp32_smart_farming.ino
├── database.rules.json             # Firebase Realtime Database Security Rules
├── firebase.json                   # Konfigurasi Firebase Hosting & Database
└── README.md                       # Dokumentasi setup, konfigurasi Firebase & cara menjalankan
```

> **Catatan Arsitektur State (`store.js`):** Seluruh listener RTDB utama (`.info/serverTimeOffset`, `devices/esp32_01`, `sensors/latest`, `controls`, `actuator_status`, `settings/thresholds`, `users/{uid}`, `notifications`, `ai_insights/latest`) didaftarkan sekali di `store.js` lalu disebarkan ke view aktif melalui pola *pub/sub* sederhana.

---

## 4. Kontrak Data Kanonik (Firebase Realtime Database Schema)

Seluruh komponen (Frontend, Python Simulator, ESP32, dan Backend AI) **WAJIB** mematuhi skema JSON berikut secara ketat untuk mencegah *null/undefined* atau inkonsistensi tipe data.

### 4.1 Struktur JSON RTDB
```json
{
  "devices": {
    "esp32_01": {
      "name": "Kebun Cabai 01",
      "last_seen": 1735689600000,
      "firmware_version": "1.2.0",
      "sensors_installed": ["dht22", "soil_moisture", "sen0244_tds"],
      "actuators_installed": ["irrigation_pump"]
    }
  },
  "sensors": {
    "latest": {
      "device_id": "esp32_01",
      "soil_moisture": 42.0,
      "temperature": 29.0,
      "humidity": 75.0,
      "tds": 620,
      "ec": 1.24,
      "status_valid": true,
      "timestamp": 1735689600000
    }
  },
  "history": {
    "-OKx123456789": {
      "device_id": "esp32_01",
      "soil_moisture": 42.0,
      "temperature": 29.0,
      "humidity": 75.0,
      "tds": 620,
      "ec": 1.24,
      "status_valid": true,
      "timestamp": 1735689600000
    }
  },
  "controls": {
    "mode": "AUTO",
    "irrigation_pump": false,
    "duration_seconds": 120,
    "command_id": "cmd_1735689600000",
    "updated_by": "budi@kebuncabai.id",
    "updated_at": 1735689600000
  },
  "actuator_status": {
    "irrigation_pump": false,
    "active_mode": "AUTO",
    "last_command_id": "cmd_1735689600000",
    "remaining_seconds": 0,
    "last_watering_at": 1735682400000,
    "last_watering_duration": 120,
    "last_watering_mode": "AUTO",
    "last_updated": 1735689600000,
    "safety_lock": false,
    "cooldown_until": 0
  },
  "activity_logs": {
    "-OKx987654321": {
      "actuator": "irrigation_pump",
      "action": "ON",
      "duration_seconds": 120,
      "trigger": "MANUAL",
      "actor": "budi@kebuncabai.id",
      "confirmed": true,
      "timestamp": 1735689600000
    }
  },
  "notifications": {
    "-OKx555555555": {
      "type": "WARNING",
      "title": "Kelembapan tanah rendah",
      "parameter": "soil_moisture",
      "message": "Sensor mencatat 31% pada 10:30 WIB. Periksa kebun sebelum menyiram.",
      "read": false,
      "timestamp": 1735689600000
    }
  },
  "settings": {
    "thresholds": {
      "temperature": { "min": 22.0, "max": 30.0 },
      "humidity": { "min": 55.0, "max": 80.0 },
      "soil_moisture": { "min": 40.0, "max": 70.0 },
      "tds": { "min": 500, "max": 850 },
      "updated_by": "budi@kebuncabai.id",
      "updated_at": 1735689600000
    }
  },
  "users": {
    "uid_pengguna": {
      "name": "Budi Santoso",
      "email": "budi@kebuncabai.id",
      "role": "Pengelola kebun",
      "notification_prefs": {
        "sensor_alert": true,
        "device_offline": true,
        "irrigation_activity": true
      }
    }
  },
  "ai_insights": {
    "latest": {
      "source": "RULE_BASED",
      "summary": "Kebun terpantau. Fokus pada tren kelembapan tanah.",
      "watering_advice": "Kelembapan tanah 42% (Pantau). Periksa kembali dalam 30 menit sebelum menyiram.",
      "nutrition_advice": "TDS terukur 620 ppm (Normal). Pompa nutrisi belum terpasang; sesuaikan pemupukan manual bila diperlukan.",
      "confidence": 1.0,
      "guardrail_passed": true,
      "timestamp": 1735689600000
    }
  }
}
```

### 4.2 Aturan Resolusi Celah Teknis (Wajib Diterapkan)
1. **Batasan Scope Single-Device (MVP):** Fase 1 menargetkan 1 perangkat utama (`esp32_01`). Jika di masa depan mendukung multi-perangkat, node `sensors`, `controls`, `actuator_status`, dan `settings` perlu dipindahkan ke bawah `{device_id}/`.
2. **Standarisasi `tds` & `ec` (DFRobot SEN0244):** Sensor membaca nilai primer `tds` (ppm, rentang `0–1000 ppm`). Perangkat/simulator wajib menyertakan nilai konversi `ec = Number((tds / 500).toFixed(2))` (mS/cm, rentang `0.00–2.00`) pada setiap payload.
3. **Deteksi Status `Online`/`Offline` (Anti Clock-Skew):**
   * Perangkat/simulator **WAJIB** mengirim Firebase Server Timestamp (`{".sv": "timestamp"}`) pada `devices/esp32_01/last_seen` dan seluruh field `timestamp`.
   * Frontend berlangganan `.info/serverTimeOffset` dan mengevaluasi setiap 5 detik:
     * `estimatedServerNow = Date.now() + serverOffset`
     * Jika `(estimatedServerNow - devices.esp32_01.last_seen) > 30000` (30 detik) $\rightarrow$ Status **OFFLINE**, selain itu **ONLINE**.
4. **Kepemilikan Penulisan (Single Source of Truth):**
   * **`notifications`:** Ditulis secara eksklusif oleh **perangkat/simulator** (atau backend Fase 2) dengan *cooldown/deduplikasi* minimal **300 detik (5 menit)** per parameter untuk mencegah spam. Frontend tidak membuat entri notifikasi baru (menghindari duplikasi lintas tab), melainkan menampilkan *banner alert* reaktif lokal serta melakukan `update({ read: true })`.
   * **`activity_logs`:** Aksi `MANUAL` dicatat setelah konfirmasi perangkat (dengan `actor: email`), sedangkan aksi `AUTO` dan `SAFETY_LOCK` dicatat oleh perangkat/simulator (`actor: "esp32_01"`).
5. **Optimasi Kuota & Strategi Query Rentang Waktu:**
   * Update `sensors/latest` & `last_seen` tiap **5 detik**; `POST` ke `history` tiap **5 menit** (atau **30 detik** saat mode simulator demo).
   * Query default untuk `notifications` dan `activity_logs` memakai `orderByChild('timestamp'), limitToLast(50)`.
   * Pada halaman Monitoring (`Hari Ini / 7 Hari / 30 Hari`) dan Riwayat Data, gunakan query `orderByChild('timestamp'), startAt(startMs), limitToLast(500)` agar tetap hemat kuota namun mendukung filter rentang waktu & tanggal.
   * *Catatan Produksi (Fase 2):* Tambahkan *scheduled pruning/cleanup* via Cloud Functions agar RTDB tidak tumbuh tanpa batas.

---

## 5. Keamanan & Hak Akses (`database.rules.json`)

Aplikasi menggunakan Firebase Authentication (Email/Password). Perangkat ESP32 dan Python Simulator wajib login menggunakan akun khusus perangkat (misal: `device-esp32@smartfarming.local`) melalui Firebase Auth REST API dan memperbarui `idToken` otomatis setiap `< 55 menit`.

### Spesifikasi `database.rules.json`
```json
{
  "rules": {
    ".read": false,
    ".write": false,
    "devices": {
      ".read": "auth != null",
      ".write": "auth != null",
      "$device_id": {
        "last_seen": { ".validate": "newData.isNumber()" }
      }
    },
    "sensors": {
      ".read": "auth != null",
      ".write": "auth != null",
      "latest": {
        ".validate": "newData.hasChildren(['device_id', 'soil_moisture', 'temperature', 'humidity', 'tds', 'ec', 'timestamp'])",
        "device_id": { ".validate": "newData.isString()" },
        "soil_moisture": { ".validate": "newData.isNumber() && newData.val() >= 0 && newData.val() <= 100" },
        "temperature": { ".validate": "newData.isNumber() && newData.val() >= -20 && newData.val() <= 80" },
        "humidity": { ".validate": "newData.isNumber() && newData.val() >= 0 && newData.val() <= 100" },
        "tds": { ".validate": "newData.isNumber() && newData.val() >= 0 && newData.val() <= 1000" },
        "ec": { ".validate": "newData.isNumber() && newData.val() >= 0 && newData.val() <= 2" },
        "timestamp": { ".validate": "newData.isNumber()" }
      }
    },
    "history": {
      ".read": "auth != null",
      ".write": "auth != null",
      ".indexOn": ["timestamp"]
    },
    "controls": {
      ".read": "auth != null",
      ".write": "auth != null",
      "mode": { ".validate": "newData.val() == 'MANUAL' || newData.val() == 'AUTO'" },
      "irrigation_pump": { ".validate": "newData.isBoolean()" },
      "duration_seconds": { ".validate": "newData.isNumber() && newData.val() >= 0 && newData.val() <= 180" },
      "updated_at": { ".validate": "newData.isNumber()" }
    },
    "actuator_status": {
      ".read": "auth != null",
      ".write": "auth != null",
      "irrigation_pump": { ".validate": "newData.isBoolean()" },
      "active_mode": { ".validate": "newData.val() == 'MANUAL' || newData.val() == 'AUTO'" },
      "last_updated": { ".validate": "newData.isNumber()" },
      "safety_lock": { ".validate": "newData.isBoolean()" }
    },
    "activity_logs": {
      ".read": "auth != null",
      ".write": "auth != null",
      ".indexOn": ["timestamp"]
    },
    "notifications": {
      ".read": "auth != null",
      ".write": "auth != null",
      ".indexOn": ["timestamp"],
      "$notif_id": {
        "type": { ".validate": "newData.val() == 'INFO' || newData.val() == 'WARNING' || newData.val() == 'ERROR'" },
        "read": { ".validate": "newData.isBoolean()" }
      }
    },
    "settings": {
      ".read": "auth != null",
      ".write": "auth != null",
      "thresholds": {
        "temperature": { ".validate": "newData.child('min').isNumber() && newData.child('max').isNumber() && newData.child('min').val() < newData.child('max').val()" },
        "humidity": { ".validate": "newData.child('min').isNumber() && newData.child('max').isNumber() && newData.child('min').val() < newData.child('max').val()" },
        "soil_moisture": { ".validate": "newData.child('min').isNumber() && newData.child('max').isNumber() && newData.child('min').val() < newData.child('max').val()" },
        "tds": { ".validate": "newData.child('min').isNumber() && newData.child('max').isNumber() && newData.child('min').val() < newData.child('max').val()" }
      }
    },
    "users": {
      "$uid": {
        ".read": "auth != null && auth.uid == $uid",
        ".write": "auth != null && auth.uid == $uid"
      }
    },
    "ai_insights": {
      ".read": "auth != null",
      ".write": "auth != null"
    }
  }
}
```

> **Catatan Hardening Produksi (Least Privilege / RBAC):** Node `users/$uid` sudah terkunci per pemilik akun. Untuk deployment produksi (Fase 2), perketat hak tulis `devices`, `sensors`, `history`, dan `actuator_status` hanya untuk UID perangkat/Custom Claims `role == 'device'`, sedangkan pengguna web hanya boleh menulis `controls`, `settings`, `notifications/*/read`, dan `activity_logs` manual.

---

## 6. Spesifikasi Fungsional Detail per Layar (`UiUx/01` – `09` & Simulator)

### S1 & S2: Autentikasi (`01 - Login` & `02 - Register`)
* **Login (`index.html`):** Split layout (kiri: form Email, Password dengan toggle tampil/sembunyi, tautan *Forgot Password?* yang memicu `sendPasswordResetEmail`, tombol Login, link ke Register; kanan: panel ilustrasi vektor *Kebun cabai terhubung* + highlight 3 fitur).
* **Register (`register.html`):** Split layout yang sama; form Nama Lengkap, Email, Password (min. 8 karakter + toggle lihat), Konfirmasi Password (validasi kecocokan). Saat berhasil, buat akun Firebase Auth, panggil `updateProfile({ displayName })`, inisialisasi `users/{uid}` di RTDB, lalu arahkan ke `dashboard.html`.
* **Route Guard:** Pengguna yang belum login dan membuka `dashboard.html` langsung diarahkan ke `index.html`; pengguna yang sudah login di `index.html`/`register.html` diarahkan ke `dashboard.html`.

### S3: Dashboard Overview (`03 - Dashboard` → `#dashboard`)
* **Layout App Shell:** Sidebar kiri (Logo *Smart Farming*, 7 menu navigasi, kartu status perangkat `Kebun Cabai 01 · Online · sinkron 5 dtk`, tombol Logout) + Topbar (`Workspace / Kebun Cabai 01`, ikon lonceng notifikasi dengan titik indikator unread, profil user).
* **Konten Utama:**
  * Sapaan dinamis sesuai waktu & nama pengguna (contoh: `Selamat pagi, Budi Santoso`) + badge status `ESP32 Online`/`Offline` + tanggal hari ini (WIB).
  * **Banner Ringkasan Kebun:** Menampilkan `4 sensor aktif / Mode [Otomatis/Manual] / Pompa [ON/OFF]`, waktu sinkron terakhir (WIB), dan ringkasan jumlah area perlu dipantau (atau *banner alert* merah jika ada parameter Kritis / `safety_lock` / `OFFLINE`).
  * **4 Kartu Sensor Real-Time:** `Suhu udara (°C)`, `Kelembapan udara (%)`, `Kelembapan tanah (%)`, dan `Nutrisi / TDS (ppm)` (plus sub-label `EC mS/cm`). Masing-masing menampilkan nilai, badge status (`Normal` hijau / `Pantau` kuning / `Kritis` merah), dan jam pembaruan.
  * **Grafik Ringkas:** Tren kelembapan tanah (Chart.js) dengan selector cepat.
  * **Kartu Rekomendasi AI:** Menampilkan ringkasan dari `ai_insights/latest` (atau *rule-based fallback*) + tombol **"Tanya AI Assistant →"** yang berpindah ke `#ai`.
  * **2 Kartu Bawah:** `Perangkat & irigasi` (status `ESP32-01` & Pompa air) dan `Penyiraman terakhir` (waktu, durasi, mode, status konfirmasi ESP32).

### S4: Monitoring Sensor (`04 - Monitoring Sensor` → `#monitoring`)
* Header dengan badge `4 sensor aktif` dan indikator pembaruan (`Terakhir diperbarui HH:MM:SS WIB · interval 5 detik`).
* 4 kartu metrik real-time (Suhu udara, Kelembapan udara, Kelembapan tanah, Nutrisi/TDS).
* Tab filter rentang waktu: **`Hari Ini`**, **`7 Hari`**, dan **`30 Hari`** (memfilter data `history` berdasarkan `timestamp`).
* Grid **2×2 grafik Chart.js** terpisah untuk masing-masing 4 parameter sensor dengan penanganan *empty state* yang rapi bila data belum tersedia.

### S5: Kontrol Irigasi & Nutrisi (`05 - Kontrol` → `#controls`)
* **Toggle Mode Sistem:** `Manual` vs `Otomatis` (menulis `controls/mode` dan menunggu konfirmasi `actuator_status/active_mode`).
* **Kartu Pompa Air (Aktif):**
  * Menampilkan status aktual besar (`ON` / `OFF`), sisa durasi bila menyala (`remaining_seconds`), dan badge status (`Terkonfirmasi` / `Menunggu ESP32...` / `Safety Lock`).
  * **Kontrol Siram Berdurasi (*One-Shot Timed Command*):** Dropdown pilihan durasi (`1 menit` / `2 menit` / `3 menit` — maks `180 detik`) + tombol utama **"Siram [X] menit"** + keterangan *"Perintah sekali jalan. Mode otomatis tetap aktif."*
  * **Modal Konfirmasi (*"Jalankan pompa?"* sesuai `00.png`):** Mengklik tombol siram membuka modal konfirmasi (*"Perintah hanya dikirim setelah konfirmasi. Tunggu balasan ESP32."*) dengan tombol **"Ya, kirim perintah"** dan **"Batal"**.
  * **Tombol Stop Darurat:** Saat pompa berstatus `ON`, tombol utama berubah/didampingi tombol **"Hentikan Pompa"** (`irrigation_pump: false`) untuk mematikan pompa seketika.
* **Kartu Pemberian Nutrisi (Placeholder Fase 1):** Menampilkan status `Belum tersedia`, teks `"Perangkat belum terpasang — Hubungkan pompa nutrisi untuk mengaktifkan kontrol dosis yang aman"`, dan tombol *disabled* `"Nutrisi tidak tersedia"`, disertai catatan nilai TDS terkini dari SEN0244 untuk pemantauan manual.
* **Panel Device Shadow 4 Langkah:** Menampilkan progres visual: `1 Konfirmasi Anda` → `2 Perintah terkirim` → `3 Balasan ESP32` → `4 Status diperbarui`.
* **Aturan State Machine & Keselamatan:**
  1. Saat perangkat **OFFLINE**, seluruh tombol perintah & toggle mode **di-disable**.
  2. Saat `actuator_status.safety_lock == true`, tampilkan peringatan *"Safety Lock Aktif — Cooldown berjalan"* dan **disable** perintah menyalakan pompa hingga `safety_lock` kembali `false`.
  3. **Pending Timeout (15 detik):** Jika `actuator_status.last_command_id` belum cocok dengan `controls.command_id` dalam 15 detik, UI keluar dari status *pending*, menandai langkah gagal, mengembalikan tampilan ke status aktual terakhir, dan menampilkan *toast error*.
* **Tabel Aktivitas Terakhir:** Menampilkan 5–10 log terakhir dari `activity_logs` (Waktu, Perintah & durasi, Mode, Balasan perangkat).

### S6: Riwayat Data (`06 - Riwayat Data` → `#history`)
* Tombol **"↓ Ekspor CSV"** di kanan atas (mengekspor data tab aktif yang sedang terfilter menjadi file `.csv` langsung di browser).
* **3 Kartu KPI:**
  1. `Pembacaan hari ini` (jumlah record `history` hari ini + keterangan `4 sensor aktif`).
  2. `Penyiraman` (jumlah sesi penyiraman hari ini + total durasi dalam menit dari `activity_logs`).
  3. `Pemberian nutrisi` (`—` dengan keterangan `Perangkat belum tersedia`).
* **3 Tab:** `Pembacaan sensor` (kolom: Tanggal & waktu, Suhu udara, Kelembapan udara, Kelembapan tanah, Nutrisi TDS, Status data `Valid`/`Invalid`), `Penyiraman` (dari `activity_logs`), dan `Nutrisi` (*empty state* perangkat belum terpasang).
* **Filter & Pagination:** Input pencarian (`Cari aktivitas atau tanggal...`), date picker tanggal, dan navigasi pagination (10 baris per halaman) dengan keterangan zona waktu `WIB (UTC+7)`.

### S7: AI Assistant (`07 - AI Assistant` → `#ai`)
* **Kolom Kiri (Chat Interaktif — Asisten Kebun):**
  * Kartu sapaan awal + kotak ringkasan **Data Sensor Aktual** (`Suhu / Kelembapan udara / Kelembapan tanah / TDS ppm` beserta jam WIB).
  * 3 tombol pertanyaan cepat (*suggested prompts*): *"Bagaimana kondisi kelembapan tanah saat ini?"*, *"Apakah tanaman perlu disiram?"*, dan *"Bagaimana kondisi nutrisi & perkebunan hari ini?"*.
  * Kolom input chat + tombol kirim. Pada **Fase 1**, `ai-view.js` menggunakan ***rule-based intent engine* lokal** yang menganalisis pertanyaan pengguna terhadap data sensor aktual & ambang batas aktif (memberikan penjelasan + alasan tanpa memicu pompa otomatis). Pada **Fase 2**, dapat dihubungkan ke endpoint Cloud Functions/Cloud Run LLM+RAG.
* **Kolom Kanan (3 Kartu Ringkasan):**
  1. `Ringkasan analisis` (membaca `ai_insights/latest` atau *rule-based fallback*).
  2. `Kapan sebaiknya menyiram?` (rekomendasi waktu/aksi berdasarkan tren `soil_moisture` + disclaimer *"Tidak mengaktifkan pompa secara otomatis"*).
  3. `Bagaimana kebutuhan nutrisi?` (analisis berdasarkan data **TDS SEN0244** saat ini + saran pengecekan/penambahan larutan nutrisi manual karena katup nutrisi belum terpasang).

### S8: Notifikasi (`08 - Notifikasi` → `#notifications`)
* Banner ringkasan jumlah notifikasi belum dibaca + tombol **"✓ Tandai semua dibaca"** (mengubah `read: true` pada seluruh notifikasi unread di RTDB).
* Tab filter dengan badge penghitung: **`Semua`**, **`Informasi`** (`INFO`), **`Peringatan`** (`WARNING`), dan **`Error`** (`ERROR`).
* Daftar kartu notifikasi terbaru di atas (ikon sesuai kategori, judul, pesan, waktu WIB, status `Belum dibaca`/`Sudah dibaca`, dan klik untuk menandai dibaca).
* Terintegrasi dengan indikator titik unread pada ikon lonceng di Topbar.

### S9: Pengaturan (`09 - Pengaturan` → `#settings`)
* Tombol **"Simpan perubahan"** di kanan atas (menyimpan perubahan profil, preferensi notifikasi, dan ambang batas sensor ke RTDB dengan umpan balik *toast*).
* **Profil Pengguna:** Edit `Nama lengkap` (update `users/{uid}/name` & `displayName` Auth) dan tampilan `Email` (*read-only*).
* **Preferensi Notifikasi:** 3 sakelar toggle (`Peringatan kondisi sensor`, `Perangkat terputus`, `Aktivitas irigasi`) tersimpan di `users/{uid}/notification_prefs` untuk memfilter banner/badge notifikasi di UI.
* **Akun & Keamanan:** Tautan/modal **"Ubah password"** (`reauthenticateWithCredential` + `updatePassword`) dan tombol **"Logout"**.
* **Ambang Batas Sensor (Dinamis ke RTDB):** Form input `Min` dan `Max` untuk 4 sensor aktif (`Suhu udara °C`, `Kelembapan udara %`, `Kelembapan tanah %`, `Nutrisi TDS ppm`), dengan validasi `Min < Max` dalam rentang fisik sensor. Disimpan ke `settings/thresholds` agar langsung dibaca oleh frontend, simulator, dan firmware ESP32.
* **Kartu Perangkat IoT:** Menampilkan `ESP32-01`, nama kebun, versi firmware, status `Online/Offline`, ringkasan `4 sensor / 1 pompa air / Nutrisi belum tersedia`, dan waktu sinkron terakhir.

### SIM: Simulator Pengirim Data (`simulator/esp32_simulator.py`)
Skrip Python berjalan independen untuk menguji seluruh fitur dashboard:
1. Login ke Firebase Auth REST API (`idToken` diperbarui otomatis `< 55 menit`) dan memuat `settings/thresholds` secara berkala.
2. *Loop* tiap **5 detik**:
   * Menghasilkan data realistis untuk 4 parameter (**DHT22**: `temperature`, `humidity`; **Soil Moisture**: `soil_moisture`; **SEN0244**: `tds` 0–1000 ppm + `ec = tds/500`). Saat pompa menyala, `soil_moisture` meningkat bertahap agar realistis.
   * Mendukung opsi CLI/env untuk memicu anomali kritis (`--anomaly`) dan mode uji cepat *guardrail* (`--fast-guardrail`, misal max run-time 20 dtk & cooldown 30 dtk untuk demo).
   * Mengirim payload dengan Server Timestamp (`{".sv": "timestamp"}`) ke `sensors/latest` dan `devices/esp32_01/last_seen`.
   * Membaca `controls`: memproses perubahan `mode`, perintah siram berdurasi berdasarkan `command_id` baru (selama `safety_lock == false`), atau perintah Stop darurat (`irrigation_pump: false`).
   * Menjalankan logika `AUTO` & *guardrails* lokal, mengonfirmasi ke `actuator_status` (termasuk `last_command_id`, `remaining_seconds`, `last_watering_*`), serta mencatat `activity_logs` dan `notifications` (dengan *cooldown* 5 menit per parameter).
3. Tiap **30 detik** (mode demo), mengirim `POST` ke `history`.

---

## 7. Konfigurasi Ambang Batas (Default 4 Sensor) & Guardrails Keselamatan

### 7.1 Ambang Batas Default (Kontinu Tanpa Celah Desimal)
Batas **`Min` – `Max`** yang diatur pengguna di halaman Pengaturan (`settings/thresholds`) menentukan rentang **Normal (inklusif)**. Rentang **Pantau (Waspada)** dan **Kritis** dihitung secara kontinu menggunakan margin standar per parameter (sehingga tidak pernah ada celah *floating-point*):

| Parameter (Sensor) | Normal (`Min – Max`, Inklusif) | Margin Pantau | Pantau / Waspada | Kritis |
| :--- | :--- | :--- | :--- | :--- |
| **Soil Moisture (%)** *(Soil Moisture)* | `40.0 – 70.0` | `±10.0` | `30.0 – < 40.0` atau `> 70.0 – 80.0` | `< 30.0` atau `> 80.0` |
| **Temperature (°C)** *(DHT22)* | `22.0 – 30.0` | `±4.0` | `18.0 – < 22.0` atau `> 30.0 – 34.0` | `< 18.0` atau `> 34.0` |
| **Humidity (%)** *(DHT22)* | `55.0 – 80.0` | `±10.0` | `45.0 – < 55.0` atau `> 80.0 – 90.0` | `< 45.0` atau `> 90.0` |
| **Nutrisi / TDS (ppm)** *(DFRobot SEN0244)* | `500 – 850` *(EC 1.0–1.7)* | `±150` *(atas dibatasi maks 950)* | `350 – < 500` atau `> 850 – 950` | `< 350` atau `> 950` |

> **Urutan Evaluasi Kode (`config-thresholds.js`):** Evaluasi **Kritis** terlebih dahulu (`val < critLow || val > critHigh`), lalu **Normal** (`val >= min && val <= max`), sisanya otomatis masuk **Pantau (Waspada)**.

### 7.2 Guardrails Eksekusi Aktuator (Wajib di Firmware ESP32 & Simulator)
1. **Eksekusi Mode `AUTO` Lokal (Histeresis Pompa Irigasi):**
   * Nyalakan `irrigation_pump` jika `soil_moisture < 35.0%` (atau `< thresholds.soil_moisture.min - 5`).
   * Matikan `irrigation_pump` jika `soil_moisture >= 60.0%` (atau durasi siklus mencapai batas aman).
2. **Perintah Siram Manual Berdurasi (*One-Shot*):**
   * Durasi perintah manual dibatasi keras pada rentang `10 – 180 detik` (1–3 menit). Pompa otomatis berhenti saat timer durasi habis atau saat pengguna menekan **Hentikan Pompa**.
3. **Maximum Run-Time (Safety Timeout) & `safety_lock`:**
   * Pompa irigasi **TIDAK BOLEH** menyala terus-menerus melebihi **180 detik (3 menit)** dalam satu siklus (baik `AUTO` maupun `MANUAL`).
   * Jika terlampaui, perangkat mematikan pompa secara paksa, mengirim `safety_lock: true` ke `actuator_status`, mencatat `activity_logs` (`trigger: "SAFETY_LOCK"`), dan mengirim notifikasi bertipe `ERROR`.
   * Selama `safety_lock == true`, seluruh perintah `ON` (baik `AUTO` maupun `MANUAL`) ditolak perangkat.
4. **Cooldown Period & Auto-Reset `safety_lock`:**
   * Setelah pompa mati, terapkan jeda *cooldown* minimum **300 detik (5 menit)** sebelum mode `AUTO` diizinkan menyalakannya kembali.
   * Jika sebelumnya `safety_lock == true`, perangkat otomatis mereset `safety_lock: false` setelah *cooldown* 300 detik selesai.
5. **Validasi Fisik Sensor:** Abaikan pembacaan di luar rentang fisik (`temperature < -20 || > 80`, `humidity < 0 || > 100`, `soil_moisture < 0 || > 100`, `tds < 0 || > 1000`, atau `NaN`) dan tandai `status_valid: false` agar tidak memicu penyiraman palsu.

---

## 8. Rencana Implementasi Bertahap (Instruksi Eksekusi untuk AI Agent)

Saat membangun proyek ini, AI Coding Agent harus mengeksekusi secara berurutan per fase:

1. **Fase 1 — Fondasi, Konfigurasi & Design System:** Buat struktur folder, `firebase.json`, `database.rules.json`, `public/css/styles.css` (token Design System `UiUx/`), `public/js/firebase-config.js`, `public/js/config-thresholds.js`, dan `public/js/ui-components.js`.
2. **Fase 2 — Autentikasi (`01 - Login` & `02 - Register`):** Bangun `public/index.html`, `public/register.html`, dan `public/js/auth.js` (Login, Register + `users/{uid}`, Forgot Password, Route Guard, ilustrasi vektor *Kebun cabai terhubung*).
3. **Fase 3 — App Shell, Store & Dashboard (`03 - Dashboard`):** Bangun `public/dashboard.html` (sidebar, topbar, mobile drawer), `public/js/store.js` (listener RTDB tunggal + `.info/serverTimeOffset`), `public/js/router.js`, dan `public/js/views/dashboard-view.js`.
4. **Fase 4 — Monitoring Sensor & Kontrol Irigasi (`04` & `05`):** Bangun `monitoring-view.js` (4 grafik Chart.js 2×2 + filter `Hari Ini / 7 Hari / 30 Hari`) dan `controls-view.js` (siram berdurasi + modal konfirmasi + Device Shadow 4 langkah + pending timeout 15 dtk + Stop darurat + placeholder Nutrisi).
5. **Fase 5 — Riwayat Data & AI Assistant (`06` & `07`):** Bangun `history-view.js` (3 KPI, 3 tab, search, date picker, pagination, Ekspor CSV) dan `ai-view.js` (chat *rule-based* interaktif + 3 *suggested prompts* + 3 kartu analisis kanan).
6. **Fase 6 — Notifikasi & Pengaturan (`08` & `09`):** Bangun `notifications-view.js` (filter `Semua/Informasi/Peringatan/Error` + tandai semua dibaca + badge topbar) dan `settings-view.js` (profil, preferensi notifikasi, ubah password, simpan ambang batas ke `settings/thresholds`, kartu info ESP32-01).
7. **Fase 7 — Python Simulator & Firmware Placeholder:** Bangun `simulator/esp32_simulator.py`, `simulator/requirements.txt`, `firmware/esp32_smart_farming.ino`, dan `README.md`.

---

## 9. Kriteria Keberhasilan (Definition of Done)

- [ ] Pengguna tidak dapat mengakses `dashboard.html` tanpa login via Firebase Auth; alur Login, Register (`users/{uid}`), Forgot Password, dan Ubah Password berjalan tanpa error.
- [ ] Tampilan seluruh 9 layar selaras dengan token Design System (`#246B45`, `#18392B`, `#E8F3E9`, `#F8FAF8`, font `Inter`), responsif di desktop maupun mobile, dan berpindah antar 7 menu sidebar tanpa reload halaman.
- [ ] Menjalankan `esp32_simulator.py` langsung mengubah status menjadi `ONLINE` dan memperbarui 4 kartu sensor nyata (`temperature`, `humidity`, `soil_moisture`, `tds`/`ec` — tanpa `ph`) secara *real-time*.
- [ ] Menghentikan `esp32_simulator.py` mengubah status menjadi `OFFLINE` dalam 30 detik (anti *clock-skew*) dan menonaktifkan seluruh kontrol pompa.
- [ ] Menekan **"Siram [X] menit"** memunculkan modal konfirmasi *"Jalankan pompa?"*, menjalankan progres Device Shadow 4 langkah, berubah ke `ON` hanya setelah konfirmasi `actuator_status`, dapat dihentikan lewat *Stop Darurat*, dan keluar dari *pending* dengan error jika timeout 15 detik terlewati.
- [ ] *Guardrail* `safety_lock` aktif saat pompa melewati *max run-time* (terverifikasi lewat mode uji cepat simulator), memblokir perintah `ON` di UI, dan otomatis lepas setelah *cooldown* selesai.
- [ ] Halaman Monitoring merender 4 grafik 2×2 tanpa error meski `history` awalnya kosong; halaman Riwayat mendukung filter, pagination, dan **Ekspor CSV**.
- [ ] Halaman AI Assistant mampu merespons 3 *suggested prompts* dan pertanyaan bebas menggunakan *rule-based engine* berbasis 4 data sensor aktual (termasuk saran nutrisi manual dari TDS SEN0244).
- [ ] Halaman Notifikasi mendukung filter `Semua/Informasi/Peringatan/Error`, tombol *Tandai semua dibaca*, dan bebas duplikasi spam (deduplikasi/*cooldown* 5 menit berjalan).
- [ ] Perubahan ambang batas sensor di halaman Pengaturan tersimpan ke `settings/thresholds` di RTDB, langsung memperbarui klasifikasi status (kontinu tanpa celah desimal) di dashboard, dan tidak ada kredensial sensitif yang tertulis di kode frontend.
