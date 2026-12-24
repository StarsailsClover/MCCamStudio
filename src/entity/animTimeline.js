/* 动画时间线纯操作（B9）：跨骨骼/通道的关键帧复制、粘贴、批量删除与批量插值。
 * 口径对齐 Blockbench v5.2.4：关键帧归属 animator（骨骼名或 effects），
 * 位置由通道 + time 唯一确定；复制保留 data_points 与 bezier 手柄，粘贴时生成新 uuid。
 */
//    GitHub@StarsailsClover
import { normalizeModel, createKeyframe, EFFECT_KEYFRAME_CHANNELS, KEYFRAME_INTERPOLATIONS } from '../model/doc.js';
import { findAnimation } from './docAnim.js';

const r4 = (v) => Math.round(Number(v) * 10000) / 10000;
const NUM = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : (Number.isFinite(Number(v)) ? Number(v) : d));

function effectChannel(ch) { return EFFECT_KEYFRAME_CHANNELS.includes(ch); }

function cleanSelection(sel, defaultBone) {
  const out = [];
  const seen = new Set();
  for (const s of Array.isArray(sel) ? sel : []) {
    if (!s || typeof s !== 'object') continue;
    const bone = effectChannel(s.channel) ? 'effects' : (s.bone || defaultBone || '');
    if (!bone || typeof s.channel !== 'string' || !Number.isFinite(Number(s.time))) continue;
    const k = `${bone}\u0000${s.channel}\u0000${r4(s.time)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ bone, channel: s.channel, time: r4(s.time) });
  }
  return out;
}

function findKeyframe(anim, bone, channel, time) {
  const kfs = anim?.animators?.[bone]?.keyframes || [];
  return kfs.find((k) => k.channel === channel && Math.abs(k.time - time) < 1e-4) || null;
}

function copyPoint(k, p) {
  if (effectChannel(k.channel)) {
    return {
      effect: typeof p?.effect === 'string' ? p.effect : '',
      locator: typeof p?.locator === 'string' ? p.locator : '',
      script: typeof p?.script === 'string' ? p.script : '',
      file: typeof p?.file === 'string' ? p.file : '',
      bind_to_actor: p?.bind_to_actor !== false,
    };
  }
  return { x: NUM(p?.x), y: NUM(p?.y), z: NUM(p?.z) };
}

function copyItem(k, bone, start) {
  const item = {
    bone,
    channel: k.channel,
    time: r4(Math.max(0, k.time - start)),
    interpolation: KEYFRAME_INTERPOLATIONS.includes(k.interpolation) ? k.interpolation : 'linear',
    color: Number.isFinite(Number(k.color)) ? Number(k.color) : -1,
    data_points: (Array.isArray(k.data_points) && k.data_points.length ? k.data_points : [{}]).map((p) => copyPoint(k, p)),
  };
  if (k.channel === 'scale') item.uniform = !!k.uniform;
  if (!effectChannel(k.channel) && item.interpolation === 'bezier') {
    item.bezier_linked = k.bezier_linked !== false;
    item.bezier_left_time = (k.bezier_left_time || [-0.1, -0.1, -0.1]).slice();
    item.bezier_left_value = (k.bezier_left_value || [0, 0, 0]).slice();
    item.bezier_right_time = (k.bezier_right_time || [0.1, 0.1, 0.1]).slice();
    item.bezier_right_value = (k.bezier_right_value || [0, 0, 0]).slice();
  }
  return item;
}

/* 选择 → 剪贴板负载 { start, items:[{ bone, channel, time(相对), ... }] }；无命中返回 null */
export function copyKeyframes(doc, animRef, selections, defaultBone = '') {
  const anim = findAnimation(doc, animRef);
  if (!anim) return null;
  const picked = [];
  for (const s of cleanSelection(selections, defaultBone)) {
    const k = findKeyframe(anim, s.bone, s.channel, s.time);
    if (k) picked.push({ bone: s.bone, k });
  }
  if (!picked.length) return null;
  const start = Math.min(...picked.map((x) => x.k.time));
  const items = picked
    .map(({ bone, k }) => copyItem(k, bone, start))
    .sort((a, b) => (a.bone.localeCompare(b.bone) || a.channel.localeCompare(b.channel) || a.time - b.time));
  return { start: r4(start), items };
}

/* 把负载粘贴到 atTime：特效通道固定回 effects，骨骼通道回原骨骼（找不到时用 defaultBone）。
 * 同骨骼/通道/时间已有关键帧则覆盖；若粘贴超过动画时长，自动把 length 扩到最后关键帧。 */
export function pasteKeyframes(doc, animRef, payload, atTime, defaultBone = '') {
  const anim0 = findAnimation(doc, animRef);
  if (!anim0 || !payload || !Array.isArray(payload.items) || !payload.items.length) {
    return { doc, pasted: [], length: anim0?.length ?? 0 };
  }
  const next = normalizeModel(doc);
  const anim = findAnimation(next, animRef);
  const base = Math.max(0, NUM(atTime, 0));
  const pasted = [];
  let maxTime = anim.length || 0;
  for (const it of payload.items) {
    if (!it || typeof it.channel !== 'string') continue;
    const bone = effectChannel(it.channel) ? 'effects' : (it.bone || defaultBone || '');
    if (!bone) continue;
    let an = anim.animators[bone];
    if (!an) {
      an = { name: bone === 'effects' ? 'effects' : bone, keyframes: [] };
      if (bone === 'effects') an.type = 'effect';
      anim.animators[bone] = an;
    }
    if (!Array.isArray(an.keyframes)) an.keyframes = [];
    const t = r4(Math.max(0, base + NUM(it.time, 0)));
    an.keyframes = an.keyframes.filter((k) => !(k.channel === it.channel && Math.abs(k.time - t) < 1e-4));
    const init = {
      channel: it.channel,
      time: t,
      color: it.color ?? -1,
      interpolation: it.interpolation || 'linear',
      data_points: (it.data_points || []).map((p) => copyPoint(it, p)),
    };
    if (it.channel === 'scale') init.uniform = !!it.uniform;
    if (!effectChannel(it.channel) && init.interpolation === 'bezier') {
      init.bezier_linked = it.bezier_linked !== false;
      init.bezier_left_time = it.bezier_left_time || [-0.1, -0.1, -0.1];
      init.bezier_left_value = it.bezier_left_value || [0, 0, 0];
      init.bezier_right_time = it.bezier_right_time || [0.1, 0.1, 0.1];
      init.bezier_right_value = it.bezier_right_value || [0, 0, 0];
    }
    an.keyframes.push(createKeyframe(init));
    an.keyframes.sort((a, b) => a.time - b.time);
    pasted.push({ bone, channel: it.channel, time: t });
    if (t > maxTime) maxTime = t;
  }
  if (pasted.length) anim.length = r4(Math.max(anim.length || 0, maxTime));
  return { doc: next, pasted, length: anim.length || 0 };
}

/* 批量删除；全部不存在时返回原 doc */
export function deleteKeyframes(doc, animRef, selections, defaultBone = '') {
  const cleaned = cleanSelection(selections, defaultBone);
  if (!cleaned.length) return doc;
  const anim0 = findAnimation(doc, animRef);
  if (!anim0) return doc;
  let found = 0;
  for (const s of cleaned) if (findKeyframe(anim0, s.bone, s.channel, s.time)) found++;
  if (!found) return doc;
  const next = normalizeModel(doc);
  const anim = findAnimation(next, animRef);
  for (const s of cleaned) {
    const an = anim.animators?.[s.bone];
    if (!an) continue;
    an.keyframes = an.keyframes.filter((k) => !(k.channel === s.channel && Math.abs(k.time - s.time) < 1e-4));
    if (!an.keyframes.length) delete anim.animators[s.bone];
  }
  return next;
}

/* 批量改插值；改成 bezier 时补齐默认手柄（与 docEdit.patchKeyframe 同口径） */
export function setInterpolationMany(doc, animRef, selections, interpolation, defaultBone = '') {
  if (!KEYFRAME_INTERPOLATIONS.includes(interpolation)) return doc;
  const cleaned = cleanSelection(selections, defaultBone);
  if (!cleaned.length) return doc;
  const anim0 = findAnimation(doc, animRef);
  if (!anim0) return doc;
  let found = 0;
  for (const s of cleaned) if (findKeyframe(anim0, s.bone, s.channel, s.time)) found++;
  if (!found) return doc;
  const next = normalizeModel(doc);
  const anim = findAnimation(next, animRef);
  for (const s of cleaned) {
    const k = findKeyframe(anim, s.bone, s.channel, s.time);
    if (!k) continue;
    k.interpolation = interpolation;
    if (!effectChannel(k.channel) && interpolation === 'bezier') {
      k.bezier_linked = k.bezier_linked !== false;
      k.bezier_left_time = k.bezier_left_time || [-0.1, -0.1, -0.1];
      k.bezier_left_value = k.bezier_left_value || [0, 0, 0];
      k.bezier_right_time = k.bezier_right_time || [0.1, 0.1, 0.1];
      k.bezier_right_value = k.bezier_right_value || [0, 0, 0];
    }
  }
  return next;
}

/* UI 用：判断某关键帧是否在当前多选集合 */
export function isKeyframeSelected(selections, bone, channel, time) {
  return (selections || []).some((s) => (s.channel === channel) && Math.abs(s.time - time) < 1e-4
    && (s.bone === bone || !s.bone));
}