/* 眼睑 / 睫毛：按 MC 皮肤的“预留睫毛行”模型做连续位移
   规则：睫毛条整条向下滑，滑过的区域被肤色（眼皮）覆盖；睁眼是反过程。
   位移发生在 3D 空间（头部正面平面之前一点点），所以不受 64×64 texel 量化限制。 */
const P = (x, y) => (y * 64 + x) * 4;
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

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

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/* 眼睛周围一圈像素（不含眼带本身）：找肤色 / 睫毛都在这圈里挑，避开嘴和胡子的深色块 */
function ringPixels(base, eye) {
  const out = [];
  for (let y = Math.max(8, eye.y - 3); y <= Math.min(15, eye.y + eye.h + 1); y++) {
    for (let x = Math.max(8, eye.x - 1); x <= Math.min(15, eye.x + eye.w); x++) {
      const inside = x >= eye.x && x < eye.x + eye.w && y >= eye.y && y < eye.y + eye.h;
      if (inside) continue;
      const k = P(x, y);
      if (base[k + 3] < 24) continue;
      out.push({ y, c: [base[k], base[k + 1], base[k + 2]] });
    }
  }
  return out;
}

/* 眼皮：取这圈里偏亮的那一半（皮肤），不用单一一行的均值，避免采到嘴 / 胡子 */
export function autoLid(base, eye) {
  const ring = ringPixels(base, eye);
  if (!ring.length) return [232, 205, 186];
  const sorted = [...ring].sort((a, b) => lum(b.c) - lum(a.c));
  const top = sorted.slice(0, Math.max(3, Math.round(sorted.length * 0.45)));
  const n = top.length;
  return [0, 1, 2].map((i) => top.reduce((s, p) => s + p.c[i], 0) / n);
}

/* 睫毛：优先找“一条细线”——比眼皮明显暗、且它上面一行不暗（说明不是一整片头发）。
   找不到（睫毛被刘海压住 / 皮肤没预留）就退回“眼皮压暗”。 */
export function autoLash(base, eye, lid) {
  const L = lid || autoLid(base, eye);
  const floor = lum(L) * 0.74;
  const rowL = (y) => {
    const c = rowAvg(base, eye.x, eye.w, y);
    return c ? { c, l: lum(c) } : null;
  };
  for (let y = eye.y - 1; y >= Math.max(8, eye.y - 3); y--) {
    const cur = rowL(y), up = rowL(y - 1);
    if (!cur || cur.l >= floor) continue;
    if (up && up.l < floor) break;            // 上面也是暗的 → 一整片头发，不是睫毛
    return { y, h: 1, color: cur.c, src: "reserved" };
  }
  return { y: Math.max(8, eye.y - 1), h: 0.6, color: mix(L, [44, 34, 36], 0.7), src: 'derived' };
}

/* 一段竖直条带 → 两个三角形（head-local，正面朝 +Z，part=1 跟头一起转） */
function strip(x0, x1, vTop, vBot, z) {
  const Y = (v) => 40 - v;
  const y0 = Y(vTop), y1 = Y(vBot);
  const V = [];
  const q = (ax, ay, bx, by, cx, cy) => {
    for (const [X, Yy] of [[ax, ay], [bx, by], [cx, cy]]) V.push(X, Yy, z, 0.5, 0.5, 0.8, 1, 0);
  };
  q(x0, y0, x1, y0, x1, y1);
  q(x0, y0, x1, y1, x0, y1);
  return V;
}

/* p=0 睁眼（睫毛停在眼睛上沿），p=1 闭眼（睫毛滑到眼睛最底部，上面全被肤色盖住）
   左右眼各占选区的一半，各自独立位移。 */
export function lidQuads(eye, pL, pR, lashH, thick) {
  const z = 4 + (thick || 0) + 0.035;
  const half = eye.w / 2;
  const build = (x0t, x1t, p) => {
    const x0 = x0t - 12, x1 = x1t - 12;
    const vTop = eye.y, vBot = eye.y + eye.h;
    const lashTop = vTop + Math.max(0, (eye.h - lashH) * p);
    const lashBot = Math.min(vBot, lashTop + lashH);
    return {
      lid: lashTop > vTop + 1e-4 ? strip(x0, x1, vTop, lashTop, z) : [],
      lash: p > 0 ? strip(x0, x1, lashTop, lashBot, z + 0.004) : [],
    };
  };
  const a = build(eye.x, eye.x + half, pL);
  const b = build(eye.x + half, eye.x + eye.w, pR);
  return {
    lid: new Float32Array([...a.lid, ...b.lid]),
    lash: new Float32Array([...a.lash, ...b.lash]),
  };
}
