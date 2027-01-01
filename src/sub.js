import { isActive, getSettings, toBase64 } from './util.js';

/* ---------------- Subscription ---------------- */

function commonParams(s) {
  return {
    security: 'tls',
    type: 'ws',
    host: s.sni || s.host,
    path: s.path || '/ws',
    sni: s.sni || s.host,
  };
}

export function buildLink(user, s, requestHost) {
  const host = s.host || requestHost;
  const port = s.port || '443';
  const sni = s.sni || host;
  const wsPath = s.path || '/ws';
  const params = new URLSearchParams({
    encryption: 'none',
    security: 'tls',
    type: 'ws',
    host: sni,
    path: wsPath,
    sni: sni,
  });
  const label = (s.name ? s.name + '-' : '') + user.name;
  return 'vless://' + user.uuid + '@' + host + ':' + port + '?' + params.toString() + '#' + encodeURIComponent(label);
}

// Trojan uses the same WebSocket path. Its password is the user's UUID.
export function buildTrojanLink(user, s, requestHost) {
  const host = s.host || requestHost;
  const port = s.port || '443';
  const params = new URLSearchParams(commonParams({ ...s, host, sni: s.sni || host, path: s.path || '/ws' }));
  const label = (s.name ? s.name + '-' : '') + user.name;
  return 'trojan://' + encodeURIComponent(user.uuid) + '@' + host + ':' + port + '?' + params.toString() + '#' + encodeURIComponent(label);
}

export async function handleSub(request, env, url) {
  const token = url.pathname.slice('/sub/'.length);
  const user = await env.DB.prepare('SELECT * FROM vp_users WHERE token = ?').bind(token).first();
  if (!user) return new Response('Not found', { status: 404 });
  if (!isActive(user)) return new Response('Disabled or expired', { status: 403 });

  const settings = await getSettings(env);
  const host = settings.host || url.host;
  const vlessLink = buildLink(user, settings, url.host);
  const trojanLink = buildTrojanLink(user, { ...settings, host, sni: settings.sni || host }, url.host);
  const text = vlessLink + '\n' + trojanLink + '\n';

  const total = user.quota_bytes > 0 ? user.quota_bytes : 1099511627776;
  let userinfo = 'upload=0; download=' + user.used_bytes + '; total=' + total;
  if (user.expires_at) userinfo += '; expire=' + Math.floor(user.expires_at / 1000);

  const headers = {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'profile-title': 'base64:' + toBase64(settings.name || 'VLESS-WS'),
    'subscription-userinfo': userinfo,
  };

  if (url.searchParams.get('format') === 'plain') {
    return new Response(text, { headers });
  }
  return new Response(toBase64(text) + '\n', { headers });
}
