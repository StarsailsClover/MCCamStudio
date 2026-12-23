/* ModelStudio B4 · 内置样本模型（不依赖外部文件，直接生成 ModelDoc）
 * 样本覆盖：多盒/嵌套层着色（门框）、shade:false + light_emission（灯罩）、
 * 薄盒与 tintindex（草丛栅栏）、10+ 盒多层架（盔甲架，同时给性能/截图用）。
 * 贴图用 src/model/png.js 的纯 JS 编码器现画，不占资源包体积。 */
//    GitHub@StarsailsClover

import { createModel, createCube, createFace, FACE_NAMES } from './doc.js';
import { makePngDataUrl } from './png.js';

function facesFor(texUuid, uv = [0, 0, 16, 16], extra = {}) {
  const out = {};
  for (const dir of FACE_NAMES) out[dir] = { uv: uv.slice(), texture: texUuid, ...extra };
  return out;
}

function fillBoxUV(cube, texUuid, extra = {}) {
  for (const dir of FACE_NAMES) cube.faces[dir] = createFace({ uv: [0, 0, 16, 16], texture: texUuid, ...extra });
  return cube;
}

/* 木纹（16×32）：竖向板条 + 深色缝，门口样板 */
function woodDoorTexture() {
  return makePngDataUrl(16, 32, (x, y) => {
    const border = x === 0 || x === 15 || y === 0 || y === 31;
    if (border) return [94, 65, 34, 255];
    const plank = (y % 8 === 0) ? [92, 62, 31, 255] : [(150 + ((x * 13 + y * 7) % 26)) | 0, (104 + ((x * 5) % 18)) | 0, (52 + ((y * 3) % 10)) | 0, 255];
    if (x === 3 || x === 7 || x === 11) return [plank[0] - 24, plank[1] - 20, plank[2] - 12, 255];
    return plank;
  });
}

/* 灯：铁框 + 暖黄灯罩（32×32，四象限贴到不同盒） */
function lampTexture() {
  return makePngDataUrl(16, 16, (x, y) => {
    if (y < 4) return [62, 66, 72, 255];
    if (y < 6) return [196, 160, 34, 255];
    if (y < 14) return [252, 214, 76, 255];
    return [58, 60, 66, 255];
  });
}

function fenceTexture() {
  return makePngDataUrl(16, 16, (x, y) => {
    const grain = (x * 7 + y * 3) % 11;
    if (y === 0 || y === 15) return [88, 66, 38, 255];
    return [132 - (grain > 5 ? 18 : 0), 96 - (grain > 7 ? 14 : 0), 52, 255];
  });
}

function armorTexture() {
  return makePngDataUrl(16, 16, (x, y) => {
    if (y > 10) return [122, 126, 132, 255];
    if ((x + y) % 6 === 0) return [92, 86, 78, 255];
    return [168, 164, 154, 255];
  });
}

function box(list, uuid, name, from, to, texUuid, opts = {}) {
  const c = createCube({
    uuid, name, from, to, origin: [(from[0] + to[0]) / 2, from[1], (from[2] + to[2]) / 2],
    faces: facesFor(texUuid, opts.uv || [0, 0, 16, 16], opts.faceExtra || {}),
    ...opts.cube,
  });
  list.push(c);
  return c;
}

function sampleDoor() {
  const tex = { uuid: 'sample-door-tex', name: 'oak_door.png', source: woodDoorTexture(), width: 16, height: 32 };
  const els = [];
  const t = tex.uuid;
  box(els, 'door-stile-l', 'door_stile_left', [0, 0, 2], [2, 16, 4], t);
  box(els, 'door-stile-r', 'door_stile_right', [14, 0, 2], [16, 16, 4], t);
  box(els, 'door-rail-top', 'door_rail_top', [2, 14, 2], [14, 16, 4], t);
  box(els, 'door-rail-mid', 'door_rail_mid', [2, 6, 2], [14, 8, 4], t);
  box(els, 'door-panel-low', 'door_panel_lower', [2, 0, 2], [14, 6, 4], t);
  box(els, 'door-handle', 'door_handle', [11, 7, 1], [13, 9, 2], t, { cube: { color: 2 } });
  return createModel({
    name: 'oak_door', model_format: 'java_block', resolution: { width: 16, height: 32 }, box_uv: false,
    textures: [tex], elements: els, outliner: els.map((e) => e.uuid),
    display: { gui: { rotation: [30, 45, 0], scale: [0.625, 0.625, 0.625] }, ground: { translation: [0, 3, 0] } },
  });
}

function sampleLamp() {
  const tex = { uuid: 'sample-lamp-tex', name: 'lamp.png', source: lampTexture(), width: 16, height: 16 };
  const els = [];
  const t = tex.uuid;
  box(els, 'lamp-base', 'lamp_base', [4, 0, 4], [12, 2, 12], t, { uv: [0, 4, 16, 16] });
  box(els, 'lamp-post', 'lamp_post', [7, 2, 7], [9, 8, 9], t, { uv: [4, 4, 16, 14] });
  box(els, 'lamp-shade', 'lamp_shade', [5, 8, 5], [11, 14, 11], t, {
    uv: [2, 2, 14, 14], cube: { shade: false, light_emission: 15 }, faceExtra: { tint: -1 },
  });
  box(els, 'lamp-cap', 'lamp_cap', [4, 14, 4], [12, 16, 12], t, { uv: [0, 0, 12, 4] });
  return createModel({
    name: 'street_lamp', model_format: 'java_block', resolution: { width: 16, height: 16 }, box_uv: false,
    textures: [tex], elements: els, outliner: els.map((e) => e.uuid),
    display: { gui: { rotation: [30, 45, 0], scale: [0.5, 0.5, 0.5] }, fixed: { rotation: [0, 0, 0], scale: [0.4, 0.4, 0.4] } },
  });
}

function sampleFencePost() {
  const tex = { uuid: 'sample-fence-tex', name: 'fence.png', source: fenceTexture(), width: 16, height: 16 };
  const els = [];
  const t = tex.uuid;
  box(els, 'fence-post', 'fence_post', [6, 0, 6], [10, 16, 10], t, { faceExtra: { tint: 1 } });
  box(els, 'fence-rail-a', 'fence_rail_a', [0, 3, 7], [16, 5, 9], t, { cube: { shade: true } });
  box(els, 'fence-rail-b', 'fence_rail_b', [0, 11, 7], [16, 13, 9], t);
  return createModel({
    name: 'fence_post', model_format: 'java_block', resolution: { width: 16, height: 16 }, box_uv: false,
    textures: [tex], elements: els, outliner: els.map((e) => e.uuid),
  });
}

function sampleArmorStand() {
  const tex = { uuid: 'sample-armor-tex', name: 'armor_stand.png', source: armorTexture(), width: 16, height: 16 };
  const els = [];
  const t = tex.uuid;
  box(els, 'as-base', 'stand_base', [1, 0, 1], [15, 1, 15], t);
  box(els, 'as-foot-l', 'stand_foot_left', [2, 1, 3], [5, 3, 13], t);
  box(els, 'as-foot-r', 'stand_foot_right', [11, 1, 3], [14, 3, 13], t);
  box(els, 'as-leg-l', 'stand_leg_left', [4, 3, 6], [6, 14, 10], t);
  box(els, 'as-leg-r', 'stand_leg_right', [10, 3, 6], [12, 14, 10], t);
  box(els, 'as-waist', 'stand_waist', [5, 8, 6], [11, 10, 10], t);
  box(els, 'as-chest', 'stand_chest', [5, 10, 6], [11, 16, 10], t);
  box(els, 'as-shoulder', 'stand_shoulder', [2, 15, 6], [14, 17, 10], t);
  box(els, 'as-arm-l', 'stand_arm_left', [0, 9, 7], [2, 15, 9], t);
  box(els, 'as-arm-r', 'stand_arm_right', [14, 9, 7], [16, 15, 9], t);
  box(els, 'as-neck', 'stand_neck', [7, 17, 7], [9, 19, 9], t);
  return createModel({
    name: 'armor_stand', model_format: 'java_block', resolution: { width: 16, height: 16 }, box_uv: false,
    textures: [tex], elements: els, outliner: els.map((e) => e.uuid),
  });
}

const SAMPLES = [
  { id: 'door', name: 'oak_door', label: '橡木门（开口窗框 + display）', description: '5 盒开口门框、窗孔镂空、gui/ground display 预设', build: sampleDoor },
  { id: 'lamp', name: 'street_lamp', label: '路灯（shade:false + 自发光灯罩）', description: '4 盒路灯，灯罩 light_emission=15、shade:false', build: sampleLamp },
  { id: 'fence_post', name: 'fence_post', label: '栅栏柱（tintindex 树叶染色）', description: '3 盒木栅栏柱，立柱带 tint=1 预览色', build: sampleFencePost },
  { id: 'armor_stand', name: 'armor_stand', label: '盔甲架（11 盒多层架）', description: '11 盒木质盔甲架，供性能与视觉检查', build: sampleArmorStand },
];

export function listSamples() {
  return SAMPLES.map(({ id, name, label, description }) => ({ id, name, label, description }));
}

export function sampleModel(idOrName) {
  const key = String(idOrName || '').trim().toLowerCase();
  const s = SAMPLES.find((x) => x.id === key || x.name.toLowerCase() === key || x.label.toLowerCase() === key);
  return s ? s.build() : null;
}
