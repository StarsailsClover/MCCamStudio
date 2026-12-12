/* 外壳的动画状态：一份可编辑轨道 + 当前选中帧
 *
 * 数据形状和世界页完全一致（{duration, loop, keys:[{t, pose, face}]}），
 * 所以 editor.js 的写入函数和 timeline.js 的求值函数可以直接拿来用 ——
 * 外壳这边不需要第二套轨道实现，只是把「谁在改」从 ref 换成 React state。
 */
import { ACTION_BY_ID } from '../lib/actions.js';
import { cloneTrack, insertKey, removeKeys, moveKeyTime, setChannel, setFace, copyKeys, pasteKeys } from '../lib/editor.js';
import { faceValue } from '../lib/curve.js';
import { setTangent, clearTangent } from '../lib/curve.js';
import { applyTrack } from '../lib/timeline.js';
import { joinTracks, trimTrack, retimeSeam } from '../lib/stitch.js';
import { idlePose } from '../lib/pose.js';
import { blinkAt } from '../lib/blink.js';
import { gazeAt } from '../lib/gaze.js';
import { previewAt } from '../lib/preview.js';
import { evalAction, blendPose, blendFace, transitionWeight } from '../lib/transition.js';

/* ch：曲线视图当前看的通道。放在状态里而不是组件里，时间轴上点一行也能切过去。 */
export const initialAnim = { action: 'idle', track: null, sel: 0, multi: [], ch: null, transition: null };

/** 这一秒的姿态：有轨道走轨道（待机叠在上面），没轨道走内置动作。
 *  换动作时 transition 非空：旧动作继续走，新动作同时开始，按权重交叉淡化。
 *  这和拼接的接缝是两件事 —— 拼接改轨道内容，这里只影响预览的切换手感。 */
export function poseFor(anim, t) {
  const now = evalAction(anim.action, anim.track, t);
  const tr = anim.transition;
  if (!tr) return now;
  const w = transitionWeight(tr, t);
  if (w >= 1) return now;
  const old = tr.fromPose ? { pose: tr.fromPose, face: tr.fromFace } : evalAction(tr.action, tr.track, t);
  return {
    pose: blendPose(old.pose, now.pose, w),
    face: blendFace(old.face, now.face, w),
    action: now.action,
  };
}

/** 把当前内置动作复制成可编辑轨道（复制的那一刻就等同「从这里开始改编」） */
export function copyAction(anim, id = anim.action) {
  const a = ACTION_BY_ID[id];
  if (!a) return anim;
  return { ...anim, action: id, track: cloneTrack(a), sel: 0, multi: [], transition: null };
}

/** 选一个动作预览；换动作时把旧动作保留成一段短暂的交叉淡化，不硬切。
 *  blend 为 0 时就是原来的硬切；at 是切换发生的轨道时间（秒），由调用方给。 */
export function pickAction(anim, id, blend = 0.3, at = 0) {
  if (!id || id === anim.action) return anim;
  const old = { action: anim.action, track: anim.track };
  const next = { ...dropTrack(anim), action: id };
  if (blend > 0 && Number.isFinite(at)) {
    /* 上一段过渡还没走完又换动作：起点不能取 anim.action（那是新动作，
     * 会把当前混合姿势直接跳掉），而要把「此刻画面上的姿势」快照下来。 */
    const tr = anim.transition;
    const from = tr && at < tr.start + tr.duration ? poseFor(anim, at) : null;
    next.transition = {
      ...old, start: at, duration: Math.min(2, blend),
      fromPose: from?.pose || null, fromFace: from?.face || null,
    };
  }
  return next;
}

/** 把某个动作接在轨道末尾。没有轨道时等同复制（第一段不需要过渡）。 */
export function appendAction(anim, id = anim.action, blend = 0.35, trim = 'full') {
  const src = ACTION_BY_ID[id];
  if (!src) return anim;
  const b = trimTrack(src, trim);
  if (!anim.track) return { ...anim, action: id, track: cloneTrack(b), sel: 0, multi: [], ch: null, transition: null };
  const at = anim.track.keys[anim.track.keys.length - 1]?.t ?? 0;
  const track = joinTracks(anim.track, b, { blend });
  /* 选中接缝那一帧：拼接完第一件事通常是看「跨过去」顺不顺 */
  const sel = Math.max(0, track.keys.findIndex((k) => Math.abs(k.t - at) < 0.006));
  return { ...anim, action: id, track, sel, multi: [], ch: null };
}

/** 拖接缝带：改这一处过渡的长度 */
export function setSeamGap(anim, t, gap) {
  if (!anim.track) return anim;
  return { ...anim, track: retimeSeam(anim.track, t, gap) };
}

/** 拖时间轴上的角色关键帧：只改时间，不动值 */
export function moveAnimKey(anim, i, t) {
  if (!anim.track) return anim;
  const track = moveKeyTime(anim.track, i, t);
  return { ...anim, track, sel: i, multi: [i] };
}

/** 复制当前选择（没有多选就是主帧）；返回剪贴板对象，由调用方保存 */
export function copyAnimKeys(anim) {
  if (!anim.track) return null;
  const ids = anim.multi && anim.multi.length ? anim.multi : [anim.sel];
  return copyKeys(anim.track, ids);
}

/** 把剪贴板粘到 at 秒：落点夹在轨道内，粘完选中新落的这一组 */
export function pasteAnimKeys(anim, clip, at) {
  if (!anim.track || !clip) return anim;
  const { track, ids } = pasteKeys(anim.track, clip, at);
  if (!ids.length) return anim;
  const multi = [...ids].sort((a, b) => a - b);
  return { ...anim, track, sel: multi[0], multi };
}

/** 拖时间轴上的一组关键帧：整体平移 dt 秒，间距不变。
 *  夹的是**整组**的位移：左不过 0 和左边未选中的邻居，右不过时长和右边未选中的邻居。 */
export function moveAnimKeys(anim, idxs, dt) {
  if (!anim.track || !dt) return anim;
  const selected = new Set(idxs.filter((i) => anim.track.keys[i]));
  if (!selected.size) return anim;
  const keys = anim.track.keys;
  let lo = -Infinity, hi = Infinity;
  for (const i of selected) {
    const k = keys[i];
    lo = Math.max(lo, -k.t);
    hi = Math.min(hi, (anim.track.duration || 0) - k.t);
    if (i > 0 && !selected.has(i - 1)) lo = Math.max(lo, keys[i - 1].t + 0.01 - k.t);
    if (i < keys.length - 1 && !selected.has(i + 1)) hi = Math.min(hi, keys[i + 1].t - 0.01 - k.t);
  }
  const d = Math.round(Math.max(lo, Math.min(hi, dt)) * 100) / 100;
  if (!d) return anim;
  const next = keys.map((k, i) => (selected.has(i) ? { ...k, t: Math.round((k.t + d) * 100) / 100 } : k));
  return { ...anim, track: { ...anim.track, keys: next }, multi: [...selected].sort((a, b) => a - b) };
}

export function dropTrack(anim) {
  return { ...anim, track: null, sel: 0, multi: [], ch: null, transition: null };
}

/** 选一个曲线通道（null = 回到默认的第一条） */
export function pickChannel(anim, bone, axis) {
  return { ...anim, ch: bone ? { bone, axis } : null };
}

/** 在当前时间插一帧（已有帧就不动，返回原对象，好让调用方判断） */
export function keyAt(anim, t) {
  if (!anim.track) return anim;
  const { track, index } = insertKey(anim.track, t);
  if (index < 0) return anim;
  return { ...anim, track, sel: index, multi: [index] };
}

/** 改选中帧的某个骨/轴 */
export function setBone(anim, bone, axis, v) {
  if (!anim.track || anim.sel < 0 || anim.sel >= anim.track.keys.length) return anim;
  return { ...anim, track: setChannel(anim.track, anim.sel, bone, axis, v) };
}

/** 直接改第 i 帧的某个骨/轴（曲线视图拖方块用） */
export function setValueAt(anim, i, bone, axis, v) {
  if (!anim.track || !anim.track.keys[i]) return anim;
  const track = bone === 'face' ? setFace(anim.track, i, axis, v) : setChannel(anim.track, i, bone, axis, v);
  const multi = anim.multi && anim.multi.includes(i) ? anim.multi : [i];
  return { ...anim, track, sel: i, multi };
}

/** 读选中帧上的一个通道（骨骼或面部），给滑杆回显 */
export function channelAt(anim, i, bone, axis) {
  const k = anim.track?.keys?.[i];
  if (!k) return 0;
  return bone === 'face' ? faceValue(k.face, axis) : (k.pose?.[bone]?.[axis] || 0);
}

/** 改第 i 帧某通道的切线；side = 'in' | 'out' | 'both' */
export function setTangentAt(anim, i, bone, axis, m, side = 'out') {
  if (!anim.track || !anim.track.keys[i]) return anim;
  return { ...anim, track: setTangent(anim.track, i, bone, axis, m, side), sel: i, multi: anim.multi?.length ? anim.multi : [i] };
}

/** 把第 i 帧该通道的切线恢复自动 */
export function clearTangentAt(anim, i, bone, axis) {
  if (!anim.track || !anim.track.keys[i]) return anim;
  return { ...anim, track: clearTangent(anim.track, i, bone, axis) };
}

/** 选一帧：additive = Shift 点选，切换它在集合里的去留 */
export function pickKey(anim, i, additive = false) {
  if (!anim.track || !anim.track.keys[i]) return anim;
  if (!additive) return { ...anim, sel: i, multi: [i] };
  const cur = anim.multi && anim.multi.length ? anim.multi : [anim.sel];
  const has = cur.includes(i);
  const multi = has ? cur.filter((j) => j !== i) : [...cur, i].sort((a, b) => a - b);
  return { ...anim, sel: i, multi: multi.length ? multi : [i] };
}

/** 框选一组帧（additive = 按住 Shift 追加） */
export function pickKeys(anim, idxs, additive = false) {
  if (!anim.track) return anim;
  const list = [...new Set(idxs)].filter((i) => anim.track.keys[i]).sort((a, b) => a - b);
  /* 空框（点一下空白）不算「追加」，它表示清空选择 */
  if (!list.length) return additive ? anim : { ...anim, multi: [] };
  const multi = additive ? [...new Set([...(anim.multi || []), ...list])].sort((a, b) => a - b) : list;
  return { ...anim, sel: multi.includes(anim.sel) ? anim.sel : multi[0], multi };
}

/** 批量删帧：一次 removeKeys，索引不会在删的过程中错位 */
export function deleteKeys(anim, idxs) {
  if (!anim.track) return anim;
  const list = [...new Set(idxs)].filter((i) => anim.track.keys[i]);
  if (!list.length) return anim;
  const track = removeKeys(anim.track, list);
  if (track === anim.track) return anim;
  const first = Math.min(...list);
  return { ...anim, track, sel: Math.max(0, Math.min(first, track.keys.length - 1)), multi: [] };
}

/** 批量改值：同一个 Δ 加到每个选中帧上（曲线多选拖动） */
export function setValueMany(anim, idxs, bone, axis, dv, lo = -Infinity, hi = Infinity) {
  if (!anim.track) return anim;
  const list = [...new Set(idxs)].filter((i) => anim.track.keys[i]);
  if (!list.length) return anim;
  let track = anim.track;
  for (const i of list) {
    const v = Math.max(lo, Math.min(hi, channelAt(anim, i, bone, axis) + dv));
    track = bone === 'face' ? setFace(track, i, axis, v) : setChannel(track, i, bone, axis, v);
  }
  return { ...anim, track, multi: list };
}

/** 在 t 处插一帧，并把当前通道写成 v（曲线视图双击空白处用） */
export function insertAt(anim, bone, axis, t, v) {
  if (!anim.track) return anim;
  const { track, index } = insertKey(anim.track, t);
  if (index < 0) return anim;           /* 这个时间点上已经有一帧，不重复插 */
  const withV = bone === 'face' ? setFace(track, index, axis, v) : setChannel(track, index, bone, axis, v);
  return { ...anim, track: withV, sel: index, multi: [index] };
}

/** 删掉第 i 帧（曲线视图里选中后按 Delete） */
export function deleteAt(anim, i) {
  if (!anim.track || !anim.track.keys[i]) return anim;
  const track = removeKeys(anim.track, [i]);
  if (track === anim.track) return anim;   /* 只剩一帧时 removeKeys 拒绝，保持原样 */
  return { ...anim, track, sel: Math.max(0, Math.min(i, track.keys.length - 1)) };
}

/** 离 t 最近的一帧（拖时间轴时用来决定「现在在编辑哪一帧」） */
export function nearestKey(track, t) {
  if (!track || !track.keys.length) return -1;
  let best = 0, bd = Infinity;
  track.keys.forEach((k, i) => {
    const d = Math.abs(k.t - t);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

/** 选中帧的那条关键帧（没有轨道时 null） */
export const selectedKey = (anim) =>
  anim.track && anim.sel >= 0 ? anim.track.keys[anim.sel] || null : null;

/** 骨/轴当前值（读选中帧；没轨道读 0） */
export function boneValue(anim, bone, axis) {
  const k = selectedKey(anim);
  return (k && k.pose && k.pose[bone] && k.pose[bone][axis]) || 0;
}
