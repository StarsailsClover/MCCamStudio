/* B9 动画补齐纯逻辑回归：特效关键帧 / 时间线复制粘贴批量操作 / 动画控制器字段透传 / bbmodel+MCSE 往返 */
//    GitHub@StarsailsClover
import {
  normalizeModel, createModel, createAnimation, createKeyframe,
  EFFECT_KEYFRAME_CHANNELS, ANIMATION_MOLANG_FIELDS,
  normalizeAnimationController, normalizeControllerState,
} from '../src/model/doc.js';
import { parseBBModel, toBBModel } from '../src/model/bbmodel.js';
import * as DE from '../src/entity/docEdit.js';
import * as AT from '../src/entity/animTimeline.js';
import { sampleDocPose, sampleTrackCurve, boneTrack, findAnimation, EFFECT_CHANNELS } from '../src/entity/docAnim.js';
import { exportAnimationTable } from '../src/entity/exportMcse.js';
import { presetToDoc } from '../src/entity/presetToDoc.js';

let fail = 0;
let count = 0;
const ok = (c, m) => { count++; console.log((c ? '  ok  ' : ' FAIL ') + m); if (!c) fail++; };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}${JSON.stringify(a) === JSON.stringify(b) ? '' : `（${JSON.stringify(a)} ≠ ${JSON.stringify(b)}）`}`);
const near = (a, b, m, eps = 1e-6) => ok(Math.abs(a - b) < eps, `${m}${Math.abs(a - b) < eps ? '' : `（${a} ≠ ${b}）`}`);

/* ── 1. 特效关键帧 schema / docEdit ── */
let doc = presetToDoc('zombie');
const idleRef = doc.animations.find((a) => a.name === 'idle').uuid;
ok(EFFECT_CHANNELS.join(',') === 'sound,particle,timeline', 'EFFECT_CHANNELS 常量');
{
  const kf = createKeyframe({ channel: 'sound', time: 0.3, data_points: [{ effect: 'mob.zombie.ambient', locator: 'mouth', script: 'q.anim_time > 0.2' }] });
  ok(kf.channel === 'sound', 'createKeyframe 接受 sound 通道');
  ok(kf.data_points.length === 1 && kf.data_points[0].effect === 'mob.zombie.ambient', 'sound data_points 保留 effect');
  ok(kf.data_points[0].locator === 'mouth' && kf.data_points[0].script === 'q.anim_time > 0.2', 'sound 保留 locator/script');
  ok(kf.data_points[0].bind_to_actor === true && kf.data_points[0].file === '', 'effect point 默认 bind/file');
  ok(!('bezier_left_time' in kf), 'effect 关键帧不添加 bezier 手柄');
  const bad = createKeyframe({ channel: 'bogus', data_points: [{ x: 1, y: 2, z: 3 }] });
  ok(bad.channel === 'rotation', '未知通道仍回落 rotation');
}

{
  let d = doc;
  d = DE.setEffectKeyframe(d, idleRef, 'sound', 0.25, { effect: 'mob.zombie.ambient', locator: 'head', script: 'math.sin(q.anim_time * 180)' });
  let anim = findAnimation(d, idleRef);
  ok(!!anim.animators.effects && anim.animators.effects.type === 'effect', 'setEffectKeyframe 创建 effects animator（type=effect）');
  eq(boneTrack(anim, 'effects', 'sound').map((k) => k.time), [0.25], 'sound 轨道 0.25s');
  eq(anim.animators.effects.keyframes[0].data_points[0], {
    effect: 'mob.zombie.ambient', locator: 'head', script: 'math.sin(q.anim_time * 180)', file: '', bind_to_actor: true,
  }, 'sound 点字段完整');
  d = DE.setEffectKeyframe(d, idleRef, 'sound', 0.25, { effect: 'mob.zombie.hurt' });
  anim = findAnimation(d, idleRef);
  eq(boneTrack(anim, 'effects', 'sound').length, 1, '同通道同时间覆盖不重复');
  eq(boneTrack(anim, 'effects', 'sound')[0].data_points[0].effect, 'mob.zombie.hurt', '覆盖后字段更新');
  d = DE.setEffectKeyframe(d, idleRef, 'sound', 0.1, { effect: 'early' });
  d = DE.setEffectKeyframe(d, idleRef, 'particle', 0.4, { effect: 'minecraft:angry_villager', locator: 'hand', bind_to_actor: false, file: 'particles/a.json' });
  d = DE.setEffectKeyframe(d, idleRef, 'timeline', 0.6, { script: 'camera shake 0.2' });
  anim = findAnimation(d, idleRef);
  eq(boneTrack(anim, 'effects', 'sound').map((k) => k.time), [0.1, 0.25], 'effects keyframes 按时间排序');
  eq(boneTrack(anim, 'effects', 'particle')[0].data_points[0].bind_to_actor, false, 'particle bind_to_actor=false 保留');
  eq(boneTrack(anim, 'effects', 'timeline')[0].data_points[0].script, 'camera shake 0.2', 'timeline(指令) 保存 script');
  d = DE.patchKeyframe(d, idleRef, 'effects', 'sound', 0.1, { effect: 'patched', locator: 'foot', script: 'q.x', bind_to_actor: false });
  anim = findAnimation(d, idleRef);
  eq(boneTrack(anim, 'effects', 'sound')[0].data_points[0], {
    effect: 'patched', locator: 'foot', script: 'q.x', file: '', bind_to_actor: true,
  }, 'patchKeyframe 只改 sound 点字段（bind_to_actor 对 sound 归一 true）');
  d = DE.patchKeyframe(d, idleRef, 'effects', 'particle', 0.4, { bind_to_actor: true, script: 'pre' });
  anim = findAnimation(d, idleRef);
  const pt = boneTrack(anim, 'effects', 'particle')[0].data_points[0];
  ok(pt.bind_to_actor === true && pt.script === 'pre' && pt.effect === 'minecraft:angry_villager', 'patch particle 保留其余字段');
  d = DE.patchKeyframe(d, idleRef, 'effects', 'timeline', 0.6, { data_points: [{ script: 'raw script' }] });
  eq(boneTrack(findAnimation(d, idleRef), 'effects', 'timeline')[0].data_points[0].script, 'raw script', 'data_points 整体替换');
  const pose = sampleDocPose(d, idleRef, 0.3);
  ok(!('effects' in pose) && Object.keys(pose).length > 0, 'sampleDocPose 跳过 effects animator');
  d = DE.removeKeyframe(d, idleRef, 'effects', 'sound', 0.1);
  d = DE.removeKeyframe(d, idleRef, 'effects', 'sound', 0.25);
  d = DE.removeKeyframe(d, idleRef, 'effects', 'particle', 0.4);
  d = DE.removeKeyframe(d, idleRef, 'effects', 'timeline', 0.6);
  ok(!findAnimation(d, idleRef).animators.effects, '删除全部特效帧后移除 effects animator');
  ok(d.animations.length === doc.animations.length, 'effect 编辑不改变动画数量');
}

/* ── 2. 动画 Molang 字段透传 + 控制器 docEdit ── */
{
  let d = DE.patchAnimation(doc, idleRef, {
    anim_time_update: 'q.anim_time + q.delta_time', blend_weight: 'q.blend', start_delay: 'q.start', loop_delay: 'q.delay',
    unknown_extra: 'ignore',
  });
  const anim = findAnimation(d, idleRef);
  for (const k of ANIMATION_MOLANG_FIELDS) ok(typeof anim[k] === 'string' && anim[k].startsWith('q.'), `动画 Molang 字段 ${k} 透传`);
  ok(!('unknown_extra' in anim), '未知动画字段不污染 ModelDoc');
  d = DE.patchAnimation(d, idleRef, { start_delay: 12 });
  eq(findAnimation(d, idleRef).start_delay, '', '非字符串 Molang 字段归一为空串');

  let r = DE.addAnimationController(d, { name: 'ctrl', initial_state: 'default' });
  d = r.doc;
  const c0 = d.animation_controllers[0];
  ok(c0 && c0.name === 'ctrl' && c0.type === 'animation_controller', 'addAnimationController 创建控制器');
  ok(c0.states.length === 1 && c0.states[0].name === 'default', '默认创建 default 状态');
  ok(c0.initial_state === c0.states[0].uuid, 'initial_state 指向 default uuid');
  const r2 = DE.addAnimationController(d, { name: 'ctrl' });
  d = r2.doc;
  eq(d.animation_controllers.map((c) => c.name), ['ctrl', 'ctrl_2'], '重名控制器自动后缀');
  d = DE.patchAnimationController(d, c0.uuid, { name: 'locomotion' });
  eq(d.animation_controllers[0].name, 'locomotion', 'patchAnimationController 改名');
  let sr = DE.addControllerState(d, c0.uuid, { name: 'walk' });
  d = sr.doc;
  const stateUuid = sr.uuid;
  ok(d.animation_controllers[0].states.length === 2 && sr.name === 'walk', 'addControllerState 添加 walk');
  sr = DE.addControllerState(d, c0.uuid, { name: 'walk' });
  d = sr.doc;
  eq(d.animation_controllers[0].states.map((s) => s.name), ['default', 'walk', 'walk_2'], '状态重名自动后缀');
  const patch = {
    animations: [{ key: 'walk', animation: idleRef, blend_value: 'q.blend' }],
    transitions: [{ target: c0.states[0].uuid, condition: 'q.ground_speed < 0.1' }],
    sounds: [{ effect: 'mob.zombie.step', file: 'sounds/step.ogg' }],
    particles: [{ effect: 'minecraft:soul', locator: 'feet', bind_to_actor: false, pre_effect_script: 'q.pre', file: 'p.json' }],
    on_entry: 'v.foo = 1;', on_exit: 'v.foo = 0;', blend_transition: 0.2,
    blend_transition_curve: { 0: 0, 0.5: 0.75, 1: 1, bad: 'x' }, blend_via_shortest_path: true,
  };
  d = DE.patchControllerState(d, c0.uuid, stateUuid, patch);
  const st = d.animation_controllers[0].states.find((s) => s.uuid === stateUuid);
  eq(st.transitions[0].condition, 'q.ground_speed < 0.1', 'transitions 条件原文透传');
  eq(st.animations[0].key, 'walk', 'state.animations 保留 key/动画/blend');
  eq(st.sounds[0].file, 'sounds/step.ogg', 'state.sounds 字段透传');
  eq(st.particles[0].pre_effect_script, 'q.pre', 'state.particles pre_effect_script 透传');
  eq(st.particles[0].bind_to_actor, false, 'particle bind_to_actor=false 保留');
  eq(st.blend_transition_curve, { 0: 0, 0.5: 0.75, 1: 1 }, 'blend_transition_curve 清理非数值项');
  ok(st.blend_transition === 0.2 && st.blend_via_shortest_path === true, 'blend_transition / shortest_path 保留');
  eq(st.on_entry, 'v.foo = 1;', 'on_entry Molang 原文保留');
  d = DE.patchAnimationController(d, c0.uuid, { initial_state: stateUuid });
  eq(d.animation_controllers[0].initial_state, stateUuid, 'initial_state 可改为其他状态 uuid');
  d = DE.removeControllerState(d, c0.uuid, stateUuid);
  eq(d.animation_controllers[0].states.map((s) => s.name), ['default', 'walk_2'], 'removeControllerState 删除状态');
  eq(d.animation_controllers[0].initial_state, c0.states[0].uuid, '删除初始状态后回退到剩余首状态');
  d = DE.removeAnimationController(d, c0.uuid);
  eq(d.animation_controllers.map((c) => c.name), ['ctrl_2'], 'removeAnimationController 删除');
  const n = normalizeControllerState({ name: 'x', blend_transition: -3 });
  eq(n.blend_transition, 0, 'blend_transition 不为负');
}

/* ── 3. 时间线复制 / 粘贴 / 批量删除 / 批量插值 ── */
{
  const d0 = presetToDoc('zombie');
  const idle = findAnimation(d0, 'idle');
  const rot = boneTrack(idle, 'head', 'rotation');
  ok(rot.length >= 3, `idle head rotation 关键帧足够（${rot.length}）`);
  const sel = [0, 1].map((i) => ({ bone: 'head', channel: 'rotation', time: rot[i].time }));
  const payload = AT.copyKeyframes(d0, idle.uuid, sel, 'head');
  ok(!!payload && payload.items.length === 2, 'copyKeyframes 复制 2 帧');
  near(payload.items[0].time, 0, '剪贴板第一帧相对时间 0');
  near(payload.items[1].time, rot[1].time - rot[0].time, '剪贴板第二帧相对时间 = 时间差');
  eq(payload.items[0].data_points[0], rot[0].data_points[0], '剪贴板保留 data_points');
  eq(payload.items[0].bone, 'head', '剪贴板记录所属骨骼');
  ok(payload.items.every((it) => !('uuid' in it)), '剪贴板不携带原 uuid');
  const dcopy = AT.copyKeyframes(d0, idle.uuid, [{ bone: 'head', channel: 'scale', time: 99 }]);
  ok(dcopy === null, '无命中复制返回 null');
  ok(AT.copyKeyframes(d0, idle.uuid, [] ) === null, '空选择复制返回 null');

  /* 原关键帧突变不影响已复制负载 */
  const mutant = DE.patchKeyframe(d0, idle.uuid, 'head', 'rotation', rot[0].time, { value: [99, 99, 99] });
  eq(payload.items[0].data_points[0], rot[0].data_points[0], '剪贴板深拷贝不随原文档变化');

  /* 粘贴到 2.0s（超出 idle length 自动延长） */
  const r = AT.pasteKeyframes(d0, idle.uuid, payload, 2.0, 'head');
  ok(r.pasted.length === 2, 'pasteKeyframes 粘贴 2 帧');
  near(r.pasted[0].time, 2.0, '粘贴后第一帧时间 = 当前播放头');
  near(r.pasted[1].time, 2.0 + (rot[1].time - rot[0].time), '粘贴后第二帧保持相对间隔');
  const a2 = findAnimation(r.doc, idle.uuid);
  const newRot = boneTrack(a2, 'head', 'rotation');
  ok(newRot.length === rot.length + 2, '粘贴后关键帧数量 +2');
  ok(newRot.some((k) => Math.abs(k.time - 2.0) < 1e-4), '新关键帧已写入通道');
  ok(r.doc !== d0 && d0.animations[0].animators.head.keyframes.length === rot.length, '原文档不可变');
  const origUuids = new Set(rot.map((k) => k.uuid));
  const pastedKfs = newRot.filter((k) => Math.abs(k.time - 2.0) < 1e-4 || Math.abs(k.time - (2.0 + rot[1].time - rot[0].time)) < 1e-4);
  ok(pastedKfs.every((k) => !origUuids.has(k.uuid)), '粘贴生成新 uuid');
  ok(a2.length >= 2.0 + (rot[1].time - rot[0].time), '粘贴超出时长时自动扩 length');
  near(r.length, a2.length, '返回值 length 同步');

  /* 覆盖已有时间点：不产生重复 key */
  const r2 = AT.pasteKeyframes(r.doc, idle.uuid, payload, rot[0].time, 'head');
  const rot2 = boneTrack(findAnimation(r2.doc, idle.uuid), 'head', 'rotation');
  eq(rot2.filter((k) => Math.abs(k.time - rot[0].time) < 1e-4).length, 1, '同时间粘贴覆盖旧帧不重复');
  ok(rot2.length === newRot.length, '覆盖粘贴不增加轨道数量');

  /* 特效通道粘贴固定回 effects（即使 defaultBone 是别的骨骼） */
  let dfx = DE.setEffectKeyframe(d0, idle.uuid, 'particle', 0.5, { effect: 'minecraft:smoke', locator: 'hand', bind_to_actor: false, script: 'q.pre' });
  const fxPayload = AT.copyKeyframes(dfx, idle.uuid, [{ channel: 'particle', time: 0.5 }], 'head');
  ok(fxPayload.items[0].bone === 'effects', '复制特效帧归属 effects');
  eq(fxPayload.items[0].data_points[0].bind_to_actor, false, '特效剪贴板保留 bind_to_actor=false');
  const pr = AT.pasteKeyframes({ ...dfx, animations: dfx.animations.map((a) => ({ ...a, animators: { ...a.animators, effects: { name: 'effects', type: 'effect', keyframes: [] } } })) }, idle.uuid, fxPayload, 1.1, 'head');
  const afx = findAnimation(pr.doc, idle.uuid);
  ok(boneTrack(afx, 'effects', 'particle').some((k) => Math.abs(k.time - 1.1) < 1e-4), '特效粘贴到 effects 轨道');
  eq(pr.pasted[0].bone, 'effects', '特效粘贴返回 bone=effects');

  /* 批量删除 + animator 清理 */
  const ddel = AT.deleteKeyframes(r.doc, idle.uuid, [
    { bone: 'head', channel: 'rotation', time: 2.0 },
    { bone: 'head', channel: 'rotation', time: 2.0 + (rot[1].time - rot[0].time) },
  ], 'head');
  const rotDel = boneTrack(findAnimation(ddel, idle.uuid), 'head', 'rotation');
  eq(rotDel.length, rot.length, '批量删除粘贴的 2 帧后恢复原数量');
  ok(AT.deleteKeyframes(ddel, idle.uuid, [{ bone: 'head', channel: 'rotation', time: 99 }]) === ddel, '无命中删除返回原 doc');
  const one = createModel({ name: 'one', animations: [{ name: 'a', length: 1, animators: { b: { name: 'b', keyframes: [{ channel: 'rotation', time: 0, data_points: [{ x: 0, y: 0, z: 0 }] }] } } }] });
  const oneDel = AT.deleteKeyframes(one, 'a', [{ bone: 'b', channel: 'rotation', time: 0 }]);
  ok(!findAnimation(oneDel, 'a').animators.b, '删除某骨骼全部关键帧后清理 animator');

  /* 批量插值 */
  const interp = AT.setInterpolationMany(r.doc, idle.uuid, [
    { bone: 'head', channel: 'rotation', time: 2.0 },
    { bone: 'head', channel: 'rotation', time: 2.0 + (rot[1].time - rot[0].time) },
  ], 'bezier', 'head');
  const aI = findAnimation(interp, idle.uuid);
  const t1 = 2.0, t2 = 2.0 + (rot[1].time - rot[0].time);
  const bs = boneTrack(aI, 'head', 'rotation').filter((k) => Math.abs(k.time - t1) < 1e-4 || Math.abs(k.time - t2) < 1e-4);
  ok(bs.length === 2 && bs.every((k) => k.interpolation === 'bezier' && Array.isArray(k.bezier_left_time) && Array.isArray(k.bezier_right_time)), '批量改 bezier 并补齐手柄');
  ok(AT.setInterpolationMany(r.doc, idle.uuid, sel, 'nope') === r.doc, '非法插值返回原 doc');
  ok(AT.isKeyframeSelected([{ bone: 'head', channel: 'rotation', time: 0.5 }], 'head', 'rotation', 0.5) && !AT.isKeyframeSelected([], 'head', 'rotation', 0.5), 'isKeyframeSelected 判断');

  /* 曲线采样 */
  const kfs = [{ channel: 'rotation', time: 0, data_points: [{ x: 0, y: 0, z: 0 }], interpolation: 'linear' }, { channel: 'rotation', time: 1, data_points: [{ x: 10, y: 20, z: -10 }], interpolation: 'linear' }];
  eq(sampleTrackCurve(kfs, 'rotation', 0.5), [5, 10, -5], 'sampleTrackCurve 线性中点');
  eq(sampleTrackCurve([], 'position', 0.5), [0, 0, 0], 'sampleTrackCurve 无数据回中性');
}

/* ── 4. bbmodel 往返（动画字段 / effects / controllers） ── */
{
  let d = presetToDoc('zombie');
  const idleRef2 = d.animations.find((a) => a.name === 'idle').uuid;
  d = DE.patchAnimation(d, idleRef2, { anim_time_update: 'q.anim_time', blend_weight: 'q.weight', start_delay: 'q.start', loop_delay: 'q.loop' });
  d = DE.setEffectKeyframe(d, idleRef2, 'sound', 0.25, { effect: 'mob.zombie.ambient', locator: 'mouth', script: 'q.pre' });
  d = DE.setEffectKeyframe(d, idleRef2, 'particle', 0.5, { effect: 'minecraft:smoke', locator: 'head', bind_to_actor: false, script: 'q.pre2' });
  d = DE.setEffectKeyframe(d, idleRef2, 'timeline', 0.75, { script: 'camera shake 0.1' });
  let r = DE.addAnimationController(d, { name: 'main' });
  d = r.doc;
  const c = d.animation_controllers[0];
  const s0 = c.states[0].uuid;
  const sr = DE.addControllerState(d, c.uuid, { name: 'sprint' });
  d = sr.doc;
  d = DE.patchControllerState(d, c.uuid, sr.uuid, {
    animations: [{ key: 'idle', animation: idleRef2, blend_value: 'q.blend' }],
    transitions: [{ target: s0, condition: '!q.is_sprinting' }],
    sounds: [{ effect: 'mob.zombie.step', file: 'a.ogg' }],
    particles: [{ effect: 'minecraft:smoke', locator: 'feet', bind_to_actor: false, pre_effect_script: 'q.pre', file: 'p.json' }],
    on_entry: 'v.x = 1;', on_exit: 'v.x = 0;', blend_transition: 0.25,
    blend_transition_curve: { 0: 0, 1: 1 }, blend_via_shortest_path: true,
  });
  d = DE.patchAnimationController(d, c.uuid, { initial_state: sr.uuid });
  const bb = toBBModel(d);
  ok(Array.isArray(bb.animations) && bb.animations.length === d.animations.length, 'bbmodel 含 animations');
  const bbIdle = bb.animations.find((a) => a.name === 'idle');
  ok(bbIdle.anim_time_update === 'q.anim_time' && bbIdle.blend_weight === 'q.weight' && bbIdle.start_delay === 'q.start' && bbIdle.loop_delay === 'q.loop', 'bbmodel 动画 Molang 字段写入');
  ok(bbIdle.animators.effects && bbIdle.animators.effects.type === 'effect', 'bbmodel 写入 effects animator type=effect');
  const bbSound = bbIdle.animators.effects.keyframes.find((k) => k.channel === 'sound');
  ok(bbSound && bbSound.data_points[0].effect === 'mob.zombie.ambient' && bbSound.data_points[0].locator === 'mouth' && bbSound.data_points[0].script === 'q.pre', 'bbmodel sound 数据点字段');
  ok(!('x' in bbSound.data_points[0]) && !('bezier_left_time' in bbSound), 'bbmodel effect 帧不写变换/bezier 字段');
  const bbPart = bbIdle.animators.effects.keyframes.find((k) => k.channel === 'particle');
  ok(bbPart.data_points[0].bind_to_actor === false, 'bbmodel particle 保留 bind_to_actor=false');
  ok(bbIdle.animators.effects.keyframes.some((k) => k.channel === 'timeline' && k.data_points[0].script === 'camera shake 0.1'), 'bbmodel timeline 指令帧写入');
  ok(Array.isArray(bb.animation_controllers) && bb.animation_controllers.length === 1, 'bbmodel 写入 animation_controllers');
  const bbc = bb.animation_controllers[0];
  ok(bbc.type === 'animation_controller' && bbc.name === 'main' && bbc.initial_state === sr.uuid, 'bbmodel 控制器头部字段');
  ok(bbc.states.length === 2 && bbc.states[1].name === 'sprint', 'bbmodel 控制器状态');
  ok(bbc.states[1].blend_via_shortest_path === true && bbc.states[1].blend_transition === 0.25, 'bbmodel 状态 blend 字段');
  eq(bbc.states[1].transitions[0].condition, '!q.is_sprinting', 'bbmodel transition condition 原文');

  const d2 = parseBBModel(JSON.parse(JSON.stringify(bb)));
  const idle2 = findAnimation(d2, idleRef2);
  eq(idle2.anim_time_update, 'q.anim_time', 'parse 动画 anim_time_update');
  eq(idle2.blend_weight, 'q.weight', 'parse 动画 blend_weight');
  eq(idle2.loop_delay, 'q.loop', 'parse 动画 loop_delay');
  ok(idle2.animators.effects?.type === 'effect', 'parse 保留 effects animator type');
  eq(boneTrack(idle2, 'effects', 'sound')[0].data_points[0].effect, 'mob.zombie.ambient', 'parse sound 帧');
  eq(boneTrack(idle2, 'effects', 'particle')[0].data_points[0].bind_to_actor, false, 'parse particle bind=false');
  eq(boneTrack(idle2, 'effects', 'timeline')[0].data_points[0].script, 'camera shake 0.1', 'parse timeline 指令帧');
  ok(d2.animation_controllers.length === 1, 'parse animation_controllers');
  const c2 = d2.animation_controllers[0];
  ok(c2.uuid === c.uuid && c2.initial_state === sr.uuid, 'parse 控制器 uuid/initial_state');
  const st2 = c2.states.find((s) => s.uuid === sr.uuid);
  eq(st2.transitions[0].condition, '!q.is_sprinting', 'parse 控制器 transition');
  eq(st2.particles[0].pre_effect_script, 'q.pre', 'parse 控制器 particle pre_effect_script');
  eq(st2.sounds[0].effect, 'mob.zombie.step', 'parse 控制器 sound effect');
  eq(st2.blend_transition_curve, { 0: 0, 1: 1 }, 'parse 控制器 blend_transition_curve');

  /* 默认无控制器/无特效时不写扩展键，旧工程保持洁净 */
  const plain = parseBBModel(JSON.parse(JSON.stringify(toBBModel(presetToDoc('zombie')))));
  ok(plain.animation_controllers.length === 0, '无控制器解析为空数组');
  const plainBb = toBBModel(createModel({ name: 'plain', animations: [{ name: 'a', length: 1, animators: {} }] }));
  ok(!('animation_controllers' in plainBb), '无控制器 bbmodel 不写 animation_controllers');
  ok(!('anim_time_update' in plainBb.animations[0]), '动画 Molang 空值不写入 bbmodel');
}

/* ── 5. MCSE 动画表导出 effects / anim molang / controllers ── */
{
  let d = presetToDoc('zombie');
  const idleRef3 = d.animations.find((a) => a.name === 'idle').uuid;
  d = DE.patchAnimation(d, idleRef3, { anim_time_update: 'q.anim_time', start_delay: 'math.max(0, q.delay)' });
  d = DE.setEffectKeyframe(d, idleRef3, 'sound', 0.2, { effect: 'mob.zombie.ambient', locator: 'head', script: 'q.a' });
  d = DE.setEffectKeyframe(d, idleRef3, 'particle', 0.5, { effect: 'minecraft:smoke', bind_to_actor: false });
  d = DE.setEffectKeyframe(d, idleRef3, 'timeline', 0.7, { script: 'shake()' });
  let r = DE.addAnimationController(d, { name: 'main' });
  d = r.doc;
  const c = d.animation_controllers[0];
  const s0 = c.states[0].uuid;
  const sr = DE.addControllerState(d, c.uuid, { name: 'run' });
  d = sr.doc;
  d = DE.patchControllerState(d, c.uuid, sr.uuid, {
    animations: [{ key: 'walk', animation: 'walk', blend_value: 'q.b' }],
    transitions: [{ target: s0, condition: 'q.speed < 0.1' }],
    sounds: [{ effect: 'mob.zombie.step' }],
    particles: [{ effect: 'minecraft:smoke', locator: 'feet', bind_to_actor: false, pre_effect_script: 'q.p', file: 'p.json' }],
    on_entry: 'entry()', on_exit: 'exit()', blend_transition: 0.3,
    blend_transition_curve: { 0: 0, 1: 1 }, blend_via_shortest_path: true,
  });
  d = DE.patchAnimationController(d, c.uuid, { initial_state: sr.uuid });
  const table = exportAnimationTable(d, { namespace: 'sails', name: 'zombie' });
  const a = table.animations.find((x) => x.name === 'idle');
  eq(a.anim_time_update, 'q.anim_time', '动画表导出 anim_time_update');
  eq(a.start_delay, 'math.max(0, q.delay)', '动画表导出 start_delay');
  const es = a.effects?.sound?.[0];
  ok(es && es.effect === 'mob.zombie.ambient' && es.locator === 'head' && es.script === 'q.a' && es.time === 0.2, '动画表导出 sound 特效帧');
  const ep = a.effects?.particle?.[0];
  ok(ep && ep.effect === 'minecraft:smoke' && ep.bind_to_actor === false, '动画表导出 particle 特效帧');
  const et = a.effects?.timeline?.[0];
  ok(et && et.script === 'shake()' && et.time === 0.7, '动画表导出 timeline 指令帧');
  ok(table.controllers?.length === 1, '动画表导出 controllers');
  const tc = table.controllers[0];
  eq(tc.name, 'main', '控制器表 name');
  eq(tc.initial_state, 'run', '控制器表 initial_state 转状态名');
  const tst = tc.states.find((s) => s.name === 'run');
  eq(tst.transitions[0].target, 'default', '控制器表 transition target 转状态名');
  eq(tst.transitions[0].condition, 'q.speed < 0.1', '控制器表 condition 原文');
  eq(tst.animations[0].key, 'walk', '控制器表 animations');
  eq(tst.sounds[0].effect, 'mob.zombie.step', '控制器表 sounds');
  eq(tst.particles[0].locator, 'feet', '控制器表 particles');
  ok(tst.blend_transition === 0.3 && tst.blend_via_shortest_path === true, '控制器表 blend 字段');
  eq(tst.on_entry, 'entry()', '控制器表 on_entry 原文');
  eq(tst.on_exit, 'exit()', '控制器表 on_exit 原文');
  /* 旧纯动画表无 effects/controllers 时不写可选键 */
  const plainTable = exportAnimationTable(presetToDoc('horse'), { namespace: 'sails', name: 'horse' });
  ok(!('effects' in plainTable.animations[0]) && !('controllers' in plainTable), '无扩展内容时不污染动画表');
}

console.log(fail ? `\n${count} 断言，${fail} 项失败` : `\nentity-animation-b9-test: ${count} assertions OK`);
process.exit(fail ? 1 : 0);