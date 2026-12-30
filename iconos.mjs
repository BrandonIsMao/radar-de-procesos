// Genera los iconos PNG (radar) sin dependencias: node iconos.mjs
import * as zlib from 'node:zlib';
import { writeFileSync } from 'node:fs';
const { deflateSync } = zlib;
const crc = zlib.crc32 ?? ((b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; });
const bloque = (t, d) => { const x = Buffer.concat([Buffer.from(t), d]), b = Buffer.alloc(8 + x.length); b.writeUInt32BE(d.length); x.copy(b, 4); b.writeUInt32BE(crc(x) >>> 0, 4 + x.length); return b; };
function color(x, y) {
  const r = Math.hypot(x, y), a = Math.atan2(-y, x);
  if (Math.hypot(x - 0.2, y + 0.22) < 0.075) return [255, 196, 87];
  if ([0.18, 0.34, 0.5].some((q) => Math.abs(r - q * 1.16) < 0.021) || r < 0.045) return [226, 243, 234];
  if (r < 0.58 && a > 0.35 && a < 1.35) return [32, 142, 103];
  return [11, 84, 59];
}
for (const n of [192, 512]) {
  const filas = Buffer.alloc(n * (n * 3 + 1)), S = 3;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const s = [0, 0, 0];
    for (let u = 0; u < S; u++) for (let v = 0; v < S; v++) color(((i + (u + .5) / S) / n - .5) * 1.5, ((j + (v + .5) / S) / n - .5) * 1.5).forEach((c, k) => (s[k] += c));
    s.forEach((c, k) => (filas[j * (n * 3 + 1) + 1 + i * 3 + k] = c / S / S));
  }
  const h = Buffer.alloc(13); h.writeUInt32BE(n); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = 2;
  writeFileSync(new URL(`web/icono-${n}.png`, import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloque('IHDR', h), bloque('IDAT', deflateSync(filas)), bloque('IEND', Buffer.alloc(0))]));
}
