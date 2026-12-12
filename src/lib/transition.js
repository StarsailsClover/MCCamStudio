/* 动作切换的交叉淡化（借鉴 Blockbuster-Studio-Next 的 clip blend 语义）
 *
 * 拼接解决的是「两段动作首尾怎么接」，这里解决的是「预览时换动作怎么不跳」：
 * 旧动作没有停，新动作已经开始，按 0..1 的权重把两边同一时刻的姿势混在一起。
 * 和 BBS 的 PartialState.weight 是同一件事，只是 MCCS 只有一条预览轨，
 * 不需要 Java 那边的层/状态机，先把最常用的「换动作」这一刀补上。
 */
import { normalizePose, idlePose } from './pose.js';
import { previewAt } from './preview.js';
import { applyTrack } from './timeline.js';
import { blinkAt } from './blink.js';
import { gazeAt } from './gaze.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (x) => x * x * (3 - 2 * x);

/* 同一时刻的一侧：和 poseFor 的求值顺序一致，保证过渡端点就是两边的原姿势 */
export function evalAction(action, track, t) {
  const idle = idlePose(t);
  const g = gazeAt(t);
  const b = blinkAt(t);
  if (track) {
    const r = applyTrack(idle, track, t, { autoBlink: { L: b.L, R: b.R }, autoGaze: g });
    return { pose: r.pose, face: r.face, action: track };
  }
  return previewAt(action, t);
}

export function blendPose(a, b, w) {
  const A = normalizePose(a), B = normalizePose(b);
  const k = clamp01(w);
  const out = {};
  for (const bone of Object.keys(A)) {
    const o = {};
    for (const axis of Object.keys(A[bone])) {
      const v = A[bone][axis] + ((B[bone]?.[axis] || 0) - A[bone][axis]) * k;
      if (v) o[axis] = v;
    }
    out[bone] = o;
  }
  return out;
}

export function blendFace(a, b, w) {
  const k = clamp01(w);
  const A = a || {}, B = b || {};
  const gA = A.gaze || { x: 0, y: 0 }, gB = B.gaze || { x: 0, y: 0 };
  const face = {
    gaze: { x: gA.x + (gB.x - gA.x) * k, y: gA.y + (gB.y - gA.y) * k },
  };
  for (const key of ['blinkL', 'blinkR', 'mouth', 'open', 'brow', 'browH']) {
    face[key] = (A[key] || 0) + ((B[key] || 0) - (A[key] || 0)) * k;
  }
  return face;
}

/** 过渡权重：0 = 旧动作，1 = 新动作；没有过渡时直接返回新动作 */
export function transitionWeight(tr, t) {
  if (!tr || !(tr.duration > 0)) return 1;
  return smooth(clamp01((t - tr.start) / tr.duration));
}

