/* 直接取自 TNPmeme/src/lib/lid.js（眼睑 / 睫毛 / 虹膜面板）。
 *
 * 这份文件不是“按 TNPmeme 思路重写”，而是原实现的搬运：
 * - eyesOf / autoLid / autoLash / lashStrip / lidQuads / irisOffsets / irisQuads
 *   的函数体、常量、注释都保留；
 * - 唯一改动是顶点第 7 个分量 part：TNPmeme 的 1 固定代表头，
 *   MCCS 的骨索引里头是 BONE_INDEX.head（0），所以这里写 HEAD。
 *
 * MCCS 的贴图布局和 TNPmeme 不同（MCCS 把虹膜/眼皮画进 64×64 的 decal），
 * 所以 UV / z 的适配放在 faceLayers.js，不在这里改 TNPmeme 的几何公式。
 */
import { BONE_INDEX } from './charGeom.js';

const HEAD = BONE_INDEX.head;
const P = (x, y) => (y * 64 + x) * 4;
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function rowAvg(base, x, w, y) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = x; i < x + w; i++) {
    if (i < 0 || i > 63) continue;
    const k = P(i, y);
    if (base[k + 3] < 24) continue;
    r += base[k]; g += base[k + 1]; b += base[k + 2]; n++;
  }
  return n ? [r / n, g / n, b / n] : null;
}

/* 脸部左右对称轴：列 x 的镜像列是 23-x（人脸占 8..15） */
const mirror = (x, w) => 23 - x - w + 1;

/* 两只眼各自的框：由虹膜选框镜像得到（虹膜一般是一整只眼 2 texel 宽） */
export function eyesOf(eyeRect, irisRect) {
  // 眼窝固定 2 texel 宽；虹膜贴内眼角（用户标注：虹膜在内侧一列），两眼镜像
  const ew = Math.max(irisRect.w + 1, 2);
  const cx = eyeRect.x + eyeRect.w / 2 - 0.5;
  const a = { x: irisRect.x + irisRect.w - ew, y: eyeRect.y, w: ew, h: eyeRect.h };
  const b = { x: 2 * cx - (a.x + ew - 1), y: eyeRect.y, w: ew, h: eyeRect.h };
  return a.x <= b.x ? [a, b] : [b, a];
}

/* 眼皮色：只从眼睛下方那两行（脸）取中位数。
   取上方或围一圈会被刘海 / 头发污染——闭眼时那块就会变成发色。 */
export function autoLid(base, eye) {
  const rows = [];
  for (let y = eye.y + eye.h; y <= Math.min(15, eye.y + eye.h + 1); y++) {
    const line = [];
    for (let x = Math.max(8, eye.x); x < Math.min(16, eye.x + eye.w); x++) {
      const k = P(x, y);
      if (base[k + 3] < 24) continue;
      line.push([base[k], base[k + 1], base[k + 2]]);
    }
    if (line.length) rows.push(...line);
  }
  if (!rows.length) return [232, 205, 186];
  const med = [0, 1, 2].map((i) => {
    const v = rows.map((c) => c[i]).sort((a, b2) => a - b2);
    return v[Math.floor(v.length / 2)];
  });
  // 采到嘴唇 / 胡子这种很暗的行就退回眼睛两侧的皮肤
  if (lum(med) < 90) {
    const side = [];
    for (let y = eye.y; y < eye.y + eye.h; y++) {
      for (const x of [Math.max(8, eye.x - 1), Math.min(15, eye.x + eye.w)]) {
        const k = P(x, y);
        if (base[k + 3] < 24) continue;
        side.push([base[k], base[k + 1], base[k + 2]]);
      }
    }
    if (side.length) {
      return [0, 1, 2].map((i) => side.reduce((s, c) => s + c[i], 0) / side.length);
    }
  }
  return med;
}

/* 睫毛行：优先找“一条细线”（比眼皮暗、上面一行不暗）；找不到退回眼皮压暗 */
export function autoLash(base, eyes, lid) {
  const L = lid || autoLid(base, eyes[0]);
  const floor = lum(L) * 0.74;
  const rowL = (y) => {
    const a = rowAvg(base, eyes[0].x, eyes[0].w, y), b = rowAvg(base, eyes[1].x, eyes[1].w, y);
    if (!a || !b) return null;
    return { c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], l: lum([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]) };
  };
  const eye = eyes[0];
  for (let y = eye.y - 1; y >= Math.max(8, eye.y - 3); y--) {
    const cur = rowL(y), up = rowL(y - 1);
    if (!cur || cur.l >= floor) continue;
    if (up && up.l < floor) break;        // 上面也暗 = 一整片头发
    return { y, h: 1, color: cur.c, src: 'reserved' };
  }
  return { y: Math.max(8, eye.y - 1), h: 1, color: mix(L, [44, 34, 36], 0.7), src: 'derived' };
}

/* 把两只眼的睫毛像素取出来（4×1：左眼 2 + 右眼 2），移动时用真像素，不是另画一条 */
export function lashStrip(base, eyes, y) {
  const out = new Uint8Array(4 * 4);
  eyes.forEach((e, i) => {
    for (let k = 0; k < 2; k++) {
      const sx = Math.min(63, e.x + k);
      const s = P(sx, Math.max(0, Math.min(63, y)));
      const d = (i * 2 + k) * 4;
      out[d] = base[s]; out[d + 1] = base[s + 1]; out[d + 2] = base[s + 2]; out[d + 3] = 255;
    }
  });
  return out;
}

/* 一段竖直条带 → 两个三角形（head-local，正面朝 +Z，part=HEAD 跟头一起转） */
function strip(x0, x1, vTop, vBot, z, u0 = 0, u1 = 0, va = 0.5, vb = 0.5) {
  const Y = (v) => 40 - v;
  const y0 = Y(vTop), y1 = Y(vBot);
  const A = [x0, y0, u0, va], B = [x1, y0, u1, va], C = [x1, y1, u1, vb], D = [x0, y1, u0, vb];
  const out = [];
  const pushV = (q) => out.push(q[0], q[1], z, q[2], q[3], 0.8, HEAD, 0);
  for (const q of [A, B, C, A, C, D]) pushV(q);
  return out;
}

/* mode:
   brow   —— 眉毛整条往下掉，它让出的那一行换成皮肤色（采样值 / 手动值）
   merged —— 眉毛与睫毛视为重合，从眼睛上沿才开始滑（皮肤原样不动） */
export function lidQuads(eyes, pL, pR, lash, thick, mode = 'brow') {
  const z = 4 + (thick || 0) + 0.035;
  const lid = [], lashV = [];
  const build = (e, p, u0, u1) => {
    const home = mode === 'brow' ? lash.y : e.y;          // 睫毛的起始行
    const vEnd = e.y + e.h - lash.h;
    const lashTop = home + (vEnd - home) * p;
    const coverTop = home;                                 // 让出来的地方补皮肤
    if (lashTop > coverTop + 1e-4) lid.push(...strip(e.x - 12, e.x + e.w - 12, coverTop, lashTop, z));
    lashV.push(...strip(e.x - 12, e.x + e.w - 12, lashTop, lashTop + lash.h, z + 0.004, u0, u1));
  };
  build(eyes[0], pL, 0, 0.5);
  build(eyes[1], pR, 0.5, 1);
  return { lid: new Float32Array(lid), lash: new Float32Array(lashV) };
}

/* 虹膜偏移（单位 texel）：lock=true 时两眼同向平移、间距恒等于皮肤原值；
   lock=false 时两眼反向（会聚/散开），间距随眼动变化 */
export function irisOffsets(eyes, iris, p, lock = true, gap = 0) {
  const room = Math.max(0, eyes[0].w - iris.w);
  const s = (p - 0.5) * room;                   // 两眼同向平移，p=0.5 → 皮肤原位
  const g = lock ? 0 : Math.max(0, gap);        // 解锁后可手动加宽间距（texel，静止常量）
  return { L: s - g / 2, R: s + g / 2 };
}

/* 虹膜 3D 面板：贴在脸面上、按 p/q 做亚像素平移（1 texel = 1 单位） */
export function irisQuads(eyes, iris, p, q, thick, vRange = 0.55, lock = true, gap = 0) {
  const z = 4 + (thick || 0) + 0.03;
  const V = [];
  const offL = iris.x - eyes[0].x;
  const offR = eyes[1].w - iris.w - offL;
  const D = irisOffsets(eyes, iris, p, lock, gap);
  eyes.forEach((e, i) => {
    const base = i === 0 ? offL : offR;
    const dx = i === 0 ? D.L : D.R;
    const dy = (q - 0.5) * vRange;
    const x0 = e.x - 12 + base + dx, x1 = x0 + iris.w;
    const v0 = iris.y + dy, v1 = v0 + iris.h;
    V.push(...strip(x0, x1, v0, v1, z, i === 0 ? 0 : 0.5, i === 0 ? 0.5 : 1, 0, 1));
  });
  return new Float32Array(V);
}
