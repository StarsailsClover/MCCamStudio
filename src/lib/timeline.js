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
 * - face.gaze 给了就覆盖自动扫视，没给就还走 gazeAt；
 * - key.ease 是这一帧「走到下一帧」时的曲线（见下方 EASE_MODES），缺省平滑。
 */
//    GitHub@StarsailsClover
import { normalizePose, mergePose } from './pose.js';

const smooth = (x) => x * x * (3 - 2 * x);
const lerp = (a, b, k) => a + (b - a) * k;

/* ── 过渡曲线 ────────────────────────────────────────────────────────────
 * 曲线挂在**左端那一帧**上（key.ease），管的是「从我这帧走到下一帧」这一段。
 * 挂在左端而不是右端，是因为写动作时人是顺着时间往后写的：定完一个姿势，
 * 下一件事就是决定「怎么走到下一个姿势」，那个决定属于刚定完的这一帧。
 *
 * 缺省是 smooth —— 也就是这个文件从第一版起就在用的 smoothstep。默认值不能
 * 换成 linear：十条内置动作、BVH 重定向、视频追踪的关键帧全都是照着这条曲线
 * 的观感调出来的，一改全场变硬。
 *
 * in / out 用二次而不是三次：smoothstep 本身就是三次的 S 形，单边缓动再用
 * 三次会和 smooth 几乎看不出差别，二次才能在两端各偏出去一档。
 *
 * spline 不是标量曲线：它要靠前后各一帧算切线（见下面的 hermite 段），
 * 所以 evaluateTrack 单独走一条分支。这里的兜底值只给标量通道用
 * （blink 这种 0..1 的量不该过冲），落回 smooth。
 *
 * hold 的 f(1) = 0 是有意的：定格段在整个区间里都保持左端值，直到下一帧的
 * 时刻才「啪」地跳过去。端点仍然对得上，因为 evaluateTrack 在 tt >= b.t 时
 * 直接返回 b 本身。 */
export const EASE_MODES = [
  { id: 'smooth', label: '平滑' },
  { id: 'linear', label: '线性' },
  { id: 'in', label: '缓入' },
  { id: 'out', label: '缓出' },
  { id: 'hold', label: '定格' },
  { id: 'spline', label: '样条' },
];
export const EASE_IDS = EASE_MODES.map((m) => m.id);

export function easeCurve(mode, k) {
  const x = k <= 0 ? 0 : k >= 1 ? 1 : k;
  switch (mode) {
    case 'hold': return 0;
    case 'spline': return smooth(x);
    case 'linear': return x;
    case 'in': return x * x;
    case 'out': return 1 - (1 - x) * (1 - x);
    /* 未知值（手改过的动作文件）落回默认曲线，不抛错 */
    default: return smooth(x);
  }
}

/* ── 样条（Catmull-Rom / 三次 Hermite） ──────────────────────────────────
 * 平滑曲线有个固有毛病：往一段 smooth 中间插一帧，新帧把这一段切成两段，
 * 每段两端的一阶导都被压成 0，于是曲线中段鼓出去 —— 动作里凭空多一个包。
 *
 * 样条段用「前后各一帧」的中心差分当切线，插进来的点只要落在原曲线上，
 * 切开前后形状基本不变（测过：max 偏差 < 0.01 rad），接缝处还是一阶连续。
 * 代价是会过冲 —— 越过相邻两帧的值。这不是缺陷：跟随、甩尾、预备动作
 * 全靠这一点，也正是 Minecraft 动画手 K 不出来的那口气。
 *
 * 切线缺邻居时退化成割线（每段两端的边界条件），所以首尾段不会飞出去。 */
const hermite = (v0, v1, m0, m1, span, k) => {
  const k2 = k * k, k3 = k2 * k;
  return (2 * k3 - 3 * k2 + 1) * v0
    + (k3 - 2 * k2 + k) * span * m0
    + (-2 * k3 + 3 * k2) * v1
    + (k3 - k2) * span * m1;
};

/* 一段两端的切线。三种来源，优先级从高到低：
 *   1. 帧上写了 tan —— 切分出来的帧带的是切开前那一点的导数，形状才不会变；
 *   2. 加权中心差分 —— 邻居间距不等时，按区间长度加权（均匀 Catmull-Rom 在
 *      「0 / 0.05 / 1」这种不均匀时间里会把切线算歪）；
 *   3. 这段自己的割线 —— 首尾段没有邻居，只能退化成直线斜率。 */
const slope = (v0, v1, t0, t1) => (v1 - v0) / ((t1 - t0) || 1e-6);
/* 单侧切线：一帧上可以只钉「进来那一段」或「出去那一段」。
 * 老数据只有 tan，语义是两侧同值 —— 所以 tanIn/tanOut 缺省时回落到 tan。
 * 「加速冲过去再急停」这种硬拐，就是 tanIn 大、tanOut 为 0 的一帧。 */
export function tangentIn(K, bone, key) {
  if (!K) return null;
  const own = K.tanIn && K.tanIn[bone] && K.tanIn[bone][key];
  if (own != null) return own;
  return K.tan && K.tan[bone] && K.tan[bone][key] != null ? K.tan[bone][key] : null;
}
export function tangentOut(K, bone, key) {
  if (!K) return null;
  const own = K.tanOut && K.tanOut[bone] && K.tanOut[bone][key];
  if (own != null) return own;
  return K.tan && K.tan[bone] && K.tan[bone][key] != null ? K.tan[bone][key] : null;
}
const explicitIn = (K, bone, key) => tangentIn(K, bone, key);
const explicitOut = (K, bone, key) => tangentOut(K, bone, key);

const val = (p, key) => (p && p[key]) || 0;

/* 四帧的 pose 走一段 Hermite。零分量不能像 blendPose 那样直接丢掉：
 * 两端都是 0、邻居不是 0 的通道，中间是会离开 0 的 */
function splinePose(prev, a, b, next, k, span) {
  const A = normalizePose(a.pose || {}), B = normalizePose(b.pose || {});
  const P = prev ? normalizePose(prev.pose || {}) : null;
  const N = next ? normalizePose(next.pose || {}) : null;
  const out = {};
  for (const bone of Object.keys(A)) {
    const pa = A[bone] || {}, pb = B[bone] || {};
    const pp = P ? P[bone] || {} : null, pn = N ? N[bone] || {} : null;
    const o = {};
    for (const key of BONE_KEYS) {
      const va = val(pa, key), vb = val(pb, key);
      const vp = pp ? val(pp, key) : null, vn = pn ? val(pn, key) : null;
      if (!va && !vb && !vp && !vn && explicitIn(a, bone, key) == null && explicitOut(a, bone, key) == null
        && explicitIn(b, bone, key) == null && explicitOut(b, bone, key) == null) continue;
      const sec = slope(va, vb, a.t, b.t);
      const m0 = explicitOut(a, bone, key) ?? (!prev ? sec
        : (slope(vp, va, prev.t, a.t) * (b.t - a.t) + sec * (a.t - prev.t)) / ((b.t - prev.t) || 1e-6));
      const m1 = explicitIn(b, bone, key) ?? (!next ? sec
        : (sec * (next.t - b.t) + slope(vb, vn, b.t, next.t) * (b.t - a.t)) / ((next.t - a.t) || 1e-6));
      const v = hermite(va, vb, m0, m1, span, k);
      if (v) o[key] = v;
    }
    out[bone] = o;
  }
  return out;
}

/* 视线也走样条：look 类动作里眼球是主角，用 smooth 切开会看出顿。
 * 视线是 (-1..1) 的归一化方向，不吃过冲，所以只做加权切线、不认 tan。 */
function splineFace(prev, a, b, next, k, span) {
  const A = a.face || {}, B = b.face || {};
  const out = {};
  if (!A.gaze && !B.gaze) return out;
  const ga = A.gaze || { x: 0, y: 0 }, gb = B.gaze || { x: 0, y: 0 };
  const gp = (prev && prev.face && prev.face.gaze) || null;
  const gn = (next && next.face && next.face.gaze) || null;
  const axis = (pick) => {
    const va = pick(ga), vb = pick(gb);
    const sec = slope(va, vb, a.t, b.t);
    const m0 = !prev ? sec
      : (slope(gp ? pick(gp) : 0, va, prev.t, a.t) * (b.t - a.t) + sec * (a.t - prev.t)) / ((b.t - prev.t) || 1e-6);
    const m1 = !next ? sec
      : (sec * (next.t - b.t) + slope(vb, gn ? pick(gn) : 0, b.t, next.t) * (b.t - a.t)) / ((next.t - a.t) || 1e-6);
    return hermite(va, vb, m0, m1, span, k);
  };
  out.gaze = { x: axis((g) => g.x || 0), y: axis((g) => g.y || 0) };
  for (const key of ['blinkL', 'blinkR', 'mouth', 'open', 'brow', 'browH']) {
    if (A[key] != null || B[key] != null) {
      /* 眨眼/表情都是取值有界的标量，过冲没有意义：样条段也只走标量曲线 */
      out[key] = lerp(A[key] || 0, B[key] || 0, easeCurve('spline', k));
    }
  }
  return out;
}

/* bend 也参与插值：它不在骨矩阵里，但一样是逐帧变化的标量 */
export const BONE_KEYS = ['rx', 'ry', 'rz', 'tx', 'ty', 'tz', 'bend'];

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
  for (const key of ['blinkL', 'blinkR', 'mouth', 'open', 'brow', 'browH']) {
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
  const u = Math.min(1, Math.max(0, (tt - a.t) / span));

  if (a.ease === 'spline') {
    /* 循环轨道的影子帧就是天然的首尾邻居，所以这里直接取 list 的 ±1 */
    const pv = list[i - 1] || null, nx = list[i + 2] || null;
    return {
      pose: splinePose(pv, a, b, nx, u, span),
      face: splineFace(pv, a, b, nx, u, span),
    };
  }

  const k = easeCurve(a.ease, u);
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
  /* 表情两个通道：没有就是 0（平嘴、闭嘴），不参与自动眨眼那套 max 合并 */
  face.mouth = got.face.mouth || 0;
  face.open = got.face.open || 0;
  /* 眉毛两档：生气/担心靠它把同一条嘴角弧线区分开 */
  face.brow = got.face.brow || 0;
  face.browH = got.face.browH || 0;
  return { pose, face };
}

/* ── 导出时长对齐整循环 ──
 * 动作是按「一个循环」写的：录 1.5 个循环，成片会断在半空、首尾接不上。
 * 往上取最小的整数倍；没有动作（duration<=0）就原样返回，调用方自己决定要不要提示。
 * 上限 max 是因为导出是实时的（60 s 的片子要跑 60 s），不是播放器。
 */
export function alignToLoops(seconds, duration, max = 60) {
  const s = Math.max(0, Number(seconds) || 0);
  const d = Number(duration) || 0;
  if (!(d > 0)) return { seconds: s, loops: 0, capped: false, duration: 0 };
  /* 4 s × 3 在浮点里可能落在 11.999999999，先减一个 epsilon 再 ceil，
   * 否则「正好三个循环」会被抬成四个 */
  let n = Math.max(1, Math.ceil((s - 1e-6) / d));
  let out = n * d;
  let capped = false;
  if (out > max) {
    n = Math.max(1, Math.floor((max + 1e-6) / d));
    out = n * d;
    capped = true;
  }
  return { seconds: +out.toFixed(4), loops: n, capped, duration: d };
}
