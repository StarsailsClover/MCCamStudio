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

/** A 的最后一帧 → B 的第一帧，中间留多长。姿势几乎一样时只留一小口气，
 *  否则会看到「角色停住 0.35 秒再继续」，比硬切还难受。 */
export function seamSeconds(a, b, blend = 0.35) {
  const gap = poseGap(last(a), first(b));
  return round(gap < 0.004 ? Math.min(0.1, blend) : blend);
}

/**
 * 把 b 接在 a 后面。
 * - 追加点是 **a 最后一帧**，不是 a.duration：轨道尾部可能故意留白；
 * - b 的第一帧对齐到「追加点 + 过渡秒数」；
 * - 接缝左端强制 `ease:'smooth'`：原本是 hold/linear 的话，
 *   那段过渡会是硬切或匀速，用户看到的「接缝」就不受曲线控制；
 * - 同一时刻（<5ms）的帧不重复插，保留 a 的。
 */
export function joinTracks(a, b, { blend = 0.35 } = {}) {
  if (!a) return b ? clone(b) : null;
  if (!b) return clone(a);
  const base = last(a)?.t ?? 0;
  const gap = seamSeconds(a, b, blend);
  const off = round(base + gap - (first(b)?.t || 0));
  const keys = a.keys.map(clone);
  if (keys.length) keys[keys.length - 1].ease = 'smooth';
  for (const k of b.keys) {
    const t = round(k.t + off);
    if (keys.some((q) => Math.abs(q.t - t) < 0.005)) continue;
    keys.push({ ...clone(k), t });
  }
  keys.sort((x, y) => x.t - y.t);
  const tail = keys.length ? keys[keys.length - 1].t : 0;
  return {
    id: 'custom', builtin: false,
    name: `${a.name || '动作'} + ${b.name || '动作'}`,
    duration: round(Math.max(tail, off + (b.duration || 0))),
    loop: false,
    keys,
  };
}

/** 接缝在拼接后的帧号（A 最后一帧），用来把选中态落到用户最想改的地方 */
export function seamKey(a) {
  return last(a)?.t ?? 0;
}
