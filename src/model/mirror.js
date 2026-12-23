/* ModelStudio B4 · 镜像建模（镜像立方体）
 *
 * 对照 Blockbench v5.2.4：
 *   - `js/outliner/types/cube.js` `Cube.flip(axis, center, skipUV)`（502-575）：
 *       rotation[(axis+1)%3] 与 [(axis+2)%3] 取负；from/to/origin 以 center 为轴翻折；
 *       box_uv && axis===0 时 mirror_uv 取反；交换该轴的两面并翻转对应面 UV；
 *   - `js/modeling/transform.js` `flipNameOnAxis`（169-218）：left/right（含大写）与单字母 R/r
 *       在词边界处互换，并去掉末尾编号 `2`；
 *   - `js/modeling/mirror_modeling.ts`：`finish_edit` 结束时对非居中选择元素做
 *       counterpart(已存在则沿用名字/颜色，可选沿用 UV；不存在则新建镜像元素)，
 *       居中立方体（rotation.y/z≈0 且 to.x≈2*center-from.x）则删除已存在的 counterpart。
 *
 * 我们的简化：只支持 X 轴镜像（axis=0，Blockbench 镜像建模也只在 X 轴做对称），
 * center 默认 8（Blockbench Format.centered_grid 时为 0，我们没有 centered_grid 格式）。 */
//    GitHub@StarsailsClover

import { normalizeCube, newUuid } from './doc.js';
import { insertCube, removeCube, findCube } from './edit.js';
import { isNodeLocked } from './hierarchy.js';

const EPS = 1e-4;
const near = (a, b, e = EPS) => Math.abs(a - b) <= e;

/* Blockbench flipNameOnAxis：只翻 X 轴（left/right、R/r） */
export function flipNameOnAxis(name, axis = 0, check = null) {
  if (axis !== 0 || typeof name !== 'string') return name;
  const apply = (str, a, b) => {
    if (!str.includes(a)) return null;
    const out0 = str.replace(a, b);
    if (out0 === str) return null;
    const out = out0.replace(/2$/, '');
    if (check && !check(out)) return null;
    return out;
  };
  for (const [a, b] of [['right', 'left'], ['Right', 'Left'], ['RIGHT', 'LEFT'], ['R', 'L'], ['r', 'l']]) {
    const re = a.length === 1 ? new RegExp(`(^|[_. -])${a}(?=[_. -]|$)`) : null;
    const replaceOne = (str, from, to) => {
      if (re) {
        if (!re.test(str)) return null;
        const out = str.replace(new RegExp(`(^|[_. -])${from}(?=[_. -]|$)`), (m) => m.replace(from, to)).replace(/2$/, '');
        return check && !check(out) ? null : out;
      }
      const out = apply(str, from, to);
      return out;
    };
    for (const [from, to] of [[a, b], [b, a]]) {
      const out = replaceOne(name, from, to);
      if (out !== null && out !== undefined) return out;
    }
  }
  return name;
}

function mirrorUVX(face, skipRot = false) {
  const r = Number(face?.rotation) || 0;
  if (!skipRot && (r === 90 || r === 270)) return mirrorUVY(face, true);
  const u = face?.uv;
  return [u[2], u[1], u[0], u[3]];
}

function mirrorUVY(face, skipRot = false) {
  const r = Number(face?.rotation) || 0;
  if (!skipRot && (r === 90 || r === 270)) return mirrorUVX(face, true);
  const u = face?.uv;
  return [u[0], u[3], u[2], u[1]];
}

/* Cube.flip(axis=0, center, skipUV=false)：返回新 cube（不修改入参） */
export function flipCube(cube, axis = 0, center = 8, skipUV = false) {
  const c = normalizeCube(cube);
  const rot = c.rotation.slice();
  const neg = (v) => (v === 0 ? 0 : -v);
  rot[(axis + 1) % 3] = neg(rot[(axis + 1) % 3]);
  rot[(axis + 2) % 3] = neg(rot[(axis + 2) % 3]);
  const from = c.from.slice(), to = c.to.slice(), origin = c.origin.slice();
  const oldFrom = from[axis];
  from[axis] = center - (to[axis] - center);
  to[axis] = center - (oldFrom - center);
  origin[axis] = center - (origin[axis] - center);

  const out = { ...c, rotation: rot, from, to, origin };
  out.name = flipNameOnAxis(c.name, axis);
  const faces = {};
  for (const k of Object.keys(c.faces)) faces[k] = { ...c.faces[k], uv: [...c.faces[k].uv] };

  if (!skipUV) {
    if (c.box_uv && axis === 0) out.mirror_uv = !c.mirror_uv;
    /* 1) 交换轴上的两面（east↔west） */
    const swap = axis === 0 ? ['west', 'east'] : axis === 1 ? ['up', 'down'] : ['south', 'north'];
    const [fa, fb] = swap;
    const tmp = faces[fa];
    faces[fa] = faces[fb];
    faces[fb] = tmp;
    /* 2) 交换后对全部面按轴翻 UV（Blockbench 对交换过的面也翻） */
    for (const dir of ['north', 'south', 'east', 'west']) {
      faces[dir].uv = axis === 1 ? mirrorUVY(faces[dir]) : mirrorUVX(faces[dir]);
    }
    for (const dir of ['up', 'down']) {
      faces[dir].uv = axis === 0 ? mirrorUVX(faces[dir]) : mirrorUVY(faces[dir]);
    }
  }
  out.faces = faces;
  return normalizeCube(out);
}

export function isCubeMirrorCentered(cube, center = 8) {
  const c = normalizeCube(cube);
  return near(c.rotation[1], 0, 1e-3) && near(c.rotation[2], 0, 1e-3)
    && near(c.to[0] - center, center - c.from[0], 1e-3);
}

function depthMap(doc) {
  const depths = new Map();
  const groups = new Map();
  for (const g of doc.groups || []) groups.set(g.uuid, g);
  const walk = (nodes, depth) => {
    for (const n of nodes || []) {
      const uuid = typeof n === 'string' ? n : n.uuid;
      depths.set(uuid, depth);
      const g = groups.get(uuid);
      if (g) walk(g.children || [], depth + 1);
    }
  };
  walk(doc.outliner || [], 0);
  return depths;
}

/* 找镜像 counterpart（同 Blockbench getMirroredElement 的 X 轴条件）：
 *   inflate/y/z 尺寸一致，x 镜像对称（to.x-center ≈ center-other.from.x），rotation.x 相等、y/z 相反，
 *   depth 相同，parent 树对称（在无组父子简化下即同父级）。 */
export function findMirrorCube(doc, cube, center = 8) {
  const c = normalizeCube(cube);
  const depth = depthMap(doc).get(c.uuid) ?? 0;
  for (const raw of doc.elements || []) {
    if (raw.type !== 'cube' || raw.uuid === c.uuid) continue;
    const e = normalizeCube(raw);
    if ((depthMap(doc).get(e.uuid) ?? 0) !== depth) continue;
    if (!near(e.inflate, c.inflate)) continue;
    if (!near(e.from[1], c.from[1]) || !near(e.from[2], c.from[2])) continue;
    if (!near(e.to[1], c.to[1]) || !near(e.to[2], c.to[2])) continue;
    const sizeX = c.to[0] - c.from[0];
    if (!near(e.to[0] - e.from[0], sizeX)) continue;
    if (!near(c.to[0] - center, center - e.from[0], 1e-3)) continue;
    if (!near(e.rotation[0], c.rotation[0], 1e-3)) continue;
    if (!near(e.rotation[1], -c.rotation[1], 1e-3) || !near(e.rotation[2], -c.rotation[2], 1e-3)) continue;
    return raw;
  }
  return null;
}

/* 显式镜像操作找 counterpart：几何对称优先（同 getMirroredElement）；若原 cube 刚被移动/旋转、
 * counterpart 还是旧几何（Blockbench 会在编辑过程中实时跟随，但我们是点按钮才做），
 * 则按 left/right 翻名（或同一基础名+编号）在同深度候选里找，再选 x 最接近对称位置的一个。 */
export function findCounterpartForMirror(doc, cube, center = 8) {
  const c = normalizeCube(cube);
  const geo = findMirrorCube(doc, c, center);
  if (geo) return geo;
  const depths = depthMap(doc);
  const depth = depths.get(c.uuid) ?? 0;
  const flippedName = flipNameOnAxis(c.name);
  const hasSideToken = flippedName.toLowerCase() !== c.name.toLowerCase();
  const strippedFlipped = String(flippedName).replace(/\d+$/, '').toLowerCase();
  const sizeX = c.to[0] - c.from[0];
  const cands = [];
  for (const raw of doc.elements || []) {
    if (raw.type !== 'cube' || raw.uuid === c.uuid) continue;
    const e = normalizeCube(raw);
    if ((depths.get(e.uuid) ?? 0) !== depth) continue;
    const en = String(e.name).toLowerCase();
    if (hasSideToken) {
      /* left/right 命名对：名字就是配对依据，对方几何可能还是移动/缩放/旋转前的旧值 */
      if (en !== flippedName.toLowerCase()) continue;
    } else {
      /* 无方位词（arm ↔ arm2…）：要求 y/z 轮廓、x 长度、x 旋转、inflate 一致，减少误配 */
      if (en === c.name.toLowerCase() || en.replace(/\d+$/, '') !== strippedFlipped) continue;
      if (!near(e.inflate, c.inflate)) continue;
      if (!near(e.from[1], c.from[1]) || !near(e.from[2], c.from[2])) continue;
      if (!near(e.to[1], c.to[1]) || !near(e.to[2], c.to[2])) continue;
      if (!near(e.to[0] - e.from[0], sizeX)) continue;
      if (!near(e.rotation[0], c.rotation[0], 1e-3)) continue;
    }
    const symErr = Math.abs((c.to[0] - center) - (center - e.from[0]));
    cands.push({ raw, symErr });
  }
  cands.sort((a, b) => a.symErr - b.symErr);
  return cands[0]?.raw || null;
}

function uniqueCubeName(doc, base) {
  const names = (doc.elements || []).map((e) => String(e.name || '').toLowerCase());
  const check = (n) => !names.includes(String(n).toLowerCase());
  if (check(base)) return base;
  const zeroBased = /[^\d]0$/.test(base);
  const stem = base.replace(/\d+$/, '').replace(/\s+/g, '_');
  for (let i = zeroBased ? 1 : 2; i < 8000; i++) {
    if (check(stem + i)) return stem + i;
  }
  return base + '_' + names.length;
}

/* 显式「镜像」操作（等价 Blockbench 镜像建模 finish_edit 对单个 cube 的结果）：
 *   - 居中立方体：若存在 counterpart 则移除（保持自身对称，同 finish_edit）；否则不动；
 *   - 已有 counterpart：更新其几何/旋转/切面；默认沿用对方名字/颜色/UV（mirrorUV=true 时 UV 也镜像）；
 *   - 无 counterpart：翻转克隆并在原 cube 后插入同一父级，名字按轴翻转并去重。
 * 返回 { doc, uuid, created?, updated?, removed?, changed } */
export function mirrorModelCube(doc, uuid, { center = 8, mirrorUV = false } = {}) {
  const raw = (doc.elements || []).find((e) => e.uuid === uuid && e.type === 'cube');
  if (!raw || raw.locked || isNodeLocked(doc, uuid)) return { doc, uuid: null, changed: false };
  const cube = normalizeCube(raw);
  const counterpart = findCounterpartForMirror(doc, cube, center);

  if (isCubeMirrorCentered(cube, center)) {
    if (counterpart && counterpart.uuid !== uuid) {
      return { doc: removeCube(doc, counterpart.uuid), uuid, removed: counterpart.uuid, changed: true, centered: true };
    }
    return { doc, uuid, changed: false, centered: true };
  }

  if (counterpart) {
    const flipped = flipCube(cube, 0, center);
    const c0 = normalizeCube(counterpart);
    const nextCube = { ...flipped, uuid: c0.uuid, name: c0.name, color: c0.color };
    if (!mirrorUV) {
      nextCube.faces = c0.faces;
      nextCube.uv_offset = c0.uv_offset;
      nextCube.mirror_uv = c0.mirror_uv;
      nextCube.box_uv = c0.box_uv;
      nextCube.autouv = c0.autouv;
    }
    const next = { ...doc, elements: doc.elements.map((e) => (e.uuid === c0.uuid ? normalizeCube(nextCube) : e)) };
    return { doc: next, uuid: c0.uuid, updated: true, changed: true };
  }

  const flipped = flipCube(cube, 0, center);
  flipped.uuid = newUuid();
  flipped.name = uniqueCubeName(doc, flipped.name);
  const r = insertCube(doc, flipped, { afterUuid: uuid });
  return { doc: r.doc, uuid: r.uuid, created: true, changed: true };
}

/* 批量入口：对 doc 中每个未锁定 cube 做一次镜像建模（Blockbench 镜像编辑多选时的简化） */
export function mirrorModelCubes(doc, uuids, opts = {}) {
  let next = doc;
  const out = [];
  for (const uuid of uuids || []) {
    const raw = next.elements.find((e) => e.uuid === uuid);
    if (!raw || raw.locked || isNodeLocked(next, uuid)) continue;
    const r = mirrorModelCube(next, uuid, opts);
    if (r.changed) { next = r.doc; out.push(r); }
  }
  return { doc: next, results: out };
}
