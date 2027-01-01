export const SCRIPT_B = `
  function loadUsers() {
    api('/api/users').then(function (r) {
      if (r.status === 401) return showLogin();
      if (!r.ok) return;
      var list = r.data || [];
      if (!list.length) { $('usersList').innerHTML = '<div class="muted">هنوز کاربری نساختی</div>'; return; }
      var html = '';
      list.forEach(function (u) {
        var pct = u.quota_bytes > 0 ? Math.min(100, Math.round(u.used_bytes / u.quota_bytes * 100)) : 0;
        var status = u.active ? '<span class="badge on">فعال</span>' : '<span class="badge off">غیرفعال یا منقضی</span>';
        html += '<div class="user" data-id="' + u.id + '">';
        html += '<div class="user-head"><div><span class="uname">' + esc(u.name) + '</span> ' + status + '</div>';
        html += '<div class="actions">';
        html += '<button class="small ghost" data-act="sub">لینک اشتراک</button>';
        html += '<button class="small ghost" data-act="copySub">کپی ساب</button>';
        html += '<button class="small ghost" data-act="copyVless">کپی VLESS</button>';
        html += '<button class="small ghost" data-act="copyTrojan">کپی Trojan</button>';
        html += '<button class="small ghost" data-act="toggle">' + (u.enabled ? 'غیرفعال' : 'فعال') + '</button>';
        html += '<button class="small ghost" data-act="reset">صفر کردن مصرف</button>';
        html += '<button class="small danger" data-act="del">حذف</button>';
        html += '</div></div>';
        html += '<div class="meta">مصرف: ' + gb(u.used_bytes) + ' از ' + (u.quota_bytes > 0 ? gb(u.quota_bytes) + ' گیگ' : 'نامحدود') + ' &nbsp;|&nbsp; انقضا: ' + faDate(u.expires_at) + '</div>';
        html += '<div class="bar"><i style="width:' + pct + '%"></i></div>';
        html += '<div class="meta">UUID / پسورد Trojan: ' + esc(u.uuid) + '</div>';
        html += '<div class="subbox hidden" data-role="sub"></div>';
        html += '</div>';
      });
      $('usersList').innerHTML = html;
    });
  }

  $('usersList').addEventListener('click', function (ev) {
    var btn = ev.target.closest('button[data-act]');
    if (!btn) return;
    var box = btn.closest('.user');
    var id = Number(box.getAttribute('data-id'));
    var act = btn.getAttribute('data-act');
    var subHolder = box.querySelector('[data-role="sub"]');
    var nameEl = box.querySelector('.uname');
    var name = nameEl ? nameEl.textContent : '';
    var users = null;

    function update(body) {
      return api('/api/users/' + id, { method: 'PATCH', body: JSON.stringify(body) }).then(function () { loadUsers(); });
    }

    if (act === 'sub') {
      api('/api/users').then(function (r) {
        var u = (r.data || []).find(function (x) { return x.id === id; });
        if (!u) return;
        var link = subUrl(u);
        subHolder.textContent = link;
        subHolder.classList.remove('hidden');
        copyText(link, btn);
      });
      return;
    }
    if (act === 'copySub') {
      api('/api/users').then(function (r) {
        var u = (r.data || []).find(function (x) { return x.id === id; });
        if (!u) return;
        copyText(subUrl(u), btn);
      });
      return;
    }
    if (act === 'copyVless' || act === 'copyTrojan') {
      api('/api/users').then(function (r) {
        var u = (r.data || []).find(function (x) { return x.id === id; });
        if (!u) return;
        var s = settingsCache || {};
        var host = s.host || location.host;
        var port = s.port || '443';
        var sni = s.sni || host;
        var path = s.path || '/ws';
        var label = encodeURIComponent((s.name ? s.name + '-' : '') + u.name);
        var q = 'security=tls&type=ws&host=' + encodeURIComponent(sni) + '&path=' + encodeURIComponent(path) + '&sni=' + encodeURIComponent(sni);
        var link = act === 'copyVless'
          ? 'vless://' + u.uuid + '@' + host + ':' + port + '?encryption=none&' + q + '#' + label
          : 'trojan://' + encodeURIComponent(u.uuid) + '@' + host + ':' + port + '?' + q + '#' + label;
        copyText(link, btn);
      });
      return;
    }
    if (act === 'toggle') {
      var isEnabled = btn.textContent === 'غیرفعال';
      update({ enabled: !isEnabled });
      return;
    }
    if (act === 'reset') {
      api('/api/users/' + id + '/reset', { method: 'POST' }).then(function () { loadUsers(); });
      return;
    }
    if (act === 'del') {
      if (!confirm('کاربر «' + name + '» حذف شود؟')) return;
      api('/api/users/' + id, { method: 'DELETE' }).then(function () { loadUsers(); });
    }
  });

  api('/api/me').then(function (r) {
    if (r.data && r.data.authed) showApp(); else showLogin();
  }).catch(showLogin);
})();
</script>
</body>
</html>

`;
