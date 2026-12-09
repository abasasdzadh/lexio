/**
 * Lexio Worker - Microsoft Edge TTS synthesis (Worker-native)
 * ------------------------------------------------------------
 * Implements the Edge "Read Aloud" protocol directly on top of the
 * Workers runtime:
 *   1. open an outbound WebSocket with `fetch(url, {Upgrade: "websocket"})`
 *      (the Cloudflare way - allows custom handshake headers)
 *   2. send a `speech.config` message, then an SSML message
 *   3. stream binary frames; each frame starts with a 2-byte big-endian
 *      header length; the audio payload follows. `turn.end` finishes it.
 *
 * Failover: since 2026-10 Microsoft enforces Sec-MS-GEC v2 tokens and
 * applies IP-reputation filtering on the classic readaloud endpoint
 * (speech.platform.bing.com), which can 403 the WS handshake from
 * datacenter ranges (e.g. Workers egress). We therefore try the newer
 * gateway endpoint (api.msedgeservices.com) first and fall back to the
 * classic one. Protocol reference: the open-source `edge-tts` project
 * (rany2/edge-tts 7.3+) and node-edge-tts 1.2.12.
 */

import { generateSecMsGec } from "./sec-ms-gec.js";

export const DEFAULT_VOICE = "en-US-AvaMultilingualNeural";

const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_FULL_VERSION = "143.0.3650.75";
const CHROMIUM_MAJOR_VERSION = CHROMIUM_FULL_VERSION.split(".")[0];
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;
const AUDIO_FORMAT = "audio-24khz-48kbitrate-mono-mp3";

const READALOUD_BASE = "speech.platform.bing.com/consumer/speech/synthesize/readaloud";
const VOICE_LIST_URL = `https://${READALOUD_BASE}/voices/list?trustedclienttoken=${TRUSTED_CLIENT_TOKEN}`;

const UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR_VERSION}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR_VERSION}.0.0.0`;

const BASE_HEADERS = {
  "User-Agent": UA,
  "Accept-Language": "en-US,en;q=0.9",
};

const UPGRADE_HEADERS = {
  ...BASE_HEADERS,
  "Accept-Encoding": "gzip, deflate, br, zstd",
  Pragma: "no-cache",
  "Cache-Control": "no-cache",
  "Sec-WebSocket-Version": "13",
  Upgrade: "websocket",
};

export const VOICE_PATTERN = /^[a-z]{2}-[A-Z]{2}-[A-Za-z]+Neural$/;

/* ---------- handshake endpoints (tried in order) ---------- */

function msedgeUrl(secMsGec) {
  const url = new URL("https://api.msedgeservices.com/tts/cognitiveservices/websocket/v1");
  url.searchParams.set("Ocp-Apim-Subscription-Key", TRUSTED_CLIENT_TOKEN);
  url.searchParams.set("Sec-MS-GEC", secMsGec);
  url.searchParams.set("Sec-MS-GEC-Version", SEC_MS_GEC_VERSION);
  return url.toString();
}

function bingUrl(secMsGec, connectionId) {
  const url = new URL(`https://${READALOUD_BASE}/edge/v1`);
  url.searchParams.set("TrustedClientToken", TRUSTED_CLIENT_TOKEN);
  url.searchParams.set("Sec-MS-GEC", secMsGec);
  url.searchParams.set("Sec-MS-GEC-Version", SEC_MS_GEC_VERSION);
  url.searchParams.set("ConnectionId", connectionId);
  return url.toString();
}

// NOTE: headers must be built lazily inside the request handler -
// `makeMuid()` uses crypto.getRandomValues, which the Workers runtime
// forbids in global scope (module init time).
const HANDSHAKE_VARIANTS = [
  {
    name: "msedge",
    headers: () => UPGRADE_HEADERS,
    url: (gec) => msedgeUrl(gec),
  },
  {
    name: "bing",
    headers: () => ({ ...UPGRADE_HEADERS, Cookie: `muid=${makeMuid()};` }),
    url: (gec, cid) => bingUrl(gec, cid),
  },
];

// Winning variant is remembered per isolate to skip dead endpoints
let preferredVariant = null;

async function openSynthesisSocket(connectionId) {
  const attempts = [];
  const ordered = preferredVariant
    ? [
        HANDSHAKE_VARIANTS[preferredVariant],
        ...HANDSHAKE_VARIANTS.filter((_, i) => i !== preferredVariant),
      ]
    : HANDSHAKE_VARIANTS;

  for (const variant of ordered) {
    const secMsGec = generateSecMsGec(TRUSTED_CLIENT_TOKEN);
    try {
      const response = await fetch(variant.url(secMsGec, connectionId), {
        headers: variant.headers(),
      });
      if (response.status === 101 && response.webSocket) {
        preferredVariant = HANDSHAKE_VARIANTS.indexOf(variant);
        return response.webSocket;
      }
      attempts.push(`${variant.name}:${response.status}`);
    } catch (error) {
      attempts.push(`${variant.name}:err(${String(error?.message || error).slice(0, 80)})`);
    }
  }
  throw new Error(`TTS WebSocket handshake failed after ${attempts.length} attempt(s) [${attempts.join(", ")}]`);
}

function timestamp() {
  return new Date().toISOString().replace(/[-:.]/g, "").slice(0, -1);
}

function makeMuid() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function makeConnectionId() {
  return crypto.randomUUID().replace(/-/g, "");
}

function escapeXml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function removeInvalidXmlCharacters(text) {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, " ");
}

function buildSpeechConfigMessage() {
  return (
    `X-Timestamp:${timestamp()}\r\n` +
    "Content-Type:application/json; charset=utf-8\r\n" +
    "Path:speech.config\r\n\r\n" +
    `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},"outputFormat":"${AUDIO_FORMAT}"}}}}\r\n`
  );
}

function buildSsmlMessage(requestId, voice, text, rate) {
  const ssml =
    "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>" +
    `<voice name='${voice}'><prosody pitch='+0Hz' rate='${rate}' volume='+0%'>${escapeXml(
      removeInvalidXmlCharacters(text)
    )}</prosody></voice></speak>`;

  return (
    `X-RequestId:${requestId}\r\n` +
    "Content-Type:application/ssml+xml\r\n" +
    `X-Timestamp:${timestamp()}Z\r\n` +
    "Path:ssml\r\n\r\n" +
    ssml
  );
}

function parseHeaders(message) {
  const separator = message.indexOf("\r\n\r\n");
  const headerText = separator >= 0 ? message.slice(0, separator) : message;
  const headers = {};
  for (const line of headerText.split("\r\n")) {
    const colonIndex = line.indexOf(":");
    if (colonIndex <= 0) continue;
    headers[line.slice(0, colonIndex)] = line.slice(colonIndex + 1).trim();
  }
  return headers;
}

function parseBinaryAudioFrame(data) {
  if (data.length < 2) {
    throw new Error("binary websocket frame missing header length");
  }
  const headerLength = (data[0] << 8) | data[1];
  if (data.length < 2 + headerLength) {
    throw new Error("binary websocket frame truncated");
  }
  const headers = parseHeaders(new TextDecoder().decode(data.slice(2, 2 + headerLength)));
  return { headers, body: data.slice(2 + headerLength) };
}

function createReadableAudioStream(socket, text, voice, requestId, rate) {
  let controllerRef = null;
  let audioReceived = false;
  let settled = false;

  // Watchdog: if Microsoft accepts the socket but then stalls forever
  // (known behaviour against datacenter IPs), fail fast and cleanly
  // instead of hanging the request.
  const watchdog = setTimeout(() => {
    finishWithError(new Error("synthesis stalled (no audio within 25s)"));
  }, 25000);

  const cleanup = () => {
    clearTimeout(watchdog);
    socket.removeEventListener("message", onMessage);
    socket.removeEventListener("close", onClose);
    socket.removeEventListener("error", onError);
  };

  const finishWithError = (error) => {
    if (settled) return;
    settled = true;
    cleanup();
    controllerRef?.error(error instanceof Error ? error : new Error(String(error)));
  };

  const finish = () => {
    if (settled) return;
    settled = true;
    cleanup();
    controllerRef?.close();
  };

  const onMessage = (event) => {
    if (settled) return;
    const data = event.data;

    if (typeof data === "string") {
      const path = parseHeaders(data).Path;
      if (path === "turn.end") {
        try {
          socket.close();
        } catch {
          finish();
        }
        return;
      }
      if (path === "response" || path === "turn.start" || path === "audio.metadata") {
        return;
      }
      finishWithError(new Error(`unexpected websocket text path: ${path}`));
      return;
    }

    const binary = data instanceof Uint8Array ? data : new Uint8Array(data.buffer ?? data);
    try {
      const { headers, body } = parseBinaryAudioFrame(binary);
      if (headers.Path !== "audio") {
        throw new Error(`unexpected websocket binary path: ${headers.Path}`);
      }
      if (headers["Content-Type"] !== "audio/mpeg") {
        if (body.length === 0) return;
        throw new Error(`unexpected content type: ${headers["Content-Type"]}`);
      }
      audioReceived = true;
      controllerRef?.enqueue(body);
    } catch (error) {
      finishWithError(error);
    }
  };

  const onClose = () => {
    if (!audioReceived) {
      finishWithError(new Error("no audio received"));
      return;
    }
    finish();
  };

  const onError = () => {
    finishWithError(new Error("websocket error"));
  };

  return new ReadableStream({
    start(controller) {
      controllerRef = controller;
      socket.addEventListener("message", onMessage);
      socket.addEventListener("close", onClose);
      socket.addEventListener("error", onError);
      socket.accept();
      socket.send(buildSpeechConfigMessage());
      socket.send(buildSsmlMessage(requestId, voice, text, rate));
    },
    cancel(reason) {
      cleanup();
      settled = true;
      try {
        socket.close(1000, typeof reason === "string" ? reason : "cancelled");
      } catch {
        /* ignore */
      }
    },
  });
}

/**
 * Synthesize speech and return a ReadableStream of MP3 bytes.
 * @param {{text: string, voice?: string, rate?: string}} input
 */
export async function createAudioStream({ text, voice = DEFAULT_VOICE, rate = "+0%" }) {
  const requestId = makeConnectionId();
  const socket = await openSynthesisSocket(requestId);

  return createReadableAudioStream(socket, text, voice, requestId, rate);
}

/** Fetch the live voice catalogue from the Edge service. */
export async function getVoices() {
  const secMsGec = generateSecMsGec(TRUSTED_CLIENT_TOKEN);
  const url = `${VOICE_LIST_URL}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;
  const response = await fetch(url, {
    headers: {
      ...BASE_HEADERS,
      Authority: "speech.platform.bing.com",
      "Sec-CH-UA": `" Not;A Brand";v="99", "Microsoft Edge";v="${CHROMIUM_MAJOR_VERSION}", "Chromium";v="${CHROMIUM_MAJOR_VERSION}"`,
      "Sec-CH-UA-Mobile": "?0",
      Accept: "*/*",
      "Sec-Fetch-Site": "none",
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
    },
  });
  if (!response.ok) {
    throw new Error(`Voice list request failed with status ${response.status}`);
  }
  return response.json();
}
