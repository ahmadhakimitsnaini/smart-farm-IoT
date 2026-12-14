/**
 * View 07: AI Assistant (`#ai`)
 * Referensi: UiUx/07 - AI Assistent.png & PRD v3.0 (S7)
 *
 * Fase 1 (MVP): Antarmuka chat interaktif menggunakan Rule-Based Intent Engine lokal
 * berbasis 4 data sensor aktual (DHT22, Soil Moisture, DFRobot SEN0244 TDS), tren history,
 * ambang batas aktif, dan status aktuator — TANPA API Key LLM di frontend.
 * Fase 2 Ready: Membaca node `ai_insights/latest` bila diisi backend Agentic AI + RAG.
 */

import { WORKSPACE_NAME } from "../firebase-config.js";
import {
  HARDWARE_CAPABILITIES,
  SENSOR_KEYS,
  SENSOR_META,
  STATUS_LEVELS,
  formatSensorValue,
  tdsToEc,
} from "../config-thresholds.js";
import {
  getEstimatedServerNow,
  getRuleBasedInsight,
  getState,
  subscribe,
} from "../store.js";
import {
  ICONS,
  escapeHtml,
  formatDuration,
  formatHourMinuteWIB,
  formatTimeWIB,
} from "../ui-components.js";

const SUGGESTED_PROMPTS = [
  "Bagaimana kondisi kelembapan tanah saat ini?",
  "Apakah tanaman perlu disiram?",
  "Bagaimana kondisi perkebunan hari ini?",
];

let rootEl = null;
let unsubscribeStore = null;
let chatMessages = [];

/**
 * Menghitung tren perubahan parameter dari beberapa titik terakhir di `history`.
 * @param {Array<Record<string, unknown>>} history
 * @param {string} param
 */
function computeRecentTrend(history, param) {
  const valid = (history || []).filter((item) => Number.isFinite(Number(item?.[param])));
  if (valid.length < 2) return null;
  const recentSlice = valid.slice(-6);
  const first = Number(recentSlice[0][param]);
  const last = Number(recentSlice[recentSlice.length - 1][param]);
  const delta = Number((last - first).toFixed(1));
  return { first, last, delta, count: recentSlice.length };
}

/**
 * Rule-Based Intent Engine (Fase 1) — menjawab pertanyaan pengguna secara deterministik
 * berdasarkan data sensor aktual, tren history, ambang batas, dan status perangkat.
 *
 * @param {string} question
 * @param {ReturnType<typeof getState>} state
 * @returns {{ title: string, body: string, actionNote?: string }}
 */
export function generateRuleBasedReply(question, state) {
  const q = String(question || "").toLowerCase();
  const sensors = state.sensors;
  const thresholds = state.thresholds;
  const evaluation = state.evaluation;
  const actuator = state.actuatorStatus || {};
  const moistTrend = computeRecentTrend(state.history, "soil_moisture");

  if (!sensors) {
    return {
      title: "Belum ada data sensor aktual",
      body: "Perangkat ESP32-01 belum mengirim pembacaan sensor ke Firebase RTDB. Jalankan perangkat atau simulator terlebih dahulu agar saya dapat menganalisis kondisi kebun Anda.",
      actionNote: "Tidak ada tindakan otomatis yang dijalankan.",
    };
  }

  const temp = Number(sensors.temperature);
  const hum = Number(sensors.humidity);
  const moist = Number(sensors.soil_moisture);
  const tds = Number(sensors.tds);
  const ec = tdsToEc(tds);
  const sensorTimeStr = formatTimeWIB(sensors.timestamp || getEstimatedServerNow());
  const nextCheckStr = formatHourMinuteWIB(getEstimatedServerNow() + 30 * 60 * 1000);

  const evalTemp = evaluation.results.temperature;
  const evalHum = evaluation.results.humidity;
  const evalMoist = evaluation.results.soil_moisture;
  const evalTds = evaluation.results.tds;

  const trendSentence = moistTrend
    ? moistTrend.delta < -1
      ? `Tren turun dari ${Math.round(moistTrend.first)}% menjadi ${Math.round(moistTrend.last)}%.`
      : moistTrend.delta > 1
        ? `Tren naik dari ${Math.round(moistTrend.first)}% menjadi ${Math.round(moistTrend.last)}%.`
        : `Tren stabil di sekitar ${Math.round(moistTrend.last)}%.`
    : "Belum cukup titik historis untuk membaca tren.";

  // Intent 1A: Pertanyaan spesifik Kelembapan Tanah (Figma 2:17969)
  if (/(kelembapan tanah|lembap.*tanah|kondisi tanah)/.test(q) && !/(siram|menyiram|pompa)/.test(q)) {
    if (evalMoist.level === STATUS_LEVELS.CRITICAL && evalMoist.direction === "low") {
      return {
        title: `Data sensor terakhir menunjukkan kelembapan tanah ${Math.round(moist)}% pada ${sensorTimeStr}. ${trendSentence}`,
        body: `Alasan: nilai ${Math.round(moist)}% berada di bawah ambang kritis (${thresholds.soil_moisture.min}%). Segera periksa media tanam dan lakukan penyiraman manual di lapangan.`,
      };
    }
    return {
      title: `Data sensor terakhir menunjukkan kelembapan tanah ${Math.round(moist)}% pada ${sensorTimeStr}. ${trendSentence}`,
      body: `Alasan: perubahan tren perlu dipantau, tetapi angka ini saja belum cukup untuk menyatakan tanaman kekurangan air.`,
    };
  }

  // Intent 1B: Pertanyaan Kebutuhan Penyiraman / Pompa
  if (/(siram|pompa|irigasi|air|kering|basah)/.test(q)) {
    const hasPump = HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP;
    if (hasPump && actuator.safety_lock) {
      return {
        title: `Pompa sedang terkunci (Safety Lock) dengan kelembapan tanah ${Math.round(moist)}%.`,
        body: `Alasan: batas durasi maksimum 180 detik telah tercapai. Tunggu masa cooldown selesai sebelum mengirim perintah penyiraman baru.`,
      };
    }

    if (hasPump && actuator.irrigation_pump) {
      const rem = Number(actuator.remaining_seconds) || 0;
      return {
        title: `Penyiraman sedang berlangsung${rem > 0 ? ` (sisa ${formatDuration(rem)})` : ""} dengan kelembapan tanah ${Math.round(moist)}%.`,
        body: `Alasan: pompa air sudah aktif dan terkonfirmasi ESP32. Pantau kenaikan kelembapan setelah siklus selesai.`,
      };
    }

    if (evalMoist.level === STATUS_LEVELS.CRITICAL && evalMoist.direction === "low") {
      return {
        title: hasPump
          ? `Disarankan memeriksa media tanam dan menyiram 2 menit melalui menu Kontrol Irigasi.`
          : `Disarankan segera melakukan penyiraman manual di lapangan (kelembapan tanah ${Math.round(moist)}%).`,
        body: `Alasan: kelembapan tanah ${Math.round(moist)}% berada di bawah batas aman ${thresholds.soil_moisture.min}%. ${trendSentence}`,
        actionNote: hasPump
          ? undefined
          : "Pompa irigasi belum terpasang (Mode Monitoring 3 Sensor); lakukan penyiraman secara manual.",
      };
    }

    if (evalMoist.direction === "high") {
      return {
        title: `Tidak perlu menyiram saat ini karena kelembapan tanah sudah tinggi (${Math.round(moist)}%).`,
        body: `Alasan: kadar air melebihi ambang normal ${thresholds.soil_moisture.max}%. Pastikan drainase lahan cabai berjalan lancar.`,
      };
    }

    return {
      title: `Belum ada dasar kuat untuk langsung menyiram. Periksa kembali pukul ${nextCheckStr} dan amati kondisi fisik tanah.`,
      body: `Alasan: kelembapan ${Math.round(moist)}% perlu dibandingkan dengan fase tanaman, media tanam, dan ambang yang telah divalidasi (${thresholds.soil_moisture.min}–${thresholds.soil_moisture.max}%).`,
      actionNote: hasPump
        ? undefined
        : "Mode Monitoring aktif (pompa belum terpasang). Penyiraman dilakukan manual sesuai kondisi lapangan.",
    };
  }

  // Intent 2: Nutrisi / TDS / EC / Pupuk / SEN0244
  if (/(nutrisi|tds|ec|pupuk|larutan|sen0244|ph)/.test(q)) {
    const phNote = /\bph\b/.test(q)
      ? " Catatan: sensor pH tidak terpasang pada perangkat saat ini; pemantauan nutrisi menggunakan sensor DFRobot SEN0244 (TDS/EC)."
      : "";

    if (evalTds.level === STATUS_LEVELS.NORMAL) {
      return {
        title: `Nutrisi air (TDS) dalam rentang normal`,
        body: `Sensor DFRobot SEN0244 mencatat TDS ${Math.round(tds)} ppm (EC ${ec?.toFixed(2) ?? "—"} mS/cm), sesuai target ${thresholds.tds.min}–${thresholds.tds.max} ppm.${phNote}`,
        actionNote: HARDWARE_CAPABILITIES.HAS_NUTRITION_VALVE
          ? "Relay 2 (Pompa nutrisi · GPIO 27) siap digunakan jika diperlukan melalui menu Kontrol."
          : "Pompa/katup nutrisi belum terpasang; pertahankan dosis pemupukan manual saat ini.",
      };
    }

    if (evalTds.direction === "low") {
      return {
        title: `Kadar nutrisi (TDS) di bawah target (${evalTds.label})`,
        body: `TDS terukur ${Math.round(tds)} ppm (EC ${ec?.toFixed(2) ?? "—"} mS/cm), lebih rendah dari batas minimal ${thresholds.tds.min} ppm. Tanaman cabai mungkin membutuhkan tambahan larutan nutrisi secara bertahap.${phNote}`,
        actionNote: HARDWARE_CAPABILITIES.HAS_NUTRITION_VALVE
          ? "Pertimbangkan menjalankan Relay 2 (Pompa nutrisi · GPIO 27) 15–30 detik melalui menu Kontrol."
          : "Katup nutrisi otomatis belum terpasang; lakukan penyesuaian dosis secara manual.",
      };
    }

    return {
      title: `Kadar nutrisi (TDS) terlalu pekat (${evalTds.label})`,
      body: `TDS terukur ${Math.round(tds)} ppm (EC ${ec?.toFixed(2) ?? "—"} mS/cm), melebihi batas maksimal ${thresholds.tds.max} ppm (kapasitas sensor SEN0244 0–1000 ppm). Pertimbangkan pengenceran larutan dengan air baku agar akar cabai tidak stres osmotik.${phNote}`,
      actionNote: "Tunda pemberian nutrisi (Relay 2 tetap OFF) dan koreksi kepekatan larutan.",
    };
  }

  // Intent 3: Suhu / Kelembapan Udara / Iklim / DHT22
  if (/(suhu|panas|dingin|udara|iklim|cuaca|dht|humidity)/.test(q)) {
    return {
      title: `Iklim mikro: Suhu ${temp.toFixed(1)}°C (${evalTemp.label}) & Udara ${Math.round(hum)}% (${evalHum.label})`,
      body: `Sensor DHT22 mencatat suhu udara ${temp.toFixed(1)}°C (target ${thresholds.temperature.min}–${thresholds.temperature.max}°C) dan kelembapan udara ${Math.round(hum)}% (target ${thresholds.humidity.min}–${thresholds.humidity.max}%). ${
        evalTemp.direction === "high"
          ? "Suhu tinggi mempercepat penguapan tanah — pantau kelembapan tanah lebih sering."
          : evalHum.direction === "high"
            ? "Kelembapan udara tinggi dapat meningkatkan risiko jamur daun cabai; pastikan sirkulasi udara baik."
            : "Kondisi iklim mikro mendukung pertumbuhan vegetatif dan generatif cabai."
      }`,
      actionNote: "Gunakan menu Monitoring Sensor untuk melihat grafik tren harian DHT22.",
    };
  }

  // Intent 4: Status Perangkat / ESP32 / Mode / Sensor
  if (/(esp32|perangkat|device|online|offline|koneksi|mode|safety|lock|sensor)/.test(q)) {
    const hasPump = HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP;
    const modeLabel = (actuator.active_mode || state.controls?.mode || "AUTO") === "AUTO" ? "Otomatis" : "Manual";
    return {
      title: `Status ESP32-01: ${state.isOnline ? "Online" : "Offline"}`,
      body: hasPump
        ? `Perangkat saat ini ${state.isOnline ? "terhubung stabil (sinkron tiap 5 detik)" : "OFFLINE (> 30 detik tanpa heartbeat)"}. Mode aktif: ${modeLabel}. Relay 1 (Pompa air): ${actuator.irrigation_pump ? "ON" : "OFF"} · Relay 2 (Nutrisi): ${actuator.nutrition_pump ? "ON" : "OFF"}. Safety Lock: ${actuator.safety_lock ? "AKTIF" : "Tidak aktif"}.`
        : `Perangkat saat ini ${state.isOnline ? "terhubung stabil (sinkron tiap 5 detik)" : "OFFLINE (> 30 detik tanpa heartbeat)"}. Sistem berjalan dalam Mode Monitoring-Only (tanpa aktuator pompa irigasi maupun nutrisi).`,
      actionNote: "Pin ESP32: DHT22 (GPIO 4), Soil Moisture (GPIO 34), TDS SEN0244 (GPIO 35), Relay 1 (GPIO 26), Relay 2 (GPIO 27).",
    };
  }

  // Intent 5 (Default / Ringkasan Perkebunan Hari Ini)
  const hasPump = HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP;
  const modeLabel =
    (actuator.active_mode || state.controls?.mode || "AUTO") === "AUTO" ? "otomatis" : "manual";
  const flagged = SENSOR_KEYS.filter(
    (k) => evaluation.results[k].level === STATUS_LEVELS.CRITICAL || evaluation.results[k].level === STATUS_LEVELS.WARNING
  ).map((k) => `${SENSOR_META[k].label.toLowerCase()} (${formatSensorValue(k, sensors[k])} ${SENSOR_META[k].unit})`);

  return {
    title: hasPump
      ? `Sensor mencatat suhu ${formatSensorValue("temperature", temp)}°C, udara ${Math.round(hum)}%, tanah ${Math.round(moist)}%, dan TDS ${Math.round(tds)} ppm. ESP32 ${state.isOnline ? "online" : "offline"}; Relay 1 (air) ${actuator.irrigation_pump ? "ON" : "OFF"}, Relay 2 (nutrisi) ${actuator.nutrition_pump ? "ON" : "OFF"} (${modeLabel}).`
      : `Sensor mencatat suhu ${formatSensorValue("temperature", temp)}°C, udara ${Math.round(hum)}%, tanah ${Math.round(moist)}%, dan TDS ${Math.round(tds)} ppm. ESP32 ${state.isOnline ? "online" : "offline"} (Mode Monitoring 3 Sensor).`,
    body:
      flagged.length > 0
        ? `Fokus hari ini: pantau ${flagged.join(", ")}. Verifikasi kondisi lapangan sebelum menjalankan kontrol Relay 1 / Relay 2.`
        : `Fokus hari ini: seluruh parameter terpantau baik. Pertahankan jadwal pemantauan dan irigasi.`,
  };
}

function renderTemplate(container) {
  container.innerHTML = `
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p class="sf-eyebrow m-0">KEBUN, LEBIH DIPAHAMI</p>
          <h1 class="text-2xl sm:text-[28px] font-bold text-dark-green tracking-tight mt-1.5 mb-1">
            AI Assistant
          </h1>
          <p class="text-sm text-sf-secondary m-0">
            Rekan analisis Anda. Dari data sensor menjadi langkah yang masuk akal.
          </p>
        </div>
        <span id="ai-mode-badge" class="sf-badge sf-badge-normal self-start sm:self-auto">
          <span aria-hidden="true">&#10023;</span>
          <span id="ai-mode-badge-text">Agentic AI</span>
        </span>
      </div>

      <!-- Layout 2 Kolom -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <!-- Kolom Kiri (8 col): Chat Asisten Kebun -->
        <section class="lg:col-span-8 sf-card p-6 flex flex-col gap-5">
          <!-- Header Kartu Chat -->
          <div class="flex items-center justify-between gap-3 pb-4 border-b border-sf-border">
            <div>
              <h2 class="text-base font-semibold text-dark-green m-0 flex items-center gap-2">
                <span class="text-forest" aria-hidden="true">&#10023;</span>
                <span>Asisten kebun</span>
              </h2>
              <p id="ai-chat-context" class="text-xs text-sf-secondary mt-0.5 mb-0">
                Konteks: ${escapeHtml(WORKSPACE_NAME)}
              </p>
            </div>
            <div class="flex items-center gap-3">
              <button
                type="button"
                id="ai-reset-chat-btn"
                class="hidden text-xs font-medium text-sf-secondary hover:text-dark-green bg-transparent border-0 p-0 cursor-pointer"
              >
                Reset chat
              </button>
              <span id="ai-data-time-pill" class="sf-badge sf-badge-normal sf-tabular">
                Menunggu data
              </span>
            </div>
          </div>

          <!-- Area Pesan & Konteks Sensor -->
          <div id="ai-chat-scroll" class="space-y-4 max-h-[540px] overflow-y-auto pr-1">
            <!-- Sapaan Awal Asisten -->
            <div class="rounded-[16px] bg-off-white px-5 py-4 max-w-[540px]">
              <p id="ai-welcome-title" class="text-[13px] font-semibold text-dark-green m-0">
                Halo. Ada yang ingin dipahami hari ini?
              </p>
              <p class="text-xs text-sf-secondary mt-1.5 mb-0 leading-relaxed">
                Saya dapat membantu membaca tren sensor dan menjelaskan alasan di balik rekomendasi. Anda tetap memegang kendali.
              </p>
            </div>

            <!-- Kartu Data Sensor Aktual -->
            <div class="rounded-[14px] bg-light-green px-5 py-4">
              <p id="ai-sensor-strip-label" class="text-[10px] font-semibold tracking-wider text-forest uppercase m-0">
                DATA SENSOR AKTUAL
              </p>
              <p id="ai-sensor-strip-values" class="text-[15px] font-semibold text-dark-green mt-1.5 mb-1.5 sf-tabular tracking-tight">
                Menunggu pembacaan sensor dari ESP32-01...
              </p>
              <p class="text-[11px] text-forest m-0">
                Nilai pembacaan sensor aktual, bukan hasil prediksi AI.
              </p>
            </div>

            <!-- Suggested Prompts (otomatis tersembunyi saat percakapan aktif sesuai Figma 2:17969-18091) -->
            <div id="ai-prompts-section" class="space-y-2.5 pt-1">
              <p class="text-xs font-medium text-sf-secondary m-0">Mulai dengan pertanyaan ini</p>
              <div class="space-y-2">
                ${SUGGESTED_PROMPTS.map(
                  (prompt) => `
                    <button
                      type="button"
                      data-ai-prompt="${escapeHtml(prompt)}"
                      class="w-full text-left px-4 py-3 rounded-[12px] bg-white hover:bg-off-white border border-sf-border hover:border-forest/40 flex items-center justify-between gap-3 text-xs font-medium text-dark-green cursor-pointer transition-colors"
                    >
                      <span>${escapeHtml(prompt)}</span>
                      <span class="text-forest shrink-0" aria-hidden="true">&#8599;</span>
                    </button>
                  `
                ).join("")}
              </div>
            </div>

            <!-- Daftar Percakapan Dinamis -->
            <div id="ai-messages-list" class="space-y-4"></div>
          </div>

          <!-- Form Input Pertanyaan (Unified bar sesuai Figma) -->
          <div class="pt-1">
            <form
              id="ai-chat-form"
              class="flex items-center gap-2 rounded-[14px] bg-off-white border border-sf-border p-1.5 pl-4 focus-within:border-forest focus-within:bg-white transition-colors"
            >
              <label for="ai-chat-input" class="sr-only">Tulis pertanyaan tentang kebun Anda</label>
              <input
                id="ai-chat-input"
                type="text"
                class="flex-1 bg-transparent border-0 outline-none text-xs sm:text-[13px] text-dark-green placeholder:text-sf-muted py-2"
                placeholder="Tulis pertanyaan tentang kebun Anda..."
                autocomplete="off"
              />
              <button
                type="submit"
                id="ai-send-btn"
                class="w-9 h-9 rounded-[10px] bg-forest hover:bg-dark-green text-white flex items-center justify-center border-0 cursor-pointer shrink-0 transition-colors"
                aria-label="Kirim pertanyaan"
              >
                ${ICONS.send}
              </button>
            </form>
            <p class="text-[11px] text-sf-secondary mt-2.5 mb-0">
              Rekomendasi AI dapat keliru. Selalu periksa kondisi lapangan.
            </p>
          </div>
        </section>

        <!-- Kolom Kanan (4 col): 3 Kartu Analisis Real-Time -->
        <aside class="lg:col-span-4 space-y-5">
          <!-- Kartu 1: Ringkasan Analisis -->
          <article class="sf-card-soft p-6 space-y-3">
            <span class="inline-flex items-center gap-1.5 text-sm font-semibold text-forest">
              <span aria-hidden="true">&#10023;</span>
              <span>Ringkasan analisis</span>
            </span>
            <h3 id="ai-card-summary-title" class="text-[22px] font-bold text-dark-green leading-snug m-0 tracking-tight">
              Memuat analisis kebun...
            </h3>
            <p id="ai-card-summary-body" class="text-xs text-forest leading-relaxed m-0">
              Menunggu data sensor aktual dari perangkat.
            </p>
            <div class="pt-2">
              <span
                id="ai-card-source-pill"
                class="inline-flex items-center px-3.5 py-1 rounded-full bg-white text-[10px] font-semibold tracking-wider text-forest uppercase"
              >
                REKOMENDASI AI
              </span>
            </div>
          </article>

          <!-- Kartu 2: Kapan Sebaiknya Menyiram? -->
          <article class="sf-card p-6 space-y-3">
            <h3 class="text-[15px] font-semibold text-dark-green m-0">Kapan sebaiknya menyiram?</h3>
            <p id="ai-card-water-headline" class="text-base font-semibold text-forest m-0">
              Menunggu data kelembapan
            </p>
            <div>
              <p class="text-[11px] font-normal text-sf-secondary m-0">Alasan</p>
              <p id="ai-card-water-reason" class="text-xs text-sf-secondary mt-1 mb-0 leading-relaxed">
                Menunggu pembacaan sensor kelembapan tanah untuk menyusun saran.
              </p>
            </div>
            <div class="pt-2 flex items-center justify-between gap-2 flex-wrap">
              <span class="text-[11px] text-forest">
                ${
                  HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP
                    ? "Tidak mengaktifkan pompa secara otomatis."
                    : "Pompa belum terpasang · panduan penyiraman manual."
                }
              </span>
              <button
                type="button"
                id="ai-goto-controls-btn"
                class="text-[11px] font-semibold text-forest hover:text-dark-green bg-transparent border-0 p-0 cursor-pointer"
              >
                ${HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP ? "Buka Kontrol &rarr;" : "Lihat Monitoring &rarr;"}
              </button>
            </div>
          </article>

          <!-- Kartu 3: Bagaimana Kebutuhan Nutrisi? -->
          <article class="sf-card p-6 space-y-3">
            <h3 class="text-[15px] font-semibold text-dark-green m-0">Bagaimana kebutuhan nutrisi?</h3>
            <div>
              <span id="ai-card-nutr-badge" class="sf-badge sf-badge-muted">Data belum cukup</span>
            </div>
            <p id="ai-card-nutr-body" class="text-xs text-sf-secondary m-0 leading-relaxed">
              Membaca kadar TDS (DFRobot SEN0244) untuk memperkirakan kebutuhan larutan nutrisi manual.
            </p>
            <p class="text-[11px] text-forest pt-1 m-0">
              Tidak ada saran dosis tanpa dukungan data.
            </p>
          </article>
        </aside>
      </div>
    </div>
  `;
}

function renderMessages() {
  const listEl = rootEl?.querySelector("#ai-messages-list");
  const promptsEl = rootEl?.querySelector("#ai-prompts-section");
  const resetBtn = rootEl?.querySelector("#ai-reset-chat-btn");
  const scrollEl = rootEl?.querySelector("#ai-chat-scroll");
  if (!listEl) return;

  const hasMessages = chatMessages.length > 0;
  resetBtn?.classList.toggle("hidden", !hasMessages);
  promptsEl?.classList.toggle("hidden", hasMessages);

  listEl.innerHTML = chatMessages
    .map((msg) => {
      if (msg.role === "user") {
        return `
          <div class="flex justify-end">
            <div class="w-full sm:w-[76%] rounded-[14px] bg-forest text-white px-5 py-3.5 text-xs sm:text-[13px] font-medium leading-relaxed">
              <p class="m-0">${escapeHtml(msg.text)}</p>
            </div>
          </div>
        `;
      }
      return `
        <div class="flex justify-start">
          <div class="w-full rounded-[16px] bg-off-white border border-[#EBF1EC] px-5 py-4 text-xs sm:text-[13px] leading-relaxed space-y-2.5">
            <p class="text-[10px] font-semibold tracking-wider text-forest uppercase m-0">
              &#10023; REKOMENDASI AI &middot; BUKAN DATA SENSOR
            </p>
            <p class="text-dark-green m-0">${escapeHtml(msg.title)}</p>
            <p class="text-sf-secondary m-0">${escapeHtml(msg.body)}</p>
            ${
              msg.actionNote
                ? `<p class="text-[11px] text-forest font-medium pt-1.5 border-t border-sf-border/70 m-0">${escapeHtml(msg.actionNote)}</p>`
                : ""
            }
          </div>
        </div>
      `;
    })
    .join("");

  if (scrollEl) {
    scrollEl.scrollTop = scrollEl.scrollHeight;
  }
}

function submitQuestion(rawQuestion) {
  const clean = String(rawQuestion || "").trim();
  if (!clean) return;

  const state = getState();
  const timeLabel = formatHourMinuteWIB(getEstimatedServerNow()) + " WIB";
  chatMessages.push({ role: "user", text: clean, time: timeLabel });

  const reply = generateRuleBasedReply(clean, state);
  chatMessages.push({
    role: "assistant",
    title: reply.title,
    body: reply.body,
    actionNote: reply.actionNote,
    time: timeLabel,
  });

  renderMessages();
}

function updateAiCardsUI(state) {
  if (!rootEl) return;
  const userName =
    state.userProfile?.name ||
    state.user?.displayName ||
    state.user?.email?.split("@")[0] ||
    "Pengelola Kebun";
  const workspaceName = state.device?.name || WORKSPACE_NAME;

  const welcomeTitle = rootEl.querySelector("#ai-welcome-title");
  if (welcomeTitle) welcomeTitle.textContent = `Halo, ${userName}. Ada yang ingin dipahami hari ini?`;

  const contextEl = rootEl.querySelector("#ai-chat-context");
  if (contextEl) contextEl.textContent = `Konteks: ${workspaceName}`;

  // Status badge Fase 1 vs Fase 2
  const remoteAi = state.aiInsights;
  const isAgenticBackend = Boolean(remoteAi && remoteAi.source && remoteAi.source !== "RULE_BASED");
  const modeBadgeText = rootEl.querySelector("#ai-mode-badge-text");
  if (modeBadgeText) {
    modeBadgeText.textContent = isAgenticBackend
      ? "Agentic AI · Live"
      : "Agentic AI · Tahap Pengembangan";
  }

  // Pill waktu & Strip Sensor Aktual
  const dataTimePill = rootEl.querySelector("#ai-data-time-pill");
  const stripLabel = rootEl.querySelector("#ai-sensor-strip-label");
  const stripValues = rootEl.querySelector("#ai-sensor-strip-values");

  if (state.sensors) {
    const ts = state.sensors.timestamp || state.lastSeenMs;
    if (dataTimePill) {
      dataTimePill.textContent = ts ? `Data ${formatHourMinuteWIB(ts)} WIB` : "Data aktual";
      dataTimePill.className = "sf-badge sf-badge-normal sf-tabular";
    }
    if (stripLabel) {
      stripLabel.textContent = ts ? `DATA SENSOR AKTUAL · ${formatTimeWIB(ts)}` : "DATA SENSOR AKTUAL";
    }
    if (stripValues) {
      const t = formatSensorValue("temperature", state.sensors.temperature);
      const h = formatSensorValue("humidity", state.sensors.humidity);
      const m = formatSensorValue("soil_moisture", state.sensors.soil_moisture);
      const tds = formatSensorValue("tds", state.sensors.tds);
      stripValues.textContent = `${t}°C  /  ${h}% udara  /  ${m}% tanah  /  ${tds} ppm TDS`;
    }
  } else {
    if (dataTimePill) {
      dataTimePill.textContent = "Belum ada data";
      dataTimePill.className = "sf-badge sf-badge-muted";
    }
    if (stripValues) {
      stripValues.textContent = "Menunggu pembacaan sensor dari ESP32-01...";
    }
  }

  // Kartu Kanan 1: Ringkasan Analisis
  const fallback = getRuleBasedInsight(state);
  const moistTrend = computeRecentTrend(state.history, "soil_moisture");
  const sumTitle = rootEl.querySelector("#ai-card-summary-title");
  const sumBody = rootEl.querySelector("#ai-card-summary-body");
  const sourcePill = rootEl.querySelector("#ai-card-source-pill");

  if (sumTitle && sumBody && sourcePill) {
    if (remoteAi?.summary) {
      sumTitle.textContent = remoteAi.summary;
      sumBody.textContent = remoteAi.watering_advice || remoteAi.recommendation || fallback.summary;
      sourcePill.textContent = isAgenticBackend ? "REKOMENDASI AGENTIC AI" : "REKOMENDASI RULE-BASED";
    } else {
      sumTitle.textContent = fallback.headline;
      const trendSuffix =
        moistTrend && Math.abs(moistTrend.delta) >= 1
          ? ` Kelembapan tanah berubah dari ${Math.round(moistTrend.first)}% ke ${Math.round(moistTrend.last)}%.`
          : "";
      sumBody.textContent = `${fallback.summary}${trendSuffix}`;
      sourcePill.textContent = "REKOMENDASI AI";
    }
  }

  // Kartu Kanan 2: Kapan Sebaiknya Menyiram?
  const waterHeadline = rootEl.querySelector("#ai-card-water-headline");
  const waterReason = rootEl.querySelector("#ai-card-water-reason");
  if (waterHeadline && waterReason) {
    if (!state.sensors) {
      waterHeadline.textContent = "Data belum cukup";
      waterReason.textContent =
        "Menunggu pembacaan kelembapan tanah dari perangkat ESP32-01 sebelum merekomendasikan waktu penyiraman.";
    } else {
      const moistEval = state.evaluation.results.soil_moisture;
      const nextTime = formatHourMinuteWIB(getEstimatedServerNow() + 30 * 60 * 1000);
      if (moistEval.level === STATUS_LEVELS.CRITICAL && moistEval.direction === "low") {
        waterHeadline.textContent = HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP
          ? "Pertimbangkan siram 2 menit"
          : "Siram manual di lapangan";
      } else if (moistEval.level === STATUS_LEVELS.WARNING && moistEval.direction === "low") {
        waterHeadline.textContent = `Periksa kembali pukul ${nextTime}`;
      } else if (moistEval.direction === "high") {
        waterHeadline.textContent = "Tunda penyiraman";
      } else {
        waterHeadline.textContent = `Periksa kembali pukul ${nextTime}`;
      }
      waterReason.textContent = remoteAi?.watering_advice || fallback.wateringAdvice;
    }
  }

  // Kartu Kanan 3: Bagaimana Kebutuhan Nutrisi? (DFRobot SEN0244)
  const nutrBadge = rootEl.querySelector("#ai-card-nutr-badge");
  const nutrBody = rootEl.querySelector("#ai-card-nutr-body");
  if (nutrBadge && nutrBody) {
    if (!state.sensors) {
      nutrBadge.className = "sf-badge sf-badge-muted";
      nutrBadge.textContent = "Data belum cukup";
      nutrBody.textContent =
        "Sensor DFRobot SEN0244 (TDS) belum mengirim data terbaru. Periksa koneksi perangkat.";
    } else {
      const tdsEval = state.evaluation.results.tds;
      nutrBadge.className = tdsEval.badgeClass;
      nutrBadge.textContent = tdsEval.label;
      nutrBody.textContent = remoteAi?.nutrition_advice || fallback.nutritionAdvice;
    }
  }
}

/**
 * Mount AI Assistant view ke App Shell.
 */
export function mount(container, { navigateTo }) {
  rootEl = container;
  renderTemplate(container);
  renderMessages();

  // Bind suggested prompt buttons
  rootEl.querySelectorAll("[data-ai-prompt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const prompt = btn.getAttribute("data-ai-prompt");
      if (prompt) submitQuestion(prompt);
    });
  });

  // Bind form chat
  const form = rootEl.querySelector("#ai-chat-form");
  const input = rootEl.querySelector("#ai-chat-input");
  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!input) return;
    const text = input.value;
    input.value = "";
    submitQuestion(text);
    input.focus();
  });

  // Reset chat
  rootEl.querySelector("#ai-reset-chat-btn")?.addEventListener("click", () => {
    chatMessages = [];
    renderMessages();
  });

  // Link ke Monitoring (Mode Monitoring-Only) atau Kontrol
  rootEl.querySelector("#ai-goto-controls-btn")?.addEventListener("click", () => {
    navigateTo(HARDWARE_CAPABILITIES.HAS_IRRIGATION_PUMP ? "controls" : "monitoring");
  });

  updateAiCardsUI(getState());
  unsubscribeStore = subscribe((nextState) => {
    updateAiCardsUI(nextState);
  });

  return { unmount };
}

/**
 * Unmount AI Assistant view.
 */
export function unmount() {
  if (typeof unsubscribeStore === "function") {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  rootEl = null;
}
