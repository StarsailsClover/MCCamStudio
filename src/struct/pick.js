/* 结构编辑的射线拾取（纯数学，node 可测）
 *
 *   rayFromView(vp, ndcX, ndcY) → { origin, dir }
 *     用渲染端同一份屏幕 VP（StructRenderer.view 的返回值）求逆反投影近/远平面点，保证和画面完全同口径
 *   pickVoxel(doc, origin, dir) → { x, y, z, normal, adjacent, distance } | null
 *     网格 DDA（Amanatides & Woo）：normal = 射线进入命中格时穿过的那面法线（指向外部，即放置格的偏移），
 *     adjacent = 命中格 + normal（给「在面上放方块」用，可能越界，由调用方判断）
 */
//    GitHub@StarsailsClover
import { mat4 } from '../item/render.js';

function unproject(vp, x, y, z) {
  const inv = mat4.invert(vp);
  if (!inv) return null;
  const ox = inv[0] * x + inv[4] * y + inv[8] * z + inv[12];
  const oy = inv[1] * x + inv[5] * y + inv[9] * z + inv[13];
  const oz = inv[2] * x + inv[6] * y + inv[10] * z + inv[14];
  const ow = inv[3] * x + inv[7] * y + inv[11] * z + inv[15] || 1;
  return [ox / ow, oy / ow, oz / ow];
}

/* ndc ∈ [-1,1]（y 向上，与 WebGL 一致） */
export function rayFromView(vp, ndcX, ndcY) {
  const a = unproject(vp, ndcX, ndcY, -1);
  const b = unproject(vp, ndcX, ndcY, 1);
  if (!a || !b) return null;
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  return { origin: a, dir: [dx / l, dy / l, dz / l] };
}

/* 射线穿过网格（0..size）的体素遍历。solid 可定制（默认任何非空气格都挡）。 */
export function pickVoxel(doc, origin, dir, { solid = (v) => v !== 0 } = {}) {
  const [sx, sy, sz] = doc.size;
  const lo = [0, 0, 0], hi = [sx, sy, sz];
  let t0 = 0, t1 = Infinity;
  let entryNormal = null;
  for (let i = 0; i < 3; i++) {
    const d = dir[i], o = origin[i];
    if (Math.abs(d) < 1e-12) {
      if (o < lo[i] || o > hi[i]) return null;
    } else {
      let ta = (lo[i] - o) / d, tb = (hi[i] - o) / d;
      if (ta > tb) { const tt = ta; ta = tb; tb = tt; }
      if (ta > t0) {
        t0 = ta;
        entryNormal = [0, 0, 0];
        entryNormal[i] = d > 0 ? -1 : 1;
      }
      if (tb < t1) t1 = tb;
      if (t0 > t1) return null;
    }
  }
  const tEnter = t0;
  const p = [origin[0] + dir[0] * (tEnter + 1e-6), origin[1] + dir[1] * (tEnter + 1e-6), origin[2] + dir[2] * (tEnter + 1e-6)];
  const cell = [
    Math.min(sx - 1, Math.max(0, Math.floor(p[0]))),
    Math.min(sy - 1, Math.max(0, Math.floor(p[1]))),
    Math.min(sz - 1, Math.max(0, Math.floor(p[2]))),
  ];
  const step = [dir[0] > 0 ? 1 : dir[0] < 0 ? -1 : 0, dir[1] > 0 ? 1 : dir[1] < 0 ? -1 : 0, dir[2] > 0 ? 1 : dir[2] < 0 ? -1 : 0];
  const tMax = [Infinity, Infinity, Infinity];
  const tDelta = [Infinity, Infinity, Infinity];
  for (let i = 0; i < 3; i++) {
    if (!step[i]) continue;
    tMax[i] = step[i] > 0 ? (cell[i] + 1 - origin[i]) / dir[i] : (cell[i] - origin[i]) / dir[i];
    tDelta[i] = 1 / Math.abs(dir[i]);
  }
  let normal = entryNormal;
  let t = tEnter;
  const limit = 4 * (sx + sy + sz) + 16;
  for (let iter = 0; iter < limit; iter++) {
    const [x, y, z] = cell;
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return null;
    const v = doc.blocks[(y * sz + z) * sx + x];
    if (solid(v, x, y, z)) {
      return {
        x, y, z,
        normal: normal ? normal.slice() : null,
        adjacent: normal ? [x + normal[0], y + normal[1], z + normal[2]] : null,
        distance: t,
      };
    }
    let axis = 0;
    if (tMax[1] < tMax[axis]) axis = 1;
    if (tMax[2] < tMax[axis]) axis = 2;
    if (!Number.isFinite(tMax[axis])) return null;
    t = tMax[axis];
    if (t > t1 + 1e-6) return null;
    tMax[axis] += tDelta[axis];
    cell[axis] += step[axis];
    normal = [0, 0, 0];
    normal[axis] = -step[axis];
  }
  return null;
}