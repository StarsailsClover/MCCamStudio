/* 面部贴图检查：不开浏览器，直接跑 face.js 的像素逻辑，把若干表情帧放大拼图
 * 用法：node scripts/facecheck.mjs [out.png]
 * 判读：每格是 64×64 皮肤放大 6 倍；虹膜应随 gaze 上下位移，眨眼格的上眼睑应被眼皮色盖住。
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

/* ── 最小 PNG 读（8 位 RGB/RGBA，无隔行） ── */
function readPNG(file) {
  const b = fs.readFileSync(file);
  let p = 8, w = 0, h = 0, ct = 6;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p);
    const type = b.toString('ascii', p + 4, p + 8);
    const data = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const ch = ct === 6 ? 4 : ct === 2 ? 3 : 1;
  const stride = w * ch;
  const out = new Uint8Array(w * h * 4);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0;
      const up = prev[i];
      const c = i >= ch ? prev[i - ch] : 0;
      let v = line[i];
      if (ft === 1) v += a;
      else if (ft === 2) v += up;
      else if (ft === 3) v += (a + up) >> 1;
      else if (ft === 4) {
        const pp = a + up - c;
        const pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      cur[i] = v & 255;
    }
    for (let x = 0; x < w; x++) {
      for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] = k < ch ? cur[x * ch + k] : 255;
    }
    prev = cur;
  }
  return { w, h, data: out };
}

/* ── 最小 PNG 写（8 位 RGBA） ── */
let TBL;
function crc32(buf) {
  if (!TBL) {
    TBL = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      TBL[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = TBL[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}
function writePNG(file, w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  fs.writeFileSync(file, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

/* ── 主流程 ── */
const root = process.cwd();
const { createFaceRig, paintFace } = await import(pathToFileURL(path.join(root, 'src/lib/face.js')).href);
const OUT = process.argv[2] || 'out/face.png';
const SRC = path.join(root, 'public/skins/character.png');

const img = readPNG(SRC);
const base = new Uint8Array(64 * 64 * 4);
base.set(img.data.subarray(0, 64 * 64 * 4));

const rig = createFaceRig(base);
console.log("row", rig.row, "| eye", JSON.stringify(rig.eye), "| iris", JSON.stringify(rig.iris));
console.log('lid  ', rig.lid.map((v) => v.toFixed(2)).join(','));
console.log('sclera', rig.sclera.map((v) => v.toFixed(2)).join(','));

/* 关键帧：静止 / 上扫 / 下扫 / 横向左右 / 半闭 / 全闭 / 单眼显著上跳
 * 后五格是表情：嘴形（-1 难过 … 1 笑）和张嘴量，两个连续通道画的不是贴图 */
const frames = [
  ['base', null, 0, 0],
  ['gaze up', { x: 0, y: -1 }, 0, 0],
  ['gaze down', { x: 0, y: 1 }, 0, 0],
  ['gaze left', { x: -1, y: 0 }, 0, 0],
  ['gaze right', { x: 1, y: 0 }, 0, 0],
  ['blink 50%', null, 0.5, 0.5],
  ['blink full', null, 1, 1],
  ['seq L', null, 1, 0],
  ['palsy L up', { x: 0, y: 0, L: { x: 0, y: -1 }, R: { x: 0, y: 0 } }, 0, 0],
  ['gaze up + blink', { x: 0, y: -1 }, 0.6, 0.6],
  ['gaze right + blink L', { x: 1, y: 0 }, 1, 0],
  ['mouth: smile', null, 0, 0, 1, 0],
  ['mouth: sad', null, 0, 0, -1, 0],
  ['mouth: open', null, 0, 0, 0, 1],
  ['mouth: laugh', null, 0, 0, 1, 0.8],
  ['mouth: oh!', null, 0, 0, 0, 0.5],
  ['brow: angry', null, 0, 0, -0.5, 0.2, -1, 0],
  ['brow: worried', null, 0, 0, -1, 0, 1, 0],
  ['brow: raised', null, 0, 0, 0, 0.7, 0, 1],
  ['brow: angry + raised', null, 0, 0, -0.3, 0.3, -1, 1],
  ['smile + raised', null, 0, 0, 1, 0, 0, 1],
  ['laugh + brows', null, 0, 0, 1, 0.8, 0.15, 0.3],
  ['blink + angry', null, 1, 1, -0.5, 0.2, -1, 0],
  ['gaze up + worried', { x: 0, y: -1 }, 0, 0, -1, 0, 1, 0],
];

/* 只裁脸：整张皮肤放大到 6 倍也看不清 1 texel 的眼睛，直接取 UV (8,7)-(16,16) 这 8×9 */
const SCALE = 22, PAD = 8, COLS = 4;
const FX = 8, FY = 7, FW = 8, FH = 9;
const cellW = FW * SCALE, cellH = FH * SCALE;
const ROWS = Math.ceil(frames.length / COLS);
const W = COLS * (cellW + PAD) + PAD;
const H = ROWS * (cellH + PAD) + PAD;
const canvas = new Uint8Array(W * H * 4).fill(24);

frames.forEach(([name, gaze, bl, br, mo, op, br2, bh], i) => {
  const tex = paintFace(rig, gaze, bl, br, mo || 0, op || 0, br2 || 0, bh || 0);
  const cx = PAD + (i % COLS) * (cellW + PAD);
  const cy = PAD + Math.floor(i / COLS) * (cellH + PAD);
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const s = (((FY + ((y / SCALE) | 0)) * 64) + FX + ((x / SCALE) | 0)) * 4;
      const d = ((cy + y) * W + cx + x) * 4;
      canvas[d] = tex[s]; canvas[d + 1] = tex[s + 1]; canvas[d + 2] = tex[s + 2]; canvas[d + 3] = 255;
    }
  }
  console.log(String(i).padStart(2), name);
});

fs.mkdirSync(path.dirname(OUT), { recursive: true });
writePNG(OUT, W, H, canvas);
console.log('wrote', OUT, `${W}×${H}`, '(行序：从左到右，上到下)');
