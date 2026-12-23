/* ModelStudio B5-4 · 变换手柄几何与拖拽数学（纯函数、node 可测）
 *
 * 口径（与 Blockbench v5.2.4 TransformGizmoRotate / TransformGizmoScale 对齐）：
 *   - 旋转环：X/Y/Z 各在垂直于轴的平面上画朝向相机的半圆弧（blocks 源码 CircleGeometry arc=0.5），
 *     弧参数用右手基 e1×e2=axis，正角度 = 绕 +axis 右手旋转，和 Euler rotation 增量同号；
 *   - 平面缩放：XY/XZ/YZ 手柄是两轴之间的方形片，拖拽时射线与该平面求交，世界位移沿两轴分量换算两个缩放因子；
 *   - 中心等比：屏幕 (dx-dy) 映射统一缩放因子（向右/向上放大）；中心自由移动用相机朝向平面求交。
 */
//    GitHub@StarsailsClover

import { projectPoint } from './render.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const GIZMO_AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/* 右手基：e1 × e2 = axis */
export const RING_BASIS = {
  x: [[0, 1, 0], [0, 0, 1]],
  y: [[0, 0, 1], [1, 0, 0]],
  z: [[1, 0, 0], [0, 1, 0]],
};

export const SCALE_PLANES = {
  xy: { axes: ['x', 'y'], normal: 'z' },
  xz: { axes: ['x', 'z'], normal: 'y' },
  yz: { axes: ['y', 'z'], normal: 'x' },
};

/* 环上世界点：传 eye 时取朝向相机一侧的半圆弧（Blockbench 的 arc=0.5 朝向相机逻辑等价），
 * 不传 eye 返回整圆。 */
export function ringPointsWorld(pivot, axis, radius, opts = {}) {
  const basis = RING_BASIS[axis];
  if (!basis || !pivot || !(radius > 0)) return [];
  const [e1, e2] = basis;
  const segments = Math.max(2, Math.floor(opts.segments ?? 32));
  let start = 0, span = Math.PI * 2;
  if (opts.eye) {
    const d = sub(opts.eye, pivot);
    const a = Math.atan2(dot(d, e2), dot(d, e1));
    start = a - Math.PI / 2;
    span = Math.PI;
  }
  const out = [];
  for (let i = 0; i <= segments; i++) {
    const t = start + (span * i) / segments;
    out.push(add(pivot, add(mul(e1, Math.cos(t) * radius), mul(e2, Math.sin(t) * radius))));
  }
  return out;
}

/* 投影环到画布 CSS 像素；任一点在相机背后则 front=false、points 仍尽量返回 */
export function projectRing(pivot, axis, radius, info, w, h, opts = {}) {
  const world = ringPointsWorld(pivot, axis, radius, opts);
  const points = [];
  let front = world.length > 0;
  for (const p of world) {
    const q = projectPoint(info, p, w, h);
    if (!Number.isFinite(q[0]) || !Number.isFinite(q[1]) || !(q[2] > 0)) front = false;
    points.push([q[0] || 0, q[1] || 0]);
  }
  return { axis, points, world, front };
}

/* 射线与平面求交（point 在平面上，normal 为平面法向）；近似平行返回 null */
export function intersectRayPlane(ray, point, normal) {
  if (!ray || !ray.d || !point || !normal) return null;
  const denom = dot(normal, ray.d);
  if (Math.abs(denom) < 1e-6) return null;
  const t = dot(normal, sub(point, ray.o)) / denom;
  if (!Number.isFinite(t)) return null;
  return add(ray.o, mul(ray.d, t));
}

/* 通用基环点：basis=[e1,e2]（不要求右手，但 e1×e2 为法向时角度为右手正） */
export function ringPointsBasis(pivot, basis, radius, opts = {}) {
  if (!pivot || !basis || !basis[0] || !basis[1] || !(radius > 0)) return [];
  const [e1, e2] = basis;
  const segments = Math.max(2, Math.floor(opts.segments ?? 64));
  const start = Number.isFinite(opts.start) ? opts.start : 0;
  const span = opts.full === false ? Math.PI : Math.PI * 2;
  const out = [];
  for (let i = 0; i <= segments; i++) {
    const t = start + (span * i) / segments;
    out.push(add(pivot, add(mul(e1, Math.cos(t) * radius), mul(e2, Math.sin(t) * radius))));
  }
  return out;
}

/* 相机朝向平面基：right=屏幕右，up=屏幕上，normal=right×up=相机朝向（eye-target） */
export function cameraRingBasis(eye, target) {
  const f = sub(target, eye);
  const fl = Math.hypot(f[0], f[1], f[2]) || 1;
  const fw = [f[0] / fl, f[1] / fl, f[2] / fl];
  let right = [fw[1] * 0 - fw[2] * 1, fw[2] * 0 - fw[0] * 0, fw[0] * 1 - fw[1] * 0];
  let rl = Math.hypot(right[0], right[1], right[2]);
  if (rl < 1e-5) right = [1, 0, 0];
  else right = [right[0] / rl, right[1] / rl, right[2] / rl];
  const up = [
    right[1] * fw[2] - right[2] * fw[1],
    right[2] * fw[0] - right[0] * fw[2],
    right[0] * fw[1] - right[1] * fw[0],
  ];
  const normal = [right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]];
  return { right, up, normal, basis: [right, up] };
}

/* 通用环角度：basis e1/e2 与 normal */
export function ringAngleFromRayBasis(ray, pivot, basis, normal) {
  if (!basis || !normal) return null;
  const hit = intersectRayPlane(ray, pivot, normal);
  if (!hit) return null;
  const [e1, e2] = basis;
  const v = sub(hit, pivot);
  return Math.atan2(dot(v, e2), dot(v, e1));
}

/* 射线在旋转平面上的交点对应的环角度（弧度，右手系，绕 +axis） */
export function ringAngleFromRay(ray, pivot, axis) {
  const basis = RING_BASIS[axis];
  const normal = GIZMO_AXES[axis];
  if (!basis || !normal) return null;
  return ringAngleFromRayBasis(ray, pivot, basis, normal);
}

/* 把角度差归一到 (-π, π]（弧度） */
export function wrapAngle(a) {
  if (!Number.isFinite(a)) return 0;
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/* 中心手柄等比缩放：屏幕右/上拖拽放大，单轴世界缩放的步长一致（24px ≈ ×1.2） */
export function centerScaleFactor(dx, dy) {
  return Math.max(0.05, 1 + ((Number(dx) || 0) - (Number(dy) || 0)) / 120);
}

/* 平面手柄缩放因子：deltaWorld 为射线在平面上的位移，baseLen 为 60px 对应的世界长度 */
export function scaleFactorsForPlane(deltaWorld, axes, baseLen) {
  const denom = Math.max(1e-6, (Number(baseLen) || 0) * 2);
  const out = {};
  for (const a of axes || []) {
    const vec = GIZMO_AXES[a];
    if (!vec) continue;
    out[a] = Math.max(0.05, 1 + dot(deltaWorld || [0, 0, 0], vec) / denom);
  }
  return out;
}