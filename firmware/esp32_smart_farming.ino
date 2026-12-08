/**
 * Smart Farming Cabai — Firmware ESP32 (Arduino Framework / C++)
 * Kelompok 1 — D3 Teknologi Informasi, Politeknik Negeri Madiun
 * Referensi: PRD v3.0 (Hardware Aktual: DHT22 + Soil Moisture + DFRobot SEN0244 + 1 Relay Pompa)
 *
 * Dependensi Library (Arduino Library Manager / PlatformIO):
 *   - DHT sensor library by Adafruit (+ Adafruit Unified Sensor)
 *   - ArduinoJson v7.x by Benoit Blanchon
 *
 * Catatan Keamanan:
 *   - Ganti placeholder WIFI_* dan FIREBASE_* di bawah (atau pisahkan ke file secrets.h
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
const char* FIREBASE_DB_URL  = "https://YOUR_PROJECT_ID-default-rtdb.asia-southeast1.firebasedatabase.app";
const char* DEVICE_EMAIL     = "device-esp32@smartfarming.local";
const char* DEVICE_PASSWORD  = "CHANGE_ME_STRONG_PASSWORD";

const char* DEVICE_ID        = "esp32_01";
const char* DEVICE_NAME      = "Kebun Cabai 01";
const char* FIRMWARE_VERSION = "1.2.0";

// ============================================================================
// 2. KONFIGURASI PIN HARDWARE AKTUAL
// ============================================================================
constexpr int PIN_DHT22         = 4;   // DHT22 Data pin
constexpr int PIN_SOIL_MOISTURE = 34;  // ADC1_CH6 (input only, aman saat WiFi aktif)
constexpr int PIN_TDS_SEN0244   = 35;  // ADC1_CH7 (DFRobot Gravity Analog TDS Sensor)
constexpr int PIN_RELAY_PUMP    = 26;  // Relay Pompa Irigasi
constexpr bool RELAY_ACTIVE_LOW = true;

// Kalibrasi ADC Soil Moisture (sesuaikan hasil pengukuran udara kering & air)
constexpr int SOIL_ADC_DRY = 3200;
constexpr int SOIL_ADC_WET = 1350;

// Konstanta ADC ESP32 & DFRobot SEN0244
constexpr float ADC_VREF = 3.3f;
constexpr int   ADC_MAX  = 4095;

// ============================================================================
// 3. GUARDRAILS KESELAMATAN & INTERVAL (PRD v3.0 BAGIAN 4.2 & 7.2)
// ============================================================================
constexpr unsigned long SENSOR_INTERVAL_MS     = 5000UL;    // 5 detik
constexpr unsigned long HISTORY_INTERVAL_MS    = 300000UL;  // 5 menit
constexpr unsigned long TOKEN_REFRESH_MS       = 3000000UL; // 50 menit (< 55 menit)
constexpr unsigned long MAX_PUMP_RUNTIME_MS    = 180000UL;  // 180 detik (3 menit)
constexpr unsigned long COOLDOWN_DURATION_MS   = 300000UL;  // 300 detik (5 menit)
constexpr float         AUTO_PUMP_ON_MOISTURE  = 35.0f;
constexpr float         AUTO_PUMP_OFF_MOISTURE = 60.0f;

DHT dht(PIN_DHT22, DHT22);
WiFiClientSecure secureClient;

// State Autentikasi
String idToken = "";
unsigned long tokenObtainedMs = 0;

// State Aktuator & Device Shadow
String activeMode       = "AUTO";
String lastCommandId    = "";
bool   pumpOn           = false;
bool   safetyLock       = false;
String pumpTrigger      = "AUTO";
unsigned long pumpStartedMs   = 0;
unsigned long pumpTargetEndMs = 0;
unsigned long cooldownUntilMs = 0;
unsigned long lastSensorMs    = 0;
unsigned long lastHistoryMs   = 0;

// ============================================================================
// 4. HELPER AKTUATOR & PEMBACAAN SENSOR
// ============================================================================
void applyRelayOutput(bool turnOn) {
  int level = RELAY_ACTIVE_LOW ? (turnOn ? LOW : HIGH) : (turnOn ? HIGH : LOW);
  digitalWrite(PIN_RELAY_PUMP, level);
}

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

float readSoilMoisturePercent() {
  int raw = readMedianAdc(PIN_SOIL_MOISTURE);
  float pct = (float)(SOIL_ADC_DRY - raw) * 100.0f / (float)(SOIL_ADC_DRY - SOIL_ADC_WET);
  if (pct < 0.0f) pct = 0.0f;
  if (pct > 100.0f) pct = 100.0f;
  return pct;
}

float readTdsPpm(float temperatureC) {
  int raw = readMedianAdc(PIN_TDS_SEN0244);
  float voltage = (raw * ADC_VREF) / (float)ADC_MAX;
  float compCoeff = 1.0f + 0.02f * (temperatureC - 25.0f);
  float compVoltage = voltage / compCoeff;
  // Rumus polinomial resmi DFRobot Gravity Analog TDS Sensor (SEN0244)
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
// 5. FIREBASE AUTH & RTDB HTTPS REST API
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

bool rtdbSend(const char* method, const String& path, const String& jsonPayload, String* outBody = nullptr) {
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

  if (code == 401) {
    http.end();
    if (firebaseSignIn()) {
      return rtdbSend(method, path, jsonPayload, outBody);
    }
    return false;
  }

  if (outBody && code >= 200 && code < 300) {
    *outBody = http.getString();
  }
  http.end();
  return code >= 200 && code < 300;
}

void stopPump(const char* trigger, unsigned long nowMs) {
  if (!pumpOn) return;
  pumpOn = false;
  applyRelayOutput(false);
  cooldownUntilMs = nowMs + COOLDOWN_DURATION_MS;
  Serial.printf("[Pump] OFF (trigger=%s), cooldown 300s dimulai.\n", trigger);
}

// ============================================================================
// 6. SETUP & LOOP UTAMA
// ============================================================================
void setup() {
  Serial.begin(115200);
  pinMode(PIN_RELAY_PUMP, OUTPUT);
  applyRelayOutput(false);

  analogReadResolution(12);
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

  // Kirim metadata perangkat awal
  JsonDocument devDoc;
  devDoc["name"] = DEVICE_NAME;
  devDoc["firmware_version"] = FIRMWARE_VERSION;
  devDoc["last_seen"][".sv"] = "timestamp";
  String devJson;
  serializeJson(devDoc, devJson);
  rtdbSend("PATCH", String("devices/") + DEVICE_ID, devJson);
}

void loop() {
  unsigned long nowMs = millis();

  // 1. Guardrail lokal tetap berjalan meski WiFi/Internet terputus
  if (safetyLock && (long)(nowMs - cooldownUntilMs) >= 0) {
    safetyLock = false;
    Serial.println("[Safety] Cooldown selesai, safety_lock dilepas.");
  }

  if (pumpOn) {
    unsigned long runElapsed = nowMs - pumpStartedMs;
    if (runElapsed >= MAX_PUMP_RUNTIME_MS) {
      safetyLock = true;
      stopPump("SAFETY_LOCK", nowMs);
    } else if (pumpTrigger == "MANUAL" && (long)(nowMs - pumpTargetEndMs) >= 0) {
      stopPump("MANUAL", nowMs);
    }
  }

  if (nowMs - lastSensorMs < SENSOR_INTERVAL_MS) {
    delay(50);
    return;
  }
  lastSensorMs = nowMs;

  // 2. Baca 3 modul sensor fisik (4 parameter)
  float temp = dht.readTemperature();
  float hum  = dht.readHumidity();
  float soil = readSoilMoisturePercent();
  float tds  = readTdsPpm(isnan(temp) ? 25.0f : temp);
  float ec   = roundf((tds / 500.0f) * 100.0f) / 100.0f;
  bool valid = isPhysicalReadingValid(temp, hum, soil, tds);

  // 3. Jalankan logika AUTO lokal bila pembacaan valid
  if (valid && activeMode == "AUTO") {
    bool inCooldown = (long)(nowMs - cooldownUntilMs) < 0;
    if (!pumpOn && !safetyLock && !inCooldown && soil < AUTO_PUMP_ON_MOISTURE) {
      pumpOn = true;
      pumpTrigger = "AUTO";
      pumpStartedMs = nowMs;
      pumpTargetEndMs = nowMs + MAX_PUMP_RUNTIME_MS;
      applyRelayOutput(true);
      Serial.println("[AUTO] Kelembapan tanah rendah -> Pompa ON.");
    } else if (pumpOn && pumpTrigger == "AUTO" && soil >= AUTO_PUMP_OFF_MOISTURE) {
      stopPump("AUTO", nowMs);
    }
  }

  // 4. Sinkronisasi dengan Firebase RTDB bila WiFi terhubung
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[WiFi] Terputus — guardrail lokal tetap aktif.");
    return;
  }

  // 4a. Baca node controls (Device Shadow desired state)
  String controlsBody;
  if (rtdbSend("GET", "controls", "", &controlsBody) && controlsBody != "null") {
    JsonDocument ctrlDoc;
    if (!deserializeJson(ctrlDoc, controlsBody)) {
      String reqMode = ctrlDoc["mode"] | activeMode;
      if (reqMode == "MANUAL" || reqMode == "AUTO") activeMode = reqMode;

      String cmdId = ctrlDoc["command_id"] | "";
      if (cmdId.length() > 0 && cmdId != lastCommandId) {
        lastCommandId = cmdId;
        bool reqPump = ctrlDoc["irrigation_pump"] | false;
        unsigned long durSec = ctrlDoc["duration_seconds"] | 120;
        if (durSec < 10) durSec = 10;
        if (durSec > 180) durSec = 180;

        if (reqPump && !safetyLock && !pumpOn) {
          pumpOn = true;
          pumpTrigger = "MANUAL";
          pumpStartedMs = nowMs;
          pumpTargetEndMs = nowMs + (durSec * 1000UL);
          applyRelayOutput(true);
        } else if (!reqPump && pumpOn) {
          stopPump("MANUAL", nowMs);
        }
      }
    }
  }

  // 4b. Kirim sensors/latest & heartbeat devices/esp32_01/last_seen
  if (valid) {
    JsonDocument sensorDoc;
    sensorDoc["device_id"] = DEVICE_ID;
    sensorDoc["soil_moisture"] = roundf(soil * 10.0f) / 10.0f;
    sensorDoc["temperature"] = roundf(temp * 10.0f) / 10.0f;
    sensorDoc["humidity"] = roundf(hum * 10.0f) / 10.0f;
    sensorDoc["tds"] = (int)roundf(tds);
    sensorDoc["ec"] = ec;
    sensorDoc["status_valid"] = true;
    sensorDoc["timestamp"][".sv"] = "timestamp";

    String sensorJson;
    serializeJson(sensorDoc, sensorJson);
    rtdbSend("PUT", "sensors/latest", sensorJson);

    if (nowMs - lastHistoryMs >= HISTORY_INTERVAL_MS) {
      rtdbSend("POST", "history", sensorJson);
      lastHistoryMs = nowMs;
    }
  }

  JsonDocument hbDoc;
  hbDoc["last_seen"][".sv"] = "timestamp";
  String hbJson;
  serializeJson(hbDoc, hbJson);
  rtdbSend("PATCH", String("devices/") + DEVICE_ID, hbJson);

  // 4c. Kirim konfirmasi actuator_status (Device Shadow actual state)
  unsigned long remSec = (pumpOn && (long)(pumpTargetEndMs - nowMs) > 0)
                           ? (pumpTargetEndMs - nowMs) / 1000UL
                           : 0UL;
  JsonDocument actDoc;
  actDoc["irrigation_pump"] = pumpOn;
  actDoc["active_mode"] = activeMode;
  actDoc["last_command_id"] = lastCommandId;
  actDoc["remaining_seconds"] = remSec;
  actDoc["safety_lock"] = safetyLock;
  actDoc["last_updated"][".sv"] = "timestamp";
  String actJson;
  serializeJson(actDoc, actJson);
  rtdbSend("PUT", "actuator_status", actJson);
}
