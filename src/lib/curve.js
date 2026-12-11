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
import { evaluateTrack, BONE_KEYS, tangentIn, tangentOut } from './timeline.js';

export const CURVE_BONES = ['body', 'head', 'rarm', 'larm', 'rleg', 'lleg'];
export const BONE_NAME = { body: '身', head: '头', rarm: '右臂', larm: '左臂', rleg: '右腿', lleg: '左腿' };
export const AXIS_NAME = { rx: 'X', ry: 'Y', rz: 'Z', tx: 'TX', ty: 'TY', tz: 'TZ', bend: '弯' };

/* 总览时每条轴一个颜色。固定表而不是按顺序取色：同一根骨骼今天多了条轴，
 * 别的轴不该换颜色 —— 眼睛是靠颜色认轴的。 */
/* 面部通道也走同一套曲线：统一用 bone='face'，axis 是下面的 id。
 * 眨眼是 0/1 的台阶、视线是连续量 —— 台阶画出来一眼就能看出「这一秒闭着眼」。 */
export const FACE_AXES = ['blinkL', 'blinkR', 'gazeX', 'gazeY', 'mouth', 'open', 'brow', 'browH'];
export const FACE_NAME = {
  blinkL: '闭眼 L', blinkR: '闭眼 R', gazeX: '视线 X', gazeY: '视线 Y',
  mouth: '嘴形', open: '张嘴', brow: '眉毛', browH: '眉高',
};

/** 从一帧的 face 里读一个通道：gazeX/gazeY 藏在 gaze.x/y 里，其余是平铺字段 */
export function faceValue(face, axis) {
  if (!face) return 0;
  if (axis === 'gazeX') return face.gaze?.x || 0;
  if (axis === 'gazeY') return face.gaze?.y || 0;
  return face[axis] || 0;
}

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
    for (const axis of FACE_AXES) {
      if (Math.abs(faceValue(k.face, axis)) > 1e-6) live.set(`face.${axis}`, { bone: 'face', axis });
    }
  }
  const order = (bone) => {
    const i = CURVE_BONES.indexOf(bone);
    return i < 0 ? 99 : i;
  };
  return [...live.entries()]
    .map(([id, { bone, axis }]) => ({
      id, bone, axis,
      label: bone === 'face' ? `面部 ${FACE_NAME[axis] || axis}` : `${BONE_NAME[bone] || bone} ${AXIS_NAME[axis] || axis}`,
    }))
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
    const ev = evaluateTrack(track, t);
    const v = bone === 'face' ? faceValue(ev.face, axis) : (ev.pose?.[bone]?.[axis] || 0);
    out.push({ t, v });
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
  return bone === 'face' ? faceValue(k.face, axis) : (k.pose?.[bone]?.[axis] || 0);
}

/**
 * 第 i 帧那一点的切线。手柄有两只臂：
 * - 左臂（mIn）管「上一帧 → 这一帧」，右臂（mOut）管「这一帧 → 下一帧」；
 *   两侧分开钉就是「加速冲过来再急停」那种硬拐。
 * - 每只臂单独判断：帧上钉了 tanIn/tanOut 就用它（老数据只有 tan，两侧同值）；
 *   否则用求值曲线的单边数值导数 —— 手柄要画在曲线实际走的方向上。
 * - m 是「一个数代表这一帧的切线」的旧语义，给数值输入框和旧测试用：
 *   两侧都钉且不同值时取右臂，否则取钉住的那侧，再否则取中心差分。
 * @returns {{t:number, v:number, m:number, mIn:number, mOut:number,
 *            pinned:boolean, pinnedIn:boolean, pinnedOut:boolean, split:boolean}}
 */
export function handleAt(track, i, bone, axis) {
  const k = track.keys[i];
  if (!k) return null;
  const v = keyValue(track, i, bone, axis);
  const pinIn = tangentIn(k, bone, axis);
  const pinOut = tangentOut(k, bone, axis);
  const pinnedIn = pinIn != null;
  const pinnedOut = pinOut != null;
  const dur = track.duration || 1;
  const h = 1e-3;
  const lo = Math.max(0, k.t - h);
  const hi = Math.min(dur === k.t ? dur : dur - 1e-4, k.t + h);
  const at = (t) => {
    const ev = evaluateTrack(track, t);
    return bone === 'face' ? faceValue(ev.face, axis) : (ev.pose?.[bone]?.[axis] || 0);
  };
  const a = at(lo), b = at(hi);
  const dIn = k.t - lo > 1e-9 ? (v - a) / (k.t - lo) : 0;
  const dOut = hi - k.t > 1e-9 ? (b - v) / (hi - k.t) : 0;
  const sym = hi - lo > 1e-9 ? (b - a) / (hi - lo) : 0;
  const mIn = pinnedIn ? pinIn : dIn;
  const mOut = pinnedOut ? pinOut : dOut;
  const pinned = pinnedIn || pinnedOut;
  const m = pinned ? (pinnedOut ? pinOut : pinIn) : sym;
  return {
    t: k.t, v, m, mIn, mOut, pinned, pinnedIn, pinnedOut,
    split: pinnedIn && pinnedOut && Math.abs(mIn - mOut) > 1e-6,
  };
}

/* 把某一侧从 {bone:{axis:val}} 里删掉，空了就整层删 */
function dropSide(tan, bone, axis) {
  if (!tan || !tan[bone] || tan[bone][axis] == null) return tan;
  const out = { ...tan };
  const ch = { ...out[bone] };
  delete ch[axis];
  if (Object.keys(ch).length) out[bone] = ch; else delete out[bone];
  return Object.keys(out).length ? out : undefined;
}

/**
 * 写切线。side: 'both'（默认，两侧同值）/ 'in' / 'out'（只动一只臂）。
 * 拖手柄时同时把相邻两段的曲线改成样条 —— 否则这条切线画在 smooth 段上
 * 不会改变任何东西，用户只会觉得「拖不动」。
 * 左邻那一帧的 ease 管 prev→i 这一段，i 的 ease 管 i→next。
 */
export function setTangent(track, i, bone, axis, m, side = 'both') {
  if (!track.keys[i]) return track;
  const pos = typeof m === 'number' && Number.isFinite(m) ? Math.round(m * 1e6) / 1e6 : 0;
  const keys = track.keys.map((k, j) => {
    if (j === i) {
      const next = { ...k, ease: 'spline' };
      if (side === 'both') {
        const tan = { ...(k.tan || {}) };
        const ch = { ...(tan[bone] || {}) };
        ch[axis] = pos;
        tan[bone] = ch;
        next.tan = tan;
        /* 两侧同值了，单侧的旧值就该消失，否则下次读到的还是旧分叉 */
        const a = dropSide(next.tanIn, bone, axis); if (a) next.tanIn = a; else delete next.tanIn;
        const b = dropSide(next.tanOut, bone, axis); if (b) next.tanOut = b; else delete next.tanOut;
      } else {
        /* 另一侧先固化：拖动一侧不该顺手改掉另一侧的手感 */
        const curIn = tangentIn(k, bone, axis);
        const curOut = tangentOut(k, bone, axis);
        const want = side === 'in' ? { in: pos, out: curOut } : { in: curIn, out: pos };
        if (want.in != null) {
          const tin = { ...(next.tanIn || {}) };
          tin[bone] = { ...(tin[bone] || {}), [axis]: want.in };
          next.tanIn = tin;
        }
        if (want.out != null) {
          const tout = { ...(next.tanOut || {}) };
          tout[bone] = { ...(tout[bone] || {}), [axis]: want.out };
          next.tanOut = tout;
        }
        /* 老的「两侧同值」字段在这一通道上退役 */
        const rest = dropSide(next.tan, bone, axis);
        if (rest) next.tan = rest; else delete next.tan;
      }
      return next;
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

/** 清掉一帧的切线（两侧 + 老字段），回到自动（曲线编辑器里「恢复自动」用的） */
export function clearTangent(track, i, bone, axis) {
  const k = track.keys[i];
  if (!k) return track;
  const out = { ...k };
  const a = dropSide(out.tan, bone, axis); if (a) out.tan = a; else delete out.tan;
  const b = dropSide(out.tanIn, bone, axis); if (b) out.tanIn = b; else delete out.tanIn;
  const c = dropSide(out.tanOut, bone, axis); if (c) out.tanOut = c; else delete out.tanOut;
  if (out.tan === k.tan && out.tanIn === k.tanIn && out.tanOut === k.tanOut) return track;
  return { ...track, keys: track.keys.map((x, j) => (j === i ? out : x)) };
}
