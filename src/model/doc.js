/* ModelStudio 的中性模型文档 ModelDoc（`mccs:model@1`）—— 自定义方块/物品/实体模型共用的底座
 *
 * 口径来自 Blockbench v5.2.4 官方仓库（commit a9603c8）：
 *   - js/formats/bbmodel.js：bbmodel 5.0（FORMATV = '5.0'）的字段与 compile/parse；
 *   - js/outliner/types/cube.js：Cube 默认值、box UV 的六面矩形表、inflate/stretch、rescale；
 *   - js/outliner/types/group.js：Group 字段（origin/rotation/shade/mirror_uv/...）；
 *   - js/io/format.ts：`euler_order` 默认 'ZYX'，即 three.js `Euler(x,y,z,'ZYX')` → R = Rz·Ry·Rx；
 *   - js/formats/java/java_block.ts：交给 src/model/javaModel.js。
 *
 * 字段名沿用 bbmodel 的 snake_case：对照 Blockbench 源码时不需要再做一次名字翻译。
 * 和 bbmodel 5.0 唯一的表示差异：
 *   1. bbmodel 把组属性拆到 `groups[]`、`outliner` 里只留 `{uuid,isOpen,children}`；
 *      ModelDoc 只保留一棵树（组对象内联属性 + children，立方体是 uuid 字符串），
 *      由 src/model/bbmodel.js 负责拆分/合并，避免两份组数据不同步。
 *   2. 面的 `texture` 存纹理 uuid（同 Blockbench 内存态），不存数组下标；
 *      bbmodel 的下标换算在编解码里做，增删贴图不会让所有面错位。
 *
 * 本文件只做「数据 + 几何」，不碰 DOM / 渲染 / 文件系统。
 */
//    GitHub@StarsailsClover

import { normalizeBlockstateConfig, normalizeItemDefinition, normalizeParentRef } from './packConfig.js';

export const MODEL_FORMAT = 'mccs:model@1';
export const MODEL_VERSION = 1;

/* 面顺序沿用 Minecraft / Blockbench：北东南西上下 */
export const FACE_NAMES = Object.freeze(['north', 'east', 'south', 'west', 'up', 'down']);
export const ANIMATION_CHANNELS = Object.freeze(['rotation', 'position', 'scale']);
/* Blockbench v5.2.4 的 effects animator 通道：sound / particle / timeline（指令） */
export const EFFECT_KEYFRAME_CHANNELS = Object.freeze(['sound', 'particle', 'timeline']);
export const ALL_KEYFRAME_CHANNELS = Object.freeze([...ANIMATION_CHANNELS, ...EFFECT_KEYFRAME_CHANNELS]);
export const KEYFRAME_INTERPOLATIONS = Object.freeze(['linear', 'catmullrom', 'bezier', 'step']);
export const ANIMATION_MOLANG_FIELDS = Object.freeze(['anim_time_update', 'blend_weight', 'start_delay', 'loop_delay']);
export const EULER_ORDER = 'ZYX';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v, d = 0) => (isNum(v) ? v : (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d));
const int = (v, d = 0) => Math.trunc(num(v, d));
const bool = (v, d = false) => (v === undefined || v === null ? d : !!v);

export function newUuid() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const hex = '0123456789abcdef';
  let s = '';
  for (let i = 0; i < 32; i++) {
    const r = Math.floor(Math.random() * 16);
    if (i === 12) s += '4';
    else if (i === 16) s += hex[(r & 3) | 8];
    else s += hex[r];
    if (i === 7 || i === 11 || i === 15 || i === 19) s += '-';
  }
  return s;
}

const vec2 = (v, d = [0, 0]) => [num(v?.[0], d[0]), num(v?.[1], d[1])];
const vec3 = (v, d = [0, 0, 0]) => [num(v?.[0], d[0]), num(v?.[1], d[1]), num(v?.[2], d[2])];
const vec4 = (v, d = [0, 0, 0, 0]) => [num(v?.[0], d[0]), num(v?.[1], d[1]), num(v?.[2], d[2]), num(v?.[3], d[3])];

function cloneData(v) {
  if (Array.isArray(v)) return v.map(cloneData);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) o[k] = cloneData(v[k]);
    return o;
  }
  return v;
}

/* ─────────────────────────── 面 ─────────────────────────── */

/* 默认面：不挂贴图（texture:null）、UV 零矩形、无旋转、不染色、无 cullface */
export function createFace(init = {}) {
  return normalizeFace(init);
}

export function normalizeFace(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  return {
    uv: vec4(f.uv, [0, 0, 0, 0]),
    texture: typeof f.texture === 'string' && f.texture ? f.texture : null,
    rotation: ((int(f.rotation, 0) % 360) + 360) % 360,
    tint: int(f.tint, -1),
    cullface: typeof f.cullface === 'string' && f.cullface ? f.cullface : null,
    enabled: f.enabled !== false,
  };
}

/* ─────────────────────────── 立方体 ─────────────────────────── */

export function createCube(init = {}) {
  return normalizeCube({ type: 'cube', ...init });
}

export function normalizeCube(raw) {
  const el = raw && typeof raw === 'object' ? raw : {};
  const facesRaw = el.faces && typeof el.faces === 'object' ? el.faces : {};
  const faces = {};
  for (const dir of FACE_NAMES) faces[dir] = normalizeFace(facesRaw[dir]);
  return {
    uuid: typeof el.uuid === 'string' && el.uuid ? el.uuid : newUuid(),
    type: 'cube',
    name: typeof el.name === 'string' && el.name ? el.name : 'cube',
    box_uv: !!el.box_uv,
    from: vec3(el.from, [0, 0, 0]),
    to: vec3(el.to, [1, 1, 1]),
    origin: vec3(el.origin, [0, 0, 0]),
    rotation: vec3(el.rotation, [0, 0, 0]),
    rescale: !!el.rescale,
    inflate: num(el.inflate, 0),
    stretch: vec3(el.stretch, [1, 1, 1]),
    mirror_uv: !!el.mirror_uv,
    uv_offset: vec2(el.uv_offset, [0, 0]),
    shade: el.shade !== false,
    light_emission: Math.max(0, Math.round(num(el.light_emission, 0))),
    shade_direction_override: typeof el.shade_direction_override === 'string' ? el.shade_direction_override : '',
    visibility: el.visibility !== false,
    export: el.export !== false,
    locked: !!el.locked,
    autouv: int(el.autouv, 0),
    color: int(el.color, 0),
    faces,
  };
}

/* 盒子的实际本地范围：inflate 沿法线外胀、stretch 以盒子中心为锚缩放三个轴
 * （Blockbench adjustFromAndToForInflateAndStretch）。from/to 本身不改。 */
export function cubeBox(el) {
  const half = [(el.to[0] - el.from[0]) / 2, (el.to[1] - el.from[1]) / 2, (el.to[2] - el.from[2]) / 2];
  const center = [el.from[0] + half[0], el.from[1] + half[1], el.from[2] + half[2]];
  const inflate = num(el.inflate, 0);
  const stretch = el.stretch || [1, 1, 1];
  const from = [0, 0, 0], to = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const h = (half[i] + inflate) * num(stretch[i], 1);
    from[i] = center[i] - h;
    to[i] = center[i] + h;
  }
  return { from, to };
}

/* ─────────────────────────── 组 ─────────────────────────── */

export function createGroup(init = {}) {
  return normalizeGroup({ type: 'group', ...init });
}

/* children 里：字符串 = 立方体 uuid，对象 = 子组 */
export function normalizeGroup(raw) {
  const g = raw && typeof raw === 'object' ? raw : {};
  return {
    uuid: typeof g.uuid === 'string' && g.uuid ? g.uuid : newUuid(),
    type: 'group',
    name: typeof g.name === 'string' && g.name ? g.name : 'group',
    origin: vec3(g.origin, [0, 0, 0]),
    rotation: vec3(g.rotation, [0, 0, 0]),
    shade: g.shade !== false,
    mirror_uv: !!g.mirror_uv,
    reset: !!g.reset,
    visibility: g.visibility !== false,
    export: g.export !== false,
    locked: !!g.locked,
    autouv: int(g.autouv, 0),
    isOpen: g.isOpen !== false,
    children: (Array.isArray(g.children) ? g.children : []).map((c) => (
      typeof c === 'string' ? c : normalizeGroup(c)
    )),
  };
}

/* ─────────────────────────── 贴图 ─────────────────────────── */

export function createTexture(init = {}) {
  return normalizeTexture(init, { width: 16, height: 16 });
}

export function normalizeTexture(raw, resolution = { width: 16, height: 16 }) {
  const t = raw && typeof raw === 'object' ? raw : {};
  const rw = num(resolution.width, 16) || 16;
  const rh = num(resolution.height, 16) || 16;
  const width = num(t.width, rw) || rw;
  const height = num(t.height, rh) || rh;
  return {
    uuid: typeof t.uuid === 'string' && t.uuid ? t.uuid : newUuid(),
    id: t.id !== undefined && t.id !== null ? String(t.id) : '',
    name: typeof t.name === 'string' && t.name ? t.name : 'texture.png',
    source: typeof t.source === 'string' && t.source ? t.source : null,
    width,
    height,
    uv_width: num(t.uv_width, width) || width,
    uv_height: num(t.uv_height, height) || height,
    path: typeof t.path === 'string' ? t.path : '',
    particle: !!t.particle,
    /* B4：贴图动画 / .png.mcmeta（字段名同 Blockbench Texture） */
    frame_time: Math.max(1, int(t.frame_time, 1) || 1),
    frame_interpolate: !!t.frame_interpolate,
    frame_order_type: ['custom', 'loop', 'backwards', 'back_and_forth'].includes(t.frame_order_type) ? t.frame_order_type : 'loop',
    frame_order: typeof t.frame_order === 'string' ? t.frame_order : '',
    /* 显式 mcmeta width/height（单个帧尺寸）；0 = 按图像/工程分辨率推导 */
    frame_width: Math.max(0, num(t.frame_width, 0) || 0),
    frame_height: Math.max(0, num(t.frame_height, 0) || 0),
  };
}

/* ─────────────────────────── 动画 ─────────────────────────── */

export function createAnimation(init = {}) {
  return normalizeAnimation({ type: 'animation', ...init });
}

export function normalizeAnimation(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const animators = {};
  const src = a.animators && typeof a.animators === 'object' ? a.animators : {};
  for (const bone of Object.keys(src)) {
    const an = src[bone] && typeof src[bone] === 'object' ? src[bone] : {};
    const entry = {
      name: typeof an.name === 'string' ? an.name : '',
      keyframes: (Array.isArray(an.keyframes) ? an.keyframes : []).map(normalizeKeyframe),
    };
    /* Blockbench 把 sound/particle/timeline 关键帧挂在 animators.effects（type: 'effect'） */
    if (an.type === 'effect' || bone === 'effects') entry.type = 'effect';
    animators[bone] = entry;
  }
  const out = {
    uuid: typeof a.uuid === 'string' && a.uuid ? a.uuid : newUuid(),
    name: typeof a.name === 'string' && a.name ? a.name : 'animation',
    loop: ['once', 'loop', 'hold', 'hold_on_last_frame'].includes(a.loop) ? a.loop : 'once',
    override: !!a.override,
    length: num(a.length, 0),
    snapping: num(a.snapping, 24),
    animators,
  };
  /* Molang 字段只透传原字符串，不解释/求值（Blockbench Animation.properties 同名） */
  for (const key of ANIMATION_MOLANG_FIELDS) out[key] = typeof a[key] === 'string' ? a[key] : '';
  return out;
}

/* Blockbench AnimationControllerState：动画控制器状态与字段透传（Molang 条件/脚本保持原文） */
export function normalizeControllerState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const arr = (v) => (Array.isArray(v) ? v : []);
  const str = (v) => (typeof v === 'string' ? v : '');
  const uid = (v) => (typeof v === 'string' && v ? v : newUuid());
  const blendCurve = {};
  if (s.blend_transition_curve && typeof s.blend_transition_curve === 'object' && !Array.isArray(s.blend_transition_curve)) {
    for (const k of Object.keys(s.blend_transition_curve)) {
      const n = Number(s.blend_transition_curve[k]);
      if (Number.isFinite(n)) blendCurve[k] = n;
    }
  }
  return {
    uuid: uid(s.uuid),
    name: str(s.name) || 'default',
    animations: arr(s.animations).map((a) => ({
      uuid: uid(a?.uuid), key: str(a?.key), animation: str(a?.animation), blend_value: str(a?.blend_value),
    })),
    transitions: arr(s.transitions).map((t) => ({
      uuid: uid(t?.uuid), target: str(t?.target), condition: str(t?.condition),
    })),
    sounds: arr(s.sounds).map((snd) => ({
      uuid: uid(snd?.uuid), effect: str(snd?.effect), file: str(snd?.file),
    })),
    particles: arr(s.particles).map((p) => ({
      uuid: uid(p?.uuid), effect: str(p?.effect), locator: str(p?.locator),
      bind_to_actor: p?.bind_to_actor !== false, pre_effect_script: str(p?.pre_effect_script), file: str(p?.file),
    })),
    on_entry: str(s.on_entry),
    on_exit: str(s.on_exit),
    blend_transition: Math.max(0, num(s.blend_transition, 0)),
    blend_transition_curve: blendCurve,
    blend_via_shortest_path: !!s.blend_via_shortest_path,
  };
}

export function normalizeAnimationController(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const states = (Array.isArray(c.states) ? c.states : []).map(normalizeControllerState);
  return {
    uuid: typeof c.uuid === 'string' && c.uuid ? c.uuid : newUuid(),
    type: 'animation_controller',
    name: typeof c.name === 'string' && c.name ? c.name : 'controller',
    initial_state: typeof c.initial_state === 'string' ? c.initial_state : '',
    states,
  };
}

export function createAnimationController(init = {}) {
  const c = normalizeAnimationController({ type: 'animation_controller', name: 'controller', ...init });
  if (!c.states.length) c.states = [normalizeControllerState({ name: 'default' })];
  if (!c.initial_state) c.initial_state = c.states[0].uuid;
  return c;
}

export function createAnimationControllerState(init = {}) {
  return normalizeControllerState({ name: 'state', ...init });
}

export function createKeyframe(init = {}) {
  return normalizeKeyframe({ type: 'keyframe', ...init });
}

export function normalizeKeyframe(raw) {
  const k = raw && typeof raw === 'object' ? raw : {};
  const channel = ALL_KEYFRAME_CHANNELS.includes(k.channel) ? k.channel : 'rotation';
  const interpolation = KEYFRAME_INTERPOLATIONS.includes(k.interpolation) ? k.interpolation : 'linear';
  const isEffect = EFFECT_KEYFRAME_CHANNELS.includes(channel);
  const points = isEffect
    ? (Array.isArray(k.data_points) && k.data_points.length ? k.data_points : [{ effect: '', locator: '', script: '', file: '', bind_to_actor: true }])
      .map((p) => ({
        effect: typeof p?.effect === 'string' ? p.effect : '',
        locator: typeof p?.locator === 'string' ? p.locator : '',
        script: typeof p?.script === 'string' ? p.script : '',
        file: typeof p?.file === 'string' ? p.file : '',
        bind_to_actor: p?.bind_to_actor !== false,
      }))
    : (Array.isArray(k.data_points) && k.data_points.length ? k.data_points : [{ x: 0, y: 0, z: 0 }])
      .map((p) => ({ x: p?.x ?? 0, y: p?.y ?? 0, z: p?.z ?? 0 }));
  const kf = {
    uuid: typeof k.uuid === 'string' && k.uuid ? k.uuid : newUuid(),
    channel,
    time: num(k.time, 0),
    color: int(k.color, -1),
    interpolation,
    uniform: !!k.uniform,
    data_points: points,
  };
  if (!isEffect && interpolation === 'bezier') {
    kf.bezier_linked = k.bezier_linked !== false;
    kf.bezier_left_time = vec3(k.bezier_left_time, [-0.1, -0.1, -0.1]);
    kf.bezier_left_value = vec3(k.bezier_left_value, [0, 0, 0]);
    kf.bezier_right_time = vec3(k.bezier_right_time, [0.1, 0.1, 0.1]);
    kf.bezier_right_value = vec3(k.bezier_right_value, [0, 0, 0]);
  }
  return kf;
}

/* ─────────────────────────── 文档 ─────────────────────────── */

export function createModel(init = {}) {
  return normalizeModel({
    name: 'model',
    model_format: 'java_block',
    ...init,
  });
}

export function normalizeModel(raw) {
  const m = raw && typeof raw === 'object' ? raw : {};
  const resolution = {
    width: Math.max(1, int(m.resolution?.width, 16) || 16),
    height: Math.max(1, int(m.resolution?.height, 16) || 16),
  };
  return {
    format: MODEL_FORMAT,
    version: MODEL_VERSION,
    name: typeof m.name === 'string' && m.name ? m.name : 'model',
    model_format: typeof m.model_format === 'string' && m.model_format ? m.model_format : 'java_block',
    resolution,
    box_uv: !!m.box_uv,
    parent: normalizeParentRef(m.parent),
    credit: typeof m.credit === 'string' ? m.credit : '',
    ambientocclusion: m.ambientocclusion !== false,
    java_block_version: typeof m.java_block_version === 'string' && m.java_block_version ? m.java_block_version : '26.4',
    display: m.display && typeof m.display === 'object' && !Array.isArray(m.display) ? cloneData(m.display) : {},
    blockstate: normalizeBlockstateConfig(m.blockstate),
    item_definition: normalizeItemDefinition(m.item_definition),
    textures: (Array.isArray(m.textures) ? m.textures : []).map((t) => normalizeTexture(t, resolution)),
    elements: (Array.isArray(m.elements) ? m.elements : []).map(normalizeCube),
    outliner: (Array.isArray(m.outliner) ? m.outliner : []).map((c) => (
      typeof c === 'string' ? c : normalizeGroup(c)
    )),
    animations: (Array.isArray(m.animations) ? m.animations : []).map(normalizeAnimation),
    animation_controllers: (Array.isArray(m.animation_controllers) ? m.animation_controllers : []).map(normalizeAnimationController),
  };
}

/* 按大纲顺序列出所有立方体对象（跳过悬空引用）。渲染器/导出共用同一个顺序。 */
export function outlinerCubes(doc, opts = {}) {
  const byUuid = new Map(doc.elements.map((el) => [el.uuid, el]));
  const out = [];
  const visit = (list, groupNoExport) => {
    for (const item of list || []) {
      if (typeof item === 'string') {
        const el = byUuid.get(item);
        if (!el) continue;
        if (opts.exportOnly && (el.export === false || groupNoExport)) continue;
        out.push(el);
      } else if (item && Array.isArray(item.children)) {
        visit(item.children, groupNoExport || item.export === false);
      }
    }
  };
  visit(doc.outliner || [], false);
  return out;
}

/* 按大纲顺序列出所有组对象 */
export function outlinerGroups(doc) {
  const out = [];
  const visit = (list) => {
    for (const item of list) {
      if (item && typeof item === 'object' && Array.isArray(item.children)) {
        out.push(item);
        visit(item.children);
      }
    }
  };
  visit(doc.outliner || []);
  return out;
}

/* ─────────────────────────── box UV ─────────────────────────── */

/* Blockbench 的 box UV 展开表（cube.js updateUV），单位 texel，原点左上，尺寸向下取整。
 * 返回六个面的 [u0,v0,u1,v1]；不修改立方体。注意 box_uv 立方体渲染时会忽略 faces[dir].uv。 */
export function boxUV(el) {
  const size = [0, 1, 2].map((i) => Math.floor((el.to[i] - el.from[i]) + 1e-7));
  const [w, h, d] = size;
  const list = [
    ['east', [0, d], [d, h]],
    ['west', [d + w, d], [d, h]],
    ['up', [d + w, d], [-w, -d]],
    ['down', [d + 2 * w, 0], [-w, d]],
    ['south', [2 * d + w, d], [w, h]],
    ['north', [d, d], [w, h]],
  ];
  if (el.mirror_uv) {
    for (const f of list) {
      f[1][0] += f[2][0];
      f[2][0] *= -1;
    }
    /* east/west 交换的是 from/size，不是面名（cube.js 把 0/1 两项的 from、size 对调） */
    const east = list[0], west = list[1];
    const ef = east[1], es = east[2];
    east[1] = west[1]; east[2] = west[2];
    west[1] = ef; west[2] = es;
  }
  const off = el.uv_offset || [0, 0];
  const faces = {};
  for (const [name, from, sz] of list) {
    faces[name] = [
      from[0] + off[0],
      from[1] + off[1],
      from[0] + sz[0] + off[0],
      from[1] + sz[1] + off[1],
    ];
  }
  return faces;
}

/* 把 box UV 展开结果写进六个面的 uv，返回同一个立方体（方便链式调用） */
export function applyBoxUV(el) {
  const faces = boxUV(el);
  for (const name of FACE_NAMES) el.faces[name].uv = faces[name];
  return el;
}

/* ─────────────────────────── 立方体变换 ─────────────────────────── */

/* Euler(x,y,z,'ZYX')：R = Rz(z)·Ry(y)·Rx(x)，角度为度。先绕 X、再绕 Y、最后绕 Z。 */
export function rotateVec3(v, rotation) {
  const rx = num(rotation?.[0], 0) * Math.PI / 180;
  const ry = num(rotation?.[1], 0) * Math.PI / 180;
  const rz = num(rotation?.[2], 0) * Math.PI / 180;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  const x = num(v[0], 0), y = num(v[1], 0), z = num(v[2], 0);
  return [
    (cz * cy) * x + (cz * sy * sx - sz * cx) * y + (cz * sy * cx + sz * sx) * z,
    (sz * cy) * x + (sz * sy * sx + cz * cx) * y + (sz * sy * cx - cz * sx) * z,
    (-sy) * x + (cy * sx) * y + (cy * cx) * z,
  ];
}

/* Blockbench getRescalingFactor：rotation.rescale 打开时每个轴按其余两轴的角度补偿，
 * 让斜放的盒子在视觉上仍填满原包围盒（如 45° 时放大 √2）。 */
export function rescalingFactor(angle) {
  let a = Math.abs(num(angle, 0));
  if (a > 45) a = 90 - a;
  return 1 / Math.cos(a * Math.PI / 180);
}

/* 本地点 → 模型空间：相对 origin 缩放（rescale）→ 旋转（ZYX）→ 回到 origin。
 * 对应 Blockbench Cube 的 mesh：position=origin、rotation=Euler(ZYX)、scale=[sy*sz, sx*sz, sx*sy]。 */
export function elementPoint(el, p) {
  const o = el.origin || [0, 0, 0];
  let d = [num(p[0], 0) - o[0], num(p[1], 0) - o[1], num(p[2], 0) - o[2]];
  const rot = el.rotation || [0, 0, 0];
  if (el.rescale) {
    const f = rot.map(rescalingFactor);
    /* Blockbench：mesh.scale = [rescale[1]*rescale[2], rescale[0]*rescale[2], rescale[0]*rescale[1]]
     * 原因是 mesh 自己在旋转；这里在旋转前对局部坐标做同一个对角缩放。 */
    d = [d[0] * f[1] * f[2], d[1] * f[0] * f[2], d[2] * f[0] * f[1]];
  }
  const r = rotateVec3(d, rot);
  return [o[0] + r[0], o[1] + r[1], o[2] + r[2]];
}

/* 8 个角点（先套 inflate/stretch，再套 rescale/rotation）；顺序同 entity/boxUV 的 boxCorners：
 * 近 z 面逆时针 4 点再远 z 面 4 点。 */
export function cubeCorners(el) {
  const { from, to } = cubeBox(el);
  const [x, y, z] = from;
  const [X, Y, Z] = to;
  const pts = [
    [x, y, z], [X, y, z], [X, Y, z], [x, Y, z],
    [x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z],
  ];
  return pts.map((p) => elementPoint(el, p));
}

/* 无旋转/无缩放的快速情况：直接给出轴对齐包围盒 */
export function cubeBounds(el) {
  const cs = cubeCorners(el);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of cs) {
    for (let i = 0; i < 3; i++) {
      if (p[i] < min[i]) min[i] = p[i];
      if (p[i] > max[i]) max[i] = p[i];
    }
  }
  return { min, max };
}