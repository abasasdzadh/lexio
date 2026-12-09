/**
 * Lexio Worker - Gemini AI speech generation (Google AI Studio key)
 * -----------------------------------------------------------------
 * Turns text into natural speech through the Gemini API. Google has
 * shipped several request shapes for TTS over time, so instead of
 * betting on one, this module tries known-good adapters in order and
 * remembers the winning combination per isolate (like edge-tts.js
 * remembers its endpoint):
 *
 *   A) POST /v1beta/interactions            (Interactions API - current,
 *      documented shape for the Gemini 3.8 TTS models):
 *        input[{type:"user_input", content:[{type:"text", text}]}]
 *        response_format = { type: "audio" }
 *        generation_config.speech_config = [{ voice }]
 *      audio -> steps[].content[].{data, mimeType|mime_type}
 *               (unary requests return a complete WAV container)
 *
 *   B) POST /v1beta/models/{model}:generateContent   (legacy preview
 *      models like gemini-2.5-*-tts):
 *        generationConfig.responseModalities = ["AUDIO"]
 *        generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName
 *      audio -> candidates[0].content.parts[i].inlineData.{data, mimeType}
 *
 * The audio payload arrives as base64 either inside a WAV container
 * (audio/wav) or as headerless 16-bit little-endian PCM
 * (audio/L16;codec=pcm;rate=24000). Headerless PCM is wrapped into a
 * proper WAV container here so the browser can play it directly.
 *
 * NOTE: TTS text is spoken verbatim, so the raw text is sent without
 * any "Say: ..." prefix - otherwise the model reads the prefix aloud.
 */

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com";

/** Fallback model for env override / debugging.
 *  NOTE: null means "use each adapter's own model list" (see ADAPTERS).
 *  A non-empty array here overrides EVERY adapter's models - only set
 *  it when you want to force a specific model everywhere. */
const DEFAULT_MODELS = null;

export const DEFAULT_GEMINI_VOICE = "Kore";

/** The 30 prebuilt Gemini voices with style descriptors (official docs). */
export const GEMINI_VOICES = [
  { id: "Zephyr", label: "Zephyr — پرانرژی" },
  { id: "Puck", label: "Puck — شاد و سرزنده" },
  { id: "Charon", label: "Charon — اطلاع‌رسان" },
  { id: "Kore", label: "Kore — قاطع و شفاف" },
  { id: "Fenrir", label: "Fenrir — هیجانی" },
  { id: "Leda", label: "Leda — جوان" },
  { id: "Orus", label: "Orus — قاطع ۲" },
  { id: "Aoede", label: "Aoede — باطراوت" },
  { id: "Callirrhoe", label: "Callirrhoe — بی‌تکلف" },
  { id: "Autonoe", label: "Autonoe — روشن" },
  { id: "Enceladus", label: "Enceladus — نجواگر" },
  { id: "Iapetus", label: "Iapetus — شفاف" },
  { id: "Umbriel", label: "Umbriel — راحت" },
  { id: "Algieba", label: "Algieba — نرم" },
  { id: "Despina", label: "Despina — نرم ۲" },
  { id: "Erinome", label: "Erinome — شفاف ۲" },
  { id: "Algenib", label: "Algenib — خشن" },
  { id: "Rasalgethi", label: "Rasalgethi — اطلاع‌رسان ۲" },
  { id: "Laomedeia", label: "Laomedeia — شاد" },
  { id: "Achernar", label: "Achernar — ملایم" },
  { id: "Alnilam", label: "Alnilam — قاطع ۳" },
  { id: "Schedar", label: "Schedar — متعادل" },
  { id: "Gacrux", label: "Gacrux — بالغ" },
  { id: "Pulcherrima", label: "Pulcherrima — جسور" },
  { id: "Achird", label: "Achird — دوستانه" },
  { id: "Zubenelgenubi", label: "Zubenelgenubi — خودمونی" },
  { id: "Vindemiatrix", label: "Vindemiatrix — لطیف" },
  { id: "Sadachbia", label: "Sadachbia — پرجنب‌وجوش" },
  { id: "Sadaltager", label: "Sadaltager — دانا" },
  { id: "Sulafat", label: "Sulafat — گرم" },
].map((v) => ({ id: v.id, label: v.label }));

const GEMINI_VOICE_SET = new Set(GEMINI_VOICES.map((v) => v.id));

const GEMINI_VOICE_PATTERN = /^[A-Za-z]+$/;

/* ---------------- in-isolate audio cache (saves free-tier quota) -------- */

const AUDIO_CACHE = new Map(); // "voice|text" -> { bytes, contentType }
const AUDIO_CACHE_MAX = 60;
const AUDIO_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min

function cacheGet(key) {
  const hit = AUDIO_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > AUDIO_CACHE_TTL_MS) {
    AUDIO_CACHE.delete(key);
    return null;
  }
  return hit;
}

function cachePut(key, bytes, contentType) {
  if (AUDIO_CACHE.size >= AUDIO_CACHE_MAX) {
    AUDIO_CACHE.delete(AUDIO_CACHE.keys().next().value);
  }
  AUDIO_CACHE.set(key, { bytes, contentType, at: Date.now() });
}

/* ---------------- helpers ---------------- */

class GeminiTtsError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.name = "GeminiTtsError";
    this.status = status;
  }
}

function decodeBase64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function writeAscii(view, offset, text) {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/** Wrap headerless 16-bit mono PCM into a WAV (RIFF) container. */
export function pcmToWav(pcm, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, pcm.byteLength, true);

  const out = new Uint8Array(44 + pcm.byteLength);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

function parseSampleRate(mimeType) {
  const match = /rate=(\d+)/.exec(String(mimeType || ""));
  return match ? Number(match[1]) : 24000;
}

function normalizeAudio(base64, mimeType) {
  const bytes = decodeBase64(base64);
  const mime = String(mimeType || "").toLowerCase();
  if (mime.includes("wav") || (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46)) {
    return { bytes, contentType: "audio/wav" }; // already a RIFF/WAVE container
  }
  // headerless linear PCM -> WAV
  return { bytes: pcmToWav(bytes, parseSampleRate(mime)), contentType: "audio/wav" };
}

function extractInlineAudio(payload) {
  // Interactions API: audio block inside steps[].content[] (REST uses
  // camelCase mimeType, but accept mime_type too, just in case)
  const steps = payload?.steps;
  if (Array.isArray(steps)) {
    for (let i = steps.length - 1; i >= 0; i--) {
      for (const item of steps[i]?.content || []) {
        if (item?.data && !item.text) {
          return { data: item.data, mimeType: item.mimeType || item.mime_type };
        }
      }
    }
  }
  // SDK convenience property mirrored in raw REST responses
  if (payload?.output_audio?.data) {
    return {
      data: payload.output_audio.data,
      mimeType: payload.output_audio.mimeType || payload.output_audio.mime_type,
    };
  }
  // Legacy generateContent shape
  const candidates = payload?.candidates;
  if (Array.isArray(candidates)) {
    for (const part of candidates[0]?.content?.parts || []) {
      if (part?.inlineData?.data) {
        return { data: part.inlineData.data, mimeType: part.inlineData.mimeType };
      }
    }
  }
  return null;
}

/** Pull a human-readable message out of a Google error response. */
function shortGoogleError(detail) {
  try {
    const parsed = JSON.parse(detail);
    return String(parsed?.error?.message || "").replace(/\s+/g, " ").slice(0, 220);
  } catch {
    return String(detail || "").replace(/\s+/g, " ").slice(0, 220);
  }
}

/* ---------------- request adapters ---------------- */

/** Adapter A - Interactions API (current, documented for Gemini 3.8 TTS). */
function interactionsApi(text, voice, model) {
  const url = `${GEMINI_API_BASE}/v1beta/interactions`;
  const body = {
    model,
    input: [{ type: "user_input", content: [{ type: "text", text }] }],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice }] },
  };
  return { url, body };
}

/** Adapter B - classic generateContent (legacy 2.5 TTS preview models). */
function classicGenerateContent(text, voice, model) {
  const url = `${GEMINI_API_BASE}/v1beta/models/${model}:generateContent`;
  const body = {
    contents: [{ role: "user", parts: [{ text }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
      },
    },
  };
  return { url, body };
}

// Each adapter carries the model names valid for ITS request shape;
// combos() walks every adapter/model pair.
const ADAPTERS = [
  {
    name: "interactions",
    models: ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts"],
    build: interactionsApi,
  },
  {
    name: "generateContent",
    models: ["gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"],
    build: classicGenerateContent,
  },
];

// Winning combo is remembered per isolate to skip dead shapes/models
let preferred = null; // { adapterIndex, model }

function combos(models) {
  const override = models && models.length ? models : null;
  const list = [];
  for (let a = 0; a < ADAPTERS.length; a++) {
    const adapterModels = override || ADAPTERS[a].models;
    for (const model of adapterModels) list.push({ adapterIndex: a, model });
  }
  if (!preferred) return list;
  // try the remembered winner first, then everything else in default order
  return [
    preferred,
    ...list.filter((c) => c.adapterIndex !== preferred.adapterIndex || c.model !== preferred.model),
  ];
}

/* ---------------- public API ---------------- */

/**
 * @param {{text: string, voice?: string, apiKey: string, models?: string[]}} input
 * @returns {Promise<{bytes: Uint8Array, contentType: string}>}
 */
export async function synthesizeWithGemini({ text, voice = DEFAULT_GEMINI_VOICE, apiKey, models }) {
  if (!apiKey) {
    throw new GeminiTtsError("GEMINI_API_KEY is not configured", 400);
  }
  if (!GEMINI_VOICE_SET.has(voice)) {
    if (!GEMINI_VOICE_PATTERN.test(voice)) {
      throw new GeminiTtsError(`invalid Gemini voice: ${voice}`, 400);
    }
  }

  const cacheKey = `${voice}|${text}`;
  const cached = cacheGet(cacheKey);
  if (cached) return { bytes: cached.bytes, contentType: cached.contentType };

  const modelList = models && models.length ? models.filter(Boolean) : DEFAULT_MODELS;
  const attempts = [];
  let lastHttpError = null;

  for (const combo of combos(modelList)) {
    const adapter = ADAPTERS[combo.adapterIndex];
    const { url, body } = adapter.build(text, voice, combo.model);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(body),
      });

      if (response.ok) {
        const payload = await response.json().catch(() => null);
        const audio = extractInlineAudio(payload);
        if (audio) {
          preferred = { adapterIndex: combo.adapterIndex, model: combo.model };
          const { bytes, contentType } = normalizeAudio(audio.data, audio.mimeType);
          cachePut(cacheKey, bytes.slice(), contentType);
          return { bytes, contentType };
        }
        attempts.push(`${adapter.name}/${combo.model}:no-audio`);
        continue;
      }

      const detail = await response.text().catch("");
      const status = response.status;
      lastHttpError = { status, detail };

      // 429 = quota/rate limit for THIS model. Other models have their own
      // separate quotas, so keep trying the remaining combos instead of
      // aborting everything (free-tier TTS is ~10 requests/day per model).
      if (status === 429) {
        attempts.push(
          `${adapter.name}/${combo.model}:429(${shortGoogleError(detail) || "rate limit"})`
        );
        continue;
      }
      attempts.push(`${adapter.name}/${combo.model}:${status}(${shortGoogleError(detail) || "no detail"})`);
    } catch (error) {
      if (error instanceof GeminiTtsError) throw error;
      attempts.push(`${adapter.name}/${combo.model}:err(${String(error?.message || error).slice(0, 80)})`);
    }
  }

  const httpPart = lastHttpError
    ? ` last=${lastHttpError.status}: ${shortGoogleError(lastHttpError.detail)}`
    : "";
  const allQuota = attempts.length > 0 && attempts.every((a) => a.includes(":429("));
  throw new GeminiTtsError(
    `Gemini TTS failed after ${attempts.length} attempt(s) [${attempts.join(" | ")}]${httpPart}` +
      (allQuota
        ? " — free-tier daily TTS quota is exhausted; it resets at midnight US Pacific (about 11:30 Tehran time). Use the Edge engine meanwhile; words you already listened to still replay from cache."
        : ""),
    lastHttpError?.status || 502
  );
}
