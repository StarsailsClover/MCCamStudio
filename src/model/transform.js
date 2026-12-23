/* ModelDoc 的变换矩阵：立方体 / 组 → 模型空间（列主序 4×4，和 src/item/render.js 的 mat4 一致）
 *
 * 口径对齐 Blockbench v5.2.4 `js/outliner/types/cube.js` 的预览网格：
 *   - 立方体：mesh.position = origin，mesh.rotation = Euler(rotation, ZYX)，mesh.scale = rescale 对角；
 *     即 M = T(origin) · Rz·Ry·Rx · S · T(-origin)，与 doc.js 的 elementPoint() 逐点等价。
 *   - 组：M = T(origin) · Rz·Ry·Rx · T(-origin)，子节点左乘父组矩阵。
 */
//    GitHub@StarsailsClover

import { mat4 } from '../item/render.js';
import { rescalingFactor } from './doc.js';

const D2R = Math.PI / 180;

export function mat4Translate(x, y, z) {
  return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
}

export function mat4Scale(x, y, z) {
  return new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
}

/* R = Rz · Ry · Rx（和 doc.js rotateVec3 的展开式一致），角度为度 */
export function mat4RotateZYX(rotation) {
  const rx = (Number(rotation?.[0]) || 0) * D2R;
  const ry = (Number(rotation?.[1]) || 0) * D2R;
  const rz = (Number(rotation?.[2]) || 0) * D2R;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  /* 行主序写出 R 的第 r 行第 c 列 */
  const r00 = cz * cy, r01 = cz * sy * sx - sz * cx, r02 = cz * sy * cx + sz * sx;
  const r10 = sz * cy, r11 = sz * sy * sx + cz * cx, r12 = sz * sy * cx - cz * sx;
  const r20 = -sy, r21 = cy * sx, r22 = cy * cx;
  return new Float32Array([
    r00, r10, r20, 0,
    r01, r11, r21, 0,
    r02, r12, r22, 0,
    0, 0, 0, 1,
  ]);
}

/* T(origin) · R · T(-origin) */
export function mat4Pivot(origin, rotation) {
  const o = origin || [0, 0, 0];
  const t = mat4Translate(o[0], o[1], o[2]);
  const ti = mat4Translate(-o[0], -o[1], -o[2]);
  return mat4.mul(mat4.mul(t, mat4RotateZYX(rotation)), ti);
}

/* 立方体本地点 → 模型空间（含 inflate/stretch 之后的点做 rescale + 旋转） */
export function elementMatrix(el) {
  const o = el.origin || [0, 0, 0];
  let s = [1, 1, 1];
  if (el.rescale) {
    const f = (el.rotation || [0, 0, 0]).map(rescalingFactor);
    s = [f[1] * f[2], f[0] * f[2], f[0] * f[1]];
  }
  const t = mat4Translate(o[0], o[1], o[2]);
  const ti = mat4Translate(-o[0], -o[1], -o[2]);
  return mat4.mul(mat4.mul(mat4.mul(t, mat4RotateZYX(el.rotation)), mat4Scale(s[0], s[1], s[2])), ti);
}

export function groupMatrix(group) {
  return mat4Pivot(group.origin || [0, 0, 0], group.rotation || [0, 0, 0]);
}

export function transformPoint(m, p) {
  const x = p[0], y = p[1], z = p[2];
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

/* 方向向量（w=0），不做归一化 */
export function transformDir(m, v) {
  const x = v[0], y = v[1], z = v[2];
  return [
    m[0] * x + m[4] * y + m[8] * z,
    m[1] * x + m[5] * y + m[9] * z,
    m[2] * x + m[6] * y + m[10] * z,
  ];
}

/* 法线：仿射矩阵的逆转置（(M^-1)^T · n） */
export function transformNormal(m, n) {
  const inv = mat4.invert(m);
  if (!inv) return [n[0], n[1], n[2]];
  return [
    inv[0] * n[0] + inv[1] * n[1] + inv[2] * n[2],
    inv[4] * n[0] + inv[5] * n[1] + inv[6] * n[2],
    inv[8] * n[0] + inv[9] * n[1] + inv[10] * n[2],
  ];
}

/* 遍历 outliner（组递归），返回大纲顺序的立方体世界矩阵：
 *   [{ cube, matrix, group (最近的组对象 | null), path: [组名...] }]
 * 悬空引用（outliner 里有 uuid 但 elements 没有）跳过。 */
export function modelMatrices(doc) {
  const byUuid = new Map((doc.elements || []).map((el) => [el.uuid, el]));
  const out = [];
  /* 组与立方体的 visibility / locked / export 沿树继承，条目带有效标志：
   *   hidden → mesh 不画、pick 不命中；locked → 编辑操作跳过；noExport → Java 导出省略 */
  const visit = (list, parent, group, path, inh) => {
    for (const item of list || []) {
      if (typeof item === 'string') {
        const el = byUuid.get(item);
        if (!el) continue;
        out.push({
          cube: el, matrix: mat4.mul(parent, elementMatrix(el)), parentMatrix: parent, group, path,
          hidden: inh.hidden || el.visibility === false,
          locked: inh.locked || el.locked === true,
          noExport: inh.noExport || el.export === false,
        });
      } else if (item && Array.isArray(item.children)) {
        const m = mat4.mul(parent, groupMatrix(item));
        const nextInh = {
          hidden: inh.hidden || item.visibility === false,
          locked: inh.locked || item.locked === true,
          noExport: inh.noExport || item.export === false,
        };
        visit(item.children, m, item, [...path, item.name || 'group'], nextInh);
      }
    }
  };
  visit(doc.outliner || [], mat4.ident(), null, [], { hidden: false, locked: false, noExport: false });
  return out;
}

/* 节点（立方体或组）父链的累积矩阵（不含自身变换）：根节点返回单位阵。 */
export function parentMatrixOf(doc, uuid) {
  let found = null;
  const visit = (list, matrix) => {
    for (const item of list || []) {
      if (found) return;
      if (typeof item === 'string') {
        if (item === uuid) { found = matrix; return; }
      } else if (item && Array.isArray(item.children)) {
        if (item.uuid === uuid) { found = matrix; return; }
        visit(item.children, mat4.mul(matrix, groupMatrix(item)));
        if (found) return;
      }
    }
  };
  visit(doc.outliner || [], mat4.ident());
  return found || mat4.ident();
}

/* 节点枢轴点（立方体/组的 origin）在模型空间的坐标：父链矩阵 × origin。 */
export function worldPivot(doc, { cubeUuid, groupUuid } = {}) {
  const uuid = cubeUuid || groupUuid;
  let origin = null;
  if (cubeUuid) origin = (doc.elements || []).find((e) => e.uuid === cubeUuid)?.origin || null;
  if (groupUuid) origin = findGroupOriginInList(doc.outliner || [], groupUuid);
  if (!origin) return null;
  return transformPoint(parentMatrixOf(doc, uuid), origin);
}

function findGroupOriginInList(list, target) {
  for (const item of list || []) {
    if (typeof item === 'string') continue;
    if (item && Array.isArray(item.children)) {
      if (item.uuid === target) return item.origin;
      const r = findGroupOriginInList(item.children, target);
      if (r) return r;
    }
  }
  return null;
}

/* 逆矩阵（奇异返回 null），给拾取用 */
export function invertMatrix(m) {
  return mat4.invert(m);
}