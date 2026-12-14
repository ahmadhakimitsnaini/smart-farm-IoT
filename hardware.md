# SPESIFIKASI HARDWARE

## Smart Agriculture IoT – Sensor-Based Monitoring System

### 1. Deskripsi Proyek

Smart Agriculture IoT – Sensor-Based Monitoring System merupakan sistem pemantauan kondisi tanaman dan lingkungan pertanian berbasis mikrokontroler ESP32.

Sistem menggunakan tiga jenis sensor, yaitu TDS Meter, Capacitive Soil Moisture, dan DHT22. Ketiga sensor tersebut digunakan untuk mengumpulkan informasi mengenai kualitas air, kelembapan tanah, suhu udara, dan kelembapan udara.

Seluruh data sensor diproses oleh ESP32 dan dapat dikirimkan melalui koneksi Wi-Fi menuju dashboard IoT untuk ditampilkan secara real-time.

**Tujuan sistem:**

1. Memantau kelembapan tanah.
2. Memantau suhu udara di sekitar tanaman.
3. Memantau kelembapan udara.
4. Mengukur estimasi konsentrasi zat terlarut dalam air menggunakan TDS Meter.
5. Mengirimkan data sensor ke dashboard IoT.
6. Menyimpan dan menampilkan riwayat pengukuran sensor.

Sistem ini hanya menggunakan sensor sebagai perangkat input. Tidak terdapat aktuator atau mekanisme pengendalian perangkat eksternal.

---

### 2. Daftar Hardware yang Digunakan

| No. | Hardware                        | Jumlah | Fungsi                                      |
| --- | ------------------------------- | -----: | ------------------------------------------- |
| 1   | ESP32 DevKit V1                 |      1 | Mikrokontroler utama dan pengolah data      |
| 2   | TDS Analog Sensor Module        |      1 | Mengukur konsentrasi zat terlarut dalam air |
| 3   | TDS Probe                       |      1 | Elektroda pengukuran TDS                    |
| 4   | Capacitive Soil Moisture Sensor |      1 | Mengukur kelembapan tanah                   |
| 5   | DHT22 / AM2302                  |      1 | Mengukur suhu dan kelembapan udara          |
| 6   | Resistor 10K Ohm                |      1 | Pull-up resistor untuk DHT22                |

**Perlengkapan pendukung:**

- Kabel jumper male-to-female.
- Breadboard.
- Kabel USB untuk ESP32.
- Laptop atau komputer untuk pemrograman.
- Wadah air untuk pengujian TDS.
- Media tanam untuk pengujian Soil Moisture.

**Komponen yang tidak digunakan:**

- Relay Module.
- Water Pump.
- DC-DC Step-Down Converter.
- Aktuator tambahan.

---

### 3. Detail Spesifikasi Hardware

#### 3.1 ESP32 DevKit V1

**Peran: Main Controller**

ESP32 menjadi pusat pengolahan seluruh data sensor.

| Parameter       | Spesifikasi             |
| --------------- | ----------------------- |
| Board           | ESP32 DevKit V1         |
| Microcontroller | ESP32-WROOM-32 (asumsi) |
| Operating Logic | 3.3V                    |
| ADC Resolution  | 12-bit                  |
| ADC Reading     | 0–4095                  |
| Connectivity    | Wi-Fi dan Bluetooth     |
| Programming     | Arduino IDE             |
| Analog Input    | GPIO34 dan GPIO35       |
| Digital Input   | GPIO4                   |
| Power Supply    | USB 5V                  |

**Fungsi ESP32:**

- Membaca data analog dari TDS Meter.
- Membaca data analog dari Soil Moisture.
- Membaca data digital dari DHT22.
- Mengolah dan mengonversi data sensor.
- Melakukan pemrosesan dan penyaringan data.
- Mengirim data sensor melalui Wi-Fi.
- Menyediakan data untuk dashboard IoT.

#### 3.2 TDS Analog Sensor Module

**Peran: Water Quality Monitoring**

TDS Meter digunakan untuk mengukur perkiraan konsentrasi total zat terlarut dalam air (_Total Dissolved Solids_), dengan satuan ppm.

| Parameter        | Keterangan               |
| ---------------- | ------------------------ |
| Sensor Type      | Analog TDS               |
| Module           | TDS Analog Interface     |
| Probe            | TDS Electrode            |
| Output           | Analog Voltage (AO)      |
| Input ESP32      | GPIO35                   |
| Data Type        | ADC                      |
| Measurement Unit | ppm                      |
| Power            | Sesuai spesifikasi modul |

**Koneksi:**

| Pin TDS | ESP32                     |
| ------- | ------------------------- |
| VCC     | 3.3V jika modul mendukung |
| GND     | GND                       |
| AO      | GPIO35                    |
| Probe   | Konektor modul TDS        |

**Data yang dihasilkan:**

- Raw ADC Value.
- Analog Voltage.
- Estimated TDS (ppm).

**Catatan pemrograman:**

Pembacaan sensor dilakukan menggunakan `analogRead()`. Nilai ADC dikonversi menjadi tegangan, kemudian dihitung menjadi estimasi TDS menggunakan rumus sesuai karakteristik modul.

TDS bukan sensor NPK. Sensor ini tidak dapat mengidentifikasi unsur nitrogen, fosfor, atau kalium secara individual.

Jika modul memerlukan suplai 5V, pastikan tegangan output AO tidak melebihi batas input ESP32 sebesar 3.3V. Jika melebihi batas tersebut, gunakan pembagi tegangan yang sesuai.

#### 3.3 Capacitive Soil Moisture Sensor

**Peran: Soil Condition Monitoring**

Sensor ini digunakan untuk mengukur tingkat kelembapan media tanam.

| Parameter   | Keterangan               |
| ----------- | ------------------------ |
| Sensor Type | Capacitive               |
| Output      | Analog                   |
| Input ESP32 | GPIO34                   |
| Power       | 3.3V jika didukung       |
| Data Type   | ADC                      |
| Measurement | Raw ADC / Percentage (%) |

**Koneksi:**

| Pin Sensor | ESP32              |
| ---------- | ------------------ |
| VCC        | 3.3V jika didukung |
| GND        | GND                |
| AO / AOUT  | GPIO34             |

**Data yang dihasilkan:**

- Raw ADC Value.
- Soil Moisture Percentage.
- Soil Condition Status.

**Kalibrasi sensor:**

Diperlukan dua nilai referensi:

1. `SOIL_DRY_VALUE`: nilai ADC ketika sensor berada pada media kering.
2. `SOIL_WET_VALUE`: nilai ADC ketika sensor berada pada media basah.

Kedua nilai digunakan untuk menghitung estimasi persentase kelembapan tanah.

Persentase tersebut merupakan hasil kalibrasi relatif, bukan pengukuran kadar air volumetrik secara langsung.

#### 3.4 DHT22 / AM2302

**Peran: Environmental Monitoring**

DHT22 digunakan untuk memantau suhu dan kelembapan udara di sekitar tanaman.

| Parameter         | Keterangan          |
| ----------------- | ------------------- |
| Sensor            | DHT22 / AM2302      |
| Temperature       | °C                  |
| Relative Humidity | % RH                |
| Output            | Digital             |
| Communication     | Single-wire digital |
| Input ESP32       | GPIO4               |
| Operating Voltage | 3.3V                |

**Koneksi:**

| Pin DHT22 | ESP32           |
| --------- | --------------- |
| VCC       | 3.3V            |
| DATA      | GPIO4           |
| NC        | Tidak digunakan |
| GND       | GND             |

**Data yang dihasilkan:**

- Temperature (°C).
- Relative Humidity (% RH).

Interval pembacaan disarankan minimal sekitar dua detik.

#### 3.5 Resistor 10K Ohm

**Peran: Pull-up Resistor**

Resistor digunakan untuk menstabilkan jalur komunikasi DATA pada DHT22 bare 4-pin.

| Parameter    | Nilai   |
| ------------ | ------- |
| Resistance   | 10K Ohm |
| Application  | DHT22   |
| Connection 1 | DATA    |
| Connection 2 | 3.3V    |

Resistor dipasang di antara DATA dan 3.3V, bukan secara seri dengan DATA.

Jika menggunakan modul DHT22 tiga pin yang sudah dilengkapi resistor pull-up, resistor tambahan tidak selalu diperlukan.

---

### 4. Konfigurasi Pin ESP32

Pemetaan GPIO berikut digunakan sebagai acuan utama konfigurasi firmware Arduino IDE.

| No. | Komponen         | Pin ESP32 | Mode          |
| --- | ---------------- | --------- | ------------- |
| 1   | TDS Sensor AO    | GPIO35    | INPUT ANALOG  |
| 2   | Soil Moisture AO | GPIO34    | INPUT ANALOG  |
| 3   | DHT22 DATA       | GPIO4     | INPUT DIGITAL |

**Konfigurasi power sensor:**

| Komponen      | VCC                 | GND |
| ------------- | ------------------- | --- |
| TDS Module    | 3.3V jika mendukung | GND |
| Soil Moisture | 3.3V jika mendukung | GND |
| DHT22         | 3.3V                | GND |

GPIO34 dan GPIO35 termasuk ADC1 pada ESP32 klasik sehingga dapat digunakan bersamaan dengan koneksi Wi-Fi.

---

### 5. Konfigurasi Power Supply

Pada prototype ini, sumber daya menggunakan USB 5V yang dihubungkan ke ESP32.

ESP32 menyediakan jalur keluaran 3.3V untuk sensor yang kompatibel.

| Perangkat     | Tegangan                 |
| ------------- | ------------------------ |
| ESP32         | 5V melalui USB           |
| TDS Module    | Sesuai spesifikasi modul |
| Soil Moisture | 3.3V jika didukung       |
| DHT22         | 3.3V                     |
| Resistor 10K  | Terhubung ke 3.3V        |

**Prinsip distribusi daya:**

1. ESP32 mendapatkan daya melalui USB.
2. Sensor mendapatkan daya dari jalur yang sesuai pada ESP32.
3. Semua GND sensor dihubungkan ke GND ESP32.
4. Tidak menggunakan DC-DC Step-Down Converter.
5. Pastikan total konsumsi arus sensor tidak melampaui kemampuan regulator board.
6. Jika TDS membutuhkan suplai 5V, gunakan pin 5V/VIN board yang tersedia saat ESP32 disuplai USB, dengan tetap memeriksa keamanan tegangan output analognya.

---

### 6. Konfigurasi Program Arduino IDE

Konfigurasi awal pin dan parameter firmware:

```cpp
// =====================================
// SMART AGRICULTURE IoT
// SENSOR-BASED MONITORING SYSTEM
// =====================================

// TDS SENSOR
#define TDS_PIN 35

// SOIL MOISTURE SENSOR
#define SOIL_PIN 34

// DHT22 SENSOR
#define DHT_PIN 4
#define DHT_TYPE DHT22

// ADC CONFIGURATION
#define ADC_RESOLUTION 12
#define ADC_MAX_VALUE 4095

// SOIL CALIBRATION
#define SOIL_DRY_VALUE 3000
#define SOIL_WET_VALUE 1500

// TDS CONFIGURATION
#define TDS_REFERENCE_TEMP 25.0

// SENSOR READING INTERVAL
#define SENSOR_INTERVAL 2000
```

**Catatan:**

- `TDS_PIN`: membaca output analog TDS.
- `SOIL_PIN`: membaca output analog kelembapan tanah.
- `DHT_PIN`: membaca data digital DHT22.
- `SOIL_DRY_VALUE`: nilai contoh untuk kalibrasi media kering.
- `SOIL_WET_VALUE`: nilai contoh untuk kalibrasi media basah.
- `TDS_REFERENCE_TEMP`: suhu referensi awal perhitungan TDS.

Nilai kalibrasi Soil Moisture di atas hanya placeholder. Nilai aktual harus diperoleh melalui pengujian sensor.

Suhu referensi TDS 25°C juga bukan hasil pengukuran suhu air. Karena sistem hanya memiliki DHT22 untuk suhu udara, pembacaan TDS harus dianggap sebagai estimasi dengan kompensasi suhu yang belum terukur secara langsung.

---

### 7. Library Arduino IDE

Library yang dibutuhkan:

| No. | Library                        | Fungsi                           |
| --- | ------------------------------ | -------------------------------- |
| 1   | WiFi.h                         | Menghubungkan ESP32 ke Wi-Fi     |
| 2   | DHT sensor library by Adafruit | Membaca sensor DHT22             |
| 3   | Adafruit Unified Sensor        | Dependensi DHT library           |
| 4   | Blynk Library (opsional)       | Mengirim data ke dashboard Blynk |

TDS dan Soil Moisture menggunakan fungsi bawaan Arduino `analogRead()` sehingga tidak membutuhkan library khusus.

---

### 8. Data Output Sistem

Firmware akan menghasilkan empat parameter pengukuran utama dan beberapa data pendukung.

| Parameter     | Variabel       | Format |
| ------------- | -------------- | ------ |
| TDS           | `tdsValue`     | ppm    |
| TDS ADC       | `tdsRaw`       | ADC    |
| Soil Moisture | `soilMoisture` | %      |
| Soil ADC      | `soilRaw`      | ADC    |
| Temperature   | `temperature`  | °C     |
| Air Humidity  | `humidity`     | % RH   |

**Contoh format data JSON:**

```json
{
  "tds": 450,
  "tds_raw": 1850,
  "soil_moisture": 35,
  "soil_raw": 2100,
  "temperature": 29.5,
  "humidity": 72
}
```

Data di atas hanya contoh struktur output, bukan hasil pembacaan aktual.

---

### 9. Rancangan Dashboard IoT

Dashboard digunakan untuk menampilkan hasil pembacaan sensor secara real-time.

Fitur dashboard yang direncanakan:

| No. | Fitur                    | Keterangan                               |
| --- | ------------------------ | ---------------------------------------- |
| 1   | TDS Monitoring           | Menampilkan nilai TDS dalam ppm          |
| 2   | Soil Moisture Monitoring | Menampilkan kelembapan tanah dalam %     |
| 3   | Temperature Monitoring   | Menampilkan suhu udara dalam °C          |
| 4   | Humidity Monitoring      | Menampilkan kelembapan udara dalam % RH  |
| 5   | Sensor Charts            | Menampilkan grafik perubahan data sensor |
| 6   | Sensor History           | Menyimpan riwayat pengukuran             |
| 7   | Wi-Fi Status             | Menampilkan status koneksi perangkat     |

Dashboard dapat dikembangkan menggunakan Blynk IoT sebagai platform awal.

Tidak terdapat tombol pengendalian pompa atau aktuator karena sistem hanya difokuskan pada monitoring sensor.

---

### 10. Batasan Sistem Prototype

Dengan konfigurasi hardware yang tersedia, sistem dapat melakukan:

- Monitoring kelembapan tanah.
- Monitoring suhu udara.
- Monitoring kelembapan udara.
- Monitoring estimasi TDS air.
- Pengiriman data sensor melalui Wi-Fi.
- Visualisasi data melalui dashboard.
- Penyimpanan riwayat data pengukuran.

Sistem belum dapat melakukan:

- Penyiraman otomatis.
- Pengendalian pompa.
- Pengukuran debit air.
- Deteksi level air tangki.
- Pengukuran pH air.
- Identifikasi kandungan NPK secara individual.
- Pengukuran suhu air secara langsung.

---

### 11. Kesimpulan

Smart Agriculture IoT – Sensor-Based Monitoring System dirancang sebagai prototype pemantauan pertanian berbasis ESP32 dengan tiga sensor utama, yaitu TDS Meter, Capacitive Soil Moisture, dan DHT22.

Seluruh sensor terintegrasi dengan ESP32 untuk memperoleh, mengolah, dan mengirimkan data lingkungan pertanian melalui jaringan Wi-Fi.

Pengembangan sistem difokuskan pada pengujian sensor, kalibrasi, pemrosesan data, dan integrasi dashboard IoT tanpa menggunakan aktuator maupun rangkaian pengendalian perangkat eksternal.

Dokumen ini menjadi acuan utama dalam konfigurasi hardware dan pengembangan firmware menggunakan Arduino IDE.
