export const BODY = `
<div id="loginView" class="wrap hidden">
  <div class="card login">
    <h1>ورود به پنل</h1>
    <p class="muted" style="margin:8px 0 14px">رمز ادمین را وارد کن</p>
    <label for="pw">رمز</label>
    <input id="pw" type="password" autocomplete="current-password">
    <div style="margin-top:12px"><button id="loginBtn" style="width:100%">ورود</button></div>
    <div id="loginMsg" class="msg err"></div>
  </div>
</div>

<div id="appView" class="wrap hidden">
  <div class="top">
    <h1>پنل VLESS</h1>
    <button class="ghost small" id="logoutBtn">خروج</button>
  </div>

  <div class="card">
    <h2>تنظیمات کانفیگ</h2>
    <div class="grid">
      <div><label>دامنه یا آدرس اتصال</label><input id="s_host" type="text" placeholder="panel.example.com"></div>
      <div><label>پورت</label><input id="s_port" type="text" placeholder="443"></div>
      <div><label>مسیر WebSocket</label><input id="s_path" type="text" placeholder="/ws"></div>
      <div><label>SNI</label><input id="s_sni" type="text" placeholder="خالی = همان دامنه"></div>
      <div><label>نام نمایشی</label><input id="s_name" type="text" placeholder="VLESS-WS"></div>
    </div>
    <div style="margin-top:12px; display:flex; gap:10px; align-items:center">
      <button id="saveSettingsBtn">ذخیره تنظیمات</button>
      <span id="settingsMsg" class="msg ok" style="margin:0"></span>
    </div>
  </div>

  <div class="card">
    <h2>پشتیبان‌گیری و بازیابی</h2>
    <p class="muted" style="margin:0 0 10px">فایل پشتیبان شامل کاربران و تنظیمات است. برای جابه‌جایی داده‌ها، فایل را روی Worker دیگر بازیابی کن.</p>
    <div class="row">
      <div style="flex:0 0 auto"><button id="backupBtn">دریافت فایل پشتیبان</button></div>
      <div><label>فایل پشتیبان (JSON)</label><input id="restoreFile" type="file" accept=".json,application/json"></div>
      <div style="flex:0 0 auto"><label>روش بازیابی</label><select id="restoreMode"><option value="merge">ادغام با داده‌های فعلی</option><option value="replace">جایگزینی کامل داده‌های فعلی</option></select></div>
      <div style="flex:0 0 auto"><button id="restoreBtn" class="ghost">بازیابی</button></div>
    </div>
    <div id="backupMsg" class="msg"></div>
  </div>

  <div class="card">
    <h2>کاربر جدید</h2>
    <div class="row">
      <div><label>نام کاربر</label><input id="u_name" type="text" placeholder="مثلا: Ali"></div>
      <div><label>حجم (گیگابایت، 0 = نامحدود)</label><input id="u_quota" type="number" min="0" step="1" value="0"></div>
      <div><label>مدت (روز، 0 = نامحدود)</label><input id="u_days" type="number" min="0" step="1" value="0"></div>
      <div style="flex:0 0 auto"><button id="addUserBtn">افزودن کاربر</button></div>
    </div>
    <div id="addMsg" class="msg err"></div>
  </div>

  <div class="card">
    <h2>کاربران</h2>
    <div id="usersList"><div class="muted">بارگذاری...</div></div>
  </div>
</div>
`;
