/* 动作拼接：把一条轨道接在另一条后面，接缝是一段**可编辑的过渡**
 *
 * 「拼接」不是把两段首尾对齐就完事：上一段停在哪、下一段从哪开始，
 * 中间那一段才是观众真正看到的东西。这里不发明第二种过渡模型 ——
 * 接缝就是普通的两帧之间的一段，曲线视图能直接拖它的切线，
 * 所以「过渡曲线」这件事只有一套实现（timeline.js + curve.js）。
 *
 * 这条轨道不循环：拼接的产物是一段成片，结尾回到开头会破坏最后一拍。
 */
import { faceValue } from './curve.js';
import { evaluateTrack } from './timeline.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const round = (t) => Math.round(t * 100) / 100;

const BONES = ['body', 'head', 'rarm', 'larm', 'rleg', 'lleg'];
const AXES = ['rx', 'ry', 'rz', 'tx', 'ty', 'tz', 'bend'];
const FACE = ['blinkL', 'blinkR', 'mouth', 'open', 'brow', 'browH'];

const last = (tr) => tr?.keys?.[tr.keys.length - 1] || null;
const first = (tr) => tr?.keys?.[0] || null;

const poseAt = (k) => k?.pose || {};
const faceAt = (k) => k?.face || {};

/** 两帧之间「差多远」：全骨全轴取最大差，面部按 0..1 量级一起比。
 *  只用来决定接缝要不要留时间：两个姿势一样就没必要空 0.35 秒。 */
export function poseGap(a, b) {
  let d = 0;
  const pa = poseAt(a), pb = poseAt(b);
  for (const bone of BONES) {
    for (const ax of AXES) {
      const v = Math.abs((pa[bone]?.[ax] || 0) - (pb[bone]?.[ax] || 0));
      if (v > d) d = v;
    }
  }
  for (const ch of FACE) {
    const v = Math.abs(faceValue(faceAt(a), ch) - faceValue(faceAt(b), ch));
    if (v > d) d = v;
  }
  return d;
}

/** 接缝过渡段多长。姿势几乎一样时只留一小口气，
 *  否则会看到「角色停住 0.35 秒再继续」，比硬切还难受。 */
export function seamSeconds(a, b, blend = 0.35) {
  const gap = poseGap(last(a), first(b));
  return round(gap < 0.004 ? Math.min(0.1, blend) : blend);
}

/**
 * 把 b 接在 a 后面。
 * - 追加点是 **a 最后一帧**，不是 a.duration：轨道尾部可能故意留白；
 * - b 的相位从追加点开始走，接缝末尾取 b 在过渡秒数处的姿势：
 *   b 不再「等过渡走完才从第一帧起步」，否则中间会定格；
 * - 接缝左端强制 `ease:'smooth'`：原本是 hold/linear 的话，
 *   那段过渡会是硬切或匀速，用户看到的「接缝」就不受曲线控制；
 * - 同一时刻（<5ms）的帧不重复插，保留 a 的。
 */
export function joinTracks(a, b, { blend = 0.35 } = {}) {
  if (!a) return b ? clone(b) : null;
  if (!b) return clone(a);
  const base = last(a)?.t ?? 0;
  const gap = seamSeconds(a, b, blend);
  const fadeEnd = round(base + gap);
  /* B 不再「等过渡走完才从第一帧开始」：那样看起来是 A 定格 0.35 秒，
   * 再突然开始 B。这里让 B 的相位在过渡段里正常前进，接缝末帧取
   * B 在 gap 秒时的姿势（BBS 的 clip overlap 在单轨上的近似）。 */
  const off = round(base - (first(b)?.t || 0));
  const keys = a.keys.map(clone);
  if (keys.length) {
    const seamKey = keys[keys.length - 1];
    seamKey.ease = 'smooth';
    /* 接缝标在**这一帧自己身上**，而不是另存一个绝对时间：
     * 帧被移动/增删之后标记跟着走，带子不会飘。 */
    seamKey.seam = true;
    /* 存一份 B 的源关键帧（去掉接缝元数据，避免多层拼接时递归膨胀）。
     * 拖过渡长度时要用它重新采样「B 在新 gap 时刻的姿势」；
     * 只平移帧的话，拉长过渡会停在同一张 B 姿势上，相位是错的。 */
    const strip = (k) => {
      const o = clone(k);
      delete o.seam; delete o.seamEnd; delete o.seamB; delete o.seamGap;
      return o;
    };
    seamKey.seamB = { duration: b.duration || 0, loop: false, keys: b.keys.map(strip) };
    seamKey.seamGap = gap;
  }
  const atEnd = (t) => Math.abs(t - fadeEnd) < 0.005;
  for (const k of b.keys) {
    const t = round(k.t + off);
    if (t < fadeEnd - 0.005 || Math.abs(t - base) < 0.005) continue;
    /* 过渡段里的 B 帧不单独落轨：接缝带和「拖过渡长度」都按
     * 「接缝帧 → 下一帧」算跨度，中间插帧会让带子变窄；这一段的
     * B 相位由下面 fadeEnd 的合成帧负责接上。 */
    keys.push({ ...clone(k), t });
  }
  /* B 的关键帧可能很稀（只有首尾）：过渡末帧没有 B 的帧就补一帧，
   * 否则曲线会从 A 的末姿势一路慢慢飘到 B 的下一个关键帧，
   * 相位在接缝结束时就落后了。 */
  if (!keys.some((k) => atEnd(k.t))) {
    const ev = evaluateTrack(b, Math.min(gap, b.duration || gap));
    keys.push({ t: fadeEnd, pose: ev.pose || {}, face: ev.face || {}, ease: 'smooth' });
  }
  keys.sort((x, y) => x.t - y.t);
  const endKey = keys.find((k) => atEnd(k.t));
  if (endKey) endKey.seamEnd = true;
  const tail = keys.length ? keys[keys.length - 1].t : 0;
  return {
    id: 'custom', builtin: false,
    name: `${a.name || '动作'} + ${b.name || '动作'}`,
    duration: round(Math.max(tail, off + (b.duration || 0))),
    loop: false,
    keys,
  };
}

/**
 * 只取一段：把轨道裁到 [from, to] 并重定到 0 开始。
 * 边界上没有关键帧时用求值补一帧 —— 否则截断处会直接跳到下一帧的姿势，
 * 看起来像「裁剪把动作剪坏了」。补出来的帧继承 smooth（默认过渡）。
 */
export function sliceTrack(track, from = 0, to = track?.duration || 0) {
  if (!track) return null;
  const dur = track.duration || 0;
  const a = Math.max(0, Math.min(from, dur));
  const b = Math.max(a + 0.01, Math.min(to, dur));
  const inside = track.keys.filter((k) => k.t > a + 0.005 && k.t < b - 0.005);
  const edge = (t) => {
    const ev = evaluateTrack(track, t);
    return { t: 0, pose: ev.pose || {}, face: ev.face || {} };
  };
  const keys = [];
  const head = inside[0] && Math.abs(inside[0].t - a) < 0.005 ? clone(inside[0]) : edge(a);
  head.t = 0;
  keys.push(head);
  for (const k of inside) {
    if (Math.abs(k.t - a) < 0.005) continue;
    keys.push({ ...clone(k), t: round(k.t - a) });
  }
  const tail = edge(b);
  tail.t = round(b - a);
  if (Math.abs(tail.t - keys[keys.length - 1].t) > 0.005) keys.push(tail);
  return {
    ...clone(track), id: 'custom', builtin: false, loop: false,
    name: `${track.name || '动作'}·取段`,
    duration: round(b - a), keys,
  };
}

/** 按面板上的三档取段 */
export function trimTrack(track, mode = 'full') {
  if (!track || mode === 'full') return track ? clone(track) : null;
  const d = track.duration || 0;
  return mode === 'first' ? sliceTrack(track, 0, d / 2) : sliceTrack(track, d / 2, d);
}

/** 所有接缝的时间点（帧上带 seam 标记的） */
export function seamTimes(track) {
  return (track?.keys || []).filter((k) => k.seam).map((k) => k.t);
}

/**
 * 改某一处接缝的过渡长度：把接缝之后的帧整体平移。
 * 为什么平移而不是「只挪下一帧」：下一帧之后的每一段都该保持自己的节奏，
 * 拉开过渡等于把后面的内容整体往后推；只挪一帧会把下一段拉长。
 */
export function retimeSeam(track, t, gap) {
  if (!track) return track;
  const keys = track.keys;
  const i = keys.findIndex((k) => k.seam && Math.abs(k.t - t) < 0.008);
  if (i < 0 || i + 1 >= keys.length) return track;
  const base = keys[i].t;
  const want = round(Math.max(0.05, Math.min(2, gap)));
  const oldEnd = keys[i + 1].t;
  const d = round(want - (oldEnd - base));
  if (Math.abs(d) < 0.006) return track;
  const moved = keys.map((k, j) => (j > i ? { ...k, t: round(k.t + d) } : k));
  /* 有 B 的源帧就按新 gap 重采样接缝末帧；否则只能保留旧相位。 */
  if (keys[i].seamB) {
    const ev = evaluateTrack(keys[i].seamB, want);
    moved[i + 1] = { ...moved[i + 1], t: round(base + want), pose: ev.pose || {}, face: ev.face || {} };
  }
  return {
    ...track,
    keys: moved,
    duration: round(Math.max(track.duration + d, moved[moved.length - 1].t)),
  };
}

/** 接缝在拼接后的帧号（A 最后一帧），用来把选中态落到用户最想改的地方 */
export function seamKey(a) {
  return last(a)?.t ?? 0;
}
