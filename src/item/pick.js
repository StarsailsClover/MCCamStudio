/* CPU 体素拾取：射线 → AABB → Amanatides-Woo 步进
 * 比 GPU picking 少一个 pass，而且直接给到 (体素, 进入面)
 */
//    GitHub@StarsailsClover

export function pick(grid, o, d) {
  const { w, h, d: dep } = grid;
  const bmin = [0, 0, 0], bmax = [w, h, dep];
  let tmin = -Infinity, tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < bmin[i] || o[i] > bmax[i]) return null;
      continue;
    }
    const inv = 1 / d[i];
    let t1 = (bmin[i] - o[i]) * inv, t2 = (bmax[i] - o[i]) * inv;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  if (tmax < 0) return null;
  const t0 = Math.max(tmin, 0);
  const p = [o[0] + d[0] * t0, o[1] + d[1] * t0, o[2] + d[2] * t0];
  const step = [0, 0, 0], tMax = [0, 0, 0], tDelta = [0, 0, 0];
  const cell = [0, 0, 0];
  const size = [w, h, dep];
  for (let i = 0; i < 3; i++) {
    cell[i] = Math.min(size[i] - 1, Math.max(0, Math.floor(p[i])));
    if (Math.abs(d[i]) < 1e-9) { step[i] = 0; tMax[i] = Infinity; tDelta[i] = Infinity; continue; }
    step[i] = d[i] > 0 ? 1 : -1;
    const next = step[i] > 0 ? cell[i] + 1 : cell[i];
    tMax[i] = t0 + (next - p[i]) / d[i];
    tDelta[i] = Math.abs(1 / d[i]);
  }

  /* 进入面：沿 +X 走进去，看到的是西面（-X） */
  const entryFace = (axis, s) => (axis === 0 ? (s > 0 ? 1 : 0) : axis === 1 ? (s > 0 ? 3 : 2) : (s > 0 ? 5 : 4));
  let face = -1;
  for (let guard = 0; guard < 256; guard++) {
    if (grid.solid(cell[0], cell[1], cell[2])) return { x: cell[0], y: cell[1], z: cell[2], face };
    /* 下一步走最靠近的轴 */
    let axis = 0;
    if (tMax[1] < tMax[axis]) axis = 1;
    if (tMax[2] < tMax[axis]) axis = 2;
    if (!isFinite(tMax[axis])) return null;
    cell[axis] += step[axis];
    face = entryFace(axis, step[axis]);
    tMax[axis] += tDelta[axis];
    if (cell[axis] < 0 || cell[axis] >= size[axis]) return null;
  }
  return null;
}
