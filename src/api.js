import { json, hmac, safeEqual, isAuthed, getSettings, saveSetting, publicUser, isActive, randomToken, sessionSecret, DAY, GB } from './util.js';

/* ---------------- API ---------------- */

// Push user state changes to the Gate Durable Object, which open proxy
// connections read. Failures are ignored: the next connection or edit syncs again.
function gateStub(env) {
  return env.GATE ? env.GATE.get(env.GATE.idFromName('panel4')) : null;
}
function gateState(u) {
  return { id: u.id, uuid: u.uuid, enabled: u.enabled, expires_at: u.expires_at, quota_bytes: u.quota_bytes, used_bytes: u.used_bytes };
}
async function gateSet(env, user) {
  const g = gateStub(env);
  if (!g) return null;
  try {
    return await g.set(user.id, user.id ? gateState(user) : null);
  } catch (e) {
    console.error('gateSet err', e && e.message);
    return 'ERR ' + (e && e.message);
  }
}
async function gateDel(env, id) {
  const g = gateStub(env);
  if (!g) return;
  try {
    await g.set(id, null);
  } catch {}
}
async function gateSyncAll(env) {
  const g = gateStub(env);
  if (!g) return;
  try {
    const res = await env.DB.prepare('SELECT * FROM vp_users').all();
    const map = {};
    for (const u of res.results || []) map[String(u.id)] = gateState(u);
    await g.replaceAll(map);
  } catch {}
}

export async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method;

  if (path === '/api/login' && method === 'POST') {
    if (!env.ADMIN_PASSWORD) {
      return json({ error: 'رمز ادمین تنظیم نشده است. ADMIN_PASSWORD را در Secrets بگذار.' }, 500);
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'درخواست نامعتبر' }, 400);
    }
    const pass = typeof body?.password === 'string' ? body.password : '';
    const ok = safeEqual(await hmac('pw', pass), await hmac('pw', env.ADMIN_PASSWORD));
    if (!ok) return json({ error: 'رمز اشتباه است' }, 401);
    const exp = Date.now() + 7 * DAY;
    const sig = await hmac(sessionSecret(env), String(exp));
    const cookie = 'sid=' + exp + '.' + sig + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + 7 * 86400;
    return json({ ok: true }, 200, { 'set-cookie': cookie });
  }

  if (path === '/api/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'set-cookie': 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
  }

  if (path === '/api/me' && method === 'GET') {
    return json({ authed: await isAuthed(request, env) });
  }

  if (!(await isAuthed(request, env))) {
    return json({ error: 'ابتدا وارد شوید' }, 401);
  }


  // settings
  if (path === '/api/settings' && method === 'GET') {
    return json(await getSettings(env));
  }
  if (path === '/api/settings' && method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'درخواست نامعتبر' }, 400);
    }
    for (const key of ['host', 'port', 'path', 'sni', 'name']) {
      if (typeof body?.[key] === 'string') await saveSetting(env, key, body[key].trim());
    }
    return json(await getSettings(env));
  }

  // backup / restore (users + settings)
  if (path === '/api/backup' && method === 'GET') {
    const res = await env.DB.prepare('SELECT * FROM vp_users ORDER BY id').all();
    return json({ app: 'vless-panel', version: 1, exported_at: Date.now(), settings: await getSettings(env), users: res.results || [] });
  }
  if (path === '/api/restore' && method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'درخواست نامعتبر' }, 400);
    }
    if (!body || !Array.isArray(body.users)) return json({ error: 'فایل پشتیبان نامعتبر است' }, 400);
    const mode = body.mode === 'replace' ? 'replace' : 'merge';
    const inSettings = body.settings && typeof body.settings === 'object' ? body.settings : {};
    const users = [];
    for (const raw of body.users) {
      if (!raw || typeof raw !== 'object') return json({ error: 'کاربر نامعتبر در فایل پشتیبان' }, 400);
      const name = String(raw.name || '').trim();
      const uuid = String(raw.uuid || '').trim();
      const token = String(raw.token || '').trim();
      if (!name || !uuid || !token) return json({ error: 'کاربر نامعتبر در فایل پشتیبان' }, 400);
      users.push({
        id: Number.isInteger(raw.id) && raw.id > 0 ? raw.id : null,
        name,
        uuid,
        token,
        enabled: raw.enabled ? 1 : 0,
        quota_bytes: Math.max(0, Math.round(Number(raw.quota_bytes) || 0)),
        used_bytes: Math.max(0, Math.round(Number(raw.used_bytes) || 0)),
        expires_at: Number(raw.expires_at) > 0 ? Math.round(Number(raw.expires_at)) : null,
        created_at: Number(raw.created_at) > 0 ? Math.round(Number(raw.created_at)) : Date.now(),
      });
    }
    try {
      if (mode === 'replace') {
        await env.DB.prepare('DELETE FROM vp_users').run();
        await env.DB.prepare('DELETE FROM vp_settings').run();
        for (let i = 0; i < users.length; i += 50) {
          const chunk = users.slice(i, i + 50);
          await env.DB.batch(chunk.map((u) =>
            env.DB.prepare(
              'INSERT INTO vp_users (id, name, uuid, token, enabled, quota_bytes, used_bytes, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(u.id, u.name, u.uuid, u.token, u.enabled, u.quota_bytes, u.used_bytes, u.expires_at, u.created_at)
          ));
        }
      } else {
        for (const u of users) {
          const old = await env.DB.prepare('SELECT id FROM vp_users WHERE uuid = ?').bind(u.uuid).first();
          if (old) {
            await env.DB.prepare(
              'UPDATE vp_users SET name = ?, token = ?, enabled = ?, quota_bytes = ?, used_bytes = ?, expires_at = ? WHERE id = ?'
            ).bind(u.name, u.token, u.enabled, u.quota_bytes, u.used_bytes, u.expires_at, old.id).run();
          } else {
            await env.DB.prepare(
              'INSERT INTO vp_users (name, uuid, token, enabled, quota_bytes, used_bytes, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(u.name, u.uuid, u.token, u.enabled, u.quota_bytes, u.used_bytes, u.expires_at, u.created_at).run();
          }
        }
      }
      for (const key of ['host', 'port', 'path', 'sni', 'name']) {
        if (typeof inSettings[key] === 'string') await saveSetting(env, key, inSettings[key]);
      }
    } catch (e) {
      return json({ error: 'بازیابی ناموفق بود: ' + (e && e.message ? e.message : 'خطای دیتابیس') }, 400);
    }
    await gateSyncAll(env);
    return json({ ok: true, mode, users: users.length, settings: await getSettings(env) });
  }

  // users list / create
  if (path === '/api/users' && method === 'GET') {
    const res = await env.DB.prepare('SELECT * FROM vp_users ORDER BY id DESC').all();
    return json((res.results || []).map(publicUser));
  }
  if (path === '/api/users' && method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'درخواست نامعتبر' }, 400);
    }
    const name = String(body?.name || '').trim();
    if (!name) return json({ error: 'نام کاربر را وارد کن' }, 400);
    const quotaGb = Number(body?.quota_gb) || 0;
    const days = Number(body?.days) || 0;
    if (quotaGb < 0 || days < 0) return json({ error: 'مقدار نامعتبر' }, 400);
    const uuid = crypto.randomUUID();
    const token = randomToken(24);
    const quotaBytes = Math.round(quotaGb * GB);
    const expiresAt = days > 0 ? Date.now() + days * DAY : null;
    const res = await env.DB.prepare(
      'INSERT INTO vp_users (name, uuid, token, enabled, quota_bytes, used_bytes, expires_at, created_at) VALUES (?, ?, ?, 1, ?, 0, ?, ?)'
    )
      .bind(name, uuid, token, quotaBytes, expiresAt, Date.now())
      .run();
    const id = res.meta?.last_row_id;
    const user = await env.DB.prepare('SELECT * FROM vp_users WHERE id = ?').bind(id).first();
    await gateSet(env, user);
    return json(publicUser(user), 201);
  }

  // single user
  const m = path.match(/^\/api\/users\/(\d+)(\/reset)?$/);
  if (m) {
    const id = Number(m[1]);
    const user = await env.DB.prepare('SELECT * FROM vp_users WHERE id = ?').bind(id).first();
    if (!user) return json({ error: 'کاربر پیدا نشد' }, 404);

    if (m[2] && method === 'POST') {
      await env.DB.prepare('UPDATE vp_users SET used_bytes = 0 WHERE id = ?').bind(id).run();
      const fresh = await env.DB.prepare('SELECT * FROM vp_users WHERE id = ?').bind(id).first();
      await gateSet(env, fresh);
      return json(publicUser(fresh));
    }

    if (method === 'PATCH' || method === 'PUT') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'درخواست نامعتبر' }, 400);
      }
      const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : user.name;
      const enabled = body?.enabled === undefined ? user.enabled : body.enabled ? 1 : 0;
      let quotaBytes = user.quota_bytes;
      if (body?.quota_gb !== undefined) {
        const g = Number(body.quota_gb) || 0;
        if (g < 0) return json({ error: 'مقدار نامعتبر' }, 400);
        quotaBytes = Math.round(g * GB);
      }
      let expiresAt = user.expires_at;
      if (body?.days !== undefined) {
        const d = Number(body.days) || 0;
        if (d < 0) return json({ error: 'مقدار نامعتبر' }, 400);
        expiresAt = d > 0 ? Date.now() + d * DAY : null;
      }
      await env.DB.prepare(
        'UPDATE vp_users SET name = ?, enabled = ?, quota_bytes = ?, expires_at = ? WHERE id = ?'
      )
        .bind(name, enabled, quotaBytes, expiresAt, id)
        .run();
      const fresh = await env.DB.prepare('SELECT * FROM vp_users WHERE id = ?').bind(id).first();
      await gateSet(env, fresh);
      return json(publicUser(fresh));
    }

    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM vp_users WHERE id = ?').bind(id).run();
      await gateDel(env, id);
      return json({ ok: true });
    }
  }

  return json({ error: 'مسیر پیدا نشد' }, 404);
}

