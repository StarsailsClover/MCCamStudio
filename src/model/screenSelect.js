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

/* ── B5-5：自由套索 / 框选增删 ── */

const SEG_EPS = 1e-9;
const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const onSeg = (a, b, p) => {
  if (Math.abs(cross2(a, b, p)) > 1e-7) return false;
  return p[0] >= Math.min(a[0], b[0]) - SEG_EPS && p[0] <= Math.max(a[0], b[0]) + SEG_EPS
    && p[1] >= Math.min(a[1], b[1]) - SEG_EPS && p[1] <= Math.max(a[1], b[1]) + SEG_EPS;
};
const segsIntersect = (a, b, c, d) => {
  const o1 = cross2(a, b, c), o2 = cross2(a, b, d), o3 = cross2(c, d, a), o4 = cross2(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
  return (Math.abs(o1) <= 1e-7 && onSeg(a, b, c)) || (Math.abs(o2) <= 1e-7 && onSeg(a, b, d))
    || (Math.abs(o3) <= 1e-7 && onSeg(c, d, a)) || (Math.abs(o4) <= 1e-7 && onSeg(c, d, b));
};

/* 点是否在多边形内（奇偶规则，边界视为命中） */
export function pointInPolygon(pt, polygon) {
  if (!pt || !polygon || polygon.length < 3) return false;
  const x = pt[0], y = pt[1];
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[j], b = polygon[i];
    if (onSeg(a, b, pt)) return true;
    if ((a[1] > y) !== (b[1] > y)) {
      const xint = a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
      if (x < xint) inside = !inside;
    }
  }
  return inside;
}

const rectCorners = (r) => [[r.minX, r.minY], [r.maxX, r.minY], [r.maxX, r.maxY], [r.minX, r.maxY]];
const pointInRect = (p, r) => p[0] >= r.minX - SEG_EPS && p[0] <= r.maxX + SEG_EPS && p[1] >= r.minY - SEG_EPS && p[1] <= r.maxY + SEG_EPS;

/* 屏幕 AABB 与套索多边形是否相交（任一点在对方内、或边相交） */
export function rectPolygonOverlap(rect, polygon) {
  if (!rect || !polygon || polygon.length < 3) return false;
  for (const c of rectCorners(rect)) if (pointInPolygon(c, polygon)) return true;
  for (const p of polygon) if (pointInRect(p, rect)) return true;
  const rc = rectCorners(rect);
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    for (let k = 0; k < 4; k++) {
      if (segsIntersect(a, b, rc[k], rc[(k + 1) % 4])) return true;
    }
  }
  return false;
}

/* 自由套索选择：投影屏幕 AABB 与多边形相交即选中（按 outliner 顺序去重，跳过 hidden） */
export function lassoSelectCubes(doc, info, w, h, polygon) {
  if (!doc || !info || !polygon || polygon.length < 3 || w <= 0 || h <= 0) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of polygon) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return [];
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
  }
  if (maxX - minX < 0.5 && maxY - minY < 0.5) return [];
  const out = [];
  const seen = new Set();
  for (const entry of modelMatrices(doc)) {
    if (entry.hidden) continue;
    const uuid = entry.cube?.uuid;
    if (!uuid || seen.has(uuid)) continue;
    const box = cubeScreenRect(entry, info, w, h);
    if (box && rectPolygonOverlap(box, polygon)) { seen.add(uuid); out.push(uuid); }
  }
  return out;
}

/* 选择集合合并：replace 替换 / add 并集保留原顺序追加新命中 / subtract 差集 */
export function combineSelection(current, hits, mode = 'replace') {
  const cur = (current || []).filter(Boolean);
  const h = (hits || []).filter(Boolean);
  if (mode === 'add') {
    const seen = new Set(cur);
    const out = cur.slice();
    for (const u of h) if (!seen.has(u)) { seen.add(u); out.push(u); }
    return out;
  }
  if (mode === 'subtract') {
    const drop = new Set(h);
    return cur.filter((u) => !drop.has(u));
  }
  return Array.from(new Set(h));
}

