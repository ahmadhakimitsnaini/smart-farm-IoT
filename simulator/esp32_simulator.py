#!/usr/bin/env python3
"""
ESP32 Smart Farming Simulator — Perkebunan Cabai (Kelompok 1, D3 TI PNM)
Pemetaan Hardware Aktual (3 Sensor Fisik + 2 Relay Aktuator):
  1. DHT22 (GPIO 4)          -> temperature (°C), humidity (%)
  2. Soil Moisture (GPIO 34) -> soil_moisture (%)
  3. TDS SEN0244 (GPIO 35)   -> tds (ppm, 0-1000) & ec = tds / 500 (mS/cm)
  4. Relay 1 (GPIO 26)       -> irrigation_pump (Pompa Irigasi, maks 180 dtk)
  5. Relay 2 (GPIO 27)       -> nutrition_pump (Pompa Nutrisi, maks 60 dtk)

Penggunaan:
  python3 esp32_simulator.py
  python3 esp32_simulator.py --anomaly dry
  python3 esp32_simulator.py --fast-guardrail
  python3 esp32_simulator.py --dry-run --ticks 3
"""

from __future__ import annotations

import argparse
import os
import random
import signal
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from dotenv import load_dotenv

SERVER_TIMESTAMP = {".sv": "timestamp"}

DEFAULT_THRESHOLDS: Dict[str, Dict[str, float]] = {
    "temperature": {"min": 22.0, "max": 30.0},
    "humidity": {"min": 55.0, "max": 80.0},
    "soil_moisture": {"min": 40.0, "max": 70.0},
    "tds": {"min": 500.0, "max": 850.0},
}

PHYSICAL_LIMITS: Dict[str, Tuple[float, float]] = {
    "temperature": (-20.0, 80.0),
    "humidity": (0.0, 100.0),
    "soil_moisture": (0.0, 100.0),
    "tds": (0.0, 1000.0),
}

WARNING_MARGINS: Dict[str, float] = {
    "temperature": 4.0,
    "humidity": 10.0,
    "soil_moisture": 10.0,
    "tds": 150.0,
}

SENSOR_LABELS: Dict[str, Tuple[str, str]] = {
    "temperature": ("Suhu udara", "°C"),
    "humidity": ("Kelembapan udara", "%"),
    "soil_moisture": ("Kelembapan tanah", "%"),
    "tds": ("Nutrisi (TDS)", "ppm"),
}


def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def tds_to_ec(tds: float) -> float:
    return round(tds / 500.0, 2)


def is_valid_physical(param: str, value: float) -> bool:
    if param not in PHYSICAL_LIMITS:
        return False
    low, high = PHYSICAL_LIMITS[param]
    return isinstance(value, (int, float)) and low <= float(value) <= high


def evaluate_sensor_status(
    param: str, value: float, thresholds: Dict[str, Dict[str, float]]
) -> Tuple[str, str]:
    """
    Mengevaluasi status parameter secara kontinu (tanpa celah desimal),
    identik dengan `public/js/config-thresholds.js`.
    Mengembalikan (level, direction): ('NORMAL'|'WARNING'|'CRITICAL'|'INVALID', 'low'|'high'|'optimal'|'invalid').
    """
    if not is_valid_physical(param, value):
        return ("INVALID", "invalid")

    t = thresholds.get(param, DEFAULT_THRESHOLDS[param])
    norm_low = float(t["min"])
    norm_high = float(t["max"])
    margin = WARNING_MARGINS[param]
    phys_min, phys_max = PHYSICAL_LIMITS[param]

    crit_low = max(phys_min, norm_low - margin)
    raw_crit_high = norm_high + margin
    if param == "tds":
        effective_cap = max(norm_high, 950.0)
        crit_high = min(phys_max, effective_cap, raw_crit_high)
    else:
        crit_high = min(phys_max, raw_crit_high)

    val = float(value)
    if val < crit_low:
        return ("CRITICAL", "low")
    if val > crit_high:
        return ("CRITICAL", "high")
    if norm_low <= val <= norm_high:
        return ("NORMAL", "optimal")
    return ("WARNING", "low" if val < norm_low else "high")


class FirebaseRestClient:
    """Klien Firebase Auth & RTDB REST API dengan auto-refresh idToken (< 55 menit)."""

    def __init__(
        self,
        api_key: str,
        database_url: str,
        email: str,
        password: str,
        timeout: int = 10,
    ) -> None:
        self.api_key = api_key
        self.database_url = database_url.rstrip("/")
        self.email = email
        self.password = password
        self.timeout = timeout
        self.id_token: Optional[str] = None
        self.refresh_token: Optional[str] = None
        self.token_obtained_at: float = 0.0
        self.session = requests.Session()

    def login(self) -> None:
        url = f"https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={self.api_key}"
        resp = self.session.post(
            url,
            json={
                "email": self.email,
                "password": self.password,
                "returnSecureToken": True,
            },
            timeout=self.timeout,
        )
        resp.raise_for_status()
        data = resp.json()
        self.id_token = data["idToken"]
        self.refresh_token = data.get("refreshToken")
        self.token_obtained_at = time.monotonic()

    def refresh_id_token(self) -> None:
        if not self.refresh_token:
            self.login()
            return
        url = f"https://securetoken.googleapis.com/v1/token?key={self.api_key}"
        resp = self.session.post(
            url,
            data={"grant_type": "refresh_token", "refresh_token": self.refresh_token},
            timeout=self.timeout,
        )
        if resp.status_code != 200:
            self.login()
            return
        data = resp.json()
        self.id_token = data["id_token"]
        self.refresh_token = data.get("refresh_token", self.refresh_token)
        self.token_obtained_at = time.monotonic()

    def ensure_token(self) -> str:
        # Perbarui otomatis sebelum 55 menit (setiap 50 menit)
        if not self.id_token:
            self.login()
        elif time.monotonic() - self.token_obtained_at >= 50 * 60:
            self.refresh_id_token()
        assert self.id_token is not None
        return self.id_token

    def request(self, method: str, path: str, payload: Any = None) -> Any:
        token = self.ensure_token()
        clean_path = path.lstrip("/")
        url = f"{self.database_url}/{clean_path}.json"
        resp = self.session.request(
            method,
            url,
            params={"auth": token},
            json=payload,
            timeout=self.timeout,
        )
        if resp.status_code == 401:
            self.refresh_id_token()
            resp = self.session.request(
                method,
                url,
                params={"auth": self.id_token},
                json=payload,
                timeout=self.timeout,
            )
        resp.raise_for_status()
        return resp.json() if resp.content else None

    def get(self, path: str) -> Any:
        return self.request("GET", path)

    def put(self, path: str, payload: Any) -> Any:
        return self.request("PUT", path, payload)

    def patch(self, path: str, payload: Any) -> Any:
        return self.request("PATCH", path, payload)

    def post(self, path: str, payload: Any) -> Any:
        return self.request("POST", path, payload)


@dataclass
class GuardrailConfig:
    max_run_time_sec: int = 180
    max_nutrition_run_time_sec: int = 60
    cooldown_sec: int = 300
    notif_cooldown_sec: int = 300
    auto_on_moisture: float = 35.0
    auto_off_moisture: float = 60.0


@dataclass
class SimulatorEvent:
    kind: str  # 'activity_log' | 'notification'
    payload: Dict[str, Any]


@dataclass
class SmartFarmDeviceEngine:
    """
    Mesin state lokal ESP32 (sensor + Device Shadow + guardrails + deduplikasi notifikasi).
    Dipisahkan dari jaringan agar dapat diuji unit secara deterministik.
    """

    device_id: str = "esp32_01"
    device_name: str = "Kebun Cabai 01"
    firmware_version: str = "1.2.0"
    anomaly: str = "none"
    guardrails: GuardrailConfig = field(default_factory=GuardrailConfig)
    thresholds: Dict[str, Dict[str, float]] = field(
        default_factory=lambda: {k: dict(v) for k, v in DEFAULT_THRESHOLDS.items()}
    )

    # State sensor awal (realistis untuk perkebunan cabai)
    temperature: float = 28.5
    humidity: float = 72.0
    soil_moisture: float = 46.0
    tds: float = 620.0

    # State aktuator & Device Shadow (Relay 1: Pompa Irigasi, Relay 2: Pompa Nutrisi)
    active_mode: str = "AUTO"
    pump_on: bool = False
    pump_started_at: Optional[float] = None
    pump_target_end_at: Optional[float] = None
    pump_trigger: str = "AUTO"
    nutrition_on: bool = False
    nutrition_started_at: Optional[float] = None
    nutrition_target_end_at: Optional[float] = None
    nutrition_trigger: str = "MANUAL"
    last_command_id: str = ""
    last_watering_at_ms: Optional[int] = None
    last_watering_duration: int = 0
    last_watering_mode: str = "AUTO"
    last_nutrition_at_ms: Optional[int] = None
    last_nutrition_duration: int = 0
    last_nutrition_mode: str = "MANUAL"
    safety_lock: bool = False
    cooldown_until: float = 0.0
    last_notif_sent_at: Dict[str, float] = field(default_factory=dict)

    def update_thresholds(self, remote: Optional[Dict[str, Any]]) -> None:
        if not isinstance(remote, dict):
            return
        for key in DEFAULT_THRESHOLDS:
            item = remote.get(key)
            if isinstance(item, dict):
                try:
                    mn = float(item["min"])
                    mx = float(item["max"])
                    phys_min, phys_max = PHYSICAL_LIMITS[key]
                    if phys_min <= mn < mx <= phys_max:
                        self.thresholds[key] = {"min": mn, "max": mx}
                except (KeyError, TypeError, ValueError):
                    pass

    def step_sensors(self, rng: Optional[random.Random] = None) -> Dict[str, Any]:
        r = rng or random
        # Drift halus DHT22
        self.temperature = round(clamp(self.temperature + r.uniform(-0.4, 0.4), 20.0, 36.0), 1)
        self.humidity = round(clamp(self.humidity + r.uniform(-1.2, 1.2), 45.0, 90.0), 1)

        # Soil Moisture: naik bertahap saat Relay 1 (pompa air) ON, turun perlahan saat OFF
        if self.pump_on:
            self.soil_moisture = round(clamp(self.soil_moisture + r.uniform(2.5, 4.2), 10.0, 92.0), 1)
        else:
            self.soil_moisture = round(clamp(self.soil_moisture - r.uniform(0.2, 0.7), 15.0, 88.0), 1)

        # DFRobot SEN0244 TDS (0-1000 ppm): naik bertahap saat Relay 2 (pompa nutrisi) ON
        if self.nutrition_on:
            self.tds = round(clamp(self.tds + r.uniform(18.0, 35.0), 100.0, 980.0))
        else:
            self.tds = round(clamp(self.tds + r.uniform(-12.0, 12.0), 100.0, 980.0))

        # Override anomali bila flag --anomaly aktif
        if self.anomaly == "dry":
            self.soil_moisture = round(r.uniform(22.0, 27.0), 1)
        elif self.anomaly == "hot":
            self.temperature = round(r.uniform(35.0, 37.5), 1)
        elif self.anomaly == "tds_low":
            self.tds = round(r.uniform(240.0, 310.0))
        elif self.anomaly == "tds_high":
            self.tds = round(r.uniform(960.0, 990.0))

        valid = all(
            is_valid_physical(k, v)
            for k, v in [
                ("temperature", self.temperature),
                ("humidity", self.humidity),
                ("soil_moisture", self.soil_moisture),
                ("tds", self.tds),
            ]
        )

        return {
            "device_id": self.device_id,
            "soil_moisture": self.soil_moisture,
            "temperature": self.temperature,
            "humidity": self.humidity,
            "tds": int(self.tds),
            "ec": tds_to_ec(self.tds),
            "status_valid": valid,
            "timestamp": SERVER_TIMESTAMP,
        }

    def _can_send_notif(self, key: str, now_sec: float) -> bool:
        prev = self.last_notif_sent_at.get(key)
        if prev is None or (now_sec - prev) >= self.guardrails.notif_cooldown_sec:
            self.last_notif_sent_at[key] = now_sec
            return True
        return False

    def _stop_pump(self, now_sec: float, trigger: str, events: List[SimulatorEvent]) -> None:
        if not self.pump_on:
            return
        elapsed = int(max(1, round(now_sec - (self.pump_started_at or now_sec))))
        self.pump_on = False
        self.pump_started_at = None
        self.pump_target_end_at = None
        self.last_watering_at_ms = int(now_sec * 1000)
        self.last_watering_duration = elapsed
        self.last_watering_mode = self.pump_trigger
        self.cooldown_until = now_sec + self.guardrails.cooldown_sec

        if trigger in ("AUTO", "SAFETY_LOCK"):
            events.append(
                SimulatorEvent(
                    kind="activity_log",
                    payload={
                        "actuator": "irrigation_pump",
                        "action": "OFF",
                        "duration_seconds": elapsed,
                        "trigger": trigger,
                        "actor": self.device_id,
                        "confirmed": True,
                        "timestamp": SERVER_TIMESTAMP,
                    },
                )
            )

    def _stop_nutrition_pump(self, now_sec: float, trigger: str, events: List[SimulatorEvent]) -> None:
        if not self.nutrition_on:
            return
        elapsed = int(max(1, round(now_sec - (self.nutrition_started_at or now_sec))))
        self.nutrition_on = False
        self.nutrition_started_at = None
        self.nutrition_target_end_at = None
        self.last_nutrition_at_ms = int(now_sec * 1000)
        self.last_nutrition_duration = elapsed
        self.last_nutrition_mode = self.nutrition_trigger

        if trigger == "SAFETY_LOCK":
            self.cooldown_until = now_sec + self.guardrails.cooldown_sec
            events.append(
                SimulatorEvent(
                    kind="activity_log",
                    payload={
                        "actuator": "nutrition_pump",
                        "action": "OFF",
                        "duration_seconds": elapsed,
                        "trigger": trigger,
                        "actor": self.device_id,
                        "confirmed": True,
                        "timestamp": SERVER_TIMESTAMP,
                    },
                )
            )

    def evaluate_step(
        self,
        sensor_payload: Dict[str, Any],
        controls: Optional[Dict[str, Any]],
        now_sec: float,
    ) -> Tuple[Dict[str, Any], List[SimulatorEvent]]:
        """
        Memproses Device Shadow (`controls` -> `actuator_status`) untuk Relay 1 (`irrigation_pump`)
        dan Relay 2 (`nutrition_pump`), logika AUTO histeresis, guardrails `safety_lock`,
        serta deduplikasi notifikasi kritis.
        """
        events: List[SimulatorEvent] = []

        # 1. Auto-reset safety_lock jika masa cooldown sudah berakhir
        if self.safety_lock and now_sec >= self.cooldown_until:
            self.safety_lock = False
            self.cooldown_until = 0.0
            events.append(
                SimulatorEvent(
                    kind="notification",
                    payload={
                        "type": "INFO",
                        "title": "Safety Lock dilepas otomatis",
                        "parameter": "irrigation_pump",
                        "message": "Masa cooldown selesai. Relay irigasi & nutrisi siap menerima perintah kembali.",
                        "read": False,
                        "timestamp": SERVER_TIMESTAMP,
                    },
                )
            )

        # 2. Proses perintah dari node `controls` (Device Shadow Relay 1 & Relay 2)
        if isinstance(controls, dict):
            req_mode = controls.get("mode")
            if req_mode in ("MANUAL", "AUTO"):
                self.active_mode = req_mode

            cmd_id = str(controls.get("command_id") or "")
            if cmd_id and cmd_id != self.last_command_id:
                self.last_command_id = cmd_id
                target_actuator = str(controls.get("target_actuator") or "")

                if target_actuator == "nutrition_pump":
                    req_nutr = controls.get("nutrition_pump")
                    try:
                        req_dur = int(controls.get("nutrition_duration_seconds", 30))
                    except (TypeError, ValueError):
                        req_dur = 30
                    if req_nutr is True and not self.safety_lock and not self.nutrition_on:
                        clamped_dur = int(clamp(req_dur, 5, self.guardrails.max_nutrition_run_time_sec))
                        self.nutrition_on = True
                        self.nutrition_started_at = now_sec
                        self.nutrition_target_end_at = now_sec + clamped_dur
                        self.nutrition_trigger = "MANUAL"
                        self.last_nutrition_at_ms = int(now_sec * 1000)
                        self.last_nutrition_duration = clamped_dur
                        self.last_nutrition_mode = "MANUAL"
                    elif req_nutr is False and self.nutrition_on:
                        self._stop_nutrition_pump(now_sec, "MANUAL", events)
                elif target_actuator in ("", "irrigation_pump"):
                    req_pump = controls.get("irrigation_pump")
                    try:
                        req_dur = int(controls.get("duration_seconds", 120))
                    except (TypeError, ValueError):
                        req_dur = 120
                    if req_pump is True and not self.safety_lock and not self.pump_on:
                        clamped_dur = int(clamp(req_dur, 10, self.guardrails.max_run_time_sec))
                        self.pump_on = True
                        self.pump_started_at = now_sec
                        self.pump_target_end_at = now_sec + clamped_dur
                        self.pump_trigger = "MANUAL"
                        self.last_watering_at_ms = int(now_sec * 1000)
                        self.last_watering_duration = clamped_dur
                        self.last_watering_mode = "MANUAL"
                    elif req_pump is False and self.pump_on:
                        self._stop_pump(now_sec, "MANUAL", events)

        # 3. Cek Maximum Run-Time Guardrail Relay 1 (Pompa Irigasi) & Relay 2 (Pompa Nutrisi)
        if self.pump_on and self.pump_started_at is not None:
            if (now_sec - self.pump_started_at) >= self.guardrails.max_run_time_sec:
                self.safety_lock = True
                self._stop_pump(now_sec, "SAFETY_LOCK", events)
                events.append(
                    SimulatorEvent(
                        kind="notification",
                        payload={
                            "type": "ERROR",
                            "title": "Safety Lock Aktif — Pompa air dimatikan paksa",
                            "parameter": "irrigation_pump",
                            "message": (
                                f"Pompa air mencapai batas durasi maksimum ({self.guardrails.max_run_time_sec} detik) "
                                f"dan dihentikan otomatis. Cooldown {self.guardrails.cooldown_sec} detik dimulai."
                            ),
                            "read": False,
                            "timestamp": SERVER_TIMESTAMP,
                        },
                    )
                )
            elif self.pump_trigger == "MANUAL" and self.pump_target_end_at is not None and now_sec >= self.pump_target_end_at:
                self._stop_pump(now_sec, "MANUAL", events)

        if self.nutrition_on and self.nutrition_started_at is not None:
            if (now_sec - self.nutrition_started_at) >= self.guardrails.max_nutrition_run_time_sec:
                self.safety_lock = True
                self._stop_nutrition_pump(now_sec, "SAFETY_LOCK", events)
                events.append(
                    SimulatorEvent(
                        kind="notification",
                        payload={
                            "type": "ERROR",
                            "title": "Safety Lock Aktif — Pompa nutrisi dimatikan paksa",
                            "parameter": "nutrition_pump",
                            "message": (
                                f"Pompa nutrisi mencapai batas durasi maksimum ({self.guardrails.max_nutrition_run_time_sec} detik) "
                                f"dan dihentikan otomatis. Cooldown {self.guardrails.cooldown_sec} detik dimulai."
                            ),
                            "read": False,
                            "timestamp": SERVER_TIMESTAMP,
                        },
                    )
                )
            elif self.nutrition_target_end_at is not None and now_sec >= self.nutrition_target_end_at:
                self._stop_nutrition_pump(now_sec, "MANUAL", events)

        # 4. Logika Mode AUTO lokal (Relay 1 Pompa Irigasi)
        if sensor_payload.get("status_valid") and self.active_mode == "AUTO":
            moist = float(sensor_payload["soil_moisture"])
            auto_on_limit = min(self.guardrails.auto_on_moisture, max(10.0, float(self.thresholds["soil_moisture"]["min"]) - 5.0))
            auto_off_limit = min(self.guardrails.auto_off_moisture, float(self.thresholds["soil_moisture"]["max"]))

            if not self.pump_on and not self.safety_lock and now_sec >= self.cooldown_until:
                if moist < auto_on_limit:
                    self.pump_on = True
                    self.pump_started_at = now_sec
                    self.pump_target_end_at = now_sec + self.guardrails.max_run_time_sec
                    self.pump_trigger = "AUTO"
                    self.last_watering_at_ms = int(now_sec * 1000)
                    self.last_watering_mode = "AUTO"
                    events.append(
                        SimulatorEvent(
                            kind="activity_log",
                            payload={
                                "actuator": "irrigation_pump",
                                "action": "ON",
                                "duration_seconds": self.guardrails.max_run_time_sec,
                                "trigger": "AUTO",
                                "actor": self.device_id,
                                "confirmed": True,
                                "timestamp": SERVER_TIMESTAMP,
                            },
                        )
                    )
                    if self._can_send_notif("auto_watering", now_sec):
                        events.append(
                            SimulatorEvent(
                                kind="notification",
                                payload={
                                    "type": "INFO",
                                    "title": "Penyiraman otomatis dimulai",
                                    "parameter": "soil_moisture",
                                    "message": f"Kelembapan tanah {moist:.1f}% (< {auto_on_limit:.1f}%). Relay 1 (Pompa) dinyalakan otomatis.",
                                    "read": False,
                                    "timestamp": SERVER_TIMESTAMP,
                                },
                            )
                        )
            elif self.pump_on and self.pump_trigger == "AUTO" and moist >= auto_off_limit:
                self._stop_pump(now_sec, "AUTO", events)

        # 5. Evaluasi Anomali Kritis & Deduplikasi Notifikasi (cooldown per parameter)
        for param in ("soil_moisture", "temperature", "humidity", "tds"):
            val = float(sensor_payload[param])
            level, direction = evaluate_sensor_status(param, val, self.thresholds)
            if level == "CRITICAL" and self._can_send_notif(param, now_sec):
                label, unit = SENSOR_LABELS[param]
                cond_word = "terlalu rendah" if direction == "low" else "terlalu tinggi"
                val_str = f"{val:.1f}" if param == "temperature" else f"{int(round(val))}"
                events.append(
                    SimulatorEvent(
                        kind="notification",
                        payload={
                            "type": "ERROR",
                            "title": f"{label} kritis ({cond_word})",
                            "parameter": param,
                            "message": (
                                f"Sensor mencatat {label.lower()} {val_str} {unit} "
                                f"di luar batas aman. Periksa kondisi kebun segera."
                            ),
                            "read": False,
                            "timestamp": SERVER_TIMESTAMP,
                        },
                    )
                )

        # 6. Susun payload konfirmasi `actuator_status`
        pump_rem = max(0, int(round(self.pump_target_end_at - now_sec))) if (self.pump_on and self.pump_target_end_at) else 0
        nutr_rem = max(0, int(round(self.nutrition_target_end_at - now_sec))) if (self.nutrition_on and self.nutrition_target_end_at) else 0

        actuator_status = {
            "irrigation_pump": self.pump_on,
            "nutrition_pump": self.nutrition_on,
            "active_mode": self.active_mode,
            "last_command_id": self.last_command_id,
            "remaining_seconds": pump_rem,
            "nutrition_remaining_seconds": nutr_rem,
            "last_watering_at": self.last_watering_at_ms or 0,
            "last_watering_duration": self.last_watering_duration,
            "last_watering_mode": self.last_watering_mode,
            "last_nutrition_at": self.last_nutrition_at_ms or 0,
            "last_nutrition_duration": self.last_nutrition_duration,
            "last_nutrition_mode": self.last_nutrition_mode,
            "last_updated": SERVER_TIMESTAMP,
            "safety_lock": self.safety_lock,
            "cooldown_until": int(self.cooldown_until * 1000) if self.cooldown_until > now_sec else 0,
        }

        return actuator_status, events


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Simulator ESP32 Smart Farming Cabai (DHT22, Soil Moisture, DFRobot SEN0244 & Pompa)"
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=5.0,
        help="Interval kirim sensors/latest & heartbeat dalam detik (default: 5)",
    )
    parser.add_argument(
        "--history-interval",
        type=float,
        default=30.0,
        help="Interval POST ke node history dalam detik (default: 30 untuk demo)",
    )
    parser.add_argument(
        "--anomaly",
        choices=["none", "dry", "hot", "tds_low", "tds_high"],
        default="none",
        help="Picu skenario anomali kritis untuk pengujian early warning & notifikasi",
    )
    parser.add_argument(
        "--fast-guardrail",
        action="store_true",
        help="Mode uji cepat demo: max run-time 15 dtk, cooldown 20 dtk, notif cooldown 30 dtk",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Jalankan simulasi lokal tanpa koneksi Firebase (untuk verifikasi cepat)",
    )
    parser.add_argument(
        "--ticks",
        type=int,
        default=0,
        help="Jumlah iterasi maksimum (0 = berjalan terus sampai Ctrl+C)",
    )
    return parser.parse_args()


def main() -> int:
    env_path = Path(__file__).resolve().parent / ".env"
    load_dotenv(env_path)
    args = parse_args()

    device_id = os.getenv("DEVICE_ID", "esp32_01")
    device_name = os.getenv("DEVICE_NAME", "Kebun Cabai 01")
    firmware_version = os.getenv("FIRMWARE_VERSION", "1.2.0")

    guardrails = (
        GuardrailConfig(max_run_time_sec=15, max_nutrition_run_time_sec=10, cooldown_sec=20, notif_cooldown_sec=30)
        if args.fast_guardrail
        else GuardrailConfig()
    )

    engine = SmartFarmDeviceEngine(
        device_id=device_id,
        device_name=device_name,
        firmware_version=firmware_version,
        anomaly=args.anomaly,
        guardrails=guardrails,
    )

    client: Optional[FirebaseRestClient] = None
    if not args.dry_run:
        api_key = os.getenv("FIREBASE_API_KEY", "").strip()
        db_url = os.getenv("FIREBASE_DATABASE_URL", "").strip()
        email = os.getenv("DEVICE_EMAIL", "").strip()
        password = os.getenv("DEVICE_PASSWORD", "").strip()

        missing = [
            name
            for name, val in [
                ("FIREBASE_API_KEY", api_key),
                ("FIREBASE_DATABASE_URL", db_url),
                ("DEVICE_EMAIL", email),
                ("DEVICE_PASSWORD", password),
            ]
            if not val or "YOUR_" in val or "CHANGE_ME" in val
        ]
        if missing:
            print(
                f"[ERROR] Variabel environment belum lengkap pada simulator/.env: {', '.join(missing)}",
                file=sys.stderr,
            )
            print("Salin simulator/.env.example menjadi simulator/.env lalu isi kredensial Anda.", file=sys.stderr)
            return 1

        client = FirebaseRestClient(api_key, db_url, email, password)
        print(f"[Auth] Login perangkat {email} ke Firebase Auth REST API...")
        client.login()
        print("[Auth] Login berhasil. Token akan diperbarui otomatis setiap < 55 menit.")

        # Registrasi metadata awal perangkat (3 sensor + 2 relay)
        client.patch(
            f"devices/{device_id}",
            {
                "name": device_name,
                "firmware_version": firmware_version,
                "sensors_installed": ["dht22", "soil_moisture", "sen0244_tds"],
                "actuators_installed": ["irrigation_pump", "nutrition_pump"],
                "last_seen": SERVER_TIMESTAMP,
            },
        )

    running = True

    def handle_stop(signum: int, _frame: Any) -> None:
        nonlocal running
        print(f"\n[Simulator] Menerima sinyal berhenti ({signum}). Menghentikan simulasi...")
        running = False

    signal.signal(signal.SIGINT, handle_stop)
    signal.signal(signal.SIGTERM, handle_stop)

    print(
        f"[Simulator] Aktif ({'DRY-RUN' if args.dry_run else 'LIVE'} | 3 SENSOR + 2 RELAY) | "
        f"Device: {device_id} | Anomaly: {args.anomaly} | "
        f"MaxRun: {guardrails.max_run_time_sec}s/{guardrails.max_nutrition_run_time_sec}s | Cooldown: {guardrails.cooldown_sec}s"
    )

    last_history_push = 0.0
    last_threshold_sync = 0.0
    tick_count = 0

    while running:
        now_sec = time.time()
        tick_count += 1

        try:
            controls: Optional[Dict[str, Any]] = None
            if client is not None:
                # Sinkronisasi settings/thresholds tiap 30 detik
                if now_sec - last_threshold_sync >= 30.0:
                    remote_thresholds = client.get("settings/thresholds")
                    engine.update_thresholds(remote_thresholds)
                    last_threshold_sync = now_sec

                controls = client.get("controls")

            sensor_payload = engine.step_sensors()
            actuator_status, events = engine.evaluate_step(sensor_payload, controls, now_sec)

            if client is not None:
                client.put("sensors/latest", sensor_payload)
                client.patch(f"devices/{device_id}", {"last_seen": SERVER_TIMESTAMP})
                client.put("actuator_status", actuator_status)

                for ev in events:
                    if ev.kind == "activity_log":
                        client.post("activity_logs", ev.payload)
                    elif ev.kind == "notification":
                        client.post("notifications", ev.payload)

                if now_sec - last_history_push >= args.history_interval:
                    client.post("history", sensor_payload)
                    last_history_push = now_sec
                    print("[History] POST snapshot baru ke node history.")

            print(
                f"[Tick #{tick_count}] "
                f"T={sensor_payload['temperature']}°C | "
                f"H={sensor_payload['humidity']}% | "
                f"Soil={sensor_payload['soil_moisture']}% | "
                f"TDS={sensor_payload['tds']}ppm (EC {sensor_payload['ec']}) | "
                f"Mode={actuator_status['active_mode']} | "
                f"R1(Pump)={'ON' if actuator_status['irrigation_pump'] else 'OFF'} | "
                f"R2(Nutr)={'ON' if actuator_status['nutrition_pump'] else 'OFF'} | "
                f"Lock={actuator_status['safety_lock']} | "
                f"Events={len(events)}"
            )
        except Exception as exc:  # noqa: BLE001
            print(f"[WARN] Kesalahan pada iterasi #{tick_count}: {exc}", file=sys.stderr)

        if args.ticks > 0 and tick_count >= args.ticks:
            break
        time.sleep(args.interval)

    print("[Simulator] Berhenti dengan aman.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
