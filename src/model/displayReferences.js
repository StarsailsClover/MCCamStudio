/* ModelStudio Display 场景参考物网格
 *
 * 逐点对照 Blockbench v5.2.4：
 *   - `js/display_mode/display_references.ts` 的参考元素（displayReferenceDefs.js 原样移植）；
 *   - `js/preview/preview_scenes.ts` PreviewModel 与 `display_mode.js` refModel.buildModel：
 *       THREE.BoxGeometry(size) 居中后按 pos 平移（pos 是盒子中心，不是最小角）；
 *       origin 为旋转枢轴，rotation 为 XYZ 欧拉角（参考物只用单轴 X）；
 *       面 UV 四角 [u0,v0],[u1,v0],[u0,v1],[u1,v1]（texel，原点左上），
 *       face.rotation 每 90° 旋转 [a2,a0,a3,a1]（与 mesh.js / cube.js updateUV 一致）；
 *   - 光照用 texture.vert.glsl 公式（LIGHTSIDE=0）：
 *       light = ((1+Ny)/2)*0.5 + Nx²*(-0.15) + Nz²*0.05 + 0.5；
 *       monitor 的材质是 MeshBasicMaterial(0x101013)，unlit。
 *
 * 参考物不套 display_area（Blockbench `refModel.load` 把 model 直接 add 到 scene），
 * 主模型才套 display_area；这与旧实现“先建 y 向下实体再翻转 + 通用 mesh UV”不同：
 * 参考元素本身就在 y 向上场景坐标里，带反转端点的 UV（如 up uv [16,8,8,0]）直接按端点取角。
 */
//    GitHub@StarsailsClover

import { DISPLAY_REFERENCE_DEFS } from './displayReferenceDefs.js';
import { facePositions, FACE_NORMALS, rotateCornerUVs, VERTEX_STRIDE } from './mesh.js';
import { rotateVec3 } from './doc.js';

const DIRS = ['north', 'east', 'south', 'west', 'up', 'down'];
const ASSET_BASE = '/entity/ref/';

/* Blockbench displayReferenceObjects.refmodels 的 models 列表（只列 B6 用到的） */
export const DISPLAY_REFERENCE_MODELS = Object.freeze({
  player: [{ def: 'player', texture: 'player_steve.png', path: '/entity/player_steve.png' }],
  armor_stand: [{ def: 'armor_stand', texture: 'armorstand.png', path: '/entity/armorstand.png' }],
  monitor: [{ def: 'monitor', solid: [16 / 255, 16 / 255, 19 / 255] }],
  block: [{ def: 'block', texture: 'missing.png' }],
  frame: [{ def: 'frame_block', texture: 'missing.png' }, { def: 'frame', texture: 'item_frame.png' }],
  frame_invisible: [{ def: 'frame_block', texture: 'missing.png' }],
  flower_pot: [{ def: 'flower_pot', texture: 'flower_pot.png' }],
  shelf: [{ def: 'shelf', texture: 'oak_shelf.png' }],
  shelf_left: [{ def: 'shelf', texture: 'oak_shelf.png' }],
  shelf_center: [{ def: 'shelf', texture: 'oak_shelf.png' }],
  shelf_right: [{ def: 'shelf', texture: 'oak_shelf.png' }],
});

export function referenceTexturePath(name) { return ASSET_BASE + name; }

/* Blockbench texture.vert.glsl 的默认光（LIGHTSIDE=0） */
export function blockbenchShade(normal) {
  const n = normal;
  const yLight = (1 + n[1]) * 0.5;
  return yLight * 0.5 + n[0] * n[0] * -0.15 + n[2] * n[2] * 0.05 + 0.5;
}

function rotateAboutOrigin(p, origin, rotation) {
  if (!rotation || (!rotation[0] && !rotation[1] && !rotation[2])) return p;
  const q = rotateVec3([p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]], rotation);
  return [q[0] + origin[0], q[1] + origin[1], q[2] + origin[2]];
}

/* 单张 Blockbench 参考定义 → 顶点层（纯函数）
 * 返回 { layerKey, texture, textureSize, data:Float32Array, quads, bounds } */
export function buildReferenceModelMesh(piece, def) {
  const textureSize = piece.textureSize || def.texture_size || [16, 16];
  const unlit = !piece.texture || !!piece.solid;
  const layerKey = piece.texture ? `ref:${piece.texture.replace(/\.png$/i, '')}` : `solid:${piece.solid ? 'monitor' : 'ref'}`;
  const data = [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let quads = 0;
  for (const el of def.elements || []) {
    const size = el.size || [0, 0, 0];
    const pos = el.pos || [0, 0, 0];
    const origin = el.origin || [0, 0, 0];
    const rotation = el.rotation || [0, 0, 0];
    const from = [pos[0] - size[0] / 2, pos[1] - size[1] / 2, pos[2] - size[2] / 2];
    const to = [pos[0] + size[0] / 2, pos[1] + size[1] / 2, pos[2] + size[2] / 2];
    for (const dir of DIRS) {
      const face = el[dir];
      if (!face || !Array.isArray(face.uv)) continue;
      const local = facePositions(dir, from, to);
      const world = local.map((p) => rotateAboutOrigin(p, origin, rotation));
      const [u0, v0, u1, v1] = face.uv;
      const base = [
        [u0 / textureSize[0], v0 / textureSize[1]],
        [u1 / textureSize[0], v0 / textureSize[1]],
        [u0 / textureSize[0], v1 / textureSize[1]],
        [u1 / textureSize[0], v1 / textureSize[1]],
      ];
      const cuv = rotateCornerUVs(base, face.rotation || 0);
      const normal = rotateVec3(FACE_NORMALS[dir], rotation);
      const shade = unlit ? 1 : blockbenchShade(normal);
      /* 与 Blockbench BoxGeometry 相同的三角索引 (0,2,1)(2,3,1) */
      for (const i of [0, 2, 1, 2, 3, 1]) {
        const p = world[i];
        data.push(p[0], p[1], p[2], cuv[i][0], cuv[i][1], shade);
        for (let k = 0; k < 3; k++) {
          if (p[k] < min[k]) min[k] = p[k];
          if (p[k] > max[k]) max[k] = p[k];
        }
      }
      quads++;
    }
  }
  return {
    layerKey, texture: piece.texture || null, path: piece.path || null, textureSize, unlit,
    solid: !piece.texture, tint: piece.solid ? piece.solid.slice() : [1, 1, 1],
    data: new Float32Array(data), quads,
    bounds: quads ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] },
  };
}

const REF_CACHE = new Map();

/* refId → { mesh, textures:[{key,path}], imageKey, texturePath } */
export function buildDisplayReferenceModels(refId) {
  if (REF_CACHE.has(refId)) return REF_CACHE.get(refId);
  const pieces = DISPLAY_REFERENCE_MODELS[refId];
  if (!pieces) return null;
  const layerMap = new Map();
  const textures = [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let quads = 0, cubes = 0;
  for (const piece of pieces) {
    const def = DISPLAY_REFERENCE_DEFS[piece.def];
    if (!def) continue;
    const built = buildReferenceModelMesh(piece, def);
    let layer = layerMap.get(built.layerKey);
    if (!layer) {
      layer = {
        key: built.layerKey, texKey: built.texture ? built.layerKey : '',
        tint: built.tint, solid: built.solid, data: [],
      };
      layerMap.set(built.layerKey, layer);
      if (built.texture) textures.push({ key: built.layerKey, path: built.path || referenceTexturePath(built.texture) });
    }
    for (let i = 0; i < built.data.length; i++) layer.data.push(built.data[i]);
    for (let k = 0; k < 3; k++) {
      if (built.bounds.min[k] < min[k]) min[k] = built.bounds.min[k];
      if (built.bounds.max[k] > max[k]) max[k] = built.bounds.max[k];
    }
    quads += built.quads;
    cubes += (def.elements || []).length;
  }
  const layers = [];
  for (const [, l] of layerMap) {
    layers.push({ ...l, data: new Float32Array(l.data) });
  }
  const mesh = { layers, bounds: quads ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] }, quads, cubes, displaySlot: null };
  const out = {
    mesh, textures,
    imageKey: textures[0]?.key || null,
    texturePath: textures[0]?.path || null,
  };
  REF_CACHE.set(refId, out);
  return out;
}

/* 兼容 test 断言：某个参考物包含多少个顶点层 / 每层步长 */
export const REF_VERTEX_STRIDE = VERTEX_STRIDE;
