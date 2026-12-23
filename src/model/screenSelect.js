/* ModelStudio B5-2 · 屏幕空间框选与枢轴点吸附（纯函数、node 可测）
 *
 * 口径：
 *   - 框选用立方体 8 个世界角点（含 inflate、组/立方体旋转与父链矩阵）投影后的屏幕 AABB；
 *     与框选矩形相交即选中，跳过 hidden（含隐藏组内）；
 *   - 枢轴吸附在每个可见立方体的 8 个角点里找离指针投影最近的点（<= maxPx），
 *     命中后返回该角点的模型空间坐标，供 moveSelectionPivot 直接使用。
 */
//    GitHub@StarsailsClover

import { modelMatrices } from './transform.js';
import { solidBox } from './mesh.js';
import { projectPoint } from './render.js';

export function projectWorld(info, p, w, h) {
  const [x, y, ww] = projectPoint(info, p, w, h);
  return { x, y, w: ww };
}

/* 单个立方体 8 个世界角点（按 matrix 变换后） */
export function cubeWorldCorners(entry) {
  const { from, to } = solidBox(entry.cube);
  const xs = [from[0], to[0]], ys = [from[1], to[1]], zs = [from[2], to[2]];
  const m = entry.matrix;
  const out = [];
  for (const x of xs) for (const y of ys) for (const z of zs) {
    out.push([
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ]);
  }
  return out;
}

/* 立方体投影后的屏幕 AABB；全部角点在相机背后（w<=0）时返回 null */
export function cubeScreenRect(entry, info, w, h) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let anyFront = false;
  for (const p of cubeWorldCorners(entry)) {
    const q = projectPoint(info, p, w, h);
    if (!Number.isFinite(q[0]) || !Number.isFinite(q[1]) || (q[2] || 0) <= 0) continue;
    anyFront = true;
    if (q[0] < minX) minX = q[0]; if (q[0] > maxX) maxX = q[0];
    if (q[1] < minY) minY = q[1]; if (q[1] > maxY) maxY = q[1];
  }
  return anyFront ? { minX, minY, maxX, maxY } : null;
}

const normRect = (r) => ({
  x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1),
  x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1),
});

const rectsIntersect = (a, b) => a.minX <= b.x1 && a.maxX >= b.x0 && a.minY <= b.y1 && a.maxY >= b.y0;

/* 屏幕矩形框选：返回命中立方体 uuid 数组（按 outliner 顺序，不重复） */
export function marqueeSelectCubes(doc, info, w, h, rect) {
  if (!doc || !info || !rect || w <= 0 || h <= 0) return [];
  const r = normRect(rect);
  if (r.x1 - r.x0 < 0.5 || r.y1 - r.y0 < 0.5) return [];
  const out = [];
  const seen = new Set();
  for (const entry of modelMatrices(doc)) {
    if (entry.hidden) continue;
    const uuid = entry.cube?.uuid;
    if (!uuid || seen.has(uuid)) continue;
    const box = cubeScreenRect(entry, info, w, h);
    if (box && rectsIntersect(box, r)) { seen.add(uuid); out.push(uuid); }
  }
  return out;
}

/* 返回当前可见立方体的所有屏幕角点候选：{ point:[x,y,z], screen:[x,y], uuid, corner } */
export function snapCornerCandidates(doc, info, w, h) {
  const out = [];
  if (!doc || !info) return out;
  for (const entry of modelMatrices(doc)) {
    if (entry.hidden) continue;
    const corners = cubeWorldCorners(entry);
    for (let i = 0; i < corners.length; i++) {
      const q = projectPoint(info, corners[i], w, h);
      if (!Number.isFinite(q[0]) || !Number.isFinite(q[1]) || (q[2] || 0) <= 0) continue;
      out.push({ point: corners[i], screen: [q[0], q[1]], uuid: entry.cube?.uuid || null, corner: i });
    }
  }
  return out;
}

/* 枢轴吸附：worldPoint 投影到屏幕后，在 maxPx 像素内找最近的可见立方体角点 */
export function snapPointNear(doc, info, w, h, worldPoint, maxPx = 10) {
  if (!worldPoint || !info || !doc) return null;
  const p = projectPoint(info, worldPoint, w, h);
  if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || (p[2] || 0) <= 0) return null;
  let best = null, bestD = maxPx;
  for (const c of snapCornerCandidates(doc, info, w, h)) {
    const d = Math.hypot(c.screen[0] - p[0], c.screen[1] - p[1]);
    if (d <= bestD) { bestD = d; best = c; }
  }
  return best;
}
