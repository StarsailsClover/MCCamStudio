/* ModelDoc 视口拾取：世界射线 × 每个立方体的有向盒（OBB）
 * 把射线用立方体世界矩阵的逆变回局部空间，再做 slab 测试；
 * 仿射逆变换保持射线参数 t 不变，所以局部 t 就是世界 t。
 */
//    GitHub@StarsailsClover

import { mat4 } from '../item/render.js';
import { cubeBox } from './doc.js';
import { modelMatrices, transformPoint, transformDir, transformNormal } from './transform.js';

const AXIS_FACE = [
  [['west', 'east'], ['down', 'up'], ['north', 'south']],
];

export function rayBox(lo, ld, from, to) {
  let tmin = -Infinity, tmax = Infinity;
  let axis = -1, sign = 0;
  for (let i = 0; i < 3; i++) {
    const o = lo[i], d = ld[i];
    const a = from[i], b = to[i];
    if (Math.abs(d) < 1e-12) {
      if (o < a || o > b) return null;
      continue;
    }
    let t1 = (a - o) / d, t2 = (b - o) / d;
    let s = -1;                 // 进入面法线方向：-1 → 面朝负轴
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmax < 0) return null;
  return { t: tmin >= 0 ? tmin : tmax, axis, sign, inside: tmin < 0 };
}

/* ray: { o:[x,y,z], d:[x,y,z] }（d 不必归一）。返回最近命中或 null。
 * 命中：{ uuid, name, t, face, point:[x,y,z], normal:[x,y,z], distance } */
export function rayCubes(doc, ray) {
  const entries = modelMatrices(doc);
  let best = null;
  const origin = ray.o, dir = ray.d;
  const dlen = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  for (const { cube, matrix } of entries) {
    if (cube.visibility === false) continue;
    const inv = mat4.invert(matrix);
    if (!inv) continue;
    const lo = transformPoint(inv, origin);
    const ld = transformDir(inv, dir);
    const box = cubeBox(cube);
    const hit = rayBox(lo, ld, box.from, box.to);
    if (!hit) continue;
    if (best && hit.t >= best.t) continue;
    const localNormal = [0, 0, 0];
    if (hit.axis >= 0) localNormal[hit.axis] = hit.sign;
    const n = transformNormal(matrix, localNormal);
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    let face = '';
    if (hit.axis >= 0) face = AXIS_FACE[0][hit.axis][hit.sign > 0 ? 1 : 0];
    const point = [origin[0] + dir[0] * hit.t, origin[1] + dir[1] * hit.t, origin[2] + dir[2] * hit.t];
    best = {
      uuid: cube.uuid, name: cube.name, t: hit.t,
      distance: hit.t * dlen, face,
      point, normal: [n[0] / nl, n[1] / nl, n[2] / nl],
      local: lo.map((v, i) => v + ld[i] * hit.t),
    };
  }
  return best;
}