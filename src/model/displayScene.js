/* ModelStudio B6 · Display 展示模式场景 / 相机 / 参考物
 *
 * 对照 Blockbench v5.2.4 `js/display_mode/display_mode.js`：
 *   - `DisplayMode.load*` 的每个槽位相机位置/目标（第三/第一/头/GUI 正交/地面/展示框/嵌入/货架）；
 *   - refModel.updateBasePosition 的 `setDisplayArea(...)`：把模型（displayTransform 后在 0..16 中心坐标）
 *     通过 display_area 的 T(pos)·R(rot)·S(scale) 放进场景坐标（参考物同场景，坐标与 Blockbench 一致）；
 *   - GUI：loadGUI 的 display_area scale=0.4、相机 [0,0,32]→[0,0,0] 正交，配合
 *     updateGUISlotCrop 的 ±3.2001 世界裁剪平面；
 *   - 参考物：displayReferenceDefs.js 逐项移植 Blockbench display_references.ts 的元素/UV，
 *     displayReferences.js 按 PreviewModel/refModel 规则建网格；GUI 的物品栏九格/完整物品栏/HUD 走 HTML 叠加层。
 */
//    GitHub@StarsailsClover

import { DISPLAY_SLOTS, normalizeDisplaySlot } from './display.js';
import { buildModelMesh } from './mesh.js';
import { buildDisplayReferenceModels } from './displayReferences.js';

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
    has3dRef: !['inventory_nine', 'inventory_full', 'hud'].includes(ref),
  };
}
function DISPLAY_SCENES_HAS(slotId) { return DISPLAY_SLOTS.includes(slotId); }

/* 参考物网格：直接使用 Blockbench display_references.ts 的元素定义 + PreviewModel/refModel 的 UV 规则
 * （displayReferences.js）。参考物不套 display_area：Blockbench refModel.load 把 model 直接挂到 scene。 */
export function buildDisplayReference(refId, slotId) {
  void slotId;
  const built = buildDisplayReferenceModels(refId);
  if (!built) return { mesh: null, textures: [], imageKey: null, texturePath: null };
  return built;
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
