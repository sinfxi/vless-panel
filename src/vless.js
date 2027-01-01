import { isActive } from './util.js';
import { connect } from 'cloudflare:sockets';
import { parseVless, toBytes, readFirstMessage } from './vless-proto.js';

const userCache = new Map();
const USER_TTL = 5000;

async function findUser(env, uuid) {
  const now = Date.now();
  const hit = userCache.get(uuid);
  if (hit && hit.exp > now) return hit.user;
  const user = await env.DB.prepare('SELECT * FROM vp_users WHERE uuid = ?').bind(uuid).first();
  if (user) userCache.set(uuid, { user, exp: now + USER_TTL });
  return user;
}

function decodeBase64(str) {
  if (!str) return null;
  const b64 = str.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
  try {
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export async function handleWs(request, env) {
  if (request.headers.get('Upgrade') !== 'websocket') {
    return new Response('Expected WebSocket', { status: 426 });
  }

  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();

  const state = { user: null, bytes: 0, socket: null, server };
  const early = decodeBase64(request.headers.get('sec-websocket-protocol') || '');

  flow(server, env, state, early).catch(() => {});

  return new Response(null, { status: 101, webSocket: client });
}

async function flow(server, env, state, early) {
  let writer = null;
  try {
    let buf = early && early.byteLength ? early : new Uint8Array(0);
    let parsed = parseVless(buf);
    while (!parsed) {
      if (buf.byteLength > 8192) throw new Error('bad vless header');
      const msg = toBytes(await readFirstMessage(server));
      const next = new Uint8Array(buf.byteLength + msg.byteLength);
      next.set(buf);
      next.set(msg, buf.byteLength);
      buf = next;
      parsed = parseVless(buf);
    }

    // Start the target connection and the user lookup at the same time.
    const userPromise = findUser(env, parsed.uuid);
    const socket = connect({ hostname: parsed.host, port: parsed.port });
    state.socket = socket;
    socket.opened.catch((e) => console.error('vless: connect failed', parsed.host, parsed.port, e && e.message));

    const user = await userPromise;
    if (!isActive(user)) throw new Error('inactive user');
    state.user = user;

    writer = socket.writable.getWriter();

    const limit = user.quota_bytes > 0 ? user.quota_bytes - user.used_bytes : Infinity;

    const overLimit = () => state.bytes >= limit;

    const sendToSocket = async (chunk) => {
      if (overLimit()) throw new Error('quota');
      await writer.write(chunk);
      state.bytes += chunk.byteLength;
      if (overLimit()) throw new Error('quota');
    };

    server.send(new Uint8Array([parsed.version, 0]));

    if (parsed.rest.byteLength > 0) {
      await sendToSocket(parsed.rest);
    }

    let queue = Promise.resolve();
    server.addEventListener('message', (ev) => {
      const chunk = toBytes(ev.data);
      if (!chunk.byteLength) return;
      queue = queue.then(() => sendToSocket(chunk)).catch(() => {
        try {
          server.close();
        } catch {}
        try {
          socket.close();
        } catch {}
      });
    });

    server.addEventListener('close', () => {
      queue.then(() => writer.close()).catch(() => {});
      try {
        socket.close();
      } catch {}
    });
    server.addEventListener('error', () => {
      try {
        socket.close();
      } catch {}
    });

    const reader = socket.readable.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || !value.byteLength) continue;
      if (overLimit()) break;
      state.bytes += value.byteLength;
      server.send(value);
      if (overLimit()) break;
    }
  } catch (e) {
    if (e && e.message && e.message !== 'closed' && e.message !== 'Stream was cancelled.') console.error('vless: flow error', e.message);
  } finally {
    try {
      if (writer) writer.close().catch(() => {});
    } catch {}
    try {
      if (state.socket) state.socket.close();
    } catch {}
    try {
      server.close();
    } catch {}
    if (state.user && state.bytes > 0) {
      try {
        await env.DB.prepare('UPDATE vp_users SET used_bytes = used_bytes + ? WHERE id = ?')
          .bind(state.bytes, state.user.id)
          .run();
      } catch {}
      userCache.delete(state.user.uuid);
    }
  }
}
