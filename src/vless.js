import { isActive } from './util.js';
import { connect } from 'cloudflare:sockets';
import { parseVless, toBytes, readFirstMessage } from './vless-proto.js';

export async function handleWs(request, env) {
  if (request.headers.get('Upgrade') !== 'websocket') {
    return new Response('Expected WebSocket', { status: 426 });
  }

  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();

  const state = { user: null, bytes: 0, socket: null, server };

  flow(server, env, state).catch(() => {});

  return new Response(null, { status: 101, webSocket: client });
}

async function flow(server, env, state) {
  let writer = null;
  try {
    const first = toBytes(await readFirstMessage(server));
    const parsed = parseVless(first);
    if (!parsed) throw new Error('bad vless header');

    const user = await env.DB.prepare('SELECT * FROM vp_users WHERE uuid = ?').bind(parsed.uuid).first();
    if (!isActive(user)) throw new Error('inactive user');
    state.user = user;

    const socket = connect({ hostname: parsed.host, port: parsed.port });
    state.socket = socket;
    socket.opened.catch((e) => console.error('vless: connect failed', parsed.host, parsed.port, e && e.message));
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
      await sendToSocket(parsed.rest.slice());
    }

    let queue = Promise.resolve();
    server.addEventListener('message', (ev) => {
      const chunk = toBytes(ev.data);
      if (!chunk.byteLength) return;
      queue = queue.then(() => sendToSocket(chunk.slice())).catch(() => {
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
    }
  }
}

