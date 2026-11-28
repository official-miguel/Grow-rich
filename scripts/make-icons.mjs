// Renders public/icon.svg's artwork to the PNG sizes installable web apps need (Chrome/Edge want 192 + 512,
// iOS wants a 180px apple-touch-icon). No dependencies: pure maths + zlib. Run: node scripts/make-icons.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/icons");
mkdirSync(out, { recursive: true });

// Artwork in a 512 x 512 space (same numbers as icon.svg).
const BG = [0x0a, 0x0a, 0x0a]; // brand ink
const LIME = [0x32, 0xcd, 0x32]; // brand lime
const clamp01 = (v) => Math.min(1, Math.max(0, v));

function sample(x, y) {
  // returns [r,g,b] for one sub-pixel
  let c = BG.slice();
  const over = (rgb, a) => {
    c = c.map((v, i) => v * (1 - a) + rgb[i] * a);
  };
  const dx = x - 256;
  const dy = y - 256;
  const d = Math.hypot(dx, dy);
  if (Math.abs(d - 150) <= 18) over(LIME, 0.28); // faint ring
  // quarter arc from top (256,106) clockwise to right (406,256), round caps
  const ang = Math.atan2(dy, dx); // -PI/2 = top, 0 = right
  const onArc = Math.abs(d - 150) <= 18 && ang >= -Math.PI / 2 && ang <= 0;
  const cap = (cx, cy) => Math.hypot(x - cx, y - cy) <= 18;
  if (onArc || cap(256, 106) || cap(406, 256)) over(LIME, 1);
  if (d <= 34) over([255, 255, 255], 1); // centre dot
  return c;
}

function crcTable() {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
}
const T = crcTable();
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = T[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

function png(size) {
  const SS = 3; // 3x3 supersampling for smooth edges
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 3 + 1)] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) {
          const c = sample(((px + (sx + 0.5) / SS) / size) * 512, ((py + (sy + 0.5) / SS) / size) * 512);
          r += c[0]; g += c[1]; b += c[2];
        }
      const o = py * (size * 3 + 1) + 1 + px * 3;
      raw[o] = Math.round(r / (SS * SS));
      raw[o + 1] = Math.round(g / (SS * SS));
      raw[o + 2] = Math.round(b / (SS * SS));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["apple-touch-icon.png", 180]]) {
  writeFileSync(path.join(out, name), png(size));
  console.log("wrote", name);
}
