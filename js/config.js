/* ============================================================
   Lexio - تنظیمات فرانت‌اند
   ============================================================ */

// آدرس بک‌اند (Cloudflare Worker).
// بعد از دیپلوی ورکر، فقط این خط را پر کنید:
//   export const API_BASE = "https://lexio-api.YOUR-NAME.workers.dev";
// خالی بماند یعنی «همان دامنه‌ی فعلی» (برای اجرای محلی / پیش‌نمایش).
export const API_BASE = "https://lexio-api.m7908109.workers.dev";

/* ---------- موتورهای تلفظ ---------- */

export const ENGINES = [
  {
    id: "edge",
    label: "Edge TTS",
    tag: "سریع و رایگان",
    note: "۶ صدای طبیعی مایکروسافت — پاسخ تقریباً آنی و بدون محدودیت",
  },
  {
    id: "gemini",
    label: "Gemini AI",
    tag: "طبیعی‌ترین",
    note: "۳۰ صدای هوش مصنوعی گوگل — کیفیت بالاتر؛ نیازمند کلید GEMINI_API_KEY روی ورکر",
  },
];

export const DEFAULT_ENGINE = "edge";

export const DEFAULT_VOICE_BY_ENGINE = {
  edge: "en-US-AvaMultilingualNeural",
  gemini: "Kore",
};

/* ---------- صداهای Edge (هماهنگ با ورکر) ---------- */

export const EDGE_VOICES = [
  { id: "en-US-AvaMultilingualNeural", label: "Ava — امریکن (زن)" },
  { id: "en-US-AndrewMultilingualNeural", label: "Andrew — امریکن (مرد)" },
  { id: "en-US-EmmaMultilingualNeural", label: "Emma — امریکن (زن ۲)" },
  { id: "en-US-BrianMultilingualNeural", label: "Brian — امریکن (مرد ۲)" },
  { id: "en-GB-SoniaNeural", label: "Sonia — بریتیش (زن)" },
  { id: "en-GB-RyanNeural", label: "Ryan — بریتیش (مرد)" },
];

/* ---------- صداهای Gemini AI (هماهنگ با ورکر) ---------- */

export const GEMINI_VOICES = [
  { id: "Kore", label: "Kore — قاطع و شفاف" },
  { id: "Zephyr", label: "Zephyr — پرانرژی" },
  { id: "Puck", label: "Puck — شاد و سرزنده" },
  { id: "Charon", label: "Charon — اطلاع‌رسان" },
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
];

export const VOICES_BY_ENGINE = { edge: EDGE_VOICES, gemini: GEMINI_VOICES };

// در صورت نیاز با پارامتر ?api=https://... می‌توان موقتاً بک‌اند را عوض کرد
const urlParamApi = new URLSearchParams(location.search).get("api");

export const api = (path) =>
  `${(urlParamApi ?? API_BASE).replace(/\/+$/, "")}${path}`;
