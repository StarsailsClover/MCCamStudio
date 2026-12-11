/* 曲线视图：一个通道在整条轨道上的走势，以及可以拖的切线手柄
 *
 * 时间轴上每帧只是一个竖条，看得出「什么时候有个姿势」，看不出「从这一帧
 * 到下一帧是怎么走的」：匀速、先冲后收、还是中途被压平。曲线视图补的就是
 * 这一段 —— 它是这套编辑器里唯一能直接看出「过渡形状」的地方。
 *
 * 这里只放纯函数（采样、值域、手柄读写），画布和指针事件在 App.jsx。
 * 能单测的都放这边：手柄的数值语义比像素重要得多。
 */
//    GitHub@StarsailsClover
import { evaluateTrack, BONE_KEYS } from './timeline.js';

export const CURVE_BONES = ['body', 'head', 'rarm', 'larm', 'rleg', 'lleg'];
export const BONE_NAME = { body: '身', head: '头', rarm: '右臂', larm: '左臂', rleg: '右腿', lleg: '左腿' };
export const AXIS_NAME = { rx: 'X', ry: 'Y', rz: 'Z', tx: 'TX', ty: 'TY', tz: 'TZ', bend: '弯' };

/* 总览时每条轴一个颜色。固定表而不是按顺序取色：同一根骨骼今天多了条轴，
 * 别的轴不该换颜色 —— 眼睛是靠颜色认轴的。 */
export const AXIS_COLOR = {
  rx: '#79a9f7', ry: '#8fd694', rz: '#f0a86b',
  tx: '#c58ff0', ty: '#68d6cf', tz: '#f08fa8', bend: '#e3d76a',
};

/* 手柄在时间轴上伸出去多长：一个固定比例而不是固定像素，
 * 否则放大缩小之后手柄的「斜率」看着会变，等于换了条曲线 */
export const HANDLE_FRAC = 0.08;
export const HANDLE_MIN = 0.04;

/** 轨道里真正出现过非零值的通道。空轨道返回空数组 */
export function channelsOf(track) {
  if (!track || !Array.isArray(track.keys)) return [];
  const live = new Map();
  for (const k of track.keys) {
    for (const [bone, ch] of Object.entries(k.pose || {})) {
      for (const [axis, v] of Object.entries(ch || {})) {
        if (Math.abs(v) > 1e-6) live.set(`${bone}.${axis}`, { bone, axis });
      }
    }
  }
  const order = (bone) => {
    const i = CURVE_BONES.indexOf(bone);
    return i < 0 ? 99 : i;
  };
  return [...live.entries()]
    .map(([id, { bone, axis }]) => ({ id, bone, axis, label: `${BONE_NAME[bone] || bone} ${AXIS_NAME[axis] || axis}` }))
    .sort((a, b) => order(a.bone) - order(b.bone)
      || BONE_KEYS.indexOf(a.axis) - BONE_KEYS.indexOf(b.axis));
}

/** 某根骨骼上真正活着的通道（总览用）。顺序按 BONE_KEYS，和下拉一致 */
export function channelsOfBone(track, bone) {
  return channelsOf(track).filter((c) => c.bone === bone);
}

/** 把一个通道的采样压到 [0,1]（总览里各轴共用一块画布，量纲不同只能各自归一）。
 *  返回 { unit, lo, hi }：unit 是 0..1 的归一值，lo/hi 是原值域，写数值时还要用 */
export function normalizeSeries(samples) {
  const [lo, hi] = fitRange(samples);
  const span = Math.max(1e-12, hi - lo);
  return { unit: samples.map((s) => ({ t: s.t, u: (s.v - lo) / span })), lo, hi };
}

/** 一个通道在 [0, duration] 上的采样。循环轨道的最后一格不绕回开头 */
export function sampleChannel(track, bone, axis, n = 96) {
  const dur = track.duration || 1;
  const end = track.loop === false ? dur : dur - 1e-4;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = Math.min((i / n) * dur, end);
    const pose = evaluateTrack(track, t).pose || {};
    out.push({ t, v: (pose[bone] && pose[bone][axis]) || 0 });
  }
  return out;
}

/** 画布的值域：留边，平坦段给一个合理的窗（不然一条直线会被放大成噪声） */
export function fitRange(samples) {
  if (!samples.length) return [-1, 1];
  let lo = Infinity, hi = -Infinity;
  for (const s of samples) {
    if (s.v < lo) lo = s.v;
    if (s.v > hi) hi = s.v;
  }
  const pad = Math.max(1e-4, (hi - lo) * 0.14);
  if (hi - lo < 1e-6) {
    const r = Math.max(0.25, Math.abs(lo) * 0.2);
    return [lo - r, hi + r];
  }
  return [lo - pad, hi + pad];
}

/** 第 i 帧在某通道上的值（键上没写就是 0，与求值语义一致） */
export function keyValue(track, i, bone, axis) {
  const k = track.keys[i];
  if (!k) return 0;
  return (k.pose && k.pose[bone] && k.pose[bone][axis]) || 0;
}

/**
 * 第 i 帧那一点的切线。三种情况：
 * - 帧上钉了 tan：就是它（样条段切开时写下的）；
 * - 否则用求值曲线的数值导数 —— 手柄要画在曲线实际走的方向上，
 *   而不是画在「自动切线公式算出来的方向」上，两者在 hold/端点处不一样；
 * - 首尾帧没有邻居，用单边差分。
 * @returns {{t:number, v:number, m:number, pinned:boolean}}
 */
export function handleAt(track, i, bone, axis) {
  const k = track.keys[i];
  if (!k) return null;
  const v = keyValue(track, i, bone, axis);
  const pinned = !!(k.tan && k.tan[bone] && k.tan[bone][axis] != null);
  if (pinned) return { t: k.t, v, m: k.tan[bone][axis], pinned };
  const dur = track.duration || 1;
  const h = 1e-3;
  const lo = Math.max(0, k.t - h);
  const hi = Math.min(dur === k.t ? dur : dur - 1e-4, k.t + h);
  if (hi - lo < 1e-9) return { t: k.t, v, m: 0, pinned };
  const a = (evaluateTrack(track, lo).pose[bone] || {})[axis] || 0;
  const b = (evaluateTrack(track, hi).pose[bone] || {})[axis] || 0;
  return { t: k.t, v, m: (b - a) / (hi - lo), pinned };
}

/**
 * 写切线。拖手柄时同时把相邻两段的曲线改成样条 —— 否则这条切线画在
 * smooth 段上不会改变任何东西，用户只会觉得「拖不动」。
 * 左邻那一帧的 ease 管 prev→i 这一段，i 的 ease 管 i→next。
 */
export function setTangent(track, i, bone, axis, m) {
  if (!track.keys[i]) return track;
  const pos = typeof m === 'number' && Number.isFinite(m) ? Math.round(m * 1e6) / 1e6 : 0;
  const keys = track.keys.map((k, j) => {
    if (j === i) {
      const tan = { ...(k.tan || {}) };
      const ch = { ...(tan[bone] || {}) };
      ch[axis] = pos;
      tan[bone] = ch;
      return { ...k, tan, ease: 'spline' };
    }
    if (j === i - 1) return { ...k, ease: 'spline' };
    return k;
  });
  return { ...track, keys };
}

/** 把一批帧在某个通道上整体抬/压一个量。
 *  曲线视图里「这段太浅了」是一句话的事，逐帧拖三次才是别扭的地方。
 *  加完变 0 的帧把这个通道删掉，和 setChannel 的取舍一致。 */
export function offsetChannel(track, indices, bone, axis, dv) {
  const set = new Set(indices || []);
  const d = Math.round(dv * 1e6) / 1e6;
  if (!set.size || !d) return track;
  const keys = track.keys.map((k, i) => {
    if (!set.has(i)) return k;
    const v = Math.round((((k.pose && k.pose[bone] && k.pose[bone][axis]) || 0) + d) * 1e6) / 1e6;
    const pose = { ...(k.pose || {}) };
    const ch = { ...(pose[bone] || {}) };
    if (Math.abs(v) > 1e-6) ch[axis] = v; else delete ch[axis];
    if (Object.keys(ch).length) pose[bone] = ch; else delete pose[bone];
    return { ...k, pose };
  });
  return { ...track, keys };
}

/** 清掉一帧的切线，回到自动（曲线编辑器里「恢复自动」用的） */
export function clearTangent(track, i, bone, axis) {
  const k = track.keys[i];
  if (!k || !k.tan || !k.tan[bone]) return track;
  const tan = { ...k.tan };
  const ch = { ...tan[bone] };
  delete ch[axis];
  if (Object.keys(ch).length) tan[bone] = ch; else delete tan[bone];
  const out = { ...k };
  if (Object.keys(tan).length) out.tan = tan; else delete out.tan;
  return { ...track, keys: track.keys.map((x, j) => (j === i ? out : x)) };
}
