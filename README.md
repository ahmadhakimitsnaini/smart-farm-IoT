# Smart Farming Cabai — Sistem Monitoring & Kontrol IoT Berbasis ESP32, Firebase & AI

**Tim Pengembang:** Kelompok 1 — D3 Teknologi Informasi, Politeknik Negeri Madiun  
**Spesifikasi:** [PRD.md](./PRD.md) (Versi 3.0 — UI/UX & Hardware Aligned)

Aplikasi web monitoring dan kontrol *real-time* untuk perkebunan cabai menggunakan arsitektur **ESP32 ↔ Firebase Realtime Database (RTDB) ↔ Web App Shell SPA** dengan desain *Botanical Calm* (`UiUx/`).

---

## 1. Inventaris Hardware & Fitur Utama

### Hardware Aktual (3 Sensor Fisik + 2 Relay Aktuator)
| Komponen | Pin Komponen | Pin ESP32 | Parameter / Fungsi |
| :--- | :--- | :--- | :--- |
| **TDS Module** *(DFRobot SEN0244)* | `AO` / `VCC` / `GND` | `GPIO 35` / `3.3V` / `GND` | Nutrisi Air / TDS (`0–1000 ppm`) + turunan `ec = tds / 500` (mS/cm) |
| **Soil Moisture** | `AO` / `VCC` / `GND` | `GPIO 34` / `3.3V` / `GND` | Kelembapan Tanah (`soil_moisture`, %) |
| **DHT22** | `DATA` / `VCC` / `GND` | `GPIO 4` / `3.3V` / `GND` | Suhu Udara (`temperature`, °C) & Kelembapan Udara (`humidity`, %) |
| **Relay 1** *(Pompa Irigasi)* | `IN1` | `GPIO 26` | Kontrol pompa air (`irrigation_pump`, maks 180 dtk, mode `AUTO`/`MANUAL`) |
| **Relay 2** *(Pompa Nutrisi)* | `IN2` | `GPIO 27` | Kontrol dosis nutrisi (`nutrition_pump`, maks 60 dtk, *one-shot*) |

### 9 Layar Aplikasi
1. **Login (`public/index.html`)** — Masuk Email/Password, toggle lihat password, modal *Lupa Password*.
2. **Register (`public/register.html`)** — Pendaftaran akun baru + inisialisasi profil di `users/{uid}`.
3. **Dashboard (`#dashboard`)** — Overview kebun, 4 kartu sensor real-time, grafik tren, kartu Rekomendasi AI, status perangkat & penyiraman terakhir.
4. **Monitoring Sensor (`#monitoring`)** — 4 kartu real-time + 4 grafik Chart.js 2×2 + filter `Hari Ini / 7 Hari / 30 Hari`.
5. **Kontrol Irigasi & Nutrisi (`#controls`)** — Toggle `Manual / Otomatis`, perintah siram berdurasi `1–3 menit` + modal konfirmasi *"Jalankan pompa?"*, *Stop Darurat*, progres *Device Shadow* 4 langkah, *timeout* 15 detik, dan penanganan `safety_lock`.
6. **Riwayat Data (`#history`)** — 3 KPI, 3 tab (`Pembacaan sensor / Penyiraman / Nutrisi`), pencarian, filter tanggal WIB, pagination, dan **Ekspor CSV**.
7. **AI Assistant (`#ai`)** — Chat interaktif *rule-based* lokal (Fase 1, tanpa API Key LLM di frontend), 3 *suggested prompts*, dan 3 kartu analisis kanan (siap integrasi LLM/RAG di Fase 2).
8. **Notifikasi (`#notifications`)** — Filter `Semua / Informasi / Peringatan / Error`, tombol *"Tandai semua dibaca"*, dan badge unread.
9. **Pengaturan (`#settings`)** — Edit profil, 3 toggle preferensi notifikasi, *Ubah password*, edit **Ambang Batas Sensor (`settings/thresholds`)**, dan status `ESP32-01`.

---

## 2. Struktur Direktori

```text
.
├── public/                     # Folder deployment Firebase Hosting
│   ├── index.html              # Layar 01: Login
│   ├── register.html           # Layar 02: Register
│   ├── dashboard.html          # App Shell SPA (7 menu sidebar)
│   ├── css/styles.css          # Token Design System ("Botanical Calm")
│   └── js/
│       ├── tailwind-config.js  # Konfigurasi warna & font Tailwind CDN
│       ├── firebase-config.js  # Inisialisasi Firebase Modular SDK v10+
│       ├── auth.js             # Auth, Register, Reset/Change Password, Route Guard
│       ├── config-thresholds.js# Ambang batas 4 sensor (kontinu) & guardrails
│       ├── ui-components.js    # Helper WIB, XSS escape, CSV export, Modal, SVG
│       ├── store.js            # State pusat & listener RTDB tunggal
│       ├── router.js           # Hash router (#dashboard .. #settings)
│       └── views/              # 7 modul view SPA
├── simulator/
│   ├── esp32_simulator.py      # Simulator Python ESP32 lengkap dengan guardrails
│   ├── requirements.txt        # Dependensi Python (requests, python-dotenv)
│   └── .env.example            # Template variabel environment simulator
├── firmware/
│   └── esp32_smart_farming.ino # Firmware Arduino/ESP32 (DHT22, Tanah, SEN0244, Pompa)
├── database.rules.json         # Security & validation rules RTDB
├── firebase.json               # Konfigurasi Firebase Hosting & RTDB
└── PRD.md                      # Dokumen spesifikasi teknis v3.0
```

---

## 3. Setup Firebase Console

1. Buat proyek baru di [Firebase Console](https://console.firebase.google.com/).
2. Aktifkan **Authentication → Sign-in method → Email/Password**.
3. Buat minimal 2 akun pada tab **Users**:
   * Akun pengguna dashboard (atau daftar langsung melalui `register.html`).
   * Akun khusus perangkat ESP32/Simulator, misalnya: `device-esp32@smartfarming.local`.
4. Aktifkan **Realtime Database** (pilih region `asia-southeast1` / terdekat) dalam *locked mode*.
5. Deploy aturan keamanan `database.rules.json` (melalui Firebase CLI `firebase deploy --only database` atau salin isi `database.rules.json` ke tab **Rules** di Firebase Console).
6. Buka **Project Settings → Your apps → Web app**, salin objek `firebaseConfig`, lalu tempel ke `public/js/firebase-config.js`.
   * **Keamanan:** Jangan pernah menaruh API Key LLM, Database Secret, atau Service Account Key di folder `public/`.

---

## 4. Menjalankan Aplikasi Frontend Secara Lokal

Jalankan server HTTP statis dari folder `public/` (ES6 Modules memerlukan HTTP, bukan `file://`):

```bash
# Opsi 1: Python built-in HTTP server
python3 -m http.server 5500 --directory public

# Opsi 2: Firebase CLI Hosting Emulator
firebase serve --only hosting
```

Buka browser di `http://localhost:5500/index.html`.

---

## 5. Menjalankan Python Simulator (`esp32_simulator.py`)

### Instalasi & Konfigurasi
```bash
cd simulator
python3 -m venv .venv
source .venv/bin/activate        # macOS/Linux (Windows: .venv\Scripts\activate)
pip install -r requirements.txt

cp .env.example .env
# Edit simulator/.env dan isi FIREBASE_API_KEY, FIREBASE_DATABASE_URL, DEVICE_EMAIL, DEVICE_PASSWORD
```

### Mode Penggunaan
```bash
# 1. Mode normal 3 sensor + 2 relay (kirim sensors/latest tiap 5 dtk, history tiap 30 dtk)
python3 esp32_simulator.py

# 2. Mode pemicu anomali kritis (uji Early Warning & deduplikasi notifikasi)
python3 esp32_simulator.py --anomaly dry        # Pilihan: dry, hot, tds_low, tds_high

# 3. Mode uji cepat Guardrail (demo live safety_lock: max run-time 15/10 dtk, cooldown 20 dtk)
python3 esp32_simulator.py --fast-guardrail

# 4. Mode dry-run lokal (tanpa koneksi Firebase, cek 3 iterasi di terminal)
python3 esp32_simulator.py --dry-run --ticks 3 --interval 1
```

---

## 6. Integrasi Hardware ESP32 (`firmware/esp32_smart_farming.ino`)

1. Instal library berikut di Arduino IDE / PlatformIO:
   * `DHT sensor library` (Adafruit) + `Adafruit Unified Sensor`
   * `ArduinoJson` (v7.x)
2. Rangkai pin sesuai pemetaan hardware:
   * `TDS Module (SEN0244)` → `AO: GPIO 35`, `VCC: 3.3V` *(jika didukung modul)*, `GND: GND`
   * `Soil Moisture` → `AO: GPIO 34`, `VCC: 3.3V`, `GND: GND`
   * `DHT22` → `DATA: GPIO 4`, `VCC: 3.3V`, `GND: GND`
   * `Relay 1 (Pompa Irigasi)` → `IN1: GPIO 26`
   * `Relay 2 (Pompa Nutrisi)` → `IN2: GPIO 27`
3. Isi kredensial Wi-Fi & Firebase pada bagian atas file `.ino` (kalibrasi nilai `SOIL_ADC_DRY` dan `SOIL_ADC_WET` sesuai media tanam, serta cek `RELAY_ACTIVE_LOW`), lalu flash ke board ESP32.

---

## 7. Checklist Pengujian End-to-End (Definition of Done)

- [ ] Membuka `dashboard.html` sebelum login otomatis redirect ke `index.html`; Login, Register, Forgot Password, dan Ubah Password berjalan lancar.
- [ ] Menjalankan `esp32_simulator.py` mengubah status perangkat menjadi `ONLINE` dan memperbarui 4 kartu sensor (`temperature`, `humidity`, `soil_moisture`, `tds`/`ec`) secara *real-time*.
- [ ] Menghentikan simulator mengubah status menjadi `OFFLINE` dalam 30 detik dan menonaktifkan seluruh kontrol pompa.
- [ ] Menekan **"Siram [X] menit"** memunculkan modal *"Jalankan pompa?"*, menjalankan progres *Device Shadow* 4 langkah, berubah `ON` setelah konfirmasi ESP32, dapat dihentikan dengan *Stop Darurat*, dan keluar dari *pending* setelah *timeout* 15 detik bila perangkat tak merespons.
- [ ] Menjalankan `--fast-guardrail` membuktikan `safety_lock` aktif saat durasi maksimum tercapai, memblokir tombol ON di UI, dan otomatis lepas setelah *cooldown* berakhir.
- [ ] Grafik Monitoring (`Hari Ini / 7 Hari / 30 Hari`), tabel Riwayat + **Ekspor CSV**, chat AI Assistant (*rule-based*), filter Notifikasi + *Tandai semua dibaca*, serta simpan Ambang Batas di Pengaturan berfungsi tanpa error.
