/* 标志复刻校验：把 src/brand/mark.js 的路径光栅化，和参考位图逐像素比
 *
 *   node scripts/brand-check.mjs [ref.png]
 *
 * 自带 PNG 解码（zlib + 过滤器）和扫描线填充，不引第三方依赖，
 * 这样这条检查在任何机器上都能跑，也不用把图片处理塞进构建链。
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import { MARK_VERTS, MARK_AREA, MARK_VIEWBOX } from '../src/brand/mark.js';

/* ── 最小 PNG 解码：8bit / RGB / RGBA / 灰度，非隔行 ── */
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a png');
  let p = 8, w = 0, h = 0, bit = 0, type = 0, idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const tag = buf.toString('ascii', p + 4, p + 8);
    const body = buf.subarray(p + 8, p + 8 + len);
    if (tag === 'IHDR') {
      w = body.readUInt32BE(0); h = body.readUInt32BE(4);
      bit = body[8]; type = body[9];
      if (body[12] !== 0) throw new Error('interlaced png unsupported');
    } else if (tag === 'IDAT') idat.push(body);
    else if (tag === 'IEND') break;
    p += 12 + len;
  }
  if (bit !== 8) throw new Error('only 8-bit png');
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[type];
  if (!ch) throw new Error('png color type ' + type);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = Buffer.alloc(h * stride);
  let q = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[q++];
    const line = raw.subarray(q, q + stride); q += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= ch ? prev[x - ch] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 255;
    }
  }
  return { w, h, ch, data: out };
}

/* ── 扫描线填充（4× 超采样后降采样），坐标与原图对齐 ── */
function rasterize(poly, size, ox, oy, ss = 4) {
  const W = size * ss;
  const mask = new Uint8Array(W * W);
  const P = poly.map(([x, y]) => [(x + ox) * ss, (y + oy) * ss]);
  let ymin = Infinity, ymax = -Infinity;
  for (const [, y] of P) { ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
  ymin = Math.max(0, Math.floor(ymin)); ymax = Math.min(W - 1, Math.ceil(ymax));
  for (let y = ymin; y <= ymax; y++) {
    const sy = y + 0.5;
    const xs = [];
    for (let i = 0; i < P.length; i++) {
      const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % P.length];
      if ((y1 <= sy && y2 > sy) || (y2 <= sy && y1 > sy)) {
        xs.push(x1 + ((sy - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const a = Math.max(0, Math.ceil(xs[i] - 0.5)), b = Math.min(W - 1, Math.floor(xs[i + 1] - 0.5));
      for (let x = a; x <= b; x++) mask[y * W + x] = 1;
    }
  }
  /* 降采样成 size×size 的二值图（覆盖率 >= 50% 记为实心） */
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let s = 0;
    for (let dy = 0; dy < ss; dy++) for (let dx = 0; dx < ss; dx++) s += mask[(y * ss + dy) * W + x * ss + dx];
    out[y * size + x] = s * 2 >= ss * ss ? 1 : 0;
  }
  return out;
}

const refPath = process.argv[2] || 'docs/assets/brand/ndbc-460.png';
const png = decodePng(fs.readFileSync(refPath));
const size = png.w;
const lum = new Uint8Array(size * size);
for (let i = 0; i < size * size; i++) {
  const o = i * png.ch;
  const v = png.ch >= 3 ? (png.data[o] * 0.299 + png.data[o + 1] * 0.587 + png.data[o + 2] * 0.114) : png.data[o];
  lum[i] = v < 128 ? 1 : 0;
}

/* 参考图里标志的中心：用黑色像素的包围盒中点 */
let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (lum[y * size + x]) {
  if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
}
const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;

/* 平移在 ±1.2px 内搜一次最优（原图本身不是严格居中的） */
let best = { iou: 0, dx: 0, dy: 0 };
for (let dx = -1.2; dx <= 1.21; dx += 0.3) for (let dy = -0.6; dy <= 0.61; dy += 0.3) {
  const m = rasterize(MARK_VERTS, size, cx + dx, cy + dy);
  let inter = 0, uni = 0;
  for (let i = 0; i < m.length; i++) { if (m[i] & lum[i]) inter++; if (m[i] | lum[i]) uni++; }
  const iou = inter / uni;
  if (iou > best.iou) best = { iou, dx, dy };
}

const refArea = lum.reduce((a, b) => a + b, 0);
const relErr = Math.abs(MARK_AREA - refArea) / refArea;
const pass = best.iou >= 0.97;
console.log(`标志轮廓：${MARK_VERTS.length} 顶点 · 面积 ${MARK_AREA.toFixed(0)} px²（参考 ${refArea} px²，偏差 ${(relErr * 100).toFixed(2)}%）`);
console.log(`viewBox：${MARK_VIEWBOX}`);
console.log(`对齐：dx=${best.dx.toFixed(1)} dy=${best.dy.toFixed(1)} · IoU ${best.iou.toFixed(4)}`);
console.log(pass ? '✓ 复刻通过（IoU >= 0.97）' : '✗ 复刻偏差过大');
process.exit(pass ? 0 : 1);
