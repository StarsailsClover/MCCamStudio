/* 实体 ModelDoc 的不可变编辑操作（B3 骨骼 / 关键帧 UI 的纯函数层）
 *
 * 每次调用都先 `normalizeModel(doc)` 做一份深拷贝再改，返回新文档（原文档不动），
 * 这样 React 状态和 undo 只需要持有快照即可；动画 animators 以「骨骼名」为键，
 * 所以 `renameBone` 会同步迁移所有动画里的 animator 键名与 `name` 字段。
 */
//    GitHub@StarsailsClover

import {
  normalizeModel, outlinerGroups, createGroup, createCube, createFace, createAnimation, createKeyframe,
  EFFECT_KEYFRAME_CHANNELS, ANIMATION_MOLANG_FIELDS,
  normalizeAnimationController, createAnimationController, createAnimationControllerState,
} from '../model/doc.js';
import { boxUV } from './boxUV.js';
import { findAnimation } from './docAnim.js';

const NUM = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : (Number.isFinite(Number(v)) ? Number(v) : d));
const VEC3 = (v) => [NUM(v?.[0]), NUM(v?.[1]), NUM(v?.[2])];

const clone = (doc) => normalizeModel(doc);

export function findGroup(doc, ref) {
  return outlinerGroups(doc).find((g) => g.uuid === ref || g.name === ref) || null;
}

export function listBones(doc) {
  return outlinerGroups(doc).map((g) => ({
    uuid: g.uuid, name: g.name, origin: g.origin.slice(), rotation: g.rotation.slice(),
    visibility: g.visibility, export: g.export, locked: g.locked,
    cubes: (g.children || []).filter((c) => typeof c === 'string').length,
    children: (g.children || []).filter((c) => typeof c === 'object').length,
  }));
}

/* 在大纲里递归找：返回 { kind:'group'|'cube', node, list, index, parentGroup, ancestry:[组uuid...] } */
function locate(doc, uuid) {
  const byUuid = new Map((doc.elements || []).map((el) => [el.uuid, el]));
  const rec = (list, parentGroup, ancestry) => {
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (typeof item === 'string') {
        if (item === uuid && byUuid.has(item)) return { kind: 'cube', node: byUuid.get(item), list, index: i, parentGroup, ancestry };
      } else if (item && typeof item === 'object' && Array.isArray(item.children)) {
        if (item.uuid === uuid) return { kind: 'group', node: item, list, index: i, parentGroup, ancestry };
        const hit = rec(item.children, item, [...ancestry, item.uuid]);
        if (hit) return hit;
      }
    }
    return null;
  };
  return rec(doc.outliner || [], null, []);
}

export function getNodeInfo(doc, uuid) {
  const loc = locate(doc, uuid);
  if (!loc) return null;
  return {
    kind: loc.kind, uuid, parentGroup: loc.parentGroup?.uuid || null, ancestry: loc.ancestry,
    node: loc.kind === 'group'
      ? { ...loc.node, children: loc.node.children.length }
      : { ...loc.node },
  };
}

const freshName = (doc, base) => {
  const used = new Set(outlinerGroups(doc).map((g) => g.name));
  for (const el of doc.elements || []) used.add(el.name);
  if (!used.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!used.has(`${base}${i}`)) return `${base}${i}`;
  return `${base}_${Date.now()}`;
};

/* 重命名骨骼，同时迁移所有动画的 animator 键与 animator.name */
export function renameBone(doc, uuid, newName) {
  const name = String(newName || '').trim();
  if (!name) return doc;
  const next = clone(doc);
  const loc = locate(next, uuid);
  if (!loc || loc.kind !== 'group') return doc;
  const old = loc.node.name;
  if (old === name) return doc;
  loc.node.name = name;
  for (const a of next.animations || []) {
    const src = a.animators?.[old];
    if (!src) continue;
    if (a.animators[name] && name !== old) {
      a.animators[name].keyframes = [...a.animators[name].keyframes, ...src.keyframes].sort((x, y) => x.time - y.time);
      a.animators[name].name = name;
    } else {
      a.animators[name] = { name, keyframes: src.keyframes };
    }
    delete a.animators[old];
    a.animators[name].name = name;
  }
  return next;
}

/* 改骨骼字段：origin / rotation / visibility / export / locked / mirror_uv */
export function patchBone(doc, uuid, patch = {}) {
  const next = clone(doc);
  const loc = locate(next, uuid);
  if (!loc || loc.kind !== 'group') return doc;
  const g = loc.node;
  if (patch.origin) g.origin = VEC3(patch.origin);
  if (patch.rotation) g.rotation = VEC3(patch.rotation);
  for (const k of ['visibility', 'export', 'locked', 'mirror_uv']) {
    if (patch[k] !== undefined) g[k] = !!patch[k];
  }
  if (patch.shade !== undefined) g.shade = !!patch.shade;
  return next;
}

/* 改立方体字段（from/to/origin/rotation 或标志位）；faces 不在这里动 */
export function patchEntityCube(doc, uuid, patch = {}) {
  const next = clone(doc);
  const el = (next.elements || []).find((e) => e.uuid === uuid);
  if (!el) return doc;
  for (const k of ['from', 'to', 'origin', 'rotation']) if (patch[k]) el[k] = VEC3(patch[k]);
  if (patch.name) el.name = String(patch.name);
  if (patch.inflate !== undefined) el.inflate = NUM(patch.inflate, 0);
  for (const k of ['visibility', 'export', 'locked', 'mirror_uv', 'box_uv']) {
    if (patch[k] !== undefined) el[k] = !!patch[k];
  }
  return next;
}

/* 新加一根骨骼（默认挂在根上，或挂到 parentUuid 组下） */
export function addBone(doc, init = {}) {
  const next = clone(doc);
  const base = String(init.name || 'bone').trim() || 'bone';
  const name = freshName(next, base);
  const g = createGroup({
    name,
    origin: VEC3(init.origin || [0, 0, 0]),
    rotation: VEC3(init.rotation || [0, 0, 0]),
    children: [],
  });
  let parent = null;
  if (init.parentUuid) {
    const loc = locate(next, init.parentUuid);
    if (loc && loc.kind === 'group') parent = loc.node;
  }
  if (parent) parent.children.push(g); else next.outliner.push(g);
  return { doc: next, uuid: g.uuid, name };
}

/* 往组里加一个立方体：默认 4×8×4、以骨骼枢轴为顶面中心；UV 按实体 boxUV 展开、绑第一张贴图 */
export function addCubeToGroup(doc, groupUuid, init = {}) {
  const next = clone(doc);
  const loc = locate(next, groupUuid);
  if (!loc || loc.kind !== 'group') return { doc, uuid: null };
  const g = loc.node;
  const o = VEC3(init.origin || g.origin || [0, 0, 0]);
  const w = init.w ?? 4, h = init.h ?? 8, d = init.d ?? 4;
  const from = init.from || [o[0] - w / 2, o[1] - 2, o[2] - d / 2];
  const to = init.to || [from[0] + w, from[1] + h, from[2] + d];
  const rects = boxUV({ u: 0, v: 0, w, h, d });
  const tex = next.textures?.[0]?.uuid || null;
  const faces = {};
  for (const dir of ['up', 'down', 'west', 'north', 'east', 'south']) {
    faces[dir] = createFace({ uv: rects[dir], texture: tex });
  }
  const cube = createCube({
    name: freshName(next, `${g.name}_cube`), from, to, origin: o, rotation: [0, 0, 0], faces,
    visibility: init.visibility !== false, export: init.export !== false, locked: false,
  });
  next.elements.push(cube);
  g.children.push(cube.uuid);
  return { doc: next, uuid: cube.uuid, name: cube.name };
}

/* 删节点：组会连子树立方体一起删并清掉动画；立方体只删自己 */
export function removeNode(doc, uuid) {
  const next = clone(doc);
  const loc = locate(next, uuid);
  if (!loc) return doc;
  if (loc.kind === 'cube') {
    loc.list.splice(loc.index, 1);
    next.elements = next.elements.filter((e) => e.uuid !== uuid);
    return next;
  }
  const removedBones = new Set();
  const removedCubes = new Set();
  const mark = (g) => {
    removedBones.add(g.name);
    for (const c of g.children || []) {
      if (typeof c === 'string') removedCubes.add(c);
      else if (c && Array.isArray(c.children)) mark(c);
    }
  };
  mark(loc.node);
  loc.list.splice(loc.index, 1);
  next.elements = next.elements.filter((e) => !removedCubes.has(e.uuid));
  for (const a of next.animations || []) {
    for (const name of removedBones) delete a.animators?.[name];
  }
  return next;
}

/* 改父子：把 group 或 cube 挪到 targetGroupUuid（null = 根）下；非法（自己/后代）返回原 doc */
export function reparentNode(doc, nodeUuid, targetGroupUuid = null) {
  const next = clone(doc);
  const loc = locate(next, nodeUuid);
  if (!loc) return doc;
  let target = null;
  if (targetGroupUuid) {
    const tl = locate(next, targetGroupUuid);
    if (!tl || tl.kind !== 'group') return doc;
    target = tl.node;
  }
  if (loc.kind === 'group') {
    if (target && (target.uuid === nodeUuid || locateContains(loc.node, target.uuid))) return doc;
  }
  if (target) {
    /* 已经是目标的直接子节点：不用动 */
    if (loc.parentGroup && loc.parentGroup.uuid === target.uuid) return doc;
    /* 不能把组挂进自己 */
    if (target.uuid === nodeUuid) return doc;
  } else if (!loc.parentGroup) {
    return doc;
  }
  const node = loc.list[loc.index];
  loc.list.splice(loc.index, 1);
  if (target) target.children.push(node); else next.outliner.push(node);
  return next;
}

function locateContains(group, targetUuid) {
  for (const c of group.children || []) {
    if (typeof c === 'string') { if (c === targetUuid) return true; }
    else if (c && (c.uuid === targetUuid || locateContains(c, targetUuid))) return true;
  }
  return false;
}

/* ─────────────────────────── 动画 / 关键帧 ─────────────────────────── */

export function addAnimation(doc, init = {}) {
  const next = clone(doc);
  const used = new Set((next.animations || []).map((a) => a.name));
  let name = String(init.name || 'anim').trim() || 'anim';
  if (used.has(name)) { for (let i = 2; i < 1000; i++) if (!used.has(`${name}_${i}`)) { name = `${name}_${i}`; break; } }
  const a = createAnimation({ name, length: NUM(init.length, 1), loop: init.loop || 'loop', snapping: 24, animators: {} });
  next.animations.push(a);
  return { doc: next, uuid: a.uuid, name };
}

export function removeAnimation(doc, ref) {
  const next = clone(doc);
  const anim = findAnimation(next, ref);
  if (!anim) return doc;
  next.animations = next.animations.filter((a) => a.uuid !== anim.uuid);
  return next;
}

export function patchAnimation(doc, ref, patch = {}) {
  const next = clone(doc);
  const anim = findAnimation(next, ref);
  if (!anim) return doc;
  if (typeof patch.name === 'string' && patch.name.trim()) anim.name = patch.name.trim();
  if (patch.length !== undefined) anim.length = Math.max(0.01, NUM(patch.length, anim.length));
  if (['once', 'loop', 'hold', 'hold_on_last_frame'].includes(patch.loop)) anim.loop = patch.loop;
  if (patch.snapping !== undefined) anim.snapping = NUM(patch.snapping, 24);
  if (patch.override !== undefined) anim.override = !!patch.override;
  for (const key of ANIMATION_MOLANG_FIELDS) {
    if (patch[key] !== undefined) anim[key] = typeof patch[key] === 'string' ? patch[key] : '';
  }
  return next;
}

/* 写/覆盖一个 effects 关键帧（sound / particle / timeline=指令），按 Blockbench data_points[0] 字段 */
export function setEffectKeyframe(doc, animRef, channel, time, fields = {}, interpolation = 'linear') {
  if (!EFFECT_KEYFRAME_CHANNELS.includes(channel)) return doc;
  const next = clone(doc);
  const anim = findAnimation(next, animRef);
  if (!anim) return doc;
  const t = Math.max(0, Math.round(NUM(time, 0) * 10000) / 10000);
  if (!anim.animators.effects) anim.animators.effects = { name: 'effects', type: 'effect', keyframes: [] };
  const kfs = anim.animators.effects.keyframes;
  const keep = kfs.filter((k) => !(k.channel === channel && Math.abs(k.time - t) < 1e-4));
  const point = {
    effect: typeof fields.effect === 'string' ? fields.effect : '',
    locator: typeof fields.locator === 'string' ? fields.locator : '',
    script: typeof fields.script === 'string' ? fields.script : '',
    file: typeof fields.file === 'string' ? fields.file : '',
    bind_to_actor: fields.bind_to_actor !== false,
  };
  keep.push(createKeyframe({ channel, time: t, interpolation, data_points: [point] }));
  keep.sort((a, b) => a.time - b.time);
  anim.animators.effects.keyframes = keep;
  return next;
}

/* 写/覆盖一个关键帧（同骨骼、同通道、同时间 ±1e-4 覆盖）；自动按时间排序 */
export function setKeyframe(doc, animRef, bone, channel, time, value, interpolation = 'linear', handles = null) {
  const next = clone(doc);
  const anim = findAnimation(next, animRef);
  if (!anim) return doc;
  const t = Math.max(0, Math.round(NUM(time, 0) * 10000) / 10000);
  if (!anim.animators[bone]) anim.animators[bone] = { name: bone, keyframes: [] };
  const kfs = anim.animators[bone].keyframes;
  const keep = kfs.filter((k) => !(k.channel === channel && Math.abs(k.time - t) < 1e-4));
  const init = {
    channel, time: t, interpolation,
    data_points: [{ x: NUM(value?.[0], 0), y: NUM(value?.[1], 0), z: NUM(value?.[2], 0) }],
    ...(handles || {}),
  };
  keep.push(createKeyframe(init));
  keep.sort((a, b) => a.time - b.time);
  anim.animators[bone].keyframes = keep;
  return next;
}

/* 改已经存在的关键帧：插值/值/手柄；找不到返回原 doc */
export function patchKeyframe(doc, animRef, bone, channel, time, patch = {}) {
  const next = clone(doc);
  const anim = findAnimation(next, animRef);
  if (!anim) return doc;
  const kfs = anim.animators?.[bone]?.keyframes || [];
  const k = kfs.find((x) => x.channel === channel && Math.abs(x.time - time) < 1e-4);
  if (!k) return doc;
  if (['linear', 'catmullrom', 'bezier', 'step'].includes(patch.interpolation)) k.interpolation = patch.interpolation;
  if (EFFECT_KEYFRAME_CHANNELS.includes(k.channel)) {
    const pts = Array.isArray(k.data_points) && k.data_points.length ? k.data_points : [{}];
    const pt = { ...pts[0] };
    for (const key of ['effect', 'locator', 'script', 'file']) {
      if (patch[key] !== undefined) pt[key] = typeof patch[key] === 'string' ? patch[key] : '';
    }
    if (patch.bind_to_actor !== undefined && k.channel === 'particle') pt.bind_to_actor = !!patch.bind_to_actor;
    if (patch.data_points && Array.isArray(patch.data_points)) {
      k.data_points = patch.data_points.map((p) => ({
        effect: typeof p?.effect === 'string' ? p.effect : '',
        locator: typeof p?.locator === 'string' ? p.locator : '',
        script: typeof p?.script === 'string' ? p.script : '',
        file: typeof p?.file === 'string' ? p.file : '',
        bind_to_actor: p?.bind_to_actor !== false,
      }));
    } else {
      k.data_points = [{
        effect: typeof pt.effect === 'string' ? pt.effect : '',
        locator: typeof pt.locator === 'string' ? pt.locator : '',
        script: typeof pt.script === 'string' ? pt.script : '',
        file: typeof pt.file === 'string' ? pt.file : '',
        bind_to_actor: pt.bind_to_actor !== false,
      }];
    }
    return next;
  }
  if (patch.value) k.data_points = [{ x: NUM(patch.value[0], 0), y: NUM(patch.value[1], 0), z: NUM(patch.value[2], 0) }];
  for (const key of ['bezier_linked', 'bezier_left_time', 'bezier_left_value', 'bezier_right_time', 'bezier_right_value']) {
    if (patch[key] !== undefined) k[key] = Array.isArray(patch[key]) ? patch[key].slice() : patch[key];
  }
  /* 改成 bezier 时补齐默认手柄（Blockbench 默认 ±0.1s、值偏移 0） */
  if (k.interpolation === 'bezier') {
    k.bezier_linked = k.bezier_linked !== false;
    k.bezier_left_time = k.bezier_left_time || [-0.1, -0.1, -0.1];
    k.bezier_left_value = k.bezier_left_value || [0, 0, 0];
    k.bezier_right_time = k.bezier_right_time || [0.1, 0.1, 0.1];
    k.bezier_right_value = k.bezier_right_value || [0, 0, 0];
  }
  return next;
}

export function removeKeyframe(doc, animRef, bone, channel, time) {
  const next = clone(doc);
  const anim = findAnimation(next, animRef);
  if (!anim) return doc;
  const an = anim.animators?.[bone];
  if (!an) return doc;
  const before = an.keyframes.length;
  an.keyframes = an.keyframes.filter((k) => !(k.channel === channel && Math.abs(k.time - time) < 1e-4));
  if (an.keyframes.length === before) return doc;
  if (!an.keyframes.length) delete anim.animators[bone];
  return next;
}

/* 删掉某骨骼某通道的全部关键帧（UI 的「清空轨道」） */
export function clearBoneChannel(doc, animRef, bone, channel) {
  const next = clone(doc);
  const anim = findAnimation(next, animRef);
  if (!anim) return doc;
  const an = anim.animators?.[bone];
  if (!an) return doc;
  an.keyframes = an.keyframes.filter((k) => k.channel !== channel);
  if (!an.keyframes.length) delete anim.animators[bone];
  return next;
}
/* ───────────────────── B9：动画控制器字段透传（Molang 仅存原文，不求值） ───────────────────── */

function findController(doc, ref) {
  return (doc.animation_controllers || []).find((c) => c.uuid === ref || c.name === ref) || null;
}

function uniqueName(used, base) {
  let name = String(base || 'controller').trim() || 'controller';
  if (used.has(name)) { for (let i = 2; i < 1000; i++) if (!used.has(`${name}_${i}`)) { name = `${name}_${i}`; break; } }
  return name;
}

export function addAnimationController(doc, init = {}) {
  const next = clone(doc);
  const used = new Set((next.animation_controllers || []).map((c) => c.name));
  const name = uniqueName(used, init.name || 'controller');
  const ctrl = createAnimationController({ ...init, name });
  if (init.initial_state && ctrl.states.some((s) => s.name === init.initial_state)) {
    ctrl.initial_state = ctrl.states.find((s) => s.name === init.initial_state).uuid;
  }
  next.animation_controllers.push(ctrl);
  return { doc: next, uuid: ctrl.uuid, name: ctrl.name };
}

export function removeAnimationController(doc, ref) {
  const next = clone(doc);
  const ctrl = findController(next, ref);
  if (!ctrl) return doc;
  next.animation_controllers = next.animation_controllers.filter((c) => c.uuid !== ctrl.uuid);
  return next;
}

export function patchAnimationController(doc, ref, patch = {}) {
  const next = clone(doc);
  const ctrl = findController(next, ref);
  if (!ctrl) return doc;
  const merged = normalizeAnimationController({ ...ctrl, ...patch, uuid: ctrl.uuid, states: patch.states ?? ctrl.states });
  Object.assign(ctrl, merged);
  return next;
}

export function addControllerState(doc, ctrlRef, init = {}) {
  const next = clone(doc);
  const ctrl = findController(next, ctrlRef);
  if (!ctrl) return { doc, uuid: null, name: null };
  const used = new Set(ctrl.states.map((s) => s.name));
  const name = uniqueName(used, init.name || 'state');
  const st = createAnimationControllerState({ ...init, name });
  ctrl.states.push(st);
  if (!ctrl.initial_state) ctrl.initial_state = st.uuid;
  return { doc: next, uuid: st.uuid, name: st.name };
}

export function removeControllerState(doc, ctrlRef, stateRef) {
  const next = clone(doc);
  const ctrl = findController(next, ctrlRef);
  if (!ctrl) return doc;
  const st = ctrl.states.find((s) => s.uuid === stateRef || s.name === stateRef);
  if (!st) return doc;
  ctrl.states = ctrl.states.filter((s) => s.uuid !== st.uuid);
  if (ctrl.initial_state === st.uuid) ctrl.initial_state = ctrl.states[0]?.uuid || '';
  return next;
}

export function patchControllerState(doc, ctrlRef, stateRef, patch = {}) {
  const next = clone(doc);
  const ctrl = findController(next, ctrlRef);
  if (!ctrl) return doc;
  const i = ctrl.states.findIndex((s) => s.uuid === stateRef || s.name === stateRef);
  if (i < 0) return doc;
  ctrl.states[i] = createAnimationControllerState({ ...ctrl.states[i], ...patch, uuid: ctrl.states[i].uuid });
  return next;
}
