/**
 * Konfigurasi Ambang Batas Agronomi (4 Sensor Fisik) & Guardrails Keselamatan
 *
 * Hardware Aktual:
 * 1. DHT22           -> temperature (°C), humidity (%)
 * 2. Soil Moisture   -> soil_moisture (%)
 * 3. DFRobot SEN0244 -> tds (ppm, rentang 0-1000 ppm) + turunan ec = tds / 500 (mS/cm)
 *
 * Seluruh evaluasi batas menggunakan rentang kontinu (tanpa celah floating-point).
 */

export const SENSOR_KEYS = ["temperature", "humidity", "soil_moisture", "tds"];

/**
 * Kapabilitas Hardware Aktual (3 Sensor Fisik + 2 Relay Aktuator)
 * 1. DHT22 (GPIO 4)          -> temperature (°C), humidity (%)
 * 2. Soil Moisture (GPIO 34) -> soil_moisture (%)
 * 3. TDS SEN0244 (GPIO 35)   -> tds (ppm) + ec (mS/cm)
 * 4. Relay 1 (GPIO 26)       -> irrigation_pump (Pompa Irigasi)
 * 5. Relay 2 (GPIO 27)       -> nutrition_pump (Pompa Nutrisi)
 */
export const HARDWARE_CAPABILITIES = {
  SENSORS_INSTALLED: ["dht22", "soil_moisture", "sen0244_tds"],
  ACTUATORS_INSTALLED: ["irrigation_pump", "nutrition_pump"],
  HAS_IRRIGATION_PUMP: true,
  HAS_NUTRITION_VALVE: true,
  MONITORING_ONLY: false,
  PIN_MAP: {
    DHT22: "GPIO 4",
    SOIL_MOISTURE: "GPIO 34",
    TDS_SEN0244: "GPIO 35",
    RELAY_1_PUMP: "GPIO 26",
    RELAY_2_NUTRITION: "GPIO 27",
  },
};

export const SENSOR_META = {
  temperature: {
    key: "temperature",
    label: "Suhu udara",
    shortLabel: "Suhu",
    hardware: "DHT22",
    unit: "°C",
    decimals: 1,
    physicalMin: -20,
    physicalMax: 80,
    warningMargin: 4.0,
    chartColor: "#246B45",
    icon: "thermo",
  },
  humidity: {
    key: "humidity",
    label: "Kelembapan udara",
    shortLabel: "Kelembapan udara",
    hardware: "DHT22",
    unit: "%",
    decimals: 0,
    physicalMin: 0,
    physicalMax: 100,
    warningMargin: 10.0,
    chartColor: "#3D8560",
    icon: "droplet",
  },
  soil_moisture: {
    key: "soil_moisture",
    label: "Kelembapan tanah",
    shortLabel: "Kelembapan tanah",
    hardware: "Soil Moisture",
    unit: "%",
    decimals: 0,
    physicalMin: 0,
    physicalMax: 100,
    warningMargin: 10.0,
    chartColor: "#18392B",
    icon: "sprout",
  },
  tds: {
    key: "tds",
    label: "Nutrisi (TDS)",
    shortLabel: "TDS",
    hardware: "DFRobot SEN0244",
    unit: "ppm",
    decimals: 0,
    physicalMin: 0,
    physicalMax: 1000,
    warningMargin: 150,
    maxWarningCap: 950,
    chartColor: "#8A7336",
    icon: "flask",
  },
};

/**
 * Ambang batas Normal (inklusif) default — sinkron dengan node RTDB `settings/thresholds`.
 */
export const DEFAULT_THRESHOLDS = {
  temperature: { min: 22.0, max: 30.0 },
  humidity: { min: 55.0, max: 80.0 },
  soil_moisture: { min: 40.0, max: 70.0 },
  tds: { min: 500, max: 850 },
};

/**
 * Konstanta Guardrails Keselamatan & Reliabilitas (PRD v3.0 Bagian 4.2 & 7.2)
 */
export const GUARDRAILS = {
  MAX_RUN_TIME_SECONDS: 180,
  MAX_NUTRITION_RUN_TIME_SECONDS: 60,
  MIN_NUTRITION_DURATION_SECONDS: 5,
  DEFAULT_NUTRITION_DURATION_SECONDS: 30,
  NUTRITION_DURATION_PRESETS_SECONDS: [15, 30, 60],
  COOLDOWN_SECONDS: 300,
  MIN_MANUAL_DURATION_SECONDS: 10,
  MAX_MANUAL_DURATION_SECONDS: 180,
  DEFAULT_MANUAL_DURATION_SECONDS: 120,
  DURATION_PRESETS_SECONDS: [60, 120, 180],
  PENDING_TIMEOUT_MS: 15000,
  OFFLINE_THRESHOLD_MS: 30000,
  HEARTBEAT_CHECK_MS: 5000,
  AUTO_PUMP_ON_MOISTURE: 35.0,
  AUTO_PUMP_OFF_MOISTURE: 60.0,
  NOTIFICATION_COOLDOWN_SECONDS: 300,
};

export const STATUS_LEVELS = {
  NORMAL: "NORMAL",
  WARNING: "WARNING",
  CRITICAL: "CRITICAL",
  INVALID: "INVALID",
};

export const STATUS_STYLES = {
  NORMAL: {
    level: "NORMAL",
    label: "Normal",
    badgeClass: "sf-badge sf-badge-normal",
    textColor: "#246B45",
  },
  WARNING: {
    level: "WARNING",
    label: "Pantau",
    badgeClass: "sf-badge sf-badge-warning",
    textColor: "#9A6700",
  },
  CRITICAL: {
    level: "CRITICAL",
    label: "Kritis",
    badgeClass: "sf-badge sf-badge-critical",
    textColor: "#B74736",
  },
  INVALID: {
    level: "INVALID",
    label: "Tidak valid",
    badgeClass: "sf-badge sf-badge-muted",
    textColor: "#6B7C71",
  },
};

/**
 * Konversi standar DFRobot SEN0244: EC (mS/cm) = TDS (ppm) / 500
 * @param {number} tds
 * @returns {number|null}
 */
export function tdsToEc(tds) {
  if (typeof tds !== "number" || !Number.isFinite(tds)) return null;
  return Number((tds / 500).toFixed(2));
}

/**
 * Konversi balik: TDS (ppm) = EC (mS/cm) * 500
 * @param {number} ec
 * @returns {number|null}
 */
export function ecToTds(ec) {
  if (typeof ec !== "number" || !Number.isFinite(ec)) return null;
  return Math.round(ec * 500);
}

/**
 * Menggabungkan threshold dari RTDB (`settings/thresholds`) dengan default secara aman.
 * @param {Record<string, {min?: number, max?: number}>|null|undefined} remoteThresholds
 */
export function mergeThresholds(remoteThresholds) {
  const merged = {};
  for (const key of SENSOR_KEYS) {
    const fallback = DEFAULT_THRESHOLDS[key];
    const meta = SENSOR_META[key];
    const remote = remoteThresholds?.[key];
    const min = Number(remote?.min);
    const max = Number(remote?.max);
    const valid =
      Number.isFinite(min) &&
      Number.isFinite(max) &&
      min < max &&
      min >= meta.physicalMin &&
      max <= meta.physicalMax;

    merged[key] = valid ? { min, max } : { ...fallback };
  }
  return merged;
}

/**
 * Validasi apakah nilai sensor berada dalam rentang fisik yang masuk akal.
 * @param {string} param
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidPhysicalReading(param, value) {
  const meta = SENSOR_META[param];
  if (!meta) return false;
  const num = Number(value);
  if (value === null || value === undefined || value === "" || !Number.isFinite(num)) {
    return false;
  }
  return num >= meta.physicalMin && num <= meta.physicalMax;
}

/**
 * Validasi seluruh payload `sensors/latest`.
 * @param {Record<string, unknown>|null|undefined} payload
 * @returns {{ valid: boolean, invalidParams: string[] }}
 */
export function validateSensorPayload(payload) {
  if (!payload || typeof payload !== "object") {
    return { valid: false, invalidParams: [...SENSOR_KEYS] };
  }
  const invalidParams = SENSOR_KEYS.filter((key) => !isValidPhysicalReading(key, payload[key]));
  return {
    valid: invalidParams.length === 0,
    invalidParams,
  };
}

/**
 * Menurunkan batas kontinu 3-tier (Kritis / Pantau / Normal) dari pasangan Min-Max aktif.
 * Menjamin tidak pernah ada celah desimal atau inversi batas.
 * @param {string} param
 * @param {Record<string, {min: number, max: number}>} [thresholds]
 */
export function computeDerivedBounds(param, thresholds = DEFAULT_THRESHOLDS) {
  const meta = SENSOR_META[param];
  if (!meta) {
    throw new Error(`Parameter sensor tidak dikenal: ${param}`);
  }
  const active = mergeThresholds(thresholds)[param];
  const normLow = active.min;
  const normHigh = active.max;
  const critLow = Math.max(meta.physicalMin, Number((normLow - meta.warningMargin).toFixed(4)));
  const rawCritHigh = Number((normHigh + meta.warningMargin).toFixed(4));
  const effectiveCap =
    meta.maxWarningCap !== undefined ? Math.max(normHigh, meta.maxWarningCap) : meta.physicalMax;
  const critHigh = Math.min(meta.physicalMax, effectiveCap, rawCritHigh);

  return {
    critLow,
    normLow,
    normHigh,
    critHigh,
  };
}

/**
 * Mengevaluasi status satu parameter sensor secara kontinu (tanpa celah desimal).
 * Urutan evaluasi: Validasi Fisik -> Kritis -> Normal -> Pantau (Waspada).
 *
 * @param {string} param
 * @param {number} value
 * @param {Record<string, {min: number, max: number}>} [thresholds]
 */
export function evaluateParameterStatus(param, value, thresholds = DEFAULT_THRESHOLDS) {
  if (!isValidPhysicalReading(param, value)) {
    return {
      ...STATUS_STYLES.INVALID,
      direction: "invalid",
      bounds: SENSOR_META[param] ? computeDerivedBounds(param, thresholds) : null,
    };
  }

  const num = Number(value);
  const bounds = computeDerivedBounds(param, thresholds);

  if (num < bounds.critLow) {
    return { ...STATUS_STYLES.CRITICAL, direction: "low", bounds };
  }
  if (num > bounds.critHigh) {
    return { ...STATUS_STYLES.CRITICAL, direction: "high", bounds };
  }
  if (num >= bounds.normLow && num <= bounds.normHigh) {
    return { ...STATUS_STYLES.NORMAL, direction: "optimal", bounds };
  }
  return {
    ...STATUS_STYLES.WARNING,
    direction: num < bounds.normLow ? "low" : "high",
    bounds,
  };
}

/**
 * Mengevaluasi seluruh 4 parameter sensor sekaligus untuk dashboard & panel AI.
 * @param {Record<string, unknown>|null|undefined} sensorData
 * @param {Record<string, {min: number, max: number}>} [thresholds]
 */
export function evaluateAllSensors(sensorData, thresholds = DEFAULT_THRESHOLDS) {
  const activeThresholds = mergeThresholds(thresholds);
  const results = {};
  let warningCount = 0;
  let criticalCount = 0;
  let invalidCount = 0;

  for (const key of SENSOR_KEYS) {
    const evaluation = evaluateParameterStatus(key, sensorData?.[key], activeThresholds);
    results[key] = evaluation;
    if (evaluation.level === STATUS_LEVELS.CRITICAL) criticalCount += 1;
    else if (evaluation.level === STATUS_LEVELS.WARNING) warningCount += 1;
    else if (evaluation.level === STATUS_LEVELS.INVALID) invalidCount += 1;
  }

  let overall = STATUS_LEVELS.NORMAL;
  if (criticalCount > 0) overall = STATUS_LEVELS.CRITICAL;
  else if (warningCount > 0 || invalidCount > 0) overall = STATUS_LEVELS.WARNING;

  return {
    results,
    warningCount,
    criticalCount,
    invalidCount,
    attentionCount: warningCount + criticalCount,
    overall,
  };
}

/**
 * Memformat angka sensor untuk tampilan UI sesuai desimal standar masing-masing sensor.
 * @param {string} param
 * @param {unknown} value
 * @returns {string}
 */
export function formatSensorValue(param, value) {
  const meta = SENSOR_META[param];
  if (!meta || !isValidPhysicalReading(param, value)) return "—";
  const num = Number(value);
  return meta.decimals > 0 ? num.toFixed(meta.decimals) : String(Math.round(num));
}

/**
 * Memvalidasi input ambang batas dari halaman Pengaturan sebelum ditulis ke RTDB.
 * @param {Record<string, {min: unknown, max: unknown}>} candidate
 * @returns {{ valid: boolean, errors: string[], sanitized: Record<string, {min: number, max: number}> }}
 */
export function validateThresholdSettings(candidate) {
  const errors = [];
  const sanitized = {};

  for (const key of SENSOR_KEYS) {
    const meta = SENSOR_META[key];
    const min = Number(candidate?.[key]?.min);
    const max = Number(candidate?.[key]?.max);

    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      errors.push(`${meta.label}: nilai Min dan Max harus berupa angka.`);
      continue;
    }
    if (min < meta.physicalMin || max > meta.physicalMax) {
      errors.push(
        `${meta.label}: rentang harus berada di dalam batas fisik sensor (${meta.physicalMin} – ${meta.physicalMax} ${meta.unit}).`
      );
      continue;
    }
    if (min >= max) {
      errors.push(`${meta.label}: nilai Min (${min}) harus lebih kecil dari Max (${max}).`);
      continue;
    }
    sanitized[key] = { min, max };
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitized,
  };
}
