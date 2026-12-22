/* 实体 ModelDoc → 网格（B3 通用骨架网格）
 *
 * 输入：`presetToDoc()` 产出的 Modded Entity ModelDoc（实体模型空间：1/16 方块、y 向下），
 *       + 采样好的骨骼姿态 `pose = { bone: { rotation:[x,y,z], position:[x,y,z], scale:[x,y,z] } }`
 *       （也接受旧的 `{ bone: [rx,ry,rz] }` 形式，方便和 `src/entity/anim.js` 的 pose 对照）。
 * 输出：与旧 `buildRig(parts, angles)` 完全同形的面数组
 *       `[{ part, dir, corners:[4×[x,y,z]], uv:[u0,v0,u1,v1], uvs:[4×[u,v]], cellKind }]`
 *       —— EntityView 的 `_packFaces` / 统计 / 拾取都不用改，RMSE 对照就是逐顶点相等。
 *
 * 变换口径与 `rig.js` 的 `rotateAboutPivot` 一致（绕枢轴按 Z→Y→X 依次旋转）：
 *   - 立方体：先 `cubeBox()`（inflate/stretch）→ 绕 `cube.origin` 转 `cube.rotation`（宝宝村民 preRot）；
 *   - 组（骨骼）：从叶到根，每个组先绕 `origin` 做 `scale`，再绕 `origin` 转 `rotation + anim.rotation`，
 *     最后在父空间加 `anim.position`（单位 texel，对应原版 position 通道）；
 *   - 骨骼 `visibility:false` 时整棵子树跳过；组里立方体 `visibility:false` 跳过。
 *
 * UV 用 `entity/boxUV.js` 的 `faceUV()`：面矩形取立方体面里的 `uv`（texel，预计算自 boxUV 表）；
 * `mirror_uv` 与旧 `CubeListBuilder.mirror()` 一样做 west/east 两条带互换 + 面内水平翻 u。
 */
//    GitHub@StarsailsClover

import { cubeBox } from '../model/doc.js';
import { boxUV, faceUV } from './boxUV.js';
import { FACES, rotateAboutPivot } from './rig.js';

const BOX_DIRS = ['up', 'down', 'west', 'north', 'east', 'south'];
const NUM = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : (Number.isFinite(Number(v)) ? Number(v) : d));
const VEC3 = (v, d) => [NUM(v?.[0], d[0]), NUM(v?.[1], d[1]), NUM(v?.[2], d[2])];

export const NEUTRAL_BONE = Object.freeze({
  rotation: Object.freeze([0, 0, 0]),
  position: Object.freeze([0, 0, 0]),
  scale: Object.freeze([1, 1, 1]),
});

/* 把 pose 表里某个骨骼的值统一成 {rotation, position, scale} */
export function bonePose(pose, name) {
  const p = pose && typeof pose === 'object' ? pose[name] : null;
  if (!p) return NEUTRAL_BONE;
  if (Array.isArray(p)) {
    return { rotation: VEC3(p, [0, 0, 0]), position: [0, 0, 0], scale: [1, 1, 1] };
  }
  return {
    rotation: VEC3(p.rotation, [0, 0, 0]),
    position: VEC3(p.position, [0, 0, 0]),
    scale: v3scale(VEC3(p.scale, [1, 1, 1])),
  };
}

const v3scale = (s) => [NUM(s[0], 1), NUM(s[1], 1), NUM(s[2], 1)];

/* 立方体某个面的 UV 矩形（texel）：面里存了就用面的；全零时按实体 boxUV 表从 0,0 现算 */
function rectOf(cube, dir, w, h, d) {
  const f = cube.faces?.[dir];
  const uv = f?.uv;
  if (Array.isArray(uv) && uv.some((v) => Math.abs(NUM(v, 0)) > 1e-9)) {
    return [NUM(uv[0]), NUM(uv[1]), NUM(uv[2]), NUM(uv[3])];
  }
  const off = cube.uv_offset || [0, 0];
  const table = boxUV({
    u: NUM(off[0], 0), v: NUM(off[1], 0),
    w: Math.floor(w + 1e-7), h: Math.floor(h + 1e-7), d: Math.floor(d + 1e-7),
  });
  return table[dir].slice();
}

/* 组对父空间一个点的变换：绕枢轴缩放 → 绕枢轴静态 rotation → 绕枢轴动画 rotation → 父空间平移。
 * 静态与动画分成两次旋转（和旧 buildRig 的 stat 后再 rot 一致：四足动物的 body 静态 90° + 走路 z 摆动
 * 必须按这个顺序叠加，直接相加分量会改变转序）。 */
export function applyBone(p, group, anim) {
  const o = group.origin || [0, 0, 0];
  const base = group.rotation || [0, 0, 0];
  const a = anim || NEUTRAL_BONE;
  const sc = a.scale || [1, 1, 1];
  const pos = a.position || [0, 0, 0];
  let q = [
    (p[0] - o[0]) * NUM(sc[0], 1) + o[0],
    (p[1] - o[1]) * NUM(sc[1], 1) + o[1],
    (p[2] - o[2]) * NUM(sc[2], 1) + o[2],
  ];
  if (base[0] || base[1] || base[2]) q = rotateAboutPivot(q, o, base);
  const ar = a.rotation || [0, 0, 0];
  if (ar[0] || ar[1] || ar[2]) q = rotateAboutPivot(q, o, ar);
  return [q[0] + NUM(pos[0]), q[1] + NUM(pos[1]), q[2] + NUM(pos[2])];
}

/* 单个立方体 → 六个面（未套骨骼链），part 由调用方填 */
function cubeFaces(cube, part, warn) {
  const out = [];
  if (cube.visibility === false) return out;
  const { from, to } = cubeBox(cube);
  const [x, y, z] = from;
  const w = to[0] - x, h = to[1] - y, d = to[2] - z;
  const origin = cube.origin || [0, 0, 0];
  const cRot = cube.rotation || [0, 0, 0];
  const hasRot = !!(cRot[0] || cRot[1] || cRot[2]);
  const mirror = !!cube.mirror_uv;
  /* 每个面的基底矩形（未换带）；box_uv 打开时按当前尺寸重算，与 preset 的显式 UV 一致 */
  const rects = {};
  for (const dir of BOX_DIRS) rects[dir] = rectOf(cube, dir, w, h, d);
  for (const dir of BOX_DIRS) {
    const f = cube.faces?.[dir];
    if (!f || f.enabled === false) continue;
    if (w === 0 || h === 0 || d === 0) { warn?.(`零尺寸立方体 ${cube.name}`); continue; }
    const local = FACES[dir](x, y, z, w, h, d);
    /* geometry：先绕立方体 origin 做自己的 rotation（preRot） */
    const world = hasRot ? local.map((c) => rotateAboutPivot(c, origin, cRot)) : local;
    /* UV：在盒子相对坐标里算（不能拿旋转/平移后的世界包围盒算，否则手臂平举贴图会横过来） */
    let lrel = FACES[dir](x - origin[0], y - origin[1], z - origin[2], w, h, d);
    if (hasRot) lrel = lrel.map((c) => rotateAboutPivot(c, [0, 0, 0], cRot));
    const rect = mirror && dir === 'west' ? rects.east : mirror && dir === 'east' ? rects.west : rects[dir];
    const uvs = faceUV(dir, lrel, rect, mirror);
    out.push({
      part,
      cube: cube.name,
      uuid: cube.uuid,
      dir,
      corners: world,
      uv: rect.slice(),
      uvs,
      cellKind: cube.cellKind || null,
    });
  }
  return out;
}

/* 收集带骨骼链的立方体：chain 是根→叶的组数组 */
function collect(doc, warn) {
  const byUuid = new Map((doc.elements || []).map((el) => [el.uuid, el]));
  const seen = new Set();
  const jobs = [];
  const visit = (list, chain, hidden) => {
    for (const item of list || []) {
      if (typeof item === 'string') {
        const cube = byUuid.get(item);
        if (!cube) continue;
        seen.add(cube.uuid);
        if (!hidden) jobs.push({ cube, chain });
      } else if (item && Array.isArray(item.children)) {
        const hid = hidden || item.visibility === false;
        if (!hid) visit(item.children, [...chain, item], false);
        else {
          /* 仍标记 seen，避免悬空立方体跑到根上 */
          const mark = (ls) => {
            for (const c of ls) {
              if (typeof c === 'string') seen.add(c);
              else if (c && Array.isArray(c.children)) mark(c.children);
            }
          };
          mark(item.children);
        }
      }
    }
  };
  visit(doc.outliner || [], [], false);
  /* 没挂进大纲的立方体：仍渲染成独立根节点（不丢几何），part 用立方体名 */
  for (const cube of doc.elements || []) {
    if (!seen.has(cube.uuid) && cube.visibility !== false) jobs.push({ cube, chain: [] });
  }
  return jobs;
}

/* doc + pose → 面数组（与 buildRig 输出逐字段同形） */
export function buildEntityMesh(doc, pose = {}, options = {}) {
  const out = [];
  for (const { cube, chain } of collect(doc, options.warn)) {
    const part = chain.length ? chain[chain.length - 1].name : cube.name;
    const raw = cubeFaces(cube, part, options.warn);
    if (!raw.length) continue;
    if (chain.length) {
      /* 从叶到根依次套组变换（父组变换作用在子组结果之上） */
      const anims = chain.map((g) => bonePose(pose, g.name));
      for (const f of raw) {
        f.corners = f.corners.map((p) => {
          let q = p;
          for (let i = chain.length - 1; i >= 0; i--) q = applyBone(q, chain[i], anims[i]);
          return q;
        });
      }
    }
    out.push(...raw);
  }
  return out;
}

/* 模型空间（y 向下）的轴对齐包围盒 */
export function meshBounds(faces) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const f of faces || []) {
    for (const c of f.corners) for (let i = 0; i < 3; i++) {
      if (c[i] < min[i]) min[i] = c[i];
      if (c[i] > max[i]) max[i] = c[i];
    }
  }
  if (!Number.isFinite(min[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

/* 一个骨骼（及其子树）在模型空间里的包围盒：UI 高亮 / 点选 / pivot 投影用 */
export function boneBounds(doc, groupName, pose = {}) {
  const faces = buildEntityMesh(doc, pose).filter((f) => f.part === groupName);
  return meshBounds(faces);
}

export { BOX_DIRS };
