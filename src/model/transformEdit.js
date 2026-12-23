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
import { parentMatrixOf, transformDir, invertMatrix, worldPivot } from './transform.js';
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

export function selectionPivotWorld(doc, sel = {}) {
  const groups = selectionGroupUuids(sel);
  if (groups.length) {
    const g = groups.find((u) => findGroup(doc, u));
    return g ? worldPivot(doc, { groupUuid: g }) : null;
  }
  const u = (sel.cubeUuids || [])[0];
  if (!u || !(doc.elements || []).some((e) => e.uuid === u)) return null;
  return worldPivot(doc, { cubeUuid: u });
}

export function translateSelection(doc, sel, worldDelta) {
  const groups = selectionGroupUuids(sel);
  if (groups.length) return groups.reduce((d, g) => translateGroupOrigin(d, g, worldDelta), doc);
  return translateCubes(doc, sel.cubeUuids || [], worldDelta);
}
export function rotateSelection(doc, sel, axis, deltaDeg) {
  const groups = selectionGroupUuids(sel);
  if (groups.length) return groups.reduce((d, g) => rotateGroup(d, g, axis, deltaDeg), doc);
  return rotateCubes(doc, sel.cubeUuids || [], axis, deltaDeg);
}
export function scaleSelection(doc, sel, axis, factor) {
  if (selectionGroupUuids(sel).length) return doc; // Blockbench 组也没有 scale；组缩放不做伪变换
  return scaleCubes(doc, sel.cubeUuids || [], axis, factor);
}
export function scaleSelectionAxes(doc, sel, factors) {
  if (selectionGroupUuids(sel).length) return doc;
  return scaleCubesAxes(doc, sel.cubeUuids || [], factors);
}
export function moveSelectionPivot(doc, sel, worldDelta) {
  const groups = selectionGroupUuids(sel);
  if (groups.length) return groups.reduce((d, g) => translateGroupOrigin(d, g, worldDelta), doc);
  return moveCubesOrigin(doc, sel.cubeUuids || [], worldDelta);
}
