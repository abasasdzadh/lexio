# Lexio — دیکشنری صوتی هوشمند انگلیسی

سایت جستجوی کلمات انگلیسی با **تلفظ طبیعی و هوش مصنوعی**، معنی، مثال‌های واقعی، مترادف و متضاد — با فرانت‌اند روی **GitHub Pages** و بک‌اند روی **Cloudflare Workers**. موتور پیش‌فرض (Edge TTS) کاملاً رایگان و بدون کلید است؛ اگر کلید رایگان Google AI Studio هم داشته باشید، صدای **Gemini AI** هم فعال می‌شود.

---

## امکانات

- جستجوی **۵۱٬۴۳۳ کلمه انگلیسی** (دیتابیس استخراج‌شده از Free Dictionary API)
- **دو موتور تلفظ انتخابی از تنظیمات:**
  - **Edge TTS** — ۶ صدای امریکن/بریتیش مایکروسافت، آنی و بدون کلید
  - **Gemini AI** — ۳۰ صدای هوش مصنوعی گوگل با خلق‌وخوهای متفاوت (دوستانه، شاد، نجواگر و…) — نیازمند کلید رایگان Google AI Studio روی ورکر
- **پنل تنظیمات:** انتخاب موتور و صدا، نمونه‌صدا، سرعت خواندن (Edge)، وضعیت بک‌اند و پاک‌سازی داده‌ها
- منوی بالای سایت: علاقه‌مندی‌ها، تاریخچه و تنظیمات
- پخش مثال‌های جمله با یک کلیک + «صدای ضبط‌شده» دیکشنری در صورت موجود بودن
- نمایش فونتیک، معنی‌ها به تفکیک نقش دستوری، مثال، **مترادف و متضاد** (قابل کلیک برای جستجوی زنجیره‌ای)
- پیشنهاد هوشمند هنگام تایپ (autocomplete روی کل دیتابیس) و «آیا منظورتان … بود؟» برای غلط‌های املایی (فاصله‌ی Damerau-Levenshtein)
- **علاقه‌مندی‌ها و تاریخچه‌ی جستجو** (ذخیره روی همان دستگاه، بدون ثبت‌نام)
- دکمه‌ی کلمه‌ی تصادفی، کپی کلمه، لینک‌دهی مستقیم به هر کلمه (`#/word/hello`)
- رابط دوزبانه (فارسی راست‌چین + محتوای انگلیسی)، طراحی دارک شیشه‌ای (Glassmorphism)، کاملاً ریسپانسیو

## معماری

```
┌─────────────────────────┐         ┌──────────────────────────────┐
│   GitHub Pages (رایگان) │         │   Cloudflare Worker (رایگان) │
│                         │         │                              │
│  index.html + css + js  │  fetch  │  GET /api/word/:word         │──► دیتای shardها
│  data/ (shards + list)  │───────► │  GET /api/tts?engine=        │    (همان Pages، با کش لبه)
│                         │         │  GET /api/voices             │
└─────────────────────────┘         └───────┬──────────────┬─────┘
                                            │              │
                                    WebSocket│              │ REST
                                            ▼              ▼
                              سرویس Edge Read Aloud     Gemini API گوگل
                              مایکروسافت (MP3، بی‌کلید)  (WAV، کلید رایگان AI Studio)
```

- دیتای دیکشنری به **۱۲۳ فایل shard** تجزیه شده و مثل بقیه‌ی سایت روی Pages منتشر می‌شود؛ ورکر با جستجوی دودویی فایل درست را پیدا می‌کند و نتیجه را در **کش لبه‌ی کلادفلر** نگه می‌دارد.
- سنتز صدا با پروتکل `Sec-MS-GEC v2` (الگوریتم پروژه‌ی متن‌باز edge-tts) مستقیماً داخل Worker انجام می‌شود؛ برای مقاومت بیشتر، Worker ابتدا endpoint جدید (`api.msedgeservices.com`) و سپس endpoint کلاسیک (`speech.platform.bing.com`) را امتحان می‌کند.
- اگر مسیر Worker هم خطا داد، **فرانت‌اند سه‌مسیره کار می‌کند**: ۱) Worker → ۲) اتصال مستقیم مرورگر به مایکروسافت (بدون واسطه) → ۳) صدای خود سیستم (`speechSynthesis`)؛ پس دکمه‌ی تلفظ تقریباً همیشه صدا می‌دهد.
- کش لبه روی دامنه‌ی `workers.dev` غیرفعال است (محدودیت خود کلادفلر) ولی سایت بدون کش هم کار می‌کند؛ با اتصال دامنه‌ی اختصاصی کش فعال می‌شود.

## ساختار پروژه

```
├── index.html            ← فرانت‌اند (ریشه‌ی مخزن برای GitHub Pages)
├── css/styles.css
├── js/config.js          ← فقط آدرس ورکر را اینجا می‌گذارید
├── js/app.js
├── data/                 ← خروجی اسکریپت آماده‌سازی (shards + wordlist + ranges)
├── .nojekyll
├── worker/
│   ├── wrangler.toml     ← DATA_BASE_URL را اینجا می‌گذارید
│   ├── package.json
│   └── src/              ← کد کامل Worker (بدون وابستگی خارجی)
├── scripts/
│   └── prepare-data.py   ← تبدیل dump خام به shardهای سایت
└── README.md
```

---

## راه‌اندازی گام‌به‌گام

دو روش دارید؛ هر دو کاملاً رایگان‌اند:

- **روش الف — فقط با مرورگر (پیشنهادی):** بدون نصب هیچ برنامه‌ای؛ همه‌چیز از سایت GitHub و Cloudflare
- **روش ب — با ترمینال:** برای کسی که با git و Node راحت است

### پیش‌نیازها

- حساب **GitHub** و حساب **Cloudflare** (هر دو رایگان)
- فقط روش ب: [Node.js](https://nodejs.org) نسخه ۱۸ به بالا + git
- (اختیاری، فقط برای تغییر دیتا) Python 3 و فایل خام دیکشنری

---

## روش الف — فقط با مرورگر، بدون نصب هیچ برنامه‌ای

### الف-۱) انتشار فرانت‌اند روی GitHub Pages

۱. فایل `lexio.zip` را روی لپ‌تاپ Extract کنید تا پوشه‌ی `lexio` به دست آید.

۲. در [github.com](https://github.com) ثبت‌نام/ورود کنید → دکمه‌ی «+» بالای صفحه → **New repository**:
   - Repository name: `lexio`
   - Visibility: **Public** (برای Pages رایگان لازم است)
   - بدون تیک گزینه‌های اضافه (بدون README) → **Create repository**

۳. در صفحه‌ی مخزن خالی، روی لینک **uploading an existing file** کلیک کنید (یا: Add file ← Upload files).

۴. پوشه‌ی `lexio` را باز کنید، **محتویات داخلش** را انتخاب و روی صفحه‌ی آپلود بکشید و رها کنید:
   `css` ، `js` ، `data` ، `worker` ، `scripts` ، `index.html` ، `README.md`
   - ساختار پوشه‌ها دقیقاً حفظ می‌شود؛ دیتای دیکشنری (~۴۰MB در ۱۲۶ فایل) چند دقیقه طول می‌کشد؛ صبور باشید.
   - اگر آپلود یک‌جای پوشه‌ی `data` با خطا مواجه شد، مراحل را دو بار انجام دهید: اول `meta.json` ، `ranges.json` ، `wordlist.json` و پوشه‌ی `shards` را با هم، و در صورت لزوم فایل‌های داخل `shards` را چند گروهی آپلود کنید — تا زمانی که همه با همان ساختار پوشه قرار بگیرند مشکلی نیست.
   - بعد از اتمام، پایین صفحه **Commit changes** را بزنید.
   - بررسی: در مخزن باید پوشه‌ی `data/shards` با ۱۲۳ فایل از `s-000.json` تا `s-122.json` دیده شود.

۵. فایل مخفی `.nojekyll` با درگ‌کردن آپلود نمی‌شود؛ همین‌جا بسازید: **Add file ← Create new file** ← در کادر نام فایل بنویسید `.nojekyll` ← بدون تایپ هیچ متنی ← **Commit changes**.
   (این فایل یک‌خطیِ خالی به GitHub می‌گوید دیتای JSON را بدون پردازش اضافه سرو کند.)

۶. فعال‌سازی Pages: منوی بالا **Settings** ← از نوار کنار **Pages**:
   - Source: `Deploy from a branch`
   - Branch: `main` و Folder: `/ (root)` ← **Save**

۷. بعد از ۱ تا ۳ دقیقه سایت روی این آدرس بالا می‌آید — آن را یادداشت کنید:

```
https://USERNAME.github.io/lexio
```

۸. تست دیتا: این آدرس در مرورگر باید JSON نشان دهد:
`https://USERNAME.github.io/lexio/data/ranges.json`

> تا وقتی بک‌اند معرفی نشده جستجو کار نمی‌کند — طبیعی است.

### الف-۲) دیپلوی بک‌اند روی Cloudflare Workers (داشبورد)

۱. در [dash.cloudflare.com](https://dash.cloudflare.com) ثبت‌نام/ورود کنید (پلن **Free**). هنگام ثبت‌نام یک subdomain انتخاب می‌کنید؛ مثلاً `USERNAME` ← آدرس ورکرها می‌شود `*.USERNAME.workers.dev`.

۲. از منوی کنار: **Compute (Workers & Pages) ← Create ← Create Worker**:
   - Name: `lexio-api` ← **Deploy** (قالب Hello World را همان‌طور دیپلوی کنید)

۳. روی ورکر **Edit code** را بزنید تا ویرایشگر آنلاین باز شود و **پنج فایل** را بسازید:
   - فایل پیش‌فرض (`worker.js` یا `index.js`): کل محتوایش را پاک کنید و محتوای **`worker/src/index.js`** را بچسبانید
   - فایل جدید `dictionary.js` ← محتوای `worker/src/dictionary.js`
   - فایل جدید `edge-tts.js` ← محتوای `worker/src/edge-tts.js`
   - فایل جدید `sec-ms-gec.js` ← محتوای `worker/src/sec-ms-gec.js`
   - فایل جدید `gemini-tts.js` ← محتوای `worker/src/gemini-tts.js`
   (ساخت فایل جدید: روی آیکون «+» کنار نام فایل یا راست‌کلیک در پنل فایل‌ها ← Create file)
   - دکمه‌ی **Deploy** بالا-راست ← تأیید

۴. ساخت متغیر دیتا: صفحه‌ی ورکر ← **Settings ← Variables and Secrets ← Add**:
   - Type: `Text` — Name: `DATA_BASE_URL`
   - Value: آدرس Pages از مرحله‌ی الف-۱ **بدون اسلش آخر**؛ مثلاً `https://USERNAME.github.io/lexio`
   - بعد از ذخیره، دوباره **Deploy** بزنید (تغییر متغیر با دیپلوی اعمال می‌شود)

۵. آدرس ورکر را یادداشت کنید (بالای صفحه‌ی ورکر):

```
https://lexio-api.USERNAME.workers.dev
```

۶. تست‌ها را در مرورگر باز کنید؛ هر دو باید پاسخ درست بدهند:

```
https://lexio-api.USERNAME.workers.dev/api/health
https://lexio-api.USERNAME.workers.dev/api/word/hello
```

### الف-۳) اتصال فرانت‌اند به بک‌اند

۱. در GitHub وارد مخزن شوید ← فایل `js/config.js` ← آیکون مداد (Edit):

```js
export const API_BASE = "https://lexio-api.USERNAME.workers.dev";
```

   ← **Commit changes** (گزینه‌ی Commit directly to the main branch).

۲. Pages خودکار بازسازی می‌کند (۱ تا ۲ دقیقه). صفحه‌ی سایت را با **Ctrl+F5** رفرش کنید — سایت کامل است.

### الف-۴) فعال‌سازی صدای هوش مصنوعی Gemini (اختیاری ولی توصیه‌شده)

۱. کلید رایگان از [aistudio.google.com](https://aistudio.google.com) بگیرید: ورود با اکانت گوگل ← **Get API key** ← Create API key (در پلن رایگان، محدودیت روزانه برای TTS دارد ولی برای استفاده‌ی شخصی کافی است).

۲. کلید را فقط در ورکر بگذارید (نه در کد فرانت‌اند!):
   - داشبورد کلادفلر ← ورکر `lexio-api` ← **Settings ← Variables and Secrets ← Add**
   - Type: **Secret** — Name: `GEMINI_API_KEY` — Value: کلید کپی‌شده
   - **Deploy** را دوباره بزنید.

۳. حالا در سایت: دکمه‌ی چرخ‌دنده‌ی بالای صفحه ← تنظیمات ← **موتور تلفظ: Gemini AI** ← صدا و «نمونه صدا» را امتحان کنید. وضعیت «فعال روی ورکر» سبز می‌شود.

- اگر موتور Gemini هر خطایی بدهد (کلید نبودن، محدودیت روزانه و…)، سایت **خودکار با موتور Edge** پخش می‌کند و پیام می‌دهد؛ سایت هرگز بی‌صدا نمی‌ماند.
- پخش‌های تکراری همان کلمه در ورکر کش می‌شوند تا سهمیه‌ی رایگان هدر نرود.

### الف-۵) تست نهایی

- جستجوی `hello` ← معنی، مثال، مترادف/متضاد و دکمه‌ی تلفظ
- جستجوی غلط املایی مثل `helo` ← پیشنهاد «آیا منظورتان hello بود؟»
- ستاره‌کردن کلمه (علاقه‌مندی) و تاریخچه — روی همان دستگاه ذخیره می‌شود
- چرخ‌دنده (تنظیمات) ← تعویض موتور صدا و صداها + «نمونه صدا»
- گوشی: سایت کاملاً ریسپانسیو است؛ از همان آدرس باز کنید

### به‌روزرسانی از نسخه‌ی قبلی (بدون حذف مجدد)

اگر سایت قبلاً راه افتاده و فقط می‌خواهید نسخه‌ی جدید را بگذارید، این فایل‌ها را در همان مسیرهای قبلی **جایگزین** کنید:

- **GitHub (فرانت‌اند):** `index.html` ، `css/styles.css` ، `js/app.js` ، `js/config.js`
- **Cloudflare (ورکر):** محتوای `index.js` و `gemini-tts.js` با نسخه‌ی ۱.۲ جایگزین شود (سازگاری با شکل جدید Interactions API گوگل + بافر شدن صدا و پیام خطای شفاف) — سه فایل دیگر ورکر بدون تغییر ماندند
- برای صدای AI: مرحله‌ی الف-۴ (Secret کلید Gemini)

---

## روش ب — با ترمینال (git + Node)

### گام ۱ — انتشار فرانت‌اند روی GitHub Pages

۱. یک مخزن جدید در GitHub بسازید (مثلاً `lexio`) و همه‌ی فایل‌های این پوشه را در شاخه‌ی `main` بریزید:

```bash
git init
git add .
git commit -m "Lexio - initial"
git branch -M main
git remote add origin https://github.com/USERNAME/lexio.git
git push -u origin main
```

۲. در مخزن: **Settings → Pages → Build and deployment**
   - Source: `Deploy from a branch`
   - Branch: `main` و Folder: `/ (root)` → Save

۳. بعد از یک دقیقه سایت روی این آدرس بالا می‌آید (یادداشت کنید):

```
https://USERNAME.github.io/lexio
```

> تا این مرحله جستجو کار نمی‌کند چون بک‌اند هنوز معرفی نشده — طبیعی است.

---

### گام ۲ — دیپلوی بک‌اند روی Cloudflare Workers

۱. در فایل `worker/wrangler.toml` آدرس Pages را بگذارید (بدون اسلش آخر):

```toml
[vars]
DATA_BASE_URL = "https://USERNAME.github.io/lexio"
```

۲. از داخل پوشه‌ی `worker`:

```bash
npm install
npx wrangler login     # مرورگر باز می‌شود؛ لاگین کلادفلر
npx wrangler deploy
```

۳. آدرس ورکر را یادداشت کنید (مثلاً):

```
https://lexio-api.USERNAME.workers.dev
```

۴. تست سریع سلامت ورکر:

```
https://lexio-api.USERNAME.workers.dev/api/health
https://lexio-api.USERNAME.workers.dev/api/word/hello
```

> این گام را می‌توانید بدون npm و ترمینال هم انجام دهید — راهنمای کاملش در «روش الف-۲» بالا.

---

### گام ۳ — اتصال فرانت‌اند به بک‌اند

در فایل `js/config.js` آدرس ورکر را بگذارید:

```js
export const API_BASE = "https://lexio-api.USERNAME.workers.dev";
```

سپس:

```bash
git add js/config.js
git commit -m "connect backend"
git push
```

Pages خودکار بازسازی می‌کند و سایت کامل می‌شود. برای همیشه!

---

### به‌روزرسانی دیتای دیکشنری

دیتا از ریلیز پروژه‌ی [CyberGen49/english-dictionary](https://github.com/CyberGen49/english-dictionary/releases) می‌آید (dump جدول‌های Free Dictionary API). برای بازسازی:

```bash
curl -L -o dump_by_word.json \
  https://github.com/CyberGen49/english-dictionary/releases/download/1.0.0/dump_by_word.json

python3 scripts/prepare-data.py --input dump_by_word.json
# خروجی: data/shards/*.json + data/ranges.json + data/wordlist.json + data/meta.json

git add data && git commit -m "update data" && git push
```

---

## عیب‌یابی

| نشانه | علت و راه‌حل |
|---|---|
| کارت «اتصال به بک‌اند برقرار نشد» | `API_BASE` در `js/config.js` خالی یا غلط است، یا Worker دیپلوی نشده |
| هنگام Deploy پیام «Disallowed operation called within global scope» | یک فراخوانی تصادفی/قدیمی در اسکوپ سراسری فایل‌هاست — نسخه‌ی جدید فایل‌ها این مشکل را ندارد؛ مطمئن شوید محتوای `edge-tts.js` با آخرین نسخه‌ی بسته یکسان است (نسخه‌ی اصلاح‌شده را جای‌گذاری کنید و دوباره Deploy بزنید) |
| تنظیمات می‌گوید «کلید تنظیم نشده» یا `/api/tts?engine=gemini` خطای 400 با `GEMINI_API_KEY is not configured` | Secret کلید ساخته نشده؛ طبق مرحله‌ی الف-۴ در ورکر یک Secret با نام دقیق `GEMINI_API_KEY` بسازید و Deploy کنید |
| صدای Gemini خطای 429 می‌دهد | محدودیت روزانه/دقیقه‌ی پلن رایگان Gemini پر شده؛ سایت خودکار با Edge پخش می‌کند — یا فردا دوباره امتحان کنید |
| `/api/tts?engine=gemini` خطای 400 با متن خطای گوگل می‌دهد | از نسخه‌ی ۱.۲ به بعد، متن دقیق خطای Google در پاسخ JSON می‌آید. اگر بنویسد `API key not valid` یعنی کلید اشتباه کپی شده (بدون گیومه/فاصله/ناقص) — کلید را دوباره از Google AI Studio بگیرید و Secret را به‌روز کنید. نسخه‌های قدیمی‌تر Worker فقط کد 400 نشان می‌دادند؛ فایل‌های `index.js` و `gemini-tts.js` را با نسخه‌ی جدید جایگزین کنید |
| صدای Gemini خطای 401/403 می‌دهد | کلید نامعتبر است؛ کلید تازه از Google AI Studio بگیرید و Secret را به‌روز کنید |
| صدای AI با موتور Edge پخش می‌شود و پیام می‌دهد | طبیعی است — فالبک خودکار وقتی Gemini در دسترس نیست |
| `/api/health` خطای `DATA_BASE_URL is not configured` | متغیر در `wrangler.toml` / Variables تنظیم نشده؛ بعد از تغییر، دوباره deploy کنید |
| `/api/word/hello` خطای 500 با fetch failed | `DATA_BASE_URL` اشتباه است — باید دقیقاً آدرس Pages باشد و `/data/ranges.json` در آن مسیر در دسترس باشد |
| «تلفظ در دسترس نیست» | مایکروسافت از اکتبر ۲۰۲۶ سخت‌گیری بیشتری دارد (توکن v2 + فیلتر IP روی endpoint کلاسیک). Worker ما به‌صورت خودکار بین دو endpoint جابه‌جا می‌شود و مرورگر هم مسیر مستقیم و صدای سیستم را دارد. اگر باز هم صدا نشد: ۱) خروجی `GET /api/tts?text=hi` را ببینید — پیام خطا وضعیت هر endpoint را نشان می‌دهد؛ ۲) مرورگر را به Edge ببرید (فالبک مستقیم مرورگر به UA دارای `Edg/` نیاز دارد)؛ ۳) صدای سیستم (`speechSynthesis`) همیشه به‌عنوان آخرین مسیر پخش می‌شود |
| جستجو در تست محلی `wrangler dev` خطای DNS داد | مشکل محیط توسعه است؛ در محیط واقعی کلادفلر مشکلی وجود ندارد (نمونه‌ی عملی: همان پروژه‌های edge-tts روی Workers) |
| کش کار نمی‌کند | روی دامنه‌ی `workers.dev` کش لبه‌ی کلادفلر عمداً غیرفعال است؛ با دامنه‌ی اختصاصی فعال می‌شود. عملکرد بدون کش هم مناسب است |

## هزینه‌ها (پلن رایگان)

- **GitHub Pages:** ۱GB مخزن، پهنای‌باند ماهانه‌ی سخاوتمندانه — دیتای ما حدود ۴۰MB است
- **Cloudflare Workers:** ۱۰۰ هزار درخواست در روز
- **Edge TTS:** بدون کلید، بدون هزینه، فقط محدودیت نرمِ نرخ درخواست مایکروسافت
- کش لبه + تاخیر کوتاه در پاسخ‌ها باعث می‌شود در عمل فشار روی همه‌ی منابع حداقل باشد

## اعتبارها

- دیتا: [CyberGen49/english-dictionary](https://github.com/CyberGen49/english-dictionary) — استخراج‌شده از [Free Dictionary API](https://dictionaryapi.dev)
- الگوریتم توکن امنیتی تلفظ (`Sec-MS-GEC v2`): پروژه‌ی متن‌باز [rany2/edge-tts](https://github.com/rany2/edge-tts)
- صداها: سرویس Microsoft Edge Read Aloud
