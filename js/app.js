/* ============================================================
   Lexio - منطق اصلی فرانت‌اند (Vanilla JS)
   جستجو + پیشنهاد هوشمند + تلفظ (Edge / Gemini AI) +
   علاقه‌مندی و تاریخچه + تنظیمات
   ============================================================ */

import {
  api,
  ENGINES,
  DEFAULT_ENGINE,
  DEFAULT_VOICE_BY_ENGINE,
  VOICES_BY_ENGINE,
} from "./config.js";
import { synthesizeSpeech } from "./edge-tts-client.js";

/* ---------- ابزارها ---------- */
const $ = (sel) => document.querySelector(sel);
const faNum = (n) => Number(n).toLocaleString("fa-IR");
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
const normalize = (w) =>
  String(w || "")
    .trim()
    .toLowerCase()
    .replace(/[!?.;,:"“”'’]+$/g, "");

const ICONS = {
  play: '<svg class="icon-play" viewBox="0 0 24 24"><path d="M6 4.8c0-.9 1-1.5 1.8-1L20 11a1.2 1.2 0 0 1 0 2L7.8 20.2c-.8.5-1.8-.1-1.8-1z"/></svg>',
  speaker: '<svg viewBox="0 0 24 24"><path d="M11 5 6.5 9H3v6h3.5L11 19z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9.5 9.5 0 0 1 0 13"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.01a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-4.5"/></svg>',
  syn: '<svg viewBox="0 0 24 24"><path d="M17 4l3 3-3 3"/><path d="M20 7H8a4 4 0 0 0-4 4"/><path d="M7 20l-3-3 3-3"/><path d="M4 17h12a4 4 0 0 0 4-4"/></svg>',
  ant: '<svg viewBox="0 0 24 24"><path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="M16 21l4-4-4-4"/><path d="M20 17H4"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg>',
  error: '<svg viewBox="0 0 24 24"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 17.3 6.2 20.8a.6.6 0 0 1-.9-.6l1.3-6.5-4.9-4.5a.6.6 0 0 1 .3-1l6.6-.8 2.9-6a.6.6 0 0 1 1.1 0l2.9 6 6.6.8a.6.6 0 0 1 .3 1l-4.9 4.5 1.3 6.5a.6.6 0 0 1-.9.6z"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 11v5"/></svg>',
};

/* ---------- وضعیت برنامه ---------- */
const store = {
  get engine() {
    const saved = localStorage.getItem("lexio_engine");
    return ENGINES.some((e) => e.id === saved) ? saved : DEFAULT_ENGINE;
  },
  set engine(v) {
    localStorage.setItem("lexio_engine", v);
  },
  get voice() {
    const key = `lexio_voice_${this.engine}`;
    const saved = localStorage.getItem(key);
    const list = VOICES_BY_ENGINE[this.engine] || [];
    if (saved && list.some((v) => v.id === saved)) return saved;
    return DEFAULT_VOICE_BY_ENGINE[this.engine];
  },
  set voice(v) {
    localStorage.setItem(`lexio_voice_${this.engine}`, v);
  },
  get rate() {
    const n = Number(localStorage.getItem("lexio_rate"));
    return Number.isFinite(n) ? Math.max(-50, Math.min(50, n)) : 0;
  },
  set rate(v) {
    localStorage.setItem("lexio_rate", String(v));
  },
};

const state = {
  wordlist: null,
  meta: null,
  favs: JSON.parse(localStorage.getItem("lexio_favs") || "[]"),
  hist: JSON.parse(localStorage.getItem("lexio_hist") || "[]"),
  drawerTab: "favs",
  audio: null,
  audioBtn: null,
  currentWord: null,
  health: null,
  searchSeq: 0,
  confirmClear: null, // "favs" | "hist" | null
};

let suggestDebounce = null;
let routeIntent = null; // { pushHistory: boolean }
const HOME_TITLE = document.title;

/* ---------- توست ---------- */
let toastTimer;
function toast(message, ms = 2600) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

/* ---------- بارگذاری دیتا (autocomplete + آمار) ---------- */
async function loadWordData() {
  try {
    const [wl, meta] = await Promise.all([
      fetch("data/wordlist.json").then((r) => (r.ok ? r.json() : null)),
      fetch("data/meta.json").then((r) => (r.ok ? r.json() : null)),
    ]);
    state.wordlist = wl;
    state.meta = meta;
    if (meta?.totalWords) {
      $("#statWords").textContent = faNum(meta.totalWords);
      $("#heroBadgeText").textContent = `${faNum(meta.totalWords)} کلمه • تلفظ Edge + هوش مصنوعی Gemini`;
    }
  } catch {
    /* autocomplete اختیاری است */
  }
}

/* ---------- وضعیت بک‌اند ---------- */
async function checkHealth() {
  try {
    const t0 = performance.now();
    const res = await fetch(api("/api/health"));
    const data = await res.json();
    data._ms = Math.round(performance.now() - t0);
    state.health = data;
  } catch {
    state.health = null;
  }
  if (state.drawerTab === "settings") renderDrawer();
  return state.health;
}

/* ---------- پخش تلفظ ---------- */
function stopAudio() {
  if (state.audio) {
    state.audio.pause();
    if (state.audio.src?.startsWith("blob:")) URL.revokeObjectURL(state.audio.src);
    state.audio = null;
  }
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
  state.audioBtn?.classList.remove("playing");
  state.audioBtn = null;
}

function rateParam() {
  const r = store.rate;
  return r === 0 ? "+0%" : `${r > 0 ? "+" : "-"}${Math.abs(r)}%`;
}

function voiceLabel(engine) {
  const v = store.voice;
  if (engine === "gemini") return v;
  const m = v.match(/-([A-Za-z]+?)(Multilingual)?Neural$/);
  return m ? m[1] : v;
}

/* صدای ذخیره‌شده‌ی هر موتور - برای فالبک بین موتورها */
function voiceForEngine(engine) {
  const saved = localStorage.getItem(`lexio_voice_${engine}`);
  const list = VOICES_BY_ENGINE[engine] || [];
  if (saved && list.some((v) => v.id === saved)) return saved;
  return DEFAULT_VOICE_BY_ENGINE[engine];
}

async function playBlob(blob, btn) {
  const audio = new Audio(URL.createObjectURL(blob));
  state.audio = audio;
  audio.onended = audio.onerror = () => {
    if (state.audio === audio) stopAudio();
  };
  await audio.play();
}

/* مسیر آخر: صدای خود سیستم/مرورگر (همیشه در دسترس، کیفیت پایین‌تر) */
function playLocalTts(text) {
  return new Promise((resolve, reject) => {
    if (!("speechSynthesis" in window)) {
      reject(new Error("speechSynthesis not available"));
      return;
    }
    const synth = window.speechSynthesis;
    const resolveVoice = () =>
      synth.getVoices().length
        ? Promise.resolve(synth.getVoices())
        : new Promise((done) => setTimeout(() => done(synth.getVoices()), 250));
    resolveVoice().then((list) => {
      const pick =
        list.find((v) => v.lang === "en-US" && /google/i.test(v.name)) ||
        list.find((v) => v.lang === "en-US") ||
        list.find((v) => (v.lang || "").startsWith("en")) ||
        list[0];
      if (!pick) {
        reject(new Error("no local voice available"));
        return;
      }
      const utter = new SpeechSynthesisUtterance(text);
      utter.voice = pick;
      utter.lang = pick.lang;
      utter.rate = 0.95;
      utter.onend = () => resolve();
      utter.onerror = (e) => reject(new Error(String(e?.error || "local tts error")));
      synth.speak(utter);
    }, reject);
  });
}

async function playTts(text, btn, { silentLocal = false } = {}) {
  stopAudio();
  btn.classList.add("playing");
  state.audioBtn = btn;

  const preferred = store.engine;
  const engines = preferred === "gemini" ? ["gemini", "edge"] : ["edge"];
  let fellBackFromAi = false;

  try {
    // مسیر ۱: از طریق Worker با موتور انتخابی (و فالبک به Edge داخل Worker)
    for (const engine of engines) {
      const params = new URLSearchParams({
        text,
        voice: voiceForEngine(engine),
        engine,
      });
      if (engine === "edge") params.set("rate", rateParam());

      try {
        const res = await fetch(api(`/api/tts?${params}`));
        if (res.ok) {
          const type = res.headers.get("Content-Type") || "";
          if (type.startsWith("audio/")) {
            const blob = await res.blob();
            if (blob.size > 0) {
              if (fellBackFromAi) toast("صدای AI در دسترس نبود — با موتور Edge پخش شد");
              await playBlob(blob, btn);
              return;
            }
          }
        } else {
          console.warn(`worker tts (${engine}) failed:`, res.status, (await res.text().catch(() => "")).slice(0, 220));
        }
      } catch (err) {
        console.warn(`worker tts (${engine}) failed:`, err);
      }
      if (engine === "gemini") fellBackFromAi = true;
    }

    // مسیر ۲: اتصال مستقیم مرورگر به سرویس مایکروسافت (فقط صداهای Edge)
    try {
      const blob = await synthesizeSpeech({ text, voice: voiceForEngine("edge"), rate: rateParam() });
      if (fellBackFromAi) toast("صدای AI در دسترس نبود — با موتور Edge پخش شد");
      await playBlob(blob, btn);
      return;
    } catch (wsError) {
      console.warn("browser TTS unavailable, using local speechSynthesis:", wsError);
    }

    // مسیر ۳: صدای سیستم (بدون اینترنت هم کار می‌کند)
    await playLocalTts(text);
    if (!silentLocal) toast("با صدای سیستم پخش شد — کیفیت پایین‌تر است");
  } catch (e) {
    if (state.audioBtn === btn) stopAudio();
    toast("تلفظ در دسترس نیست — چند لحظه بعد دوباره امتحان کنید");
    console.error("TTS error:", e);
  }
}

/* ---------- جستجو (بدون fetch تکراری و بدون مسابقه) ---------- */
function search(rawWord) {
  const word = normalize(rawWord);
  if (!word) return;
  const target = `#/word/${encodeURIComponent(word)}`;
  routeIntent = { pushHistory: true };
  if (location.hash === target) {
    routeIntent = null;
    doSearch(word, { fromHistory: false });
  } else {
    location.hash = target; // hashchange -> route() -> doSearch
  }
}

async function doSearch(word, { fromHistory = false } = {}) {
  const seq = ++state.searchSeq;

  hideSuggest();
  $("#searchInput").value = word;
  stopAudio();
  if (!fromHistory) pushHistory(word);

  $("#hero").classList.add("hidden");
  const result = $("#result");
  result.classList.remove("hidden");
  result.innerHTML = `
    <div class="skeleton-card glass">
      <div class="sk-line big"></div>
      <div class="sk-line w60"></div>
      <div class="sk-line"></div>
      <div class="sk-line w40"></div>
      <div class="sk-line w60"></div>
    </div>`;

  let data;
  try {
    const res = await fetch(api(`/api/word/${encodeURIComponent(word)}`));
    data = await res.json();
  } catch {
    if (seq === state.searchSeq) renderError(word);
    return;
  }

  if (seq !== state.searchSeq) return; // یک نتیجه‌ی جدیدتر رسید؛ این را دور بریز

  if (data.found) {
    state.currentWord = word;
    renderWord(word, data.entry);
  } else {
    renderNotFound(word, data.suggestions || []);
  }
}

function showHome() {
  state.searchSeq++;
  state.currentWord = null;
  stopAudio();
  hideSuggest();
  $("#result").classList.add("hidden");
  $("#result").innerHTML = "";
  $("#hero").classList.remove("hidden");
  $("#searchInput").value = "";
  document.title = HOME_TITLE;
}

/* ---------- رندر کارت کلمه ---------- */
function renderWord(word, entry) {
  const phonetic = entry.phonetics?.[0] || "";
  const audioUrl = entry.audio?.[0] || "";
  const meanings = entry.meanings || [];
  const syns = entry.related?.synonyms || [];
  const ants = entry.related?.antonyms || [];
  const isFav = state.favs.some((f) => f.word === word);

  const meaningsHtml = meanings.length
    ? meanings
        .map(
          (m) => `
        <div class="meaning">
          ${m.part_of_speech ? `<span class="pos-chip">${esc(m.part_of_speech)}</span>` : ""}
          <p class="def">${esc(m.definition)}</p>
          ${
            m.example
              ? `<div class="example">
                   <div class="ex-text">${esc(m.example)}</div>
                   <button class="play-mini" data-say="${esc(m.example)}" title="شنیدن مثال">
                     ${ICONS.play}
                   </button>
                 </div>`
              : ""
          }
        </div>`
        )
        .join("")
    : `<div class="meaning"><p class="def" style="color:var(--muted)">معنی‌ای در دیتابیس ثبت نشده است.</p></div>`;

  const relBox = (title, icon, items, emptyText) => `
    <div class="rel-box">
      <h3 class="sec-title">${icon} ${title}</h3>
      ${
        items.length
          ? `<div class="rel-chips">${items
              .map((w) => `<button class="rel-chip" data-word="${esc(w)}">${esc(w)}</button>`)
              .join("")}</div>`
          : `<div class="rel-empty">${emptyText}</div>`
      }
    </div>`;

  $("#result").innerHTML = `
    <article class="word-card glass">
      <div class="sec" style="margin-top:0">
        <div class="word-head">
          <div>
            <h2 class="word-title">${esc(word)}</h2>
            <div class="word-phonetic">${esc(phonetic)}</div>
          </div>
          <div class="word-actions">
            <button id="engineChip" class="engine-chip" title="تغییر موتور و صدا (تنظیمات)">
              ${ICONS.gear}
              <span>${esc(voiceLabel(store.engine))} · ${store.engine === "gemini" ? "AI" : "Edge"}</span>
            </button>
            <button id="playWordBtn" class="btn-play" title="شنیدن تلفظ">
              ${ICONS.speaker}
              <span class="wavebars"><i></i><i></i><i></i><i></i><i></i></span>
            </button>
            <button id="favBtn" class="icon-btn ${isFav ? "starred" : ""}" title="علاقه‌مندی">
              ${ICONS.star}
            </button>
            <button id="copyBtn" class="icon-btn" title="کپی کلمه">${ICONS.copy}</button>
          </div>
        </div>
        ${
          audioUrl
            ? `<div class="native-audio"><button id="nativeBtn" class="play-mini" title="صدای ضبط‌شده از دیکشنری">${ICONS.play}</button> <span style="color:var(--muted);font-size:.82rem">صدای ضبط‌شده</span></div>`
            : ""
        }
      </div>

      <div class="sec">
        <h3 class="sec-title">${ICONS.book} معنی‌ها و مثال‌ها</h3>
        ${meaningsHtml}
      </div>

      <div class="sec">
        <div class="rel-grid">
          ${relBox("مترادف‌ها", ICONS.syn, syns, "مترادفی ثبت نشده.")}
          ${relBox("متضادها", ICONS.ant, ants, "متضادی ثبت نشده.")}
        </div>
      </div>
    </article>`;

  // اتصال رویدادها
  $("#playWordBtn").onclick = () => playTts(word, $("#playWordBtn"));
  $("#engineChip").onclick = () => openDrawer("settings");
  $("#favBtn").onclick = () => toggleFav(word);
  $("#copyBtn").onclick = async () => {
    await navigator.clipboard?.writeText(word);
    toast("کلمه کپی شد");
  };
  const nativeBtn = $("#nativeBtn");
  if (nativeBtn && audioUrl) {
    nativeBtn.onclick = () => {
      // از طریق state پخش می‌شود تا با صداهای دیگر تداخل نکند
      stopAudio();
      const a = new Audio(audioUrl);
      state.audio = a;
      state.audioBtn = nativeBtn;
      nativeBtn.classList.add("playing");
      a.onended = a.onerror = () => {
        if (state.audio === a) stopAudio();
      };
      a.play().catch(() => {
        if (state.audio === a) stopAudio();
        toast("فایل صوتی اصلی در دسترس نیست");
      });
    };
  }
  $("#result").querySelectorAll(".play-mini[data-say]").forEach((btn) => {
    btn.onclick = () => playTts(btn.dataset.say, btn);
  });
  $("#result").querySelectorAll("[data-word]").forEach((chip) => {
    chip.onclick = () => search(chip.dataset.word);
  });

  document.title = `${word} — Lexio`;
}

/* ---------- حالت‌های خطا ---------- */
function renderNotFound(word, suggestions) {
  $("#result").innerHTML = `
    <div class="state-card glass">
      <div class="state-icon">${ICONS.search}</div>
      <div class="state-title">«${esc(word)}» پیدا نشد</div>
      <p class="state-desc">
        این کلمه در دیتابیس نیست. املا را چک کنید یا یکی از پیشنهادها را امتحان کنید:
      </p>
      ${
        suggestions.length
          ? `<div class="rel-chips" style="justify-content:center;margin-top:18px">
              ${suggestions
                .map((w) => `<button class="rel-chip" data-word="${esc(w)}">${esc(w)}</button>`)
                .join("")}
            </div>`
          : ""
      }
    </div>`;
  $("#result").querySelectorAll("[data-word]").forEach((chip) => {
    chip.onclick = () => search(chip.dataset.word);
  });
}

function renderError(word) {
  $("#result").innerHTML = `
    <div class="state-card glass">
      <div class="state-icon">${ICONS.error}</div>
      <div class="state-title">اتصال به بک‌اند برقرار نشد</div>
      <p class="state-desc">
        آدرس Worker در <b>js/config.js</b> تنظیم نشده یا Worker روشن نیست.<br>
        جستجوی فعلی: <b>${esc(word)}</b>
      </p>
    </div>`;
}

/* ---------- پیشنهاد هنگام تایپ ---------- */
function buildSuggestions(query) {
  if (!state.wordlist) return [];
  const q = normalize(query);
  if (!q) return [];
  const out = [];
  for (const w of state.wordlist) {
    if (w.startsWith(q)) {
      out.push(w);
      if (out.length >= 9) break;
    }
  }
  if (out.length < 9) {
    for (const w of state.wordlist) {
      if (out.length >= 9) break;
      if (!w.startsWith(q) && w.includes(q)) out.push(w);
    }
  }
  return out;
}

function hideSuggest() {
  $("#suggest").classList.add("hidden");
  document.body.classList.remove("suggesting");
}

function renderSuggestions(list) {
  const box = $("#suggest");
  if (!list.length) {
    hideSuggest();
    return;
  }
  const q = normalize($("#searchInput").value);
  box.innerHTML = list
    .map(
      (w, i) =>
        `<button class="suggest-item ${i === 0 ? "active" : ""}" data-w="${esc(w)}">${
          q && w.startsWith(q) ? `<b>${esc(q)}</b>` : ""
        }${esc(w.slice(q.length))}</button>`
    )
    .join("");
  box.classList.remove("hidden");
  // چیپ‌های «امتحان کن» و آمار محو می‌شوند تا با پیشنهادها تداخل نداشته باشند
  document.body.classList.add("suggesting");
  box.querySelectorAll(".suggest-item").forEach((item) => {
    item.onmousedown = (e) => {
      e.preventDefault();
      search(item.dataset.w);
    };
  });
}

/* ---------- علاقه‌مندی و تاریخچه ---------- */
const saveFavs = () => localStorage.setItem("lexio_favs", JSON.stringify(state.favs));
const saveHist = () => localStorage.setItem("lexio_hist", JSON.stringify(state.hist));

function toggleFav(word) {
  const idx = state.favs.findIndex((f) => f.word === word);
  if (idx >= 0) {
    state.favs.splice(idx, 1);
    toast("از علاقه‌مندی‌ها حذف شد");
  } else {
    state.favs.unshift({ word, ts: Date.now() });
    toast("به علاقه‌مندی‌ها اضافه شد");
  }
  saveFavs();
  updateFavBadge();
  $("#favBtn")?.classList.toggle("starred", state.favs.some((f) => f.word === word));
  if (state.drawerTab === "favs") renderDrawer();
}

function pushHistory(word) {
  state.hist = state.hist.filter((h) => h.word !== word);
  state.hist.unshift({ word, ts: Date.now() });
  if (state.hist.length > 30) state.hist.length = 30;
  saveHist();
  if (state.drawerTab === "history") renderDrawer();
}

function updateFavBadge() {
  const badge = $("#favCount");
  badge.textContent = faNum(state.favs.length);
  badge.classList.toggle("hidden", state.favs.length === 0);
}

function timeAgo(ts) {
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 60) return "همین حالا";
  if (diff < 3600) return `${faNum(Math.floor(diff / 60))} دقیقه پیش`;
  if (diff < 86400) return `${faNum(Math.floor(diff / 3600))} ساعت پیش`;
  return `${faNum(Math.floor(diff / 86400))} روز پیش`;
}

/* ---------- دراور (علاقه‌مندی / تاریخچه / تنظیمات) ---------- */
function openDrawer(tab) {
  state.drawerTab = tab || state.drawerTab;
  state.confirmClear = null;
  renderDrawer();
  $("#drawer").classList.add("open");
  $("#drawerBackdrop").classList.remove("hidden");
  document.body.classList.add("no-scroll");
}

function closeDrawer() {
  $("#drawer").classList.remove("open");
  $("#drawerBackdrop").classList.add("hidden");
  document.body.classList.remove("no-scroll");
}

function renderDrawer() {
  const isSettings = state.drawerTab === "settings";
  $("#tabFavs").classList.toggle("active", state.drawerTab === "favs");
  $("#tabHistory").classList.toggle("active", state.drawerTab === "history");
  $("#tabSettings").classList.toggle("active", isSettings);
  $("#btnClearList").style.display = isSettings
    ? "none"
    : (state.drawerTab === "favs" ? state.favs.length : state.hist.length)
      ? ""
      : "none";

  if (isSettings) {
    renderSettings();
    return;
  }

  const items = state.drawerTab === "favs" ? state.favs : state.hist;
  const list = $("#drawerList");
  if (!items.length) {
    list.innerHTML = `
      <div class="drawer-empty">
        ${state.drawerTab === "favs" ? ICONS.star : ICONS.clock}
        ${
          state.drawerTab === "favs"
            ? "هنوز کلمه‌ای ذخیره نکرده‌ای.<br>با دکمه‌ی ستاره، کلمات را نگه دار تا مرورشان کنی."
            : "تاریخچه‌ی جستجوی این دستگاه خالی است."
        }
      </div>`;
    return;
  }
  list.innerHTML = items
    .map(
      (it) => `
      <div class="drawer-item" data-word="${esc(it.word)}">
        <span class="di-word">${esc(it.word)}</span>
        <span class="di-time">${timeAgo(it.ts)}</span>
        <button class="di-del" data-del="${esc(it.word)}" title="حذف">${ICONS.x}</button>
      </div>`
    )
    .join("");
  list.querySelectorAll(".drawer-item").forEach((item) => {
    item.onclick = (e) => {
      if (e.target.closest("[data-del]")) return;
      closeDrawer();
      search(item.dataset.word);
    };
  });
  list.querySelectorAll("[data-del]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const store_ = state.drawerTab === "favs" ? state.favs : state.hist;
      const idx = store_.findIndex((x) => x.word === btn.dataset.del);
      if (idx >= 0) store_.splice(idx, 1);
      state.drawerTab === "favs" ? saveFavs() : saveHist();
      updateFavBadge();
      renderDrawer();
    };
  });
}

/* ---------- پنل تنظیمات ---------- */
function engineStatusBadge(engine) {
  if (engine !== "gemini") return "";
  const on = state.health?.tts?.gemini === true;
  return `<span class="ec-status ${on ? "on" : "off"}">${on ? "فعال روی ورکر" : "کلید تنظیم نشده"}</span>`;
}

function renderSettings() {
  const list = $("#drawerList");
  const engine = store.engine;
  const isGemini = engine === "gemini";
  const voices = VOICES_BY_ENGINE[engine];
  const geminiReady = state.health?.tts?.gemini === true;

  list.innerHTML = `
    <div class="settings">
      <h4 class="set-title">موتور تلفظ</h4>
      <div class="engine-cards">
        ${ENGINES.map(
          (e) => `
          <button class="engine-card ${e.id === engine ? "active" : ""}" data-engine="${e.id}">
            <span class="ec-head"><b>${esc(e.label)}</b><span class="ec-tag">${esc(e.tag)}</span></span>
            <span class="ec-note">${esc(e.note)}</span>
            ${engineStatusBadge(e.id)}
          </button>`
        ).join("")}
      </div>

      <h4 class="set-title">صدا</h4>
      <div class="set-row">
        <select id="voiceSelect" class="voice-select full">
          ${voices
            .map(
              (v) =>
                `<option value="${esc(v.id)}" ${v.id === store.voice ? "selected" : ""}>${esc(v.label)}</option>`
            )
            .join("")}
        </select>
        <button id="previewVoiceBtn" class="btn-ghost set-preview">${ICONS.play} نمونه صدا</button>
      </div>

      <h4 class="set-title">سرعت خواندن ${isGemini ? '<span class="set-sub">(فقط موتور Edge)</span>' : ""}</h4>
      <div class="set-row rate-row ${isGemini ? "disabled" : ""}">
        <input type="range" id="rateSlider" min="-50" max="50" step="5" value="${store.rate}" ${isGemini ? "disabled" : ""}>
        <span class="rate-value" id="rateValue">${store.rate === 0 ? "عادی" : `${store.rate > 0 ? "+" : ""}${store.rate}٪`}</span>
      </div>

      <h4 class="set-title">وضعیت بک‌اند</h4>
      <div class="backend-box">
        <div id="backendStatus" class="backend-status">
          ${
            state.health
              ? `<span class="dot ${state.health.ok ? "on" : "off"}"></span>
                 <span>متصل ${state.health._ms ? `• ${faNum(state.health._ms)} میلی‌ثانیه` : ""} • موتور AI: ${
                   state.health.tts?.gemini ? "فعال" : "غیرفعال"
                 }</span>`
              : `<span class="dot off"></span><span>وضعیت نامشخص — بررسی کنید</span>`
          }
        </div>
        <button id="checkHealthBtn" class="btn-ghost">${ICONS.info} بررسی اتصال</button>
        ${
          state.health && !state.health.tts?.gemini
            ? `<div class="hint-box">
                 <b>فعال‌سازی صدای هوش مصنوعی:</b>
                 در داشبورد کلادفلر وارد Worker شوید → Settings → Variables and Secrets →
                 یک Secret با نام <b dir="ltr">GEMINI_API_KEY</b> بسازید و کلید Google AI Studio را بگذارید، سپس دوباره Deploy کنید.
               </div>`
            : ""
        }
      </div>

      <h4 class="set-title">داده‌های من</h4>
      <div class="data-box">
        <span>${faNum(state.favs.length)} علاقه‌مندی • ${faNum(state.hist.length)} تاریخچه</span>
        <button id="clearFavsBtn" class="btn-ghost danger">پاک کردن علاقه‌مندی‌ها</button>
        <button id="clearHistBtn" class="btn-ghost danger">پاک کردن تاریخچه</button>
      </div>

      <p class="settings-about">
        Lexio • دیتابیس: ${faNum(state.meta?.totalWords || 51433)} کلمه انگلیسی (Free Dictionary API)
        • تلفظ: Edge TTS مایکروسافت + Gemini AI گوگل • داده‌ها فقط روی همین دستگاه ذخیره می‌شوند.
      </p>
    </div>`;

  // --- رویدادها ---
  list.querySelectorAll(".engine-card").forEach((card) => {
    card.onclick = () => {
      const id = card.dataset.engine;
      if (id === store.engine) return;
      store.engine = id;
      renderDrawer();
      toast(`موتور تلفظ: ${ENGINES.find((e) => e.id === id)?.label}`);
    };
  });

  const voiceSelect = $("#voiceSelect");
  voiceSelect.onchange = () => {
    store.voice = voiceSelect.value;
    updateEngineChip();
  };
  $("#previewVoiceBtn").onclick = () => playTts("Hello! This is Lexio, your smart English dictionary.", $("#previewVoiceBtn"));

  const slider = $("#rateSlider");
  slider.oninput = () => {
    const v = Number(slider.value);
    store.rate = v;
    $("#rateValue").textContent = v === 0 ? "عادی" : `${v > 0 ? "+" : ""}${v}٪`;
  };

  $("#checkHealthBtn").onclick = async () => {
    const status = $("#backendStatus");
    status.innerHTML = `<span class="dot wait"></span><span>در حال بررسی…</span>`;
    await checkHealth();
  };

  // پاک‌سازی داده‌ها با تأیید دومرحله‌ای
  const clearBtn = (selector, kind, label) => {
    const btn = $(selector);
    btn.onclick = () => {
      if (state.confirmClear !== kind) {
        state.confirmClear = kind;
        btn.textContent = "مطمئنی؟ دوباره بزن";
        btn.classList.add("armed");
        setTimeout(() => {
          if (state.confirmClear === kind) {
            state.confirmClear = null;
            renderDrawer();
          }
        }, 3000);
        return;
      }
      state.confirmClear = null;
      if (kind === "favs") {
        state.favs = [];
        saveFavs();
        updateFavBadge();
        $("#favBtn")?.classList.remove("starred");
      } else {
        state.hist = [];
        saveHist();
      }
      renderDrawer();
      toast(`${label} پاک شد`);
    };
  };
  clearBtn("#clearFavsBtn", "favs", "علاقه‌مندی‌ها");
  clearBtn("#clearHistBtn", "hist", "تاریخچه");
}

function updateEngineChip() {
  const chip = $("#engineChip span");
  if (chip) chip.textContent = `${voiceLabel(store.engine)} · ${store.engine === "gemini" ? "AI" : "Edge"}`;
}

/* ---------- رویدادها و راه‌اندازی ---------- */
function bindEvents() {
  const input = $("#searchInput");

  $("#btnSearch").onclick = () => search(input.value);
  input.addEventListener("keydown", (e) => {
    const box = $("#suggest");
    const items = [...box.querySelectorAll(".suggest-item")];
    const active = box.querySelector(".suggest-item.active");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!items.length) return;
      let idx = items.indexOf(active);
      idx = e.key === "ArrowDown" ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
      items.forEach((el) => el.classList.remove("active"));
      items[idx].classList.add("active");
    } else if (e.key === "Enter") {
      search(active?.dataset.w || input.value);
    } else if (e.key === "Escape") {
      hideSuggest();
    }
  });
  input.addEventListener("input", () => {
    clearTimeout(suggestDebounce);
    suggestDebounce = setTimeout(() => renderSuggestions(buildSuggestions(input.value)), 120);
  });
  input.addEventListener("focus", () => renderSuggestions(buildSuggestions(input.value)));
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#searchbar")) hideSuggest();
  });

  // کلید میانبر / برای فوکوس روی جستجو (وقتی در فیلد دیگری نیستیم)
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && !e.target.closest("input, textarea, select") && document.activeElement !== input) {
      e.preventDefault();
      input.focus();
    }
    if (e.key === "Escape" && $("#drawer").classList.contains("open")) {
      closeDrawer();
    }
  });

  $("#btnRandom").onclick = () => {
    if (!state.wordlist?.length) return toast("لیست کلمات هنوز لود نشده");
    search(state.wordlist[Math.floor(Math.random() * state.wordlist.length)]);
  };

  document.querySelectorAll(".quick-chips .chip").forEach((chip) => {
    chip.onclick = () => search(chip.dataset.word);
  });

  $("#btnFavorites").onclick = () => openDrawer("favs");
  $("#btnHistory").onclick = () => openDrawer("history");
  $("#btnSettings").onclick = () => openDrawer("settings");
  $("#btnCloseDrawer").onclick = closeDrawer;
  $("#drawerBackdrop").onclick = closeDrawer;
  $("#tabFavs").onclick = () => {
    state.drawerTab = "favs";
    state.confirmClear = null;
    renderDrawer();
  };
  $("#tabHistory").onclick = () => {
    state.drawerTab = "history";
    state.confirmClear = null;
    renderDrawer();
  };
  $("#tabSettings").onclick = () => {
    state.drawerTab = "settings";
    state.confirmClear = null;
    renderDrawer();
  };
  $("#btnClearList").onclick = () => {
    const btn = $("#btnClearList");
    const kind = state.drawerTab === "favs" ? "favs" : "hist";
    // تأیید دومرحله‌ای برای جلوگیری از پاک‌شدن تصادفی
    if (state.confirmClear !== kind) {
      state.confirmClear = kind;
      btn.textContent = "مطمئنی؟ دوباره بزن";
      btn.classList.add("armed");
      setTimeout(() => {
        if (state.confirmClear === kind) {
          state.confirmClear = null;
          btn.textContent = "پاک کردن همه";
          btn.classList.remove("armed");
        }
      }, 3000);
      return;
    }
    state.confirmClear = null;
    btn.textContent = "پاک کردن همه";
    btn.classList.remove("armed");
    if (state.drawerTab === "favs") state.favs = [];
    else state.hist = [];
    state.drawerTab === "favs" ? saveFavs() : saveHist();
    updateFavBadge();
    renderDrawer();
    toast("لیست پاک شد");
  };
}

/* ---------- مسیریابی hash ---------- */
function route() {
  const match = location.hash.match(/^#\/word\/(.+)$/);
  if (!match) {
    showHome();
    return;
  }
  const word = decodeURIComponent(match[1]);
  const fromHistory = !(routeIntent && routeIntent.pushHistory);
  routeIntent = null;
  doSearch(word, { fromHistory });
}

function init() {
  bindEvents();
  updateFavBadge();
  loadWordData();
  checkHealth();
  window.addEventListener("hashchange", route);
  route();
}

init();
