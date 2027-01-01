# پنل VLESS و Trojan روی Cloudflare Workers

یک پنل ساده و سبک برای مدیریت کاربران VLESS و Trojan روی Cloudflare Workers و D1.

## امکانات

- ورود ادمین با رمز (ذخیره‌شده به صورت Secret در Cloudflare)
- ساخت، ویرایش، فعال/غیرفعال کردن و حذف کاربر
- محدودیت حجم (گیگابایت) و مدت زمان (روز) برای هر کاربر
- نمایش مصرف واقعی هر کاربر و صفر کردن آن
- پروکسی VLESS و Trojan روی WebSocket (TLS) در همان Worker و همان مسیر WebSocket
- لینک اشتراک (`/sub/<token>`) سازگار با Hiddify، v2rayNG، Karing و ... (شامل هر دو کانفیگ VLESS و Trojan)
- هدر `Subscription-Userinfo` برای نمایش حجم و انقضا در کلاینت
- پشتیبان‌گیری و بازیابی کاربران و تنظیمات با فایل JSON (از بخش «پشتیبان‌گیری و بازیابی» در پنل)

## محدودیت‌ها

- فقط VLESS و Trojan روی WebSocket پشتیبانی می‌شوند. XHTTP و gRPC وجود ندارد.
- در Trojan، رمز کاربر همان UUID اوست. سرور پروتکل را از روی اولین بایت تشخیص می‌دهد، پس هر دو پروتکل از یک مسیر WebSocket استفاده می‌کنند.
- TCP روی همه‌ی پورت‌ها کار می‌کند، به‌جز پورت 25 (Cloudflare اجازه نمی‌دهد). اتصال به IPهای خود Cloudflare و آدرس‌های خصوصی هم مسدود است.
- Cloudflare Workers سوکت UDP خروجی ندارد. پس UDP فقط برای DNS (پورت 53) کار می‌کند و کوئری‌ها از راه DNS-over-HTTPS فرستاده می‌شوند. UDP به پورت‌های دیگر (مثل QUIC یا بازی) پشتیبانی نمی‌شود.
- برای هر کاربر یک UUID است؛ همان UUID در لینک VLESS و به عنوان رمز لینک Trojan استفاده می‌شود.

## ساختار فایل‌ها

| فایل | کار |
| --- | --- |
| `src/worker.js` | کد Worker: پنل، API، لینک اشتراک و پروکسی VLESS/Trojan |
| `src/vless.js` | پروکسی VLESS و Trojan روی WebSocket |
| `src/trojan-proto.js` | خواندن هدر Trojan و SHA-224 |
| `schema.sql` | جدول‌های دیتابیس D1 |
| `wrangler.toml` | تنظیمات Cloudflare Worker |
| `.github/workflows/deploy.yml` | استقرار خودکار با GitHub Actions |

## مرحله ۱: ساخت دیتابیس D1

در داشبورد Cloudflare به بخش **Storage & Databases → D1** برو و یک دیتابیس با نام `vless-panel` بساز.

شناسه‌ی دیتابیس (`database_id`) را کپی کن و در `wrangler.toml` جای `REPLACE_WITH_YOUR_D1_DATABASE_ID` بگذار.

> جدول‌های این پنل با پیشوند `vp_` ساخته می‌شوند (`vp_users` و `vp_settings`). پس می‌توانی از یک دیتابیس D1 موجود هم استفاده کنی و با جدول‌های دیگر تداخل نمی‌کند.

سپس جدول‌ها را بساز (یکی از دو راه):

**راه الف: از داشبورد** — در صفحه‌ی دیتابیس، تب **Console** را باز کن و محتوای `schema.sql` را اجرا کن.

**راه ب: با دستور** (بعد از نصب Node.js و `npm install`):

```bash
npx wrangler login
npm run db:remote
```

## مرحله ۲: ساخت Worker و رمز ادمین

**راه الف: از داشبورد**

1. به **Workers & Pages → Create → Import a repository** برو و مخزن `vless-panel` را وصل کن.
2. در بخش Build settings دستور deploy را `npx wrangler deploy` بگذار.
3. بعد از ساخت، در **Settings → Bindings** اتصال D1 را با متغیر `DB` به دیتابیس `vless-panel` وصل کن.
4. در **Settings → Variables and Secrets** یک Secret با نام `ADMIN_PASSWORD` و رمز دلخواه خودت بساز.
5. دوباره Deploy کن.

**راه ب: استقرار خودکار با GitHub Actions**

در مخزن GitHub به **Settings → Secrets and variables → Actions** برو و دو Secret بساز:

- `CLOUDFLARE_API_TOKEN` — یک API Token از داشبورد Cloudflare با دسترسی **Edit Cloudflare Workers** و **D1 Edit**
- `CLOUDFLARE_ACCOUNT_ID` — شناسه‌ی حساب Cloudflare (در صفحه‌ی Workers دیده می‌شود)

بعد از هر push روی شاخه‌ی `main`، Worker خودکار Deploy می‌شود.

**راه ج: از روی کامپیوتر خودت**

```bash
npm install
npx wrangler login
npx wrangler secret put ADMIN_PASSWORD
npm run deploy
```

## مرحله ۳: استفاده

1. آدرس Worker (مثل `https://vless-panel.xxx.workers.dev`) را باز کن.
2. با رمز ادمین وارد شو.
3. در بخش «تنظیمات کانفیگ» دامنه‌ی اتصال، پورت (پیش‌فرض 443)، مسیر WebSocket (پیش‌فرض `/ws`) و SNI را بگذار و ذخیره کن.
4. کاربر جدید بساز.
5. دکمه‌ی «کپی ساب» را بزن و لینک را در Hiddify یا v2rayNG وارد کن. با دکمه‌های «کپی VLESS» و «کپی Trojan» هم می‌توانی هر کانفیگ را تنها کپی کنی.

## پشتیبان‌گیری و جابه‌جایی داده‌ها

در بخش «پشتیبان‌گیری و بازیابی» پنل:

- **دریافت فایل پشتیبان**: یک فایل JSON با همه‌ی کاربران (UUID، توکن، حجم، مصرف، انقضا و ...) و تنظیمات ذخیره می‌کند.
- **بازیابی**: فایل را انتخاب کن و یکی از دو روش را بزن:
  - **ادغام**: کاربران جدید اضافه می‌شوند و کاربران هم‌UUID با فایل به‌روز می‌شوند. کاربران دیگر دست‌نخورده می‌مانند.
  - **جایگزینی کامل**: همه‌ی کاربران و تنظیمات فعلی پاک و با فایل جایگزین می‌شوند. UUID و توکن کاربران حفظ می‌شود، پس لینک‌های اشتراک و کانفیگ‌ها عوض نمی‌شوند.

برای جابه‌جایی به Worker دیگر: اول در Worker مقصد `ADMIN_PASSWORD` را تنظیم کن، بعد فایل پشتیبان را آنجا با «جایگزینی کامل» بازیابی کن. دامنه در لینک‌ها از تنظیمات همان Worker خوانده می‌شود.

مسیر WebSocket در Worker ثابت نیست: هر درخواست WebSocket روی هر مسیری قبول می‌شود، پس می‌توانی مسیر را عوض کنی.

## امنیت

- رمز ادمین فقط به صورت Secret نگه داشته می‌شود و در کد نیست.
- نشست ادمین با کوکی امضاشده (HMAC) و HttpOnly است.
- اگر `SESSION_SECRET` را جدا تنظیم کنی، نشست‌ها به تغییر رمز وابسته نمی‌شوند.

## مجوز

MIT — فایل `LICENSE` را ببین.
