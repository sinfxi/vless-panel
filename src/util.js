export const enc = new TextEncoder();
export const dec = new TextDecoder();
export const DAY = 86400000;
export const GB = 1073741824;

/* ---------------- helpers ---------------- */

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

export function toBase64(str) {
  const bytes = enc.encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function hex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export function randomToken(len = 24) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return hex(bytes);
}

export async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return hex(new Uint8Array(sig));
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function getCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function sessionSecret(env) {
  return env.SESSION_SECRET || env.ADMIN_PASSWORD || '';
}

export async function isAuthed(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const token = getCookie(request, 'sid');
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  if (!exp || exp < Date.now()) return false;
  const expected = await hmac(sessionSecret(env), parts[0]);
  return safeEqual(parts[1], expected);
}

export function isActive(user) {
  if (!user) return false;
  if (user.enabled !== 1) return false;
  if (user.expires_at && Date.now() >= user.expires_at) return false;
  if (user.quota_bytes > 0 && user.used_bytes >= user.quota_bytes) return false;
  return true;
}

export async function getSettings(env) {
  const out = { host: '', port: '443', path: '/ws', sni: '', name: 'VLESS-WS' };
  const res = await env.DB.prepare('SELECT key, value FROM vp_settings').all();
  for (const row of res.results || []) {
    if (row.key in out) out[row.key] = row.value;
  }
  return out;
}

export async function saveSetting(env, key, value) {
  await env.DB.prepare(
    'INSERT INTO vp_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
    .bind(key, String(value))
    .run();
}

export function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    uuid: u.uuid,
    token: u.token,
    enabled: u.enabled,
    quota_bytes: u.quota_bytes,
    used_bytes: u.used_bytes,
    expires_at: u.expires_at,
    created_at: u.created_at,
    active: isActive(u),
  };
}

