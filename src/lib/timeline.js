/* 关键帧时间轴：给骨骼姿态 + 面部状态加一条可编排的轨道
 *
 * 之前角色只会 idlePose 那套自动微动——能看，但不可编排。这里补上数据层：
 * 一组带时间的关键帧，求值时在相邻帧之间做平滑插值，再叠加在 idle 上。
 * 叠加而不是替换，是为了让动作里不用重复写呼吸和浮沉，写出来只管「差异」。
 *
 * 语义约定：
 * - pose 的骨名和 pose.js 一致（head / body / rarm / larm / rleg / lleg）；
 * - 角度一律弧度，缺省分量按 0 处理（normalizePose 负责补齐）；
 * - face.blinkL/R 是 0..1 的闭眼量，和自动眨眼取 max，谁闭得深用谁；
 * - face.gaze 给了就覆盖自动扫视，没给就还走 gazeAt。
 */
//    GitHub@StarsailsClover
import { normalizePose, mergePose } from './pose.js';

const smooth = (x) => x * x * (3 - 2 * x);
const lerp = (a, b, k) => a + (b - a) * k;

/* bend 也参与插值：它不在骨矩阵里，但一样是逐帧变化的标量 */
const BONE_KEYS = ['rx', 'ry', 'rz', 'tx', 'ty', 'tz', 'bend'];

/* 两个 pose 之间逐骨逐分量插值。两边先归一化，缺省的骨按零变换参与，
 * 这样「只写了一只胳膊」的关键帧也能正确地把别的骨拉回静止位。 */
function blendPose(a, b, k) {
  const A = normalizePose(a), B = normalizePose(b);
  const out = {};
  for (const bone of Object.keys(A)) {
    const pa = A[bone], pb = B[bone] || {};
    const o = {};
    for (const key of BONE_KEYS) {
      const va = pa[key] || 0, vb = pb[key] || 0;
      const v = lerp(va, vb, k);
      if (v) o[key] = v;
    }
    out[bone] = o;
  }
  return out;
}

function blendFace(a, b, k) {
  const A = a || {}, B = b || {};
  const out = {};
  if (A.gaze || B.gaze) {
    const ga = A.gaze || { x: 0, y: 0 }, gb = B.gaze || { x: 0, y: 0 };
    out.gaze = { x: lerp(ga.x || 0, gb.x || 0, k), y: lerp(ga.y || 0, gb.y || 0, k) };
  }
  for (const key of ['blinkL', 'blinkR']) {
    if (A[key] != null || B[key] != null) out[key] = lerp(A[key] || 0, B[key] || 0, k);
  }
  return out;
}

/**
 * 轨道求值。
 * @param {{keys:Array, duration:number, loop?:boolean}} track
 * @param {number} t 秒
 * @returns {{pose:object, face:object}}
 */
export function evaluateTrack(track, t) {
  const dur = track.duration || 1;
  let tt = track.loop === false ? Math.min(Math.max(t, 0), dur) : ((t % dur) + dur) % dur;

  const keys = track.keys;
  if (!keys.length) return { pose: {}, face: {} };

  /* 循环轨道自动闭环：末尾补一个与首帧同值的影子帧，省得每个动作都手写一遍 */
  let list = keys;
  if (track.loop !== false) {
    const first = keys[0];
    if (first.t > 0) list = [{ ...first, t: dur }, ...keys];
    else list = [...keys, { ...first, t: dur }];
  }

  if (tt <= list[0].t) return { pose: list[0].pose || {}, face: list[0].face || {} };
  const last = list[list.length - 1];
  if (tt >= last.t) return { pose: last.pose || {}, face: last.face || {} };

  let i = 0;
  while (i < list.length - 2 && list[i + 1].t <= tt) i++;
  const a = list[i], b = list[i + 1];
  const span = b.t - a.t || 1e-6;
  const k = smooth(Math.min(1, Math.max(0, (tt - a.t) / span)));
  return {
    pose: blendPose(a.pose || {}, b.pose || {}, k),
    face: blendFace(a.face, b.face, k),
  };
}

/**
 * 把一条轨道接到 idle 上。
 * @param {object} idle   idlePose 的结果
 * @param {object} track  轨道
 * @param {number} t
 * @param {{autoBlink?:{L:number,R:number}, autoGaze?:{x:number,y:number}}} auto 自动表情
 */
export function applyTrack(idle, track, t, auto = {}) {
  const got = evaluateTrack(track, t);
  const pose = mergePose(idle, got.pose);
  const face = {};
  const g = got.face.gaze || auto.autoGaze || { x: 0, y: 0 };
  face.gaze = g;
  const ab = auto.autoBlink || { L: 0, R: 0 };
  /* 显式给的关键帧眨眼和自动眨眼取较深的一侧：动作想闭眼时闭得下去，
   * 但自动的生理眨眼也不会被动作整段掐掉 */
  face.blinkL = Math.max(got.face.blinkL || 0, ab.L || 0);
  face.blinkR = Math.max(got.face.blinkR || 0, ab.R || 0);
  return { pose, face };
}
