/* ModelStudio B4 · 内置样本模型（不依赖外部文件，直接生成 ModelDoc）
 * 样本覆盖：26.4 原版 oak_door 双半板 + alpha 窗格、shade:false + light_emission（灯罩）、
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

/* 原版 26.4 oak_door 贴图（16×32：上半 = oak_door_top 含 alpha 窗格，下半 = oak_door_bottom）
 * 直接从 public/world/atlas.png 的 block/oak_door_top、block/oak_door_bottom 区域烘焙合并，
 * 与 public/world/blocks.min.json 的 oak_door 形状同源。 */
const OAK_DOOR_TEXTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAgCAYAAAAbifjMAAACB0lEQVR42qWVMW/TQBiGn7hGCk3UVLZw24kgESlSiZAYytCBlaVSB3YWJP5H/wALC3+gAyyICalipixIUUBUJUKhJBDb8uEaO82CwhCd60t8DoRv8enR+Xx63/f7XHr99OFECAGAZVlkSwhRyL70zjCFEIRRDJA+s1XE2l0f07Iswijm6N03HLusbLx985qWyzLlwrHLPHv5oZTdeHiwN9HxMIrxgjHG8cUOuqpVVgp5q2Fj/Oyfag84T34XclcklOR1hmJEs+6kp8tNJz0vl4dRrIrY+RzgimROLB0H8ILx/4nYatgYMkTLiOiKBGM2af8iopKDDavC4cHeZFYsHZ/ToFl30g3SlSK+aa3SatiXB7w4+pQbWR2XGphSRMcuKxkHWF+rKtzbeADAx/6A7StvATBOr97PFUpeNVt+f0D71RPsX29SDQy/P9C+PGvj9/fPAbi7vZX2grlrdwijqdrra1VqlRWub9VS4bL80X5trhfmXPj641y5xaa1ShjFhJHK0hzIXtCpnTdQmnUHOQ+UXljkwmy1GjaGLsZDMcrthSx3RZJ/QJ6FOq70wiIXsnwoRlMNZBKLMp/H0xwscmEoRrS7vsLv3blxOdKOL3ZwONO60O76WheA/Cj/rQteMMbYtTtLu6DMg2VccEUyFfGk52V+mtV0Lb+o4wClx/u3Jl4wZtn6A1o6ef1sF0bNAAAAAElFTkSuQmCC';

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
  /* 26.4 原版 oak_door（half=lower/upper, hinge=left, open=false）拆成两半：
   * 每半只有一块 3px 厚、16×16 的门板（x 0..3, z 0..16）；门框、窗格、把手全部是
   * 贴图 alpha 镂空，不是实体盒。下/上半各 5 个面（拼接面 up/down 在方块状态里被省略）。
   * 坐标把上、下半叠成 32 高的物品模型，UV v 上半 0..16、下半 16..32；
   * 各侧面的 uv 直接来自 blocks.min.json 烘焙结果（north 背面 u 反向等原样保留）。 */
  const tex = { uuid: 'sample-door-tex', name: 'oak_door.png', source: OAK_DOOR_TEXTURE, width: 16, height: 32 };
  const t = tex.uuid;
  const f = (uv, extra = {}) => createFace({ uv, texture: t, ...extra });
  const off = { enabled: false };
  const bottom = createCube({
    uuid: 'door-lower', name: 'door_lower', from: [0, 0, 0], to: [3, 16, 16], origin: [0, 0, 0],
    faces: {
      north: f([3, 16, 0, 32]), south: f([0, 16, 3, 32]), west: f([0, 16, 16, 32]), east: f([16, 16, 0, 32]),
      down: f([16, 29, 0, 32]), up: off,
    },
  });
  const top = createCube({
    uuid: 'door-upper', name: 'door_upper', from: [0, 16, 0], to: [3, 32, 16], origin: [0, 16, 0],
    faces: {
      north: f([3, 0, 0, 16]), south: f([0, 0, 3, 16]), west: f([0, 0, 16, 16]), east: f([16, 0, 0, 16]),
      up: f([0, 3, 16, 0]), down: off,
    },
  });
  const els = [bottom, top];
  return createModel({
    name: 'oak_door', model_format: 'java_block', resolution: { width: 16, height: 32 }, box_uv: false,
    textures: [tex], elements: els, outliner: els.map((e) => e.uuid),
    display: { gui: { rotation: [30, 45, 0], scale: [0.625, 0.625, 0.625], fit_to_frame: true }, ground: { translation: [0, 3, 0] } },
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
  { id: 'door', name: 'oak_door', label: '橡木门（26.4 原版双半板 + alpha 窗格）', description: '2 盒 3px 厚半门板、原版 oak_door 贴图 alpha 镂空窗格、gui/ground display 预设', build: sampleDoor },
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
