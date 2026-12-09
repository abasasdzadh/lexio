/**
 * Lexio Worker - API entry point
 * --------------------------------
 *   GET /                  -> service info
 *   GET /api/health        -> status + data source check
 *   GET /api/word/:word    -> dictionary entry (JSON)
 *   GET /api/tts           -> audio stream (?text=&voice=&rate=&engine=edge|gemini)
 *   GET /api/voices        -> curated English voice list
 *
 * CORS is open (*) so the GitHub Pages frontend can call it from anywhere.
 */

import { lookup, suggest, normalizeWord } from "./dictionary.js";
import { createAudioStream, getVoices, DEFAULT_VOICE, VOICE_PATTERN } from "./edge-tts.js";
import {
  synthesizeWithGemini,
  GEMINI_VOICES,
  DEFAULT_GEMINI_VOICE,
} from "./gemini-tts.js";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS, ...extra },
  });

const errorResponse = (message, status = 500) => json({ error: message }, status);

const RATE_PATTERN = /^[+-]\d{1,2}%$/;
const MAX_TTS_CHARS = 300;
const GEMINI_VOICE_PATTERN = /^[A-Za-z]+$/;

// Curated voices exposed to the frontend (verified names, all English)
const CURATED_VOICES = [
  { shortName: "en-US-AvaMultilingualNeural", locale: "en-US", gender: "Female", label: "Ava — American (Female)" },
  { shortName: "en-US-AndrewMultilingualNeural", locale: "en-US", gender: "Male", label: "Andrew — American (Male)" },
  { shortName: "en-US-EmmaMultilingualNeural", locale: "en-US", gender: "Female", label: "Emma — American (Female)" },
  { shortName: "en-US-BrianMultilingualNeural", locale: "en-US", gender: "Male", label: "Brian — American (Male)" },
  { shortName: "en-GB-SoniaNeural", locale: "en-GB", gender: "Female", label: "Sonia — British (Female)" },
  { shortName: "en-GB-RyanNeural", locale: "en-GB", gender: "Male", label: "Ryan — British (Male)" },
];

export default {
  async fetch(request, env, ctx) {
    const { pathname, searchParams } = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "GET") {
      return errorResponse("method not allowed", 405);
    }

    try {
      if (pathname === "/") {
        return json({
          service: "Lexio API",
          version: "1.2.0",
          endpoints: [
            "/api/health",
            "/api/word/:word",
            "/api/tts?text=&voice=&rate=&engine=edge|gemini",
            "/api/voices",
          ],
          source: "https://github.com/CyberGen49/english-dictionary",
        });
      }

      if (pathname === "/api/health") {
        return json({
          ok: true,
          dataBaseUrl: env.DATA_BASE_URL || "(not configured)",
          tts: {
            edge: true,
            gemini: Boolean(env.GEMINI_API_KEY),
          },
          time: new Date().toISOString(),
        });
      }

      if (pathname === "/api/voices") {
        return json({
          default: DEFAULT_VOICE,
          voices: CURATED_VOICES,
          gemini: {
            enabled: Boolean(env.GEMINI_API_KEY),
            default: DEFAULT_GEMINI_VOICE,
            voices: GEMINI_VOICES,
          },
        });
      }

      // Dictionary lookup: /api/word/<word>
      if (pathname.startsWith("/api/word/")) {
        const rawWord = decodeURIComponent(pathname.slice("/api/word/".length));
        const result = await lookup(env, ctx, rawWord);
        if (result.found) {
          return json(result, 200, {
            "Cache-Control": "public, max-age=3600",
          });
        }
        const suggestions = await suggest(env, ctx, rawWord);
        return json({ found: false, word: normalizeWord(rawWord), suggestions }, 404);
      }

      // TTS synthesis: /api/tts?text=...&voice=...&rate=...&engine=edge|gemini
      if (pathname === "/api/tts") {
        const text = (searchParams.get("text") || "").trim();
        const engine = (searchParams.get("engine") || "edge").trim().toLowerCase();

        if (!text) return errorResponse("missing ?text=", 400);
        if (text.length > MAX_TTS_CHARS) return errorResponse(`text too long (max ${MAX_TTS_CHARS} chars)`, 400);
        if (engine !== "edge" && engine !== "gemini") {
          return errorResponse("invalid engine (edge or gemini)", 400);
        }

        // Voice/rate validation happens up front so the cache key below is
        // always well-defined.
        const voice = (
          searchParams.get("voice") ||
          (engine === "gemini" ? DEFAULT_GEMINI_VOICE : DEFAULT_VOICE)
        ).trim();
        const rate = (searchParams.get("rate") || "+0%").trim();
        if (engine === "gemini") {
          if (!env.GEMINI_API_KEY) {
            return json(
              {
                error: "GEMINI_API_KEY is not configured",
                hint: "Add a Secret named GEMINI_API_KEY in the Cloudflare Worker settings (Settings -> Variables and Secrets), then redeploy.",
              },
              400
            );
          }
          if (!GEMINI_VOICE_PATTERN.test(voice)) return errorResponse("invalid voice name", 400);
        } else {
          if (!VOICE_PATTERN.test(voice)) return errorResponse("invalid voice name", 400);
          if (!RATE_PATTERN.test(rate)) return errorResponse("invalid rate (e.g. +0% or -15%)", 400);
        }

        // Edge cache: repeated words cost zero upstream calls. The "cv=2"
        // marker keys a fresh namespace so entries written by older builds
        // (which could contain truncated/broken streams) never match.
        const cacheKey = new URL(request.url);
        cacheKey.searchParams.set("cv", "2");
        cacheKey.searchParams.sort();
        try {
          const cached = await caches.default.match(new Request(cacheKey, { method: "GET" }));
          if (cached) return cached;
        } catch {
          /* Cache API unavailable (e.g. *.workers.dev) - KV cache handles it */
        }

        // Permanent KV audio cache: identical text+engine+voice+rate is
        // synthesized exactly once EVER, protecting the tiny free-tier TTS
        // quota (~10 requests/day/model) from repeat clicks.
        const kvKey = `a|${engine}|${voice}|${engine === "edge" ? rate : "-"}|${text}`;
        if (env.AUDIO_KV) {
          try {
            const hit = await env.AUDIO_KV.get(kvKey, { type: "arrayBuffer" });
            if (hit && hit.byteLength > 0) {
              return new Response(hit, {
                headers: {
                  "Content-Type": engine === "gemini" ? "audio/wav" : "audio/mpeg",
                  "Cache-Control": "public, max-age=604800",
                  ...CORS_HEADERS,
                },
              });
            }
          } catch {
            /* KV hiccup - fall through to synthesis */
          }
        }

        // IMPORTANT: fully buffer the audio BEFORE answering. A streamed
        // response that errors mid-flight shows up in the browser as an
        // empty 200 / ERR_CONNECTION_RESET; buffering turns any upstream
        // failure into a clean JSON error instead.
        let bytes;
        let contentType;

        if (engine === "gemini") {
          const synthesized = await synthesizeWithGemini({
            text,
            voice,
            apiKey: env.GEMINI_API_KEY,
          });
          bytes = synthesized.bytes;
          contentType = synthesized.contentType; // audio/wav
        } else {
          const stream = await createAudioStream({ text, voice, rate });
          bytes = new Uint8Array(await new Response(stream).arrayBuffer());
          contentType = "audio/mpeg";
        }

        if (!bytes || bytes.length === 0) {
          return errorResponse("synthesis produced no audio", 502);
        }

        // Store the finished audio forever (KV) so the next request for the
        // same combination never consumes upstream quota.
        if (env.AUDIO_KV) {
          try {
            const value = bytes.slice().buffer;
            ctx.waitUntil(env.AUDIO_KV.put(kvKey, value).catch(() => {}));
          } catch {
            /* non-fatal */
          }
        }

        const response = new Response(bytes.slice(), {
          headers: {
            "Content-Type": contentType,
            "Cache-Control": "public, max-age=604800",
            ...CORS_HEADERS,
          },
        });

        // Cache only complete, non-empty audio; copy the bytes so the
        // client response and the cache entry never share one buffer.
        try {
          ctx.waitUntil(
            caches.default
              .put(
                new Request(cacheKey, { method: "GET" }),
                new Response(bytes.slice(), { headers: response.headers })
              )
              .catch(() => {})
          );
        } catch {
          /* Cache API unavailable - ignore */
        }
        return response;
      }

      // Geo diagnostic: which Cloudflare datacenter serves this request,
      // and does Google accept Gemini calls from its egress IP?
      // Location info is always returned; the Gemini probe (1 tiny free
      // models.list call) runs only with ?probe=1 to avoid quota waste.
      if (pathname === "/geo") {
        const cf = request.cf || {};
        let egress = null;
        try {
          const trace = await (
            await fetch("https://www.cloudflare.com/cdn-cgi/trace")
          ).text();
          const map = Object.fromEntries(
            trace.trim().split("\n").map((line) => line.split("="))
          );
          egress = { ip: map.ip, country: map.loc, colo: map.colo };
        } catch {
          egress = null;
        }

        let geminiProbe = "(append ?probe=1 to run the Gemini test)";
        if (searchParams.get("probe") === "1") {
          if (!env.GEMINI_API_KEY) {
            geminiProbe = { configured: false };
          } else {
            try {
              const r = await fetch(
                "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
                { headers: { "x-goog-api-key": env.GEMINI_API_KEY } }
              );
              const j = await r.json().catch(() => null);
              geminiProbe = {
                ok: r.ok,
                status: r.status,
                error: r.ok ? null : String(j?.error?.message || "").slice(0, 160),
              };
            } catch (e) {
              geminiProbe = { ok: false, status: 0, error: String(e?.message || e).slice(0, 160) };
            }
          }
        }

        return json({
          worker: {
            colo: cf.colo,
            country: cf.country,
            city: cf.city,
            region: cf.region,
          },
          egress,
          geminiProbe,
          note: "Gemini is blocked by Google only for a few countries (IR, CN, RU, HK...). All Cloudflare datacenters used by Iranian visitors are in supported countries (AE, TR, EG, EU...).",
          time: new Date().toISOString(),
        });
      }

      return errorResponse("not found", 404);
    } catch (err) {
      const status = Number.isInteger(err?.status) && err.status >= 400 && err.status <= 599 ? err.status : 500;
      return errorResponse(err?.message || "internal error", status);
    }
  },
};
