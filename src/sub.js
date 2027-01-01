import { isActive, getSettings, toBase64 } from './util.js';

/* ---------------- Subscription ---------------- */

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

export async function handleSub(request, env, url) {
  const token = url.pathname.slice('/sub/'.length);
  const user = await env.DB.prepare('SELECT * FROM vp_users WHERE token = ?').bind(token).first();
  if (!user) return new Response('Not found', { status: 404 });
  if (!isActive(user)) return new Response('Disabled or expired', { status: 403 });

  const settings = await getSettings(env);
  const link = buildLink(user, settings, url.host);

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
    return new Response(link + '\n', { headers });
  }
  return new Response(toBase64(link + '\n') + '\n', { headers });
}

