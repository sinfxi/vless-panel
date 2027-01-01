import { DurableObject } from 'cloudflare:workers';
import { isActive, safeEqual } from './util.js';
import { trojanHash } from './trojan-proto.js';
import { handleWs } from './vless.js';

// Durable Object that owns every proxy WebSocket connection.
// It keeps the current state of all users in memory and in its storage:
// the API pushes every change here, so open connections see it at once and
// are closed right away when the user is disabled, expired or out of quota.
// D1 reads inside a long-lived context can be stale, so D1 is only read once
// when this object has no saved state yet.
export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.map = null;
    this.conns = new Map();
  }

  stateOf(u) {
    return {
      id: u.id,
      uuid: u.uuid,
      enabled: u.enabled,
      expires_at: u.expires_at,
      quota_bytes: u.quota_bytes,
      used_bytes: u.used_bytes,
    };
  }

  async load() {
    // Always read from storage so updates from other instances are visible.
    let m = await this.ctx.storage.get('users_v4');
    if (!m) {
      m = {};
      try {
        const res = await this.env.DB.prepare('SELECT * FROM vp_users').all();
        for (const u of res.results || []) m[String(u.id)] = this.stateOf(u);
      } catch {}
      await this.ctx.storage.put('users_v4', m);
    }
    this.map = m;
    return m;
  }

  async save() {
    await this.ctx.storage.put('users_v4', this.map);
  }

  // ---- API side ----

  // Saves one user state (or removes it when state is null) and closes open
  // connections that are no longer allowed.
  async set(id, state) {
    const m = await this.load();
    const k = String(id);
    if (state) m[k] = { ...state, id };
    else delete m[k];
    await this.save();
    await this.enforce(k);

  }

  async replaceAll(map) {
    await this.load();
    this.map = {};
    for (const key of Object.keys(map || {})) {
      const u = map[key];
      this.map[String(u.id)] = { ...u };
    }
    await this.save();
    for (const k of [...this.conns.keys()]) await this.enforce(k);
  }

  // ---- proxy side ----

  async findVless(uuid) {
    const m = await this.load();
    for (const s of Object.values(m)) {
      if (s.uuid === uuid) return s;
    }
    return null;
  }

  async findTrojan(hash) {
    const m = await this.load();
    for (const s of Object.values(m)) {
      if (safeEqual(trojanHash(s.uuid), hash)) return s;
    }
    return null;
  }

  attach(id, st) {
    const k = String(id);
    let set = this.conns.get(k);
    if (!set) {
      set = new Set();
      this.conns.set(k, set);
    }
    set.add(st);
  }

  detach(id, st) {
    const k = String(id);
    const set = this.conns.get(k);
    if (!set) return;
    set.delete(st);
    if (!set.size) this.conns.delete(k);
  }

  // True while the saved state allows this connection to continue.
  async check(id, st) {
    const m = await this.load();
    const s = m[String(id)];
    if (!s) return false;
    if (!isActive(s)) return false;
    // Bytes of this connection are added to used_bytes only when it closes.
    if (s.quota_bytes > 0 && s.used_bytes + st.bytes >= s.quota_bytes) return false;
    return true;
  }


  async addUsed(id, bytes) {
    const k = String(id);
    const m = await this.load();
    const s = m[k];
    if (!s || !bytes) return;
    s.used_bytes = (s.used_bytes || 0) + bytes;
    await this.save();
    await this.enforce(k);
  }

  // Closes open connections of this user when their state no longer allows them.
  async enforce(k) {
    const set = this.conns.get(k);
    if (!set) return;
    const m = await this.load();
    const s = m[k];
    for (const st of [...set]) {
      const active = !!s && isActive(s) && !(s.quota_bytes > 0 && s.used_bytes + st.bytes >= s.quota_bytes);
      if (!active) st.stop();
    }
  }

  // Handles the WebSocket upgrade from the Worker.
  async fetch(request) {
    await this.load();
    return handleWs(request, this.env, this);
  }
}
