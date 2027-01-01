import { hex } from './util.js';
const dec = new TextDecoder();

/* ---------------- VLESS over WebSocket ---------------- */

export function formatUuid(bytes) {
  const h = hex(bytes);
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}

export function toBytes(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Uint8Array(0);
}

export function parseVless(buf) {
  if (buf.length < 24) return null;
  const version = buf[0];
  const uuid = formatUuid(buf.subarray(1, 17));
  const optLen = buf[17];
  let off = 18 + optLen;
  if (off + 4 > buf.length) return null;
  const cmd = buf[off];
  off += 1;
  if (cmd !== 1 && cmd !== 2) return null; // 1 = TCP, 2 = UDP
  const port = (buf[off] << 8) | buf[off + 1];
  off += 2;
  const atyp = buf[off];
  off += 1;
  let host = '';
  if (atyp === 1) {
    if (off + 4 > buf.length) return null;
    host = buf[off] + '.' + buf[off + 1] + '.' + buf[off + 2] + '.' + buf[off + 3];
    off += 4;
  } else if (atyp === 2) {
    if (off + 1 > buf.length) return null;
    const len = buf[off];
    off += 1;
    if (off + len > buf.length) return null;
    host = dec.decode(buf.subarray(off, off + len));
    off += len;
  } else if (atyp === 3) {
    if (off + 16 > buf.length) return null;
    const parts = [];
    for (let i = 0; i < 8; i++) parts.push(((buf[off + i * 2] << 8) | buf[off + i * 2 + 1]).toString(16));
    host = parts.join(':');
    off += 16;
  } else {
    return null;
  }
  if (!host || !port) return null;
  return { version, uuid, cmd, host, port, rest: buf.subarray(off) };
}

export function readFirstMessage(server) {
  return new Promise((resolve, reject) => {
    const onMsg = (ev) => {
      server.removeEventListener('message', onMsg);
      server.removeEventListener('close', onClose);
      resolve(ev.data);
    };
    const onClose = () => {
      server.removeEventListener('message', onMsg);
      server.removeEventListener('close', onClose);
      reject(new Error('closed'));
    };
    server.addEventListener('message', onMsg);
    server.addEventListener('close', onClose);
  });
}

