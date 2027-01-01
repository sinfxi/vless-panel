import { hex, enc } from './util.js';

/* ---------------- Trojan over WebSocket ---------------- */

const dec = new TextDecoder();

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

// SHA-224 (Workers WebCrypto has no SHA-224, so it is done here).
export function sha224(msg) {
  const len = msg.length;
  const total = ((len + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 8, Math.floor(len / 0x20000000));
  dv.setUint32(total - 4, (len << 3) >>> 0);

  const H = new Uint32Array([0xc1059ed8, 0x367cd507, 0x3070dd17, 0xf70e5939, 0xffc00b31, 0x68581511, 0x64f98fa7, 0xbefa4fa4]);
  const W = new Uint32Array(64);

  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = W[i - 15];
      const y = W[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(28);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 7; i++) odv.setUint32(i * 4, H[i]);
  return out;
}

export function trojanHash(password) {
  return hex(sha224(enc.encode(password)));
}

function readHost(buf, off, atyp) {
  if (atyp === 1) {
    if (off + 4 > buf.length) return null;
    return { host: buf[off] + '.' + buf[off + 1] + '.' + buf[off + 2] + '.' + buf[off + 3], off: off + 4 };
  }
  if (atyp === 3) {
    if (off + 1 > buf.length) return null;
    const len = buf[off];
    if (off + 1 + len > buf.length) return null;
    return { host: dec.decode(buf.subarray(off + 1, off + 1 + len)), off: off + 1 + len };
  }
  if (atyp === 4) {
    if (off + 16 > buf.length) return null;
    const parts = [];
    for (let i = 0; i < 8; i++) parts.push(((buf[off + i * 2] << 8) | buf[off + i * 2 + 1]).toString(16));
    return { host: parts.join(':'), off: off + 16 };
  }
  return null;
}

// Trojan request header: 56 bytes hex(SHA224(password)) + CRLF + CMD + ATYP + ADDR + PORT + CRLF
export function parseTrojan(buf) {
  if (buf.length < 58) return null;
  let hash = '';
  for (let i = 0; i < 56; i++) {
    const c = buf[i];
    if (c >= 0x41 && c <= 0x46) return null;
    if (!((c >= 0x30 && c <= 0x39) || (c >= 0x61 && c <= 0x66))) return null;
    hash += String.fromCharCode(c);
  }
  if (buf[56] !== 0x0d || buf[57] !== 0x0a) return null;
  if (buf.length < 58 + 1 + 1) return null;
  const cmd = buf[58];
  const atyp = buf[59];
  const a = readHost(buf, 60, atyp);
  if (!a) return null;
  let off = a.off;
  if (off + 2 > buf.length) return null;
  const port = (buf[off] << 8) | buf[off + 1];
  off += 2;
  if (off + 2 > buf.length) return null;
  if (buf[off] !== 0x0d || buf[off + 1] !== 0x0a) return null;
  off += 2;
  // UDP associate may carry port 0 in the request header; real ports are per packet.
  if (!a.host || (cmd === 1 && !port)) return null;
  return { hash, cmd, host: a.host, port, rest: buf.subarray(off) };
}

// Trojan UDP packet: ATYP + ADDR + PORT + LEN(2) + CRLF + PAYLOAD. Returns null if more data is needed.
export function parseTrojanUdp(buf) {
  if (buf.length < 1) return null;
  const atyp = buf[0];
  const a = readHost(buf, 1, atyp);
  if (!a) return null;
  let off = a.off;
  if (off + 2 > buf.length) return null;
  const port = (buf[off] << 8) | buf[off + 1];
  off += 2;
  if (off + 4 > buf.length) return null;
  const len = (buf[off] << 8) | buf[off + 1];
  off += 2;
  if (buf[off] !== 0x0d || buf[off + 1] !== 0x0a) return null;
  off += 2;
  if (off + len > buf.length) return null;
  return {
    host: a.host,
    port,
    payload: buf.slice(off, off + len),
    addrHeader: buf.slice(0, off - 4),
    end: off + len,
  };
}
