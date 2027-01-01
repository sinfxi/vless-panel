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

const DOH_URLS = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/dns-query'];

async function resolveDns(query) {
  for (const url of DOH_URLS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/dns-message', accept: 'application/dns-message' },
        body: query,
      });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    } catch {}
  }
  return null;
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
    let socket = null;
    if (parsed.cmd === 1) {
      if (parsed.port === 25) throw new Error('tcp port 25 is prohibited by Cloudflare');
      socket = connect({ hostname: parsed.host, port: parsed.port });
      state.socket = socket;
      socket.opened.catch((e) => console.error('vless: connect failed', parsed.host, parsed.port, e && e.message));
    }

    const user = await userPromise;
    if (!isActive(user)) throw new Error('inactive user');
    state.user = user;

    const limit = user.quota_bytes > 0 ? user.quota_bytes - user.used_bytes : Infinity;

    const overLimit = () => state.bytes >= limit;

    // VLESS command 2 = UDP. Workers has no outbound UDP socket, so only DNS (port 53)
    // works, through DNS-over-HTTPS. UDP packets are prefixed with a 2-byte length.
    if (parsed.cmd === 2) {
      if (parsed.port !== 53) throw new Error('udp: only DNS port 53 is supported');
      server.send(new Uint8Array([parsed.version, 0]));

      let pending = parsed.rest;
      let queue = Promise.resolve();
      let closed = false;

      const stop = () => {
        if (closed) return;
        closed = true;
        try {
          server.close();
        } catch {}
      };

      const handlePacket = async (pkt) => {
        if (closed || overLimit()) return stop();
        const reply = await resolveDns(pkt);
        if (!reply || closed) return;
        if (overLimit()) return stop();
        state.bytes += reply.byteLength;
        const out = new Uint8Array(2 + reply.byteLength);
        out[0] = (reply.byteLength >> 8) & 0xff;
        out[1] = reply.byteLength & 0xff;
        out.set(reply, 2);
        try {
          server.send(out);
        } catch {}
        if (overLimit()) stop();
      };

      const drain = () => {
        while (pending.byteLength >= 2) {
          const len = (pending[0] << 8) | pending[1];
          if (!len) {
            pending = pending.subarray(2);
            continue;
          }
          if (pending.byteLength < 2 + len) break;
          const pkt = pending.slice(2, 2 + len);
          pending = pending.subarray(2 + len);
          state.bytes += pkt.byteLength;
          if (overLimit()) return stop();
          queue = queue.then(() => handlePacket(pkt)).catch(() => {});
        }
      };

      server.addEventListener('message', (ev) => {
        const chunk = toBytes(ev.data);
        if (!chunk.byteLength || closed) return;
        const next = new Uint8Array(pending.byteLength + chunk.byteLength);
        next.set(pending);
        next.set(chunk, pending.byteLength);
        pending = next;
        drain();
      });
      server.addEventListener('error', stop);

      drain();
      if (!closed) {
        await new Promise((resolve) => {
          server.addEventListener('close', resolve, { once: true });
          server.addEventListener('error', resolve, { once: true });
        });
      }
      await queue;
      return;
    }

    writer = socket.writable.getWriter();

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
