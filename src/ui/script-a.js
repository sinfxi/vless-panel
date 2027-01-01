export const SCRIPT_A = `
<script>
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }

  function api(path, opts) {
    return fetch(path, Object.assign({ credentials: 'same-origin', headers: { 'content-type': 'application/json' } }, opts || {}))
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, status: r.status, data: d }; }); });
  }

  function gb(bytes) {
    if (!bytes) return '0';
    return (bytes / 1073741824).toFixed(2);
  }
  function faDate(ms) {
    if (!ms) return 'نامحدود';
    try { return new Date(ms).toLocaleDateString('fa-IR') + ' ' + new Date(ms).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return new Date(ms).toISOString(); }
  }

  var settingsCache = { name: 'VLESS-WS' };

  function showLogin() {
    $('appView').classList.add('hidden');
    $('loginView').classList.remove('hidden');
  }
  function showApp() {
    $('loginView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    loadAll();
  }

  $('loginBtn').onclick = function () {
    var pw = $('pw').value;
    $('loginMsg').textContent = '';
    api('/api/login', { method: 'POST', body: JSON.stringify({ password: pw }) }).then(function (r) {
      if (r.ok) { $('pw').value = ''; showApp(); }
      else $('loginMsg').textContent = (r.data && r.data.error) || 'خطا';
    }).catch(function () { $('loginMsg').textContent = 'خطای شبکه'; });
  };
  $('pw').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('loginBtn').click(); });

  $('logoutBtn').onclick = function () {
    api('/api/logout', { method: 'POST' }).then(showLogin);
  };

  function loadAll() {
    api('/api/settings').then(function (r) {
      if (!r.ok) return;
      settingsCache = r.data;
      $('s_host').value = r.data.host || '';
      $('s_port').value = r.data.port || '443';
      $('s_path').value = r.data.path || '/ws';
      $('s_sni').value = r.data.sni || '';
      $('s_name').value = r.data.name || 'VLESS-WS';
    });
    loadUsers();
  }

  $('saveSettingsBtn').onclick = function () {
    var body = {
      host: $('s_host').value.trim(),
      port: $('s_port').value.trim(),
      path: $('s_path').value.trim(),
      sni: $('s_sni').value.trim(),
      name: $('s_name').value.trim()
    };
    api('/api/settings', { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
      $('settingsMsg').textContent = r.ok ? 'ذخیره شد' : 'خطا';
      if (r.ok) { settingsCache = r.data; loadUsers(); }
      setTimeout(function () { $('settingsMsg').textContent = ''; }, 2500);
    });
  };

  $('addUserBtn').onclick = function () {
    var name = $('u_name').value.trim();
    if (!name) { $('addMsg').textContent = 'نام کاربر را وارد کن'; return; }
    $('addMsg').textContent = '';
    var body = { name: name, quota_gb: Number($('u_quota').value) || 0, days: Number($('u_days').value) || 0 };
    api('/api/users', { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
      if (r.ok) {
        $('u_name').value = ''; $('u_quota').value = '0'; $('u_days').value = '0';
        loadUsers();
      } else {
        $('addMsg').textContent = (r.data && r.data.error) || 'خطا';
      }
    });
  };

  function backupMsg(text, kind) {
    var el = $('backupMsg');
    el.textContent = text;
    el.className = 'msg ' + (kind || '');
  }

  $('backupBtn').onclick = function () {
    backupMsg('در حال ساخت فایل...', '');
    fetch('/api/backup', { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('bad status');
      return r.json();
    }).then(function (data) {
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var d = new Date();
      function p(n) { return (n < 10 ? '0' : '') + n; }
      var stamp = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'vless-panel-backup-' + stamp + '.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      backupMsg('فایل پشتیبان دانلود شد (' + (data.users ? data.users.length : 0) + ' کاربر)', 'ok');
    }).catch(function () { backupMsg('دریافت پشتیبان ناموفق بود', 'err'); });
  };

  $('restoreBtn').onclick = function () {
    var file = $('restoreFile').files[0];
    if (!file) { backupMsg('اول فایل پشتیبان را انتخاب کن', 'err'); return; }
    var mode = $('restoreMode').value;
    if (mode === 'replace' && !confirm('همه کاربران و تنظیمات فعلی پاک و با فایل پشتیبان جایگزین می‌شوند. ادامه می‌دهی؟')) return;
    backupMsg('در حال بازیابی...', '');
    file.text().then(function (text) {
      var data = JSON.parse(text);
      data.mode = mode;
      return api('/api/restore', { method: 'POST', body: JSON.stringify(data) });
    }).then(function (r) {
      if (r.ok) {
        backupMsg('بازیابی انجام شد (' + r.data.users + ' کاربر)', 'ok');
        $('restoreFile').value = '';
        loadAll();
      } else {
        backupMsg((r.data && r.data.error) || 'بازیابی ناموفق بود', 'err');
      }
    }).catch(function () { backupMsg('فایل پشتیبان معتبر نیست', 'err'); });
  };

  function subUrl(u) {
    var host = settingsCache.host || location.host;
    var scheme = location.protocol === 'https:' ? 'https' : 'http';
    return scheme + '://' + host + '/sub/' + u.token;
  }

  function copyText(text, btn) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flash(btn, 'کپی شد'); });
      return;
    }
    var ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    flash(btn, 'کپی شد');
  }
  function flash(btn, text) {
    var old = btn.textContent; btn.textContent = text;
    setTimeout(function () { btn.textContent = old; }, 1500);
  }


`;
