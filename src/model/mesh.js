/* ModelDoc → 渲染网格（纯函数，node 可测）
 *
 * 顶点/UV 口径逐点对照 Blockbench v5.2.4：
 *   - js/util/three_custom.js  setShape()：六个面各 4 个顶点，顺序 [v0,v1,v2,v3]；
 *   - js/outliner/types/cube.js updateFaces()：索引 [0,2,1, 2,3,1]；
 *   - updateUV()：UV 四角 [[u0,v0],[u1,v0],[u0,v1],[u1,v1]]，face.rotation 每 90° 旋转一次
 *     arr = [arr[2], arr[0], arr[3], arr[1]]；box_uv 时 uv 取 boxUV(el) 并加 1/64 texel 防渗边；
 *   - 贴图采样：顶点 UV 直接用 texel / resolution（渲染器上传贴图时 UNPACK_FLIP_Y=false，v 向下）。
 * 输出每个顶点 6 个 float：pos3 + uv2 + shade1；按贴图 uuid 分层（没挂贴图的面进 key='' 用棋盘格）。
 */
//    GitHub@StarsailsClover

import { FACE_NAMES, boxUV, cubeBox } from './doc.js';
import { modelMatrices, transformPoint } from './transform.js';

/* 原版面朝向亮度（Minecraft BlockModel 的 shade 系数） */
export const FACE_SHADE = Object.freeze({ up: 1.0, down: 0.5, north: 0.8, south: 0.8, east: 0.6, west: 0.6 });
export const FACE_NORMALS = Object.freeze({
  north: [0, 0, -1], east: [1, 0, 0], south: [0, 0, 1], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0],
});
export const VERTEX_STRIDE = 6;

/* 每个面的 4 个顶点（局部坐标，盒内），顺序同 Blockbench setShape() */
export function facePositions(dir, from, to) {
  const [x, y, z] = from;
  const [X, Y, Z] = to;
  switch (dir) {
    case 'east': return [[X, Y, Z], [X, Y, z], [X, y, Z], [X, y, z]];
    case 'west': return [[x, Y, z], [x, Y, Z], [x, y, z], [x, y, Z]];
    case 'up': return [[x, Y, z], [X, Y, z], [x, Y, Z], [X, Y, Z]];
    case 'down': return [[x, y, Z], [X, y, Z], [x, y, z], [X, y, z]];
    case 'south': return [[x, Y, Z], [X, Y, Z], [x, y, Z], [X, y, Z]];
    case 'north': return [[X, Y, z], [x, Y, z], [X, y, z], [x, y, z]];
    default: return null;
  }
}

/* Blockbench updateUV 的 corner 旋转：rotation 为 0/90/180/270 */
export function rotateCornerUVs(corners, rotation) {
  let a = corners;
  const steps = Math.round((((Number(rotation) || 0) % 360) + 360) % 360 / 90);
  for (let i = 0; i < steps; i++) a = [a[2], a[0], a[3], a[1]];
  return a;
}

/* 这个面实际生效的 UV 矩形 [u0,v0,u1,v1]（box_uv 时取 boxUV 展开 + 防渗边） */
export function resolveFaceUV(doc, el, dir) {
  if (el.box_uv) {
    const uv = boxUV(el)[dir].slice();
    for (let si = 0; si < 2; si++) {
      let margin = 1 / 64;
      if (uv[si] > uv[si + 2]) margin = -margin;
      uv[si] += margin;
      uv[si + 2] -= margin;
    }
    return uv;
  }
  return el.faces[dir].uv.slice();
}

/* 立方体局部盒（inflate/stretch 应用后；零厚度轴补 0.001 同 Blockbench） */
export function solidBox(el) {
  const b = cubeBox(el);
  const from = b.from.slice(), to = b.to.slice();
  for (let i = 0; i < 3; i++) if (from[i] === to[i]) to[i] += 0.001;
  return { from, to };
}

/* doc → { layers: [{ key, data: Float32Array }], quads, bounds, cubes }
 * options: { hideUnbound? } 不传时没挂贴图的面进 key='' 的棋盘格层（编辑器里能看见新立方体）。
 */
export function buildModelMesh(doc, options = {}) {
  const rw = Math.max(1, doc.resolution?.width || 16);
  const rh = Math.max(1, doc.resolution?.height || 16);
  const entries = modelMatrices(doc);
  const layers = new Map();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let quads = 0;

  const layer = (key) => {
    if (!layers.has(key)) layers.set(key, { key, data: [] });
    return layers.get(key).data;
  };
  const pushVert = (arr, p, u, v, shade) => {
    arr.push(p[0], p[1], p[2], u, v, shade);
    if (p[0] < min[0]) min[0] = p[0]; if (p[0] > max[0]) max[0] = p[0];
    if (p[1] < min[1]) min[1] = p[1]; if (p[1] > max[1]) max[1] = p[1];
    if (p[2] < min[2]) min[2] = p[2]; if (p[2] > max[2]) max[2] = p[2];
  };

  for (const { cube, matrix, group } of entries) {
    if (!options.includeHidden && cube.visibility === false) continue;
    const { from, to } = solidBox(cube);
    for (const dir of FACE_NAMES) {
      const f = cube.faces?.[dir];
      if (!f || f.enabled === false) continue;
      const key = typeof f.texture === 'string' && f.texture ? f.texture : '';
      if (options.hideUnbound && !key) continue;
      const local = facePositions(dir, from, to);
      const uv = resolveFaceUV(doc, cube, dir);
      const base = [
        [uv[0] / rw, uv[1] / rh], [uv[2] / rw, uv[1] / rh],
        [uv[0] / rw, uv[3] / rh], [uv[2] / rw, uv[3] / rh],
      ];
      const cuv = rotateCornerUVs(base, f.rotation);
      const world = local.map((p) => transformPoint(matrix, p));
      const flat = cube.shade === false || (group && group.shade === false);
      const shade = flat ? 1 : FACE_SHADE[dir];
      const arr = layer(key);
      /* 两个三角形：(v0,v2,v1) 与 (v2,v3,v1) */
      for (const i of [0, 2, 1, 2, 3, 1]) {
        pushVert(arr, world[i], cuv[i][0], cuv[i][1], shade);
      }
      quads++;
    }
  }

  const outLayers = [];
  for (const [key, obj] of layers) outLayers.push({ key, data: new Float32Array(obj.data) });
  const bounds = quads ? { min, max } : { min: [-8, 0, -8], max: [8, 16, 8] };
  return { layers: outLayers, quads, bounds, cubes: entries.length };
}

/* 选中立方体的线框（世界空间，12 条边 → 24 个顶点 × 3 float） */
export function cubeOutline(doc, uuid) {
  const hit = modelMatrices(doc).find((e) => e.cube.uuid === uuid);
  if (!hit) return null;
  const { from, to } = cubeBox(hit.cube);
  const [x, y, z] = from, [X, Y, Z] = to;
  const pts = [
    [x, y, z], [X, y, z], [X, y, z], [X, y, Z], [X, y, Z], [x, y, Z], [x, y, Z], [x, y, z],
    [x, Y, z], [X, Y, z], [X, Y, z], [X, Y, Z], [X, Y, Z], [x, Y, Z], [x, Y, Z], [x, Y, z],
    [x, y, z], [x, Y, z], [X, y, z], [X, Y, z], [X, y, Z], [X, Y, Z], [x, y, Z], [x, Y, Z],
  ];
  const out = new Float32Array(pts.length * 3);
  pts.forEach((p, i) => { const w = transformPoint(hit.matrix, p); out.set(w, i * 3); });
  return out;
}

/* 整个模型的轴对齐包围盒在世界里的角点（相机取景用） */
export function modelBounds(doc) {
  const mesh = buildModelMesh(doc, { includeHidden: false });
  return mesh.bounds;
}