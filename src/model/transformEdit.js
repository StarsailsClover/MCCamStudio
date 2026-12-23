/* ModelStudio 多选 / 组变换编辑（纯函数，返回新 ModelDoc）。
 *
 * 坐标口径：
 *   - 视口拖拽得到的 delta / factor 是世界（模型）空间；
 *   - 立方体在组里时，本地坐标增量要过父组矩阵逆的方向变换（组无缩放，只转方向）；
 *   - 移动 = 平移 from/to/origin（组 = 平移 origin）；旋转 = 加 rotation[axis] 欧拉角（绕自身 origin）；
 *   - 缩放 = 以盒子中心为锚沿轴缩放 from/to（不缩放 origin）；
 *   - 枢轴手柄 = 移动 origin（立方体或组）。
 * 锁定的节点（含祖先组 locked）一律跳过，返回原 doc。
 */
//    GitHub@StarsailsClover

import { normalizeCube, normalizeGroup } from './doc.js';
import { mat4 } from '../item/render.js';
import { mat4RotateZYX, parentMatrixOf, transformDir, invertMatrix, worldPivot } from './transform.js';
import { outlinerRows, findGroup, patchGroup } from './hierarchy.js';

const r6 = (v) => Math.round(v * 1e6) / 1e6;
const axisIdx = (axis) => (typeof axis === 'string' ? 'xyz'.indexOf(axis) : axis);

function lockedSet(doc) {
  const s = new Set();
  for (const row of outlinerRows(doc)) if (row.locked) s.add(row.uuid);
  return s;
}

function localDelta(doc, uuid, worldDelta) {
  const pm = parentMatrixOf(doc, uuid);
  const inv = invertMatrix(pm);
  if (!inv) return worldDelta.slice();
  const d = transformDir(inv, worldDelta);
  return [r6(d[0]), r6(d[1]), r6(d[2])];
}

export function translateCubes(doc, uuids, worldDelta) {
  const ids = new Set(uuids || []);
  if (!ids.size) return doc;
  const locked = lockedSet(doc);
  let changed = false;
  const elements = (doc.elements || []).map((el) => {
    if (!ids.has(el.uuid) || locked.has(el.uuid)) return el;
    const d = localDelta(doc, el.uuid, worldDelta);
    changed = true;
    return normalizeCube({
      ...el,
      from: el.from.map((v, i) => r6(v + d[i])),
      to: el.to.map((v, i) => r6(v + d[i])),
      origin: el.origin.map((v, i) => r6(v + d[i])),
    });
  });
  return changed ? { ...doc, elements } : doc;
}

export function rotateCubes(doc, uuids, axis, deltaDeg) {
  const idx = axisIdx(axis);
  if (idx < 0 || idx > 2 || !Number.isFinite(deltaDeg)) return doc;
  const ids = new Set(uuids || []);
  const locked = lockedSet(doc);
  let changed = false;
  const elements = (doc.elements || []).map((el) => {
    if (!ids.has(el.uuid) || locked.has(el.uuid)) return el;
    changed = true;
    const rotation = el.rotation.slice();
    rotation[idx] = r6(rotation[idx] + deltaDeg);
    return normalizeCube({ ...el, rotation });
  });
  return changed ? { ...doc, elements } : doc;
}

export function scaleCubes(doc, uuids, axis, factor) {
  const idx = axisIdx(axis);
  const rawF = (factor === undefined || factor === null || factor === '') ? 1 : Number(factor);
  const f = Math.max(0.05, Number.isFinite(rawF) ? rawF : 1);
  if (f === 1) return doc;
  const ids = new Set(uuids || []);
  const locked = lockedSet(doc);
  let changed = false;
  const elements = (doc.elements || []).map((el) => {
    if (!ids.has(el.uuid) || locked.has(el.uuid)) return el;
    const from = el.from.slice(), to = el.to.slice();
    const axes = idx === null || idx === undefined || idx < 0 ? [0, 1, 2] : [idx];
    for (const a of axes) {
      const c = (from[a] + to[a]) / 2;
      const h = ((to[a] - from[a]) / 2) * f;
      from[a] = r6(c - h); to[a] = r6(c + h);
    }
    changed = true;
    return normalizeCube({ ...el, from, to });
  });
  return changed ? { ...doc, elements } : doc;
}

/* 多轴缩放：factors 可为 [fx,fy,fz] 或 {x,y,z}，缺省轴不变；每轴绕自身盒子中心缩放 */
export function scaleCubesAxes(doc, uuids, factors) {
  const raw = (a) => {
    const v = Array.isArray(factors) ? factors[a] : factors ? factors['xyz'[a]] : undefined;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.max(0.05, n) : 1;
  };
  const fs = [raw(0), raw(1), raw(2)];
  if (fs.every((f) => f === 1)) return doc;
  const ids = new Set(uuids || []);
  if (!ids.size) return doc;
  const locked = lockedSet(doc);
  let changed = false;
  const elements = (doc.elements || []).map((el) => {
    if (!ids.has(el.uuid) || locked.has(el.uuid)) return el;
    const from = el.from.slice(), to = el.to.slice();
    for (let a = 0; a < 3; a++) {
      if (fs[a] === 1) continue;
      const c = (from[a] + to[a]) / 2;
      const h = ((to[a] - from[a]) / 2) * fs[a];
      from[a] = r6(c - h); to[a] = r6(c + h);
    }
    changed = true;
    return normalizeCube({ ...el, from, to });
  });
  return changed ? { ...doc, elements } : doc;
}

/* 枢轴工具：移动选中立方体的 origin */
export function moveCubesOrigin(doc, uuids, worldDelta) {
  const ids = new Set(uuids || []);
  const locked = lockedSet(doc);
  let changed = false;
  const elements = (doc.elements || []).map((el) => {
    if (!ids.has(el.uuid) || locked.has(el.uuid)) return el;
    const d = localDelta(doc, el.uuid, worldDelta);
    changed = true;
    return normalizeCube({ ...el, origin: el.origin.map((v, i) => r6(v + d[i])) });
  });
  return changed ? { ...doc, elements } : doc;
}

export function rotateGroup(doc, groupUuid, axis, deltaDeg) {
  const idx = axisIdx(axis);
  const g = findGroup(doc, groupUuid);
  if (!g || idx < 0 || idx > 2 || !Number.isFinite(deltaDeg)) return doc;
  if (lockedSet(doc).has(groupUuid)) return doc;
  const rotation = g.rotation.slice();
  rotation[idx] = r6(rotation[idx] + deltaDeg);
  return patchGroup(doc, groupUuid, { rotation });
}

export function translateGroupOrigin(doc, groupUuid, worldDelta) {
  const g = findGroup(doc, groupUuid);
  if (!g || lockedSet(doc).has(groupUuid)) return doc;
  const d = localDelta(doc, groupUuid, worldDelta);
  return patchGroup(doc, groupUuid, { origin: g.origin.map((v, i) => r6(v + d[i])) });
}

/* 选中状态统一入口：{ cubeUuids, groupUuid, groupUuids }（组优先；多组按数组顺序逐个变换） */
export function selectionGroupUuids(sel = {}) {
  if (Array.isArray(sel.groupUuids) && sel.groupUuids.length) return sel.groupUuids.filter(Boolean);
  if (sel.groupUuid) return [sel.groupUuid];
  return [];
}

/* 混合选择（组 + 立方体）归一化：剔除落在已选祖先组内的后代节点，避免双重变换。
 * 归还 { groups, cubes }，保持各自原顺序。 */
export function topSelection(doc, sel = {}) {
  const groups = selectionGroupUuids(sel);
  const cubes = Array.from(new Set(sel.cubeUuids || []));
  if (!groups.length && !cubes.length) return { groups: [], cubes: [] };
  const parentOf = new Map();
  for (const row of outlinerRows(doc)) parentOf.set(row.uuid, row.parentUuid || null);
  const inSet = (uuid, set) => {
    let p = parentOf.get(uuid) || null;
    while (p) { if (set.has(p)) return true; p = parentOf.get(p) || null; }
    return false;
  };
  const gset = new Set(groups);
  const topGroups = [];
  const gseen = new Set();
  for (const g of groups) {
    if (!g || gseen.has(g) || !findGroup(doc, g)) continue;
    gseen.add(g);
    if (!inSet(g, gset)) topGroups.push(g);
  }
  const topGS = new Set(topGroups);
  const topCubes = cubes.filter((u) => !inSet(u, topGS));
  return { groups: topGroups, cubes: topCubes };
}

export function selectionPivotWorld(doc, sel = {}) {
  const groups = selectionGroupUuids(sel);
  if (groups.length) {
    const g = groups.find((u) => findGroup(doc, u));
    if (g) return worldPivot(doc, { groupUuid: g });
  }
  const u = (sel.cubeUuids || [])[0];
  if (!u || !(doc.elements || []).some((e) => e.uuid === u)) return null;
  return worldPivot(doc, { cubeUuid: u });
}

export function translateSelection(doc, sel, worldDelta) {
  const top = topSelection(doc, sel);
  let out = doc;
  if (top.groups.length) out = top.groups.reduce((d, g) => translateGroupOrigin(d, g, worldDelta), out);
  if (top.cubes.length) out = translateCubes(out, top.cubes, worldDelta);
  return out;
}
export function rotateSelection(doc, sel, axis, deltaDeg) {
  const top = topSelection(doc, sel);
  let out = doc;
  if (top.groups.length) out = top.groups.reduce((d, g) => rotateGroup(d, g, axis, deltaDeg), out);
  if (top.cubes.length) out = rotateCubes(out, top.cubes, axis, deltaDeg);
  return out;
}
export function scaleSelection(doc, sel, axis, factor) {
  const top = topSelection(doc, sel);
  if (!top.cubes.length) return doc; // 组没有 scale；混合选择只缩放未落在选中组内的立方体
  return scaleCubes(doc, top.cubes, axis, factor);
}
export function scaleSelectionAxes(doc, sel, factors) {
  const top = topSelection(doc, sel);
  if (!top.cubes.length) return doc;
  return scaleCubesAxes(doc, top.cubes, factors);
}
export function moveSelectionPivot(doc, sel, worldDelta) {
  const top = topSelection(doc, sel);
  let out = doc;
  if (top.groups.length) out = top.groups.reduce((d, g) => translateGroupOrigin(d, g, worldDelta), out);
  if (top.cubes.length) out = moveCubesOrigin(out, top.cubes, worldDelta);
  return out;
}

/* ── B5-8：绕任意世界轴旋转（E 外圈自由旋转 / 精确欧拉合成） ── */
const D2R = Math.PI / 180;
function mat3FromEulerZYX(rotation) {
  const m = mat4RotateZYX(rotation);
  return [[m[0], m[4], m[8]], [m[1], m[5], m[9]], [m[2], m[6], m[10]]];
}
function mat3Mul(a, b) {
  const out = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    out[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
  }
  return out;
}
function mat3AxisAngle(axis, deg) {
  const l = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const ux = axis[0] / l, uy = axis[1] / l, uz = axis[2] / l;
  const th = deg * D2R, c = Math.cos(th), s = Math.sin(th), t = 1 - c;
  return [
    [c + ux * ux * t, ux * uy * t - uz * s, ux * uz * t + uy * s],
    [uy * ux * t + uz * s, c + uy * uy * t, uy * uz * t - ux * s],
    [uz * ux * t - uy * s, uz * uy * t + ux * s, c + uz * uz * t],
  ];
}
function eulerZYXFromMat3(r) {
  const sy = Math.max(-1, Math.min(1, -r[2][0]));
  let x, y, z;
  if (Math.abs(sy) < 0.999999) {
    y = Math.asin(sy);
    x = Math.atan2(r[2][1], r[2][2]);
    z = Math.atan2(r[1][0], r[0][0]);
  } else {
    y = sy > 0 ? Math.PI / 2 : -Math.PI / 2;
    z = 0;
    x = Math.atan2(-r[1][2], r[1][1]);
  }
  return [x / D2R, y / D2R, z / D2R].map((v) => {
    const q = r6(v);
    return Math.abs(q) < 1e-6 ? 0 : q;
  });
}
function axisInParentSpace(doc, uuid, worldAxis) {
  const pm = parentMatrixOf(doc, uuid);
  const inv = invertMatrix(pm);
  const a = inv ? transformDir(inv, worldAxis) : worldAxis.slice();
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
}
export function rotateCubesAroundAxis(doc, uuids, worldAxis, deltaDeg) {
  if (!worldAxis || !Number.isFinite(deltaDeg) || Math.abs(deltaDeg) < 1e-9) return doc;
  const ids = new Set(uuids || []);
  if (!ids.size) return doc;
  const locked = lockedSet(doc);
  let changed = false;
  const elements = (doc.elements || []).map((el) => {
    if (!ids.has(el.uuid) || locked.has(el.uuid)) return el;
    const axis = axisInParentSpace(doc, el.uuid, worldAxis);
    const nxt = eulerZYXFromMat3(mat3Mul(mat3AxisAngle(axis, deltaDeg), mat3FromEulerZYX(el.rotation)));
    changed = true;
    return normalizeCube({ ...el, rotation: nxt });
  });
  return changed ? { ...doc, elements } : doc;
}
export function rotateGroupAroundAxis(doc, groupUuid, worldAxis, deltaDeg) {
  const g = findGroup(doc, groupUuid);
  if (!g || !worldAxis || !Number.isFinite(deltaDeg) || Math.abs(deltaDeg) < 1e-9) return doc;
  if (lockedSet(doc).has(groupUuid)) return doc;
  const axis = axisInParentSpace(doc, groupUuid, worldAxis);
  const nxt = eulerZYXFromMat3(mat3Mul(mat3AxisAngle(axis, deltaDeg), mat3FromEulerZYX(g.rotation)));
  return patchGroup(doc, groupUuid, { rotation: nxt });
}
export function rotateSelectionAroundAxis(doc, sel, worldAxis, deltaDeg) {
  const top = topSelection(doc, sel);
  let out = doc;
  if (top.groups.length) out = top.groups.reduce((d, g) => rotateGroupAroundAxis(d, g, worldAxis, deltaDeg), out);
  if (top.cubes.length) out = rotateCubesAroundAxis(out, top.cubes, worldAxis, deltaDeg);
  return out;
}
