/**
 * Smart Agriculture IoT — Sensor-Based Monitoring System (ESP32 DevKit V1)
 * Kelompok 1 — D3 Teknologi Informasi, Politeknik Negeri Madiun
 * Acuan Spesifikasi: hardware.md
 *
 * Konfigurasi Hardware Aktual (3 Sensor Input, Tanpa Relay / Pompa / Aktuator):
 *   1. TDS Analog Sensor Module     : AO   -> GPIO 35 (ADC1_CH7) | VCC -> 3.3V* | GND -> GND
 *   2. Capacitive Soil Moisture     : AO   -> GPIO 34 (ADC1_CH6) | VCC -> 3.3V  | GND -> GND
 *   3. DHT22 / AM2302 (+ R 10K Ω)   : DATA -> GPIO 4             | VCC -> 3.3V  | GND -> GND
 *   (*Jika modul TDS memerlukan 5V, pastikan tegangan output AO <= 3.3V)
 *
 * Dependensi Library (Arduino Library Manager / PlatformIO):
 *   - DHT sensor library by Adafruit (+ Adafruit Unified Sensor)
 *   - ArduinoJson v7.x by Benoit Blanchon
 *
 * Catatan Keamanan:
 *   - Ganti placeholder WIFI_* dan FIREBASE_* di bawah (atau pisahkan ke secrets.h
 *     yang dimasukkan ke .gitignore sebelum upload).
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <DHT.h>

// ============================================================================
// 1. KONFIGURASI JARINGAN & FIREBASE (GANTI SEBELUM FLASH KE ESP32)
// ============================================================================
const char* WIFI_SSID        = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD    = "YOUR_WIFI_PASSWORD";

const char* FIREBASE_API_KEY = "YOUR_FIREBASE_API_KEY";
const char* FIREBASE_DB_URL  = "https://smart-farm-iot-27561-default-rtdb.asia-southeast1.firebasedatabase.app";
const char* DEVICE_EMAIL     = "device-esp32@smartfarming.local";
const char* DEVICE_PASSWORD  = "CHANGE_ME_STRONG_PASSWORD";

const char* DEVICE_ID        = "esp32_01";
const char* DEVICE_NAME      = "Kebun Cabai 01";
const char* FIRMWARE_VERSION = "2.1.0-sensor-only";

// ============================================================================
// 2. KONFIGURASI PIN & PARAMETER SENSOR (SESUAI hardware.md BAGIAN 4 & 6)
// ============================================================================
// TDS SENSOR
#define TDS_PIN 35

// SOIL MOISTURE SENSOR
#define SOIL_PIN 34

// DHT22 SENSOR
#define DHT_PIN 4
#define DHT_TYPE DHT22

// ADC CONFIGURATION (ESP32 12-bit: 0–4095)
#define ADC_RESOLUTION 12
#define ADC_MAX_VALUE 4095
constexpr float ADC_VREF = 3.3f;

// SOIL CALIBRATION (Placeholder — sesuaikan hasil pengujian media kering & basah)
#define SOIL_DRY_VALUE 3000
#define SOIL_WET_VALUE 1500

// TDS CONFIGURATION (Suhu referensi air 25.0°C — DHT22 hanya mengukur suhu udara)
#define TDS_REFERENCE_TEMP 25.0f

// INTERVAL PEMBACAAN & PENGIRIMAN
#define SENSOR_INTERVAL 2000UL             // 2 detik pembacaan lokal & Serial Monitor
constexpr unsigned long UPLOAD_INTERVAL_MS    = 5000UL;    // 5 detik kirim sensors/latest & heartbeat
constexpr unsigned long HISTORY_INTERVAL_MS   = 300000UL;  // 5 menit POST ke node history
constexpr unsigned long THRESHOLD_SYNC_MS     = 60000UL;   // 60 detik sinkronisasi settings/thresholds
constexpr unsigned long TOKEN_REFRESH_MS      = 3000000UL; // 50 menit (< 55 menit)
constexpr unsigned long NOTIF_COOLDOWN_MS     = 300000UL;  // 5 menit deduplikasi notifikasi kritis

struct ThresholdRange {
  float minVal;
  float maxVal;
};

// Default ambang batas (disinkronkan berkala dari `settings/thresholds`)
ThresholdRange thTemp = { 22.0f, 30.0f };
ThresholdRange thHum  = { 55.0f, 80.0f };
ThresholdRange thSoil = { 40.0f, 70.0f };
ThresholdRange thTds  = { 500.0f, 850.0f };

DHT dht(DHT_PIN, DHT_TYPE);
WiFiClientSecure secureClient;

// State Autentikasi & Timer
String idToken = "";
unsigned long tokenObtainedMs = 0;
unsigned long lastReadMs      = 0;
unsigned long lastUploadMs    = 0;
unsigned long lastHistoryMs   = 0;
unsigned long lastThresholdMs = 0;

// Cooldown notifikasi per parameter (0=soil, 1=temp, 2=hum, 3=tds)
unsigned long lastNotifSentMs[4] = { 0, 0, 0, 0 };
bool          hasNotifSent[4]    = { false, false, false, false };

// ============================================================================
// 3. PEMBACAAN, FILTER MEDIAN & VALIDASI 3 SENSOR FISIK
// ============================================================================
int readMedianAdc(int pin, int samples = 11) {
  int buf[15];
  int n = samples > 15 ? 15 : samples;
  for (int i = 0; i < n; i++) {
    buf[i] = analogRead(pin);
    delay(5);
  }
  for (int i = 0; i < n - 1; i++) {
    for (int j = i + 1; j < n; j++) {
      if (buf[j] < buf[i]) {
        int tmp = buf[i];
        buf[i] = buf[j];
        buf[j] = tmp;
      }
    }
  }
  return buf[n / 2];
}

float convertSoilAdcToPercent(int soilRaw) {
  float pct = (float)(SOIL_DRY_VALUE - soilRaw) * 100.0f / (float)(SOIL_DRY_VALUE - SOIL_WET_VALUE);
  if (pct < 0.0f) pct = 0.0f;
  if (pct > 100.0f) pct = 100.0f;
  return pct;
}

float convertTdsAdcToPpm(int tdsRaw, float referenceTempC = TDS_REFERENCE_TEMP) {
  float voltage = (tdsRaw * ADC_VREF) / (float)ADC_MAX_VALUE;
  float compCoeff = 1.0f + 0.02f * (referenceTempC - 25.0f);
  float compVoltage = voltage / compCoeff;
  // Rumus polinomial estimasi TDS (DFRobot / Gravity Analog TDS)
  float tds = (133.42f * compVoltage * compVoltage * compVoltage
             - 255.86f * compVoltage * compVoltage
             + 857.39f * compVoltage) * 0.5f;
  if (tds < 0.0f) tds = 0.0f;
  if (tds > 1000.0f) tds = 1000.0f;
  return tds;
}

bool isPhysicalReadingValid(float temp, float hum, float soil, float tds) {
  if (isnan(temp) || isnan(hum) || isnan(soil) || isnan(tds)) return false;
  if (temp < -20.0f || temp > 80.0f) return false;
  if (hum < 0.0f || hum > 100.0f) return false;
  if (soil < 0.0f || soil > 100.0f) return false;
  if (tds < 0.0f || tds > 1000.0f) return false;
  return true;
}

// ============================================================================
// 4. FIREBASE AUTH & RTDB HTTPS REST API
// ============================================================================
bool firebaseSignIn() {
  HTTPClient http;
  String url = String("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=") + FIREBASE_API_KEY;
  http.begin(secureClient, url);
  http.addHeader("Content-Type", "application/json");

  JsonDocument reqDoc;
  reqDoc["email"] = DEVICE_EMAIL;
  reqDoc["password"] = DEVICE_PASSWORD;
  reqDoc["returnSecureToken"] = true;

  String body;
  serializeJson(reqDoc, body);

  int code = http.POST(body);
  bool ok = false;
  if (code == 200) {
    JsonDocument resDoc;
    if (!deserializeJson(resDoc, http.getString())) {
      idToken = resDoc["idToken"].as<String>();
      tokenObtainedMs = millis();
      ok = idToken.length() > 0;
      Serial.println("[Auth] Login Firebase berhasil.");
    }
  } else {
    Serial.printf("[Auth] Gagal login Firebase (HTTP %d)\n", code);
  }
  http.end();
  return ok;
}

bool ensureAuthToken() {
  if (idToken.length() == 0 || (millis() - tokenObtainedMs) >= TOKEN_REFRESH_MS) {
    return firebaseSignIn();
  }
  return true;
}

bool rtdbSend(
  const char* method,
  const String& path,
  const String& jsonPayload,
  String* outBody = nullptr,
  bool allowRetry = true
) {
  if (!ensureAuthToken()) return false;
  HTTPClient http;
  String url = String(FIREBASE_DB_URL) + "/" + path + ".json?auth=" + idToken;
  http.begin(secureClient, url);
  http.addHeader("Content-Type", "application/json");

  int code = -1;
  if (strcmp(method, "GET") == 0) code = http.GET();
  else if (strcmp(method, "PUT") == 0) code = http.PUT(jsonPayload);
  else if (strcmp(method, "PATCH") == 0) code = http.PATCH(jsonPayload);
  else if (strcmp(method, "POST") == 0) code = http.POST(jsonPayload);

  if (code == 401 && allowRetry) {
    http.end();
    if (firebaseSignIn()) {
      return rtdbSend(method, path, jsonPayload, outBody, false);
    }
    return false;
  }

  if (outBody && code >= 200 && code < 300) {
    *outBody = http.getString();
  }
  http.end();
  return code >= 200 && code < 300;
}

void syncThresholdsFromRtdb() {
  String body;
  if (!rtdbSend("GET", "settings/thresholds", "", &body) || body == "null") return;
  JsonDocument doc;
  if (deserializeJson(doc, body)) return;

  auto applyIfValid = [](JsonVariant obj, ThresholdRange& target, float physMin, float physMax) {
    if (!obj.is<JsonObject>()) return;
    float mn = obj["min"] | target.minVal;
    float mx = obj["max"] | target.maxVal;
    if (mn >= physMin && mx <= physMax && mn < mx) {
      target.minVal = mn;
      target.maxVal = mx;
    }
  };

  applyIfValid(doc["temperature"], thTemp, -20.0f, 80.0f);
  applyIfValid(doc["humidity"], thHum, 0.0f, 100.0f);
  applyIfValid(doc["soil_moisture"], thSoil, 0.0f, 100.0f);
  applyIfValid(doc["tds"], thTds, 0.0f, 1000.0f);
}

void checkAndSendCriticalNotif(
  int idx,
  const char* paramKey,
  const char* label,
  const char* unit,
  float val,
  const ThresholdRange& th,
  float margin,
  float physMin,
  float physMax,
  bool capTds950,
  unsigned long nowMs
) {
  float critLow = max(physMin, th.minVal - margin);
  float rawCritHigh = th.maxVal + margin;
  float critHigh = capTds950
    ? min(physMax, min(max(th.maxVal, 950.0f), rawCritHigh))
    : min(physMax, rawCritHigh);

  bool isLow  = val < critLow;
  bool isHigh = val > critHigh;
  if (!isLow && !isHigh) return;

  if (hasNotifSent[idx] && (nowMs - lastNotifSentMs[idx]) < NOTIF_COOLDOWN_MS) {
    return;
  }

  hasNotifSent[idx] = true;
  lastNotifSentMs[idx] = nowMs;

  char valBuf[16];
  if (strcmp(paramKey, "temperature") == 0) snprintf(valBuf, sizeof(valBuf), "%.1f", val);
  else snprintf(valBuf, sizeof(valBuf), "%d", (int)roundf(val));

  const char* condWord = isLow ? "terlalu rendah" : "terlalu tinggi";

  JsonDocument notifDoc;
  notifDoc["type"] = "ERROR";
  notifDoc["title"] = String(label) + " kritis (" + condWord + ")";
  notifDoc["parameter"] = paramKey;
  notifDoc["message"] = String("Sensor mencatat ") + label + " " + valBuf + " " + unit
                      + " di luar batas aman. Periksa kondisi kebun segera.";
  notifDoc["read"] = false;
  notifDoc["timestamp"][".sv"] = "timestamp";

  String notifJson;
  serializeJson(notifDoc, notifJson);
  rtdbSend("POST", "notifications", notifJson);
}

// ============================================================================
// 5. SETUP & LOOP UTAMA (SENSOR-BASED MONITORING SYSTEM)
// ============================================================================
void setup() {
  Serial.begin(115200);
  analogReadResolution(ADC_RESOLUTION);
  dht.begin();

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("[WiFi] Menghubungkan");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println(" Terhubung!");

  // Catatan: Untuk produksi, gunakan setCACert(ROOT_CA) agar sertifikat TLS tervalidasi penuh.
  secureClient.setInsecure();
  firebaseSignIn();

  // Kirim metadata perangkat awal sesuai hardware.md (3 sensor input, tanpa aktuator)
  JsonDocument devDoc;
  devDoc["name"] = DEVICE_NAME;
  devDoc["firmware_version"] = FIRMWARE_VERSION;
  JsonArray sensorsArr = devDoc["sensors_installed"].to<JsonArray>();
  sensorsArr.add("dht22");
  sensorsArr.add("soil_moisture");
  sensorsArr.add("sen0244_tds");
  devDoc["actuators_installed"].to<JsonArray>();
  devDoc["last_seen"][".sv"] = "timestamp";

  String devJson;
  serializeJson(devDoc, devJson);
  rtdbSend("PATCH", String("devices/") + DEVICE_ID, devJson);

  syncThresholdsFromRtdb();
  lastThresholdMs = millis();
}

void loop() {
  unsigned long nowMs = millis();
  if (nowMs - lastReadMs < SENSOR_INTERVAL) {
    delay(50);
    return;
  }
  lastReadMs = nowMs;

  // 1. Baca 3 sensor fisik sesuai hardware.md (interval >= 2 detik untuk DHT22)
  int   tdsRaw       = readMedianAdc(TDS_PIN);
  int   soilRaw      = readMedianAdc(SOIL_PIN);
  float temperature  = dht.readTemperature();
  float humidity     = dht.readHumidity();
  float soilMoisture = convertSoilAdcToPercent(soilRaw);
  float tdsValue     = convertTdsAdcToPpm(tdsRaw, TDS_REFERENCE_TEMP);
  float ecValue      = roundf((tdsValue / 500.0f) * 100.0f) / 100.0f;
  bool  valid        = isPhysicalReadingValid(temperature, humidity, soilMoisture, tdsValue);

  // Output Serial Monitor (termasuk raw ADC untuk kemudahan kalibrasi)
  Serial.printf(
    "[Sensor] T=%.1f°C | H=%.1f%% | Soil=%.1f%% (ADC=%d) | TDS=%d ppm (EC=%.2f, ADC=%d) | Valid=%s\n",
    temperature, humidity, soilMoisture, soilRaw, (int)roundf(tdsValue), ecValue, tdsRaw,
    valid ? "YA" : "TIDAK"
  );

  // 2. Kirim data ke Firebase RTDB tiap 5 detik (hemat kuota & selaras dashboard)
  if (nowMs - lastUploadMs < UPLOAD_INTERVAL_MS) {
    return;
  }
  lastUploadMs = nowMs;

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WiFi] Terputus — mencoba sambung ulang...");
    WiFi.reconnect();
    return;
  }

  // 2a. Sinkronisasi ambang batas dinamis tiap 60 detik
  if (nowMs - lastThresholdMs >= THRESHOLD_SYNC_MS) {
    syncThresholdsFromRtdb();
    lastThresholdMs = nowMs;
  }

  // 2b. Kirim sensors/latest (dengan tds_raw & soil_raw sesuai hardware.md), history, & notifikasi
  if (valid) {
    JsonDocument sensorDoc;
    sensorDoc["device_id"]     = DEVICE_ID;
    sensorDoc["temperature"]   = roundf(temperature * 10.0f) / 10.0f;
    sensorDoc["humidity"]      = roundf(humidity * 10.0f) / 10.0f;
    sensorDoc["soil_moisture"] = roundf(soilMoisture * 10.0f) / 10.0f;
    sensorDoc["soil_raw"]      = soilRaw;
    sensorDoc["tds"]           = (int)roundf(tdsValue);
    sensorDoc["tds_raw"]       = tdsRaw;
    sensorDoc["ec"]            = ecValue;
    sensorDoc["status_valid"]  = true;
    sensorDoc["timestamp"][".sv"] = "timestamp";

    String sensorJson;
    serializeJson(sensorDoc, sensorJson);
    rtdbSend("PUT", "sensors/latest", sensorJson);

    if (nowMs - lastHistoryMs >= HISTORY_INTERVAL_MS) {
      rtdbSend("POST", "history", sensorJson);
      lastHistoryMs = nowMs;
    }

    // Evaluasi notifikasi kritis (deduplikasi 5 menit per parameter)
    checkAndSendCriticalNotif(0, "soil_moisture", "Kelembapan tanah", "%",   soilMoisture, thSoil, 10.0f,  0.0f,  100.0f, false, nowMs);
    checkAndSendCriticalNotif(1, "temperature",   "Suhu udara",       "°C",  temperature,  thTemp,  4.0f, -20.0f,  80.0f, false, nowMs);
    checkAndSendCriticalNotif(2, "humidity",      "Kelembapan udara", "%",   humidity,     thHum,  10.0f,  0.0f,  100.0f, false, nowMs);
    checkAndSendCriticalNotif(3, "tds",           "Nutrisi (TDS)",    "ppm", tdsValue,     thTds, 150.0f,  0.0f, 1000.0f, true,  nowMs);
  }

  // 2c. Kirim heartbeat devices/esp32_01/last_seen
  JsonDocument hbDoc;
  hbDoc["last_seen"][".sv"] = "timestamp";
  String hbJson;
  serializeJson(hbDoc, hbJson);
  rtdbSend("PATCH", String("devices/") + DEVICE_ID, hbJson);
}
