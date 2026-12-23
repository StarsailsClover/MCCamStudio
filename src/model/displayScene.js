/* ModelStudio B6 · Display 展示模式场景 / 相机 / 参考物
 *
 * 对照 Blockbench v5.2.4 `js/display_mode/display_mode.js`：
 *   - `DisplayMode.load*` 的每个槽位相机位置/目标（第三/第一/头/GUI 正交/地面/展示框/嵌入/货架）；
 *   - refModel.updateBasePosition 的 `setDisplayArea(...)`：把模型（displayTransform 后在 0..16 中心坐标）
 *     通过 display_area 的 T(pos)·R(rot)·S(scale) 放进场景坐标（参考物同场景，坐标与 Blockbench 一致）；
 *   - GUI：loadGUI 的 display_area scale=0.4、相机 [0,0,32]→[0,0,0] 正交，配合
 *     updateGUISlotCrop 的 ±3.2001 世界裁剪平面；
 *   - 参考物：玩家/盔甲架用仓库已有 entity preset 贴图，其余方块/展示框/花盆/货架/监视器用实体色盒；
 *     GUI 的物品栏九格/完整物品栏/HUD 走 HTML 叠加层（对应 Blockbench canvas_scenes ReferenceImage）。
 */
//    GitHub@StarsailsClover

import { DISPLAY_SLOTS, normalizeDisplaySlot } from './display.js';
import { buildModelMesh, facePositions, FACE_SHADE, FACE_NORMALS } from './mesh.js';
import { presetToDoc } from '../entity/presetToDoc.js';

const DEG = Math.PI / 180;
const round = (v) => Math.round(v * 1e6) / 1e6;

/* 每个槽位：Blockbench 相机（position/target，世界坐标与参考物同系）+ 可选参考物列表 */
export const DISPLAY_SCENE_DEFS = Object.freeze({
  thirdperson_righthand: {
    camera: { position: [-44, 40, -44], target: [0, 14, 0] },
    refs: ['player', 'armor_stand'], defaultRef: 'player',
  },
  thirdperson_lefthand: {
    camera: { position: [-44, 40, -44], target: [0, 14, 0] },
    refs: ['player', 'armor_stand'], defaultRef: 'player',
  },
  firstperson_righthand: {
    camera: { position: [0, 24, 32.4], target: [0, 24, 0], locked: true, fov: 'firstperson' },
    refs: ['monitor'], defaultRef: 'monitor',
  },
  firstperson_lefthand: {
    camera: { position: [0, 24, 32.4], target: [0, 24, 0], locked: true, fov: 'firstperson' },
    refs: ['monitor'], defaultRef: 'monitor',
  },
  head: {
    camera: { position: [-30, 40, -30], target: [0, 22, 0] },
    refs: ['player', 'armor_stand'], defaultRef: 'player',
  },
  gui: {
    camera: { position: [0, 0, 32], target: [0, 0, 0], projection: 'orthographic', locked: true, span: 8 },
    refs: ['inventory_nine', 'inventory_full', 'hud'], defaultRef: 'inventory_nine',
  },
  ground: {
    camera: { position: [-40, 37, -40], target: [0, 3, 0] },
    refs: ['block'], defaultRef: 'block',
  },
  fixed: {
    camera: { position: [-24, 18, -50], target: [0, 1, -5] },
    refs: ['frame', 'frame_invisible'], defaultRef: 'frame',
  },
  embedded: {
    camera: { position: [-24, 18, -50], target: [0, 4, 0] },
    refs: ['flower_pot'], defaultRef: 'flower_pot',
  },
  on_shelf: {
    camera: { position: [-30, 25, -30], target: [0, 8, 0] },
    refs: ['shelf', 'shelf_left', 'shelf_center', 'shelf_right'], defaultRef: 'shelf',
  },
});

export const DISPLAY_REF_LABELS = Object.freeze({
  player: '玩家 Steve', armor_stand: '盔甲架', monitor: '第一人称监视器',
  block: '地面方块', frame: '物品展示框', frame_invisible: '隐藏展示框',
  flower_pot: '花盆', shelf: '货架', shelf_left: '货架左槽', shelf_center: '货架中槽', shelf_right: '货架右槽',
  inventory_nine: '物品栏九格', inventory_full: '完整物品栏', hud: 'HUD',
});

export function defaultDisplayRef(slotId) {
  return DISPLAY_SCENE_DEFS[slotId]?.defaultRef || '';
}

export function displaySceneRefs(slotId) {
  return (DISPLAY_SCENE_DEFS[slotId]?.refs || []).slice();
}

export function isDisplayCameraLocked(slotId) {
  return !!DISPLAY_SCENE_DEFS[slotId]?.camera?.locked;
}

/* 槽位 + 参考物 → display_area；数值对齐 display_mode.js refModel.updateBasePosition */
export function displayAreaFor(slotId, refId) {
  const ref = refId || defaultDisplayRef(slotId);
  switch (ref) {
    case 'player': {
      if (slotId === 'thirdperson_righthand' || slotId === 'thirdperson_lefthand') {
        const angle = 22.5 * DEG;
        const x = 6;
        const y = 22 - Math.cos(angle) * 10 + Math.sin(angle) * 2;
        const z = Math.sin(angle) * 10 + Math.cos(angle) * 2;
        const left = slotId.includes('lefthand');
        return { pos: [left ? -x : x, round(y), round(-z)], rot: [round(-90 + 22.5), 0, 0], scale: [1, 1, 1] };
      }
      if (slotId === 'head') return { pos: [0, 28, 0], rot: [0, 0, 0], scale: [0.625, 0.625, 0.625] };
      break;
    }
    case 'armor_stand': {
      if (slotId === 'thirdperson_righthand') return { pos: [6, 12, -2], rot: [-90, 0, 0], scale: [1, 1, 1] };
      if (slotId === 'thirdperson_lefthand') return { pos: [-6, 12, -2], rot: [-90, 0, 0], scale: [1, 1, 1] };
      if (slotId === 'head') return { pos: [0, 27, 0], rot: [0, 0, 0], scale: [0.625, 0.625, 0.625] };
      break;
    }
    case 'monitor': {
      const side = String(slotId).includes('lefthand') ? -1 : 1;
      return { pos: [round(side * 9.039), round(-8.318 + 24), 20.8], rot: [0, 0, 0], scale: [1, 1, 1] };
    }
    case 'block':
      return { pos: [8, 4, 8], rot: [0, 0, 0], scale: [1, 1, 1] };
    case 'frame':
      return { pos: [8, 8, -1], rot: [0, 0, 0], scale: [0.5, 0.5, 0.5] };
    case 'frame_invisible':
      return { pos: [8, 8, 0], rot: [0, 0, 0], scale: [0.5, 0.5, 0.5] };
    case 'flower_pot':
      return { pos: [0, 12, 0], rot: [0, 0, 0], scale: [1, 1, 1] };
    case 'shelf':
    case 'shelf_left':
    case 'shelf_center':
    case 'shelf_right': {
      const x = ref === 'shelf_left' ? 13 : ref === 'shelf_right' ? 3 : 8;
      return { pos: [x, 7.75, 12], rot: [0, 180, 0], scale: [0.25, 0.25, 0.25] };
    }
    default:
      break;
  }
  if (slotId === 'gui') return { pos: [0, 0, 0], rot: [0, 0, 0], scale: [0.4, 0.4, 0.4] };
  return { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] };
}

/* Blockbench preview：普通槽 setFocalLength(45)（35mm 胶片 gauge → 垂直 FOV）；第一人称 getOptimalFocalLength(aspect) */
export function displayFovFromFocalLength(focal) {
  return 2 * Math.atan(17.5 / Math.max(0.01, focal));
}
export const DISPLAY_DEFAULT_FOV = displayFovFromFocalLength(45);
export function optimalFirstpersonFocalLength(aspect = 1.6) {
  const a = Math.max(0.01, aspect);
  if (a > 1.7) return 18 / a;
  if (a > 1.0) return 16.57 - 3.57 * a;
  return 13 * a;
}
export function optimalFirstpersonFov(aspect = 1.6) {
  return displayFovFromFocalLength(optimalFirstpersonFocalLength(aspect));
}

/* Blockbench 相机 position/target → ModelStudio cam（球坐标 eye=target+[sin(yaw)cos(pitch),sin(pitch),cos(yaw)cos(pitch)]·dist） */
export function displayCameraFromScene(slotId) {
  const def = DISPLAY_SCENE_DEFS[slotId];
  if (!def) return null;
  const c = def.camera;
  const target = c.target.slice();
  const dx = c.position[0] - target[0];
  const dy = c.position[1] - target[1];
  const dz = c.position[2] - target[2];
  const dist = Math.hypot(dx, dy, dz);
  const ortho = c.projection === 'orthographic';
  return {
    target,
    yaw: Math.atan2(dx, dz),
    pitch: Math.asin(Math.max(-1, Math.min(1, dy / dist))),
    dist,
    ortho,
    span: ortho ? (c.span || 8) : 26,
    fov: c.fov === 'firstperson' ? optimalFirstpersonFov(1.6) : DISPLAY_DEFAULT_FOV,
    locked: !!c.locked,
    firstpersonFov: c.fov === 'firstperson',
  };
}

/* GUI 槽位的世界裁剪面：Blockbench clip_planes 的 ±3.2001（display_area scale=0.4 后） */
export const GUI_CLIP_RECT = Object.freeze([-3.2001, -3.2001, 3.2001, 3.2001]);

export function getDisplayScene(slotId, refId) {
  if (!slotId || !DISPLAY_SCENES_HAS(slotId)) return null;
  const refs = displaySceneRefs(slotId);
  const ref = refs.includes(refId) ? refId : defaultDisplayRef(slotId);
  return {
    slotId,
    refId: ref,
    refs,
    defaultRef: defaultDisplayRef(slotId),
    camera: displayCameraFromScene(slotId),
    locked: isDisplayCameraLocked(slotId),
    area: displayAreaFor(slotId, ref),
    clip: slotId === 'gui' ? GUI_CLIP_RECT.slice() : null,
    overlay: slotId === 'gui' ? ref : (slotId.startsWith('firstperson') ? 'crosshair' : null),
    has3dRef: !['inventory_nine', 'inventory_full', 'hud', 'frame_invisible'].includes(ref),
  };
}
function DISPLAY_SCENES_HAS(slotId) { return DISPLAY_SLOTS.includes(slotId); }

/* ── 纯色参考盒 → 与 buildModelMesh 相同顶点格式的网格 ── */
function solidBoxesMesh(boxes) {
  const layers = new Map();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let quads = 0;
  const push = (arr, p, shade) => {
    arr.push(p[0], p[1], p[2], 0.5, 0.5, shade);
    for (let i = 0; i < 3; i++) { if (p[i] < min[i]) min[i] = p[i]; if (p[i] > max[i]) max[i] = p[i]; }
  };
  for (const box of boxes) {
    const col = box.color || [0.5, 0.5, 0.5];
    const key = `solid:${col.map((v) => Math.round(v * 255)).join(',')}`;
    if (!layers.has(key)) layers.set(key, { key, texKey: '', tint: col.slice(), solid: true, data: [] });
    const arr = layers.get(key).data;
    const dirs = box.faces || ['north', 'east', 'south', 'west', 'up', 'down'];
    for (const dir of dirs) {
      const pts = facePositions(dir, box.from, box.to);
      if (!pts) continue;
      const shade = (box.shade === false ? 1 : FACE_SHADE[dir]) * (box.brightness ?? 0.82);
      /* 与 mesh.js 相同的三角索引 (v0,v2,v1)(v2,v3,v1)，并保证法线朝外 */
      const normal = FACE_NORMALS[dir];
      const a = pts[0], b = pts[1], c = pts[2];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const flip = (nx * normal[0] + ny * normal[1] + nz * normal[2]) < 0;
      const order = flip ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 2, 3, 1];
      for (const i of order) push(arr, pts[i], shade);
      quads++;
    }
  }
  const outLayers = [];
  for (const [, obj] of layers) {
    if (obj.data.length) outLayers.push({ ...obj, data: new Float32Array(obj.data) });
  }
  return { layers: outLayers, bounds: { min, max }, quads, solid: true };
}

const REF_ENTITY_CACHE = new Map();
function entityRefMesh(kind, slotId = '') {
  /* Blockbench updateBasePosition：玩家参考模型在第三右/左手槽把对应手臂绕 X 抬 22.5° */
  const armPose = kind === 'player' && ['thirdperson_righthand', 'thirdperson_lefthand'].includes(slotId) ? slotId : '';
  const cacheKey = `${kind}|${armPose}`;
  if (REF_ENTITY_CACHE.has(cacheKey)) return REF_ENTITY_CACHE.get(cacheKey);
  const doc = presetToDoc(kind, { clipNames: [] });
  if (armPose) {
    const armName = armPose === 'thirdperson_lefthand' ? 'left_arm' : 'right_arm';
    const grp = (doc.outliner || []).find((n) => n && n.type === 'group' && n.name === armName);
    /* entity 文档 y 向下（随后 mesh y=24-y 翻到场景 y 向上），故旋转角取负与 Blockbench +22.5° 同向 */
    if (grp) grp.rotation = [-22.5, 0, 0];
  }
  const mesh = buildModelMesh(doc, { hideUnbound: false, tintPalette: false });
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const layers = mesh.layers.map((layer) => {
    const data = new Float32Array(layer.data);
    /* 实体模型坐标 y 向下（头 -8、脚 24）→ 参考物世界坐标 y 向上（脚 0、头 32） */
    for (let i = 0; i < data.length; i += 6) {
      data[i + 1] = 24 - data[i + 1];
      const x = data[i], y = data[i + 1], z = data[i + 2];
      if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
      if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
      if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
    }
    const key = `ref:${kind}`;
    return { key, texKey: key, tint: kind === 'player' ? [0.88, 0.92, 0.96] : [0.92, 0.9, 0.86], data };
  });
  const out = {
    mesh: { layers, bounds: { min, max }, quads: mesh.quads, cubes: mesh.cubes, displaySlot: null },
    imageKey: `ref:${kind}`,
    texturePath: kind === 'armor_stand' ? '/entity/armorstand.png' : '/entity/player_steve.png',
  };
  REF_ENTITY_CACHE.set(cacheKey, out);
  return out;
}

const REF_MESH_CACHE = new Map();
function solidRef(id, boxes) {
  if (REF_MESH_CACHE.has(id)) return REF_MESH_CACHE.get(id);
  const out = { mesh: solidBoxesMesh(boxes), imageKey: null, texturePath: null };
  REF_MESH_CACHE.set(id, out);
  return out;
}

function buildMonitorRef() {
  const dark = [0.065, 0.065, 0.085];
  return solidRef('monitor', [
    { from: [-4, 24.93, 31.14], to: [4, 32.93, 31.26], color: dark, shade: false },
    { from: [-4, 15.07, 31.14], to: [4, 23.07, 31.26], color: dark, shade: false },
    { from: [1.65, 20, 31.14], to: [9.65, 28, 31.26], color: dark, shade: false },
    { from: [-9.65, 20, 31.14], to: [-1.65, 28, 31.26], color: dark, shade: false },
  ]);
}
function buildBlockRef() {
  return solidRef('block', [
    { from: [0, -15.98, 0], to: [16, 0.02, 16], color: [0.40, 0.43, 0.38] },
  ]);
}
function buildFrameRef() {
  const leather = [0.56, 0.40, 0.23], rim = [0.72, 0.56, 0.34];
  return solidRef('frame', [
    { from: [2, 2, -0.8], to: [3, 14, -0.1], color: leather },
    { from: [13, 2, -0.8], to: [14, 14, -0.1], color: leather },
    { from: [2, 13, -0.8], to: [14, 14, -0.1], color: leather },
    { from: [2, 2, -0.8], to: [14, 3, -0.1], color: leather },
    { from: [2.4, 2.4, -0.9], to: [2.7, 13.6, -0.1], color: rim, shade: false },
    { from: [13.3, 2.4, -0.9], to: [13.6, 13.6, -0.1], color: rim, shade: false },
  ]);
}
function buildFlowerPotRef() {
  const pot = [0.56, 0.30, 0.20], dark = [0.42, 0.21, 0.14];
  return solidRef('flower_pot', [
    { from: [-3, 0, -3], to: [3, 1, 3], color: dark },
    { from: [-3, 1, -3], to: [-2.3, 5, 3], color: pot },
    { from: [2.3, 1, -3], to: [3, 5, 3], color: pot },
    { from: [-2.3, 1, -3], to: [2.3, 5, -2.3], color: pot },
    { from: [-2.3, 1, 2.3], to: [2.3, 5, 3], color: pot },
    { from: [-3, 5, -3], to: [3, 6, -2.2], color: dark },
    { from: [-3, 5, 2.2], to: [3, 6, 3], color: dark },
    { from: [-3, 5, -2.2], to: [-2.2, 6, 2.2], color: dark },
    { from: [2.2, 5, -2.2], to: [3, 6, 2.2], color: dark },
  ]);
}
function buildShelfRef() {
  const oak = [0.60, 0.46, 0.29], dark = [0.46, 0.34, 0.20];
  return solidRef('shelf', [
    { from: [0, 0, 13], to: [16, 16, 16], color: dark },
    { from: [0, 12, 11], to: [16, 16, 13], color: oak },
    { from: [0, 0, 11], to: [16, 4, 13], color: oak },
  ]);
}

export function buildDisplayReference(refId, slotId) {
  switch (refId) {
    case 'player':
    case 'armor_stand':
      return entityRefMesh(refId, slotId);
    case 'monitor': return buildMonitorRef();
    case 'block': return buildBlockRef();
    case 'frame': return buildFrameRef();
    case 'frame_invisible': return { mesh: null, imageKey: null, texturePath: null };
    case 'flower_pot': return buildFlowerPotRef();
    case 'shelf':
    case 'shelf_left':
    case 'shelf_center':
    case 'shelf_right':
      return buildShelfRef();
    case 'inventory_nine':
    case 'inventory_full':
    case 'hud':
      return { mesh: null, imageKey: null, texturePath: null };
    default:
      return { mesh: null, imageKey: null, texturePath: null };
  }
}

/* fit_to_frame（GUI）：把已处于场景空间的网格按 XY 等比缩放并居中到 ±3.2001 的 GUI 方框内（不改原缓存网格） */
export function fitMeshToFrame(mesh, half = 3.2001) {
  if (!mesh || !mesh.layers || !mesh.layers.length) return mesh;
  const b = mesh.bounds;
  const w = Math.max(1e-6, b.max[0] - b.min[0]);
  const h = Math.max(1e-6, b.max[1] - b.min[1]);
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;
  const s = Math.min((half * 2) / w, (half * 2) / h);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const layers = mesh.layers.map((layer) => {
    const data = new Float32Array(layer.data);
    for (let i = 0; i < data.length; i += 6) {
      data[i] = (data[i] - cx) * s;
      data[i + 1] = (data[i + 1] - cy) * s;
      data[i + 2] = (data[i + 2] - cz) * s + cz;
      for (let k = 0; k < 3; k++) {
        if (data[i + k] < min[k]) min[k] = data[i + k];
        if (data[i + k] > max[k]) max[k] = data[i + k];
      }
    }
    return { ...layer, data };
  });
  return { ...mesh, layers, bounds: { min, max }, fitted: true, fitScale: s };
}

/* 构建展示预览主网格（按场景 display_area 变换）+ 参考物网格 */
export function buildDisplaySceneMeshes(doc, slotId, refId, opts = {}) {
  const scene = getDisplayScene(slotId, refId);
  if (!scene) return null;
  let mesh = buildModelMesh(doc, {
    displaySlot: slotId,
    displayArea: scene.area,
    tintPalette: opts.tintPalette,
    displayCenter: opts.displayCenter,
    includeHidden: opts.includeHidden,
  });
  if (slotId === 'gui' && normalizeDisplaySlot(doc?.display?.[slotId]).fit_to_frame) {
    mesh = fitMeshToFrame(mesh);
  }
  const reference = buildDisplayReference(scene.refId, slotId);
  return { scene, mesh, reference };
}
