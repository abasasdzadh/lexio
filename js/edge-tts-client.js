/* ============================================================
   Lexio - تلفظ مستقیم از مرورگر (fallback بدون واسطه‌ی Worker)
   ============================================================
   اگر مسیر Worker (/api/tts) در دسترس نباشد، مرورگر خودش مستقیماً
   به سرویس Edge Read Aloud مایکروسافت وصل می‌شود، توکن Sec-MS-GEC
   نسخه ۲ را همین‌جا می‌سازد و MP3 را جمع می‌کند.

   نکته: WebSocket مرورگر اجازه‌ی تنظیم هدرهای دلخواه ندارد؛ هر دو
   endpoint به‌صورت تأییدشده فقط با پارامترهای URL کار می‌کنند.
   Endpoint اول (api.msedgeservices.com) مسیر جدید سرویس است و
   محدودیت IP سبک‌تری دارد. پروتکل بر اساس پروژه‌های متن‌باز
   edge-tts و node-edge-tts 1.2.12.
   ============================================================ */

import { generateSecMsGec } from "./sec-ms-gec.js";

const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_FULL_VERSION = "143.0.3650.75";
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;
const AUDIO_FORMAT = "audio-24khz-48kbitrate-mono-mp3";

const DEFAULT_VOICE = "en-US-AvaMultilingualNeural";
const CONNECT_TIMEOUT_MS = 15000;
const SYNTH_TIMEOUT_MS = 25000;

function timestamp() {
  return new Date().toISOString().replace(/[-:.]/g, "").slice(0, -1);
}

function makeRequestId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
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

function buildEndpointUrls() {
  const secMsGec = generateSecMsGec(TRUSTED_CLIENT_TOKEN);
  const connectionId = makeRequestId();
  return [
    `wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1` +
      `?Ocp-Apim-Subscription-Key=${TRUSTED_CLIENT_TOKEN}` +
      `&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`,
    `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
      `?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${secMsGec}` +
      `&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}&ConnectionId=${connectionId}`,
  ];
}

/** یک اتصال WebSocket تا رسیدن turn.end را جمع می‌کند */
function collectFromSocket(url, text, voice, rate) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let settled = false;
    let audioReceived = false;

    let socket;
    try {
      socket = new WebSocket(url);
    } catch (error) {
      reject(error);
      return;
    }
    socket.binaryType = "arraybuffer";

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      fn(value);
    };

    const killTimer = setTimeout(() => {
      finish(reject, new Error("Edge TTS timeout"));
    }, SYNTH_TIMEOUT_MS);

    socket.onopen = () => {
      socket.send(buildSpeechConfigMessage());
      socket.send(buildSsmlMessage(makeRequestId(), voice, text, rate));
    };

    socket.onmessage = (event) => {
      if (settled) return;
      const data = event.data;

      if (typeof data === "string") {
        if (parseHeaders(data).Path === "turn.end") {
          if (!audioReceived) {
            finish(reject, new Error("no audio received"));
            return;
          }
          finish(resolve, new Blob(chunks, { type: "audio/mpeg" }));
        }
        return;
      }

      const buffer = data instanceof ArrayBuffer ? data : null;
      if (!buffer || buffer.byteLength < 2) return;
      const view = new DataView(buffer);
      const headerLength = view.getUint16(0);
      if (buffer.byteLength < 2 + headerLength) return;
      const headerText = new TextDecoder().decode(
        new Uint8Array(buffer, 2, headerLength)
      );
      if (parseHeaders(headerText).Path !== "audio") return;
      const payload = new Uint8Array(buffer, 2 + headerLength);
      if (payload.length === 0) return;
      audioReceived = true;
      chunks.push(payload);
    };

    socket.onerror = () => {
      finish(reject, new Error("Edge TTS websocket error"));
    };

    socket.onclose = () => {
      if (settled) return;
      if (audioReceived && chunks.length > 0) {
        finish(resolve, new Blob(chunks, { type: "audio/mpeg" }));
      } else {
        finish(reject, new Error("Edge TTS connection closed without audio"));
      };
    };
  });
}

/**
 * سنتز تلفظ مستقیم از مرورگر؛ خروجی: Blob از MP3
 * @param {{text: string, voice?: string, rate?: string}} input
 */
export async function synthesizeSpeech({ text, voice = DEFAULT_VOICE, rate = "+0%" }) {
  if (!text || !text.trim()) throw new Error("empty text");
  const errors = [];
  for (const url of buildEndpointUrls()) {
    try {
      const withTimeout = new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("connect timeout")),
          CONNECT_TIMEOUT_MS
        );
        resolve(collectFromSocket(url, text, voice, rate).finally(() => clearTimeout(timer)));
      });
      const blob = await withTimeout;
      if (blob && blob.size > 0) return blob;
      errors.push("empty audio");
    } catch (error) {
      errors.push(String(error?.message || error));
    }
  }
  throw new Error(`browser TTS failed: ${errors.join(" | ")}`);
}
