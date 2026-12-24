/* ModelDoc ⇄ `.bbmodel` 编解码
 *
 * 对照 Blockbench v5.2.4 `js/formats/bbmodel.js`：
 *   - `FORMATV = '5.0'`；`meta = { format_version, model_format, box_uv }`；
 *   - 5.0 的组属性放在 `groups[]`，`outliner` 里组条目只有 `{uuid,isOpen,children}`；
 *     4.x 的组属性内联在 `outliner` 的组对象里 —— 两边都读；
 *   - 面的 `texture` 是 `textures` 数组下标或 null（ModelDoc 里是纹理 uuid）；
 *   - 立方体只写和默认值不同的字段（同 Cube/Face.getSaveCopy）。
 *
 * 读进来的是 Blockbench/ModelDoc 的数据，不依赖 Blockbench 运行时。
 */
//    GitHub@StarsailsClover

import {
  FACE_NAMES,
  normalizeAnimation,
  normalizeCube,
  normalizeGroup,
  normalizeModel,
  normalizeTexture,
  newUuid,
} from './doc.js';
import { exportDisplay } from './display.js';
import { isDefaultItemDefinition } from './packConfig.js';

export const BBMODEL_FORMAT_VERSION = '5.0';

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/* ─────────────────────────── 读 ─────────────────────────── */

export function parseBBModel(input) {
  const json = typeof input === 'string' ? JSON.parse(input) : input;
  if (!json || typeof json !== 'object') throw new Error('bbmodel: 不是对象');
  const meta = json.meta && typeof json.meta === 'object' ? json.meta : {};
  const resolution = json.resolution && typeof json.resolution === 'object'
    ? { width: num(json.resolution.width, 16) || 16, height: num(json.resolution.height, 16) || 16 }
    : { width: 16, height: 16 };

  /* 1. 贴图先归一化拿到 uuid，面里的下标才有东西可指 */
  const textures = (Array.isArray(json.textures) ? json.textures : [])
    .filter((t) => t && typeof t === 'object')
    .map((t) => normalizeTexture(t, resolution));
  const texUuidByIndex = textures.map((t) => t.uuid);
  const texUuidById = new Map();
  textures.forEach((t) => {
    if (t.id) texUuidById.set(t.id, t.uuid);
    if (t.name) texUuidById.set(t.name, t.uuid);
  });

  const faceTexture = (ref) => {
    if (typeof ref === 'number') return texUuidByIndex[ref] ?? null;
    if (typeof ref === 'string') {
      if (texUuidById.has(ref)) return texUuidById.get(ref);
      const hit = textures.find((t) => t.uuid === ref);
      return hit ? hit.uuid : null;
    }
    return null;
  };

  /* 2. 立方体 */
  const elements = (Array.isArray(json.elements) ? json.elements : [])
    .filter((raw) => raw && typeof raw === 'object')
    .map((raw) => {
      const el = { ...raw };
      el.faces = {};
      const rawFaces = raw.faces && typeof raw.faces === 'object' ? raw.faces : {};
      for (const dir of FACE_NAMES) {
        const f = rawFaces[dir];
        if (!f || typeof f !== 'object') continue;
        el.faces[dir] = { ...f, texture: faceTexture(f.texture) };
      }
      return normalizeCube({ ...el, type: 'cube' });
    });

  /* 3. 大纲：5.0 用 groups[] 查属性，4.x 直接读条目自身 */
  const groupAttrs = new Map();
  if (Array.isArray(json.groups)) {
    for (const g of json.groups) {
      if (g && typeof g === 'object' && typeof g.uuid === 'string') groupAttrs.set(g.uuid, g);
    }
  }
  const seen = new Set();
  const build = (item) => {
    if (typeof item === 'string') {
      seen.add(item);
      return item;
    }
    if (!item || typeof item !== 'object') return null;
    const attrs = groupAttrs.get(item.uuid) || {};
    const g = normalizeGroup({ ...attrs, ...item, children: [] });
    g.children = (Array.isArray(item.children) ? item.children : [])
      .map(build)
      .filter((c) => c !== null);
    /* 组可以是空的，但要保留（Blockbench 的空组是有意义的） */
    return g;
  };
  const outliner = (Array.isArray(json.outliner) ? json.outliner : []).map(build).filter((x) => x !== null);
  /* 大纲里没挂到的立方体：补到根上，不丢数据 */
  for (const el of elements) if (!seen.has(el.uuid)) outliner.push(el.uuid);

  /* 4. 动画（含 effects animator 与 Molang 字段透传） */
  const animations = (Array.isArray(json.animations) ? json.animations : [])
    .filter((a) => a && typeof a === 'object')
    .map((a) => normalizeAnimation(a));

  return normalizeModel({
    name: typeof json.name === 'string' && json.name ? json.name : 'model',
    model_format: typeof meta.model_format === 'string' && meta.model_format ? meta.model_format : 'free',
    resolution,
    box_uv: meta.box_uv ?? json.box_uv ?? false,
    parent: typeof json.parent === 'string' ? json.parent : '',
    credit: typeof json.credit === 'string' ? json.credit : '',
    ambientocclusion: json.ambientocclusion !== false,
    java_block_version: typeof json.java_block_version === 'string' ? json.java_block_version : '26.4',
    display: json.display && typeof json.display === 'object' ? json.display : {},
    /* B8：MCCS 扩展放在顶层 mccs（Blockbench 忽略未知键；旧文件没有 → 默认空配置） */
    blockstate: (json.mccs && typeof json.mccs === 'object' ? json.mccs.blockstate : null) ?? json.blockstate,
    item_definition: (json.mccs && typeof json.mccs === 'object' ? json.mccs.item_definition : null) ?? json.item_definition,
    textures,
    elements,
    outliner,
    animations,
    animation_controllers: (Array.isArray(json.animation_controllers) ? json.animation_controllers : []),
  });
}

/* ─────────────────────────── 写 ─────────────────────────── */

function bbCube(el, doc, options) {
  const o = {};
  if (options.cubeName !== false && el.name && el.name !== 'cube') o.name = el.name;
  if (el.box_uv) o.box_uv = true;
  if (el.rescale) o.rescale = true;
  if (el.locked) o.locked = true;
  o.from = el.from.slice();
  o.to = el.to.slice();
  o.autouv = el.autouv;
  o.color = el.color;
  if (!el.visibility) o.visibility = false;
  if (!el.export) o.export = false;
  if (!el.shade) o.shade = false;
  if (el.light_emission) o.light_emission = el.light_emission;
  if (el.shade_direction_override) o.shade_direction_override = el.shade_direction_override;
  if (el.mirror_uv) o.mirror_uv = true;
  if (el.inflate) o.inflate = el.inflate;
  if (!el.stretch.every((v) => v === 1)) o.stretch = el.stretch.slice();
  if (!el.rotation.every((v) => v === 0)) o.rotation = el.rotation.slice();
  o.origin = el.origin.slice();
  if (!el.uv_offset.every((v) => v === 0)) o.uv_offset = el.uv_offset.slice();
  o.faces = {};
  for (const dir of FACE_NAMES) {
    const f = el.faces[dir];
    const idx = f.texture ? doc.textures.findIndex((t) => t.uuid === f.texture) : -1;
    const fo = { uv: f.uv.slice(), texture: idx >= 0 ? idx : null };
    if (f.rotation) fo.rotation = f.rotation;
    if (f.tint !== -1) fo.tint = f.tint;
    if (f.cullface) fo.cullface = f.cullface;
    if (!f.enabled) fo.enabled = false;
    o.faces[dir] = fo;
  }
  o.type = 'cube';
  o.uuid = el.uuid;
  return o;
}

function bbGroup(g) {
  return {
    uuid: g.uuid,
    name: g.name,
    origin: g.origin.slice(),
    rotation: g.rotation.slice(),
    shade: g.shade,
    mirror_uv: g.mirror_uv,
    reset: g.reset,
    visibility: g.visibility,
    export: g.export,
    locked: g.locked,
    autouv: g.autouv,
  };
}

function bbKeyframe(k) {
  const o = {
    uuid: k.uuid,
    channel: k.channel,
    time: k.time,
    color: k.color,
    interpolation: k.interpolation,
  };
  if (k.channel === 'scale') o.uniform = k.uniform;
  if (k.interpolation === 'bezier' && k.channel !== 'sound' && k.channel !== 'particle' && k.channel !== 'timeline') {
    o.bezier_linked = k.bezier_linked;
    o.bezier_left_time = k.bezier_left_time.slice();
    o.bezier_left_value = k.bezier_left_value.slice();
    o.bezier_right_time = k.bezier_right_time.slice();
    o.bezier_right_value = k.bezier_right_value.slice();
  }
  const effect = k.channel === 'sound' || k.channel === 'particle' || k.channel === 'timeline';
  o.data_points = k.data_points.map((p) => {
    if (!effect) return { x: p.x, y: p.y, z: p.z };
    const pt = {};
    if (p.effect) pt.effect = p.effect;
    if (p.locator) pt.locator = p.locator;
    if (p.script) pt.script = p.script;
    if (p.file) pt.file = p.file;
    if (k.channel === 'particle') pt.bind_to_actor = p.bind_to_actor !== false;
    return pt;
  });
  return o;
}

/* doc → 可直接 JSON.stringify 的 bbmodel 对象。
 * options: { cubeName=true }
 */
export function toBBModel(doc, options = {}) {
  const model = normalizeModel(doc);
  const groups = [];
  const walk = (list) => list.map((item) => {
    if (typeof item === 'string') return item;
    groups.push(bbGroup(item));
    return { uuid: item.uuid, isOpen: item.isOpen, children: walk(item.children) };
  });
  const outliner = walk(model.outliner);

  const textures = model.textures.map((t, i) => {
    const o = {
      name: t.name,
      id: t.id || String(i),
      width: t.width,
      height: t.height,
      uv_width: t.uv_width,
      uv_height: t.uv_height,
      uuid: t.uuid,
    };
    if (t.path) o.path = t.path;
    if (t.source) o.source = t.source;
    if (t.particle) o.particle = true;
    /* B4：贴图帧动画属性（同 Blockbench Texture 的 properties；默认值不写） */
    if (t.frame_time !== 1) o.frame_time = t.frame_time;
    if (t.frame_interpolate) o.frame_interpolate = true;
    if (t.frame_order_type !== 'loop') o.frame_order_type = t.frame_order_type;
    if (t.frame_order) o.frame_order = t.frame_order;
    if (t.frame_width) o.frame_width = t.frame_width;
    if (t.frame_height) o.frame_height = t.frame_height;
    return o;
  });

  const animations = model.animations.map((a) => {
    const outAnim = {
      uuid: a.uuid,
      name: a.name,
      loop: a.loop,
      override: a.override,
      length: a.length,
      snapping: a.snapping,
      animators: Object.fromEntries(Object.keys(a.animators).map((bone) => {
        const an = a.animators[bone];
        const outAn = { name: an.name, keyframes: an.keyframes.map(bbKeyframe) };
        if (an.type === 'effect' || bone === 'effects') outAn.type = 'effect';
        return [bone, outAn];
      })),
    };
    for (const key of ['anim_time_update', 'blend_weight', 'start_delay', 'loop_delay']) {
      if (a[key]) outAnim[key] = a[key];
    }
    return outAnim;
  });

  const out = {
    meta: {
      format_version: BBMODEL_FORMAT_VERSION,
      model_format: model.model_format,
      box_uv: model.box_uv,
    },
    name: model.name,
    resolution: { width: model.resolution.width, height: model.resolution.height },
    elements: model.elements.map((el) => bbCube(el, model, options)),
    groups,
    outliner,
    textures,
  };
  if (animations.length) out.animations = animations;
  if (model.animation_controllers.length) {
    out.animation_controllers = model.animation_controllers.map((c) => ({
      uuid: c.uuid, type: 'animation_controller', name: c.name, initial_state: c.initial_state,
      states: c.states.map((s) => ({
        uuid: s.uuid, name: s.name, animations: s.animations, transitions: s.transitions,
        sounds: s.sounds, particles: s.particles, on_entry: s.on_entry, on_exit: s.on_exit,
        blend_transition: s.blend_transition, blend_transition_curve: s.blend_transition_curve,
        blend_via_shortest_path: s.blend_via_shortest_path,
      })),
    }));
  }
  const display = exportDisplay(model.display);
  if (Object.keys(display).length) out.display = display;
  if (model.parent) out.parent = model.parent;
  if (model.credit) out.credit = model.credit;
  if (model.ambientocclusion === false) out.ambientocclusion = false;
  /* B8：只有显式配置了方块状态变体或物品覆盖时才写 mccs，旧工程导出保持逐字节不变 */
  const mccs = {};
  if (model.blockstate && model.blockstate.variants.length) mccs.blockstate = model.blockstate;
  if (!isDefaultItemDefinition(model.item_definition)) mccs.item_definition = model.item_definition;
  if (Object.keys(mccs).length) out.mccs = mccs;
  return out;
}

/* 空文档的便捷入口：给测试和将来的「新建模型」用 */
export function emptyBBModel(init = {}) {
  return toBBModel(normalizeModel({ name: 'model', ...init, elements: [], outliner: [], textures: [], animations: [] }));
}

export { newUuid };