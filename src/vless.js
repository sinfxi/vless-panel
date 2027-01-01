import { isActive } from './util.js';
import { connect } from 'cloudflare:sockets';
import { parseVless, toBytes, readFirstMessage } from './vless-proto.js';
import { parseTrojan, parseTrojanUdp, trojanHash } from './trojan-proto.js';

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

export async function handleWs(request, env, gate) {
  if (request.headers.get('Upgrade') !== 'websocket') {
    return new Response('Expected WebSocket', { status: 426 });
  }

  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();

  const state = { user: null, bytes: 0, socket: null, server, stopped: false };
  state.stop = () => {
    if (state.stopped) return;
    state.stopped = true;
    try { server.close(1000, 'disabled'); } catch {}
    try { if (state.socket) state.socket.close(); } catch {}
  };

  const early = decodeBase64(request.headers.get('sec-websocket-protocol') || '');

  flow(server, env, state, early, gate).catch(() => {});

  return new Response(null, { status: 101, webSocket: client });
}

async function flow(server, env, state, early, gate) {
  let writer = null;
  try {
    let buf = early && early.byteLength ? early : new Uint8Array(0);
    let kind = null;
    let parsed = null;
    while (!parsed) {
      if (buf.byteLength > 0) {
        // VLESS starts with version 0x00; Trojan starts with an ASCII hex hash.
        kind = buf[0] === 0 ? 'vless' : 'trojan';
        parsed = kind === 'vless' ? parseVless(buf) : parseTrojan(buf);
      }
      if (parsed) break;
      if (buf.byteLength > 8192) throw new Error('bad ' + (kind || 'proxy') + ' header');
      const msg = toBytes(await readFirstMessage(server));
      const next = new Uint8Array(buf.byteLength + msg.byteLength);
      next.set(buf);
      next.set(msg, buf.byteLength);
      buf = next;
    }

    if (kind === 'trojan' && parsed.cmd !== 1 && parsed.cmd !== 3) throw new Error('unsupported trojan command');

    // Start the target connection and the user lookup at the same time.
    const userPromise = kind === 'vless' ? Promise.resolve(gate.findVless(parsed.uuid)) : Promise.resolve(gate.findTrojan(parsed.hash));
    let socket = null;
    if (parsed.cmd === 1) {
      if (parsed.port === 25) throw new Error('tcp port 25 is prohibited by Cloudflare');
      socket = connect({ hostname: parsed.host, port: parsed.port });
      state.socket = socket;
      socket.opened.catch((e) => console.error('proxy: connect failed', parsed.host, parsed.port, e && e.message));
    }

    const user = await userPromise;
    if (!isActive(user)) throw new Error('inactive user');
    state.user = user;

    const limit = user.quota_bytes > 0 ? user.quota_bytes - user.used_bytes : Infinity;
    const overLimit = () => state.bytes >= limit;

    // Re-check the user while data flows, so an open connection closes soon after the
    // user is disabled, expired or out of quota. The Gate holds the current state and
    // is updated by the API on every change. The check is cheap (in-memory), so it
    // runs on every chunk and packet.
    const stillActive = async () => {
      if (!gate || !(await gate.check(user.id, state))) {
        console.log('proxy: closing inactive user or over quota', user.id);
        try { server.close(1000, 'disabled'); } catch {}
        return false;
      }
      return true;
    };

    if (gate) {
      gate.attach(user.id, state);
    }

    // VLESS command 2 = UDP. Workers has no outbound UDP socket, so only DNS (port 53)
    // works, through DNS-over-HTTPS. UDP packets are prefixed with a 2-byte length.
    if (kind === 'vless' && parsed.cmd === 2) {
      if (parsed.port !== 53) throw new Error('udp: only DNS port 53 is supported');
      server.send(new Uint8Array([parsed.version, 0]));

      let pending = parsed.rest;
      let queue = Promise.resolve();
      let closed = false;

      const stop = () => {
        if (closed) return;
        closed = true;
        try { server.close(); } catch {}
        try { if (state.socket) state.socket.close(); } catch {}
      };

      const handlePacket = async (pkt) => {
        if (closed || overLimit() || !(await stillActive())) return stop();
        const reply = await resolveDns(pkt);
        if (!reply || closed) return;
        if (overLimit() || !(await stillActive())) return stop();
        state.bytes += reply.byteLength;
        const out = new Uint8Array(2 + reply.byteLength);
        out[0] = (reply.byteLength >> 8) & 0xff;
        out[1] = reply.byteLength & 0xff;
        out.set(reply, 2);
        try { server.send(out); } catch {}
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

    // Trojan command 3 = UDP. Same DNS-only limit. Each packet has its own address header.
    if (kind === 'trojan' && parsed.cmd === 3) {
      let pending = parsed.rest;
      let queue = Promise.resolve();
      let closed = false;

      const stop = () => {
        if (closed) return;
        closed = true;
        try { server.close(); } catch {}
        try { if (state.socket) state.socket.close(); } catch {}
      };

      const handlePacket = async (frame) => {
        if (closed || overLimit() || !(await stillActive())) return stop();
        const reply = await resolveDns(frame.payload);
        if (!reply || closed) return;
        if (overLimit() || !(await stillActive())) return stop();
        state.bytes += reply.byteLength;
        const out = new Uint8Array(frame.addrHeader.byteLength + 4 + reply.byteLength);
        out.set(frame.addrHeader, 0);
        const h = frame.addrHeader.byteLength;
        out[h] = (reply.byteLength >> 8) & 0xff;
        out[h + 1] = reply.byteLength & 0xff;
        out[h + 2] = 0x0d;
        out[h + 3] = 0x0a;
        out.set(reply, h + 4);
        try { server.send(out); } catch {}
        if (overLimit()) stop();
      };

      const drain = () => {
        while (pending.byteLength >= 1 && !closed) {
          const frame = parseTrojanUdp(pending);
          if (!frame) break;
          pending = pending.subarray(frame.end);
          state.bytes += frame.payload.byteLength;
          if (overLimit()) return stop();
          if (frame.port !== 53) {
            console.error('trojan: udp only DNS port 53 is supported');
            continue;
          }
          if (!frame.payload.byteLength) continue;
          queue = queue.then(() => handlePacket(frame)).catch(() => {});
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

    if (parsed.cmd !== 1) throw new Error('unsupported command');

    writer = socket.writable.getWriter();

    const sendToSocket = async (chunk) => {
      if (overLimit()) throw new Error('quota');
      if (!(await stillActive())) throw new Error('inactive user');
      await writer.write(chunk);
      state.bytes += chunk.byteLength;
      if (overLimit()) throw new Error('quota');
    };

    // VLESS sends a 2-byte response header; Trojan does not.
    if (kind === 'vless') server.send(new Uint8Array([parsed.version, 0]));

    if (parsed.rest.byteLength > 0) {
      await sendToSocket(parsed.rest);
    }

    let queue = Promise.resolve();
    server.addEventListener('message', (ev) => {
      const chunk = toBytes(ev.data);
      if (!chunk.byteLength) return;
      queue = queue.then(() => sendToSocket(chunk)).catch(() => {
        try { server.close(); } catch {}
        try { socket.close(); } catch {}
      });
    });

    server.addEventListener('close', () => {
      queue.then(() => writer.close()).catch(() => {});
      try { socket.close(); } catch {}
    });
    server.addEventListener('error', () => {
      try { socket.close(); } catch {}
    });

    const reader = socket.readable.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || !value.byteLength) continue;
      if (overLimit()) break;
      if (!(await stillActive())) break;
      state.bytes += value.byteLength;
      server.send(value);
      if (overLimit()) break;
    }
  } catch (e) {
    if (e && e.message && e.message !== 'closed' && e.message !== 'Stream was cancelled.') console.error('proxy: flow error', e.message);
  } finally {
    try { if (writer) writer.close().catch(() => {}); } catch {}
    try { if (state.socket) state.socket.close(); } catch {}
    try { server.close(); } catch {}
    if (gate && state.user) gate.detach(state.user.id, state);
    if (state.user && state.bytes > 0) {
      try {
        await env.DB.prepare('UPDATE vp_users SET used_bytes = used_bytes + ? WHERE id = ?')
          .bind(state.bytes, state.user.id)
          .run();
      } catch {}
      if (gate) {
        try { await gate.addUsed(state.user.id, state.bytes); } catch {}
      }
    }
  }
}
