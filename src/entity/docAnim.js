/* 实体 ModelDoc 动画采样（B3 预览 / 导出共用）
 *
 * 输入是 ModelDoc 的 `doc.animations[]`（Blockbench 口径）：
 *   animation = { name, loop:'once'|'loop'|'hold'|'hold_on_last_frame', length(秒), animators: { bone: { name, keyframes } } }
 *   keyframe  = { channel:'rotation'|'position'|'scale', time, interpolation:'linear'|'catmullrom'|'bezier'|'step', data_points:[{x,y,z}] }
 * 输出 `{ bone: { rotation:[x,y,z], position:[x,y,z], scale:[x,y,z] } }`，直接喂 `modelMesh.buildEntityMesh`。
 *
 * 语义：
 *   - rotation 是叠加在组静态 rotation 之后的增量（度，块内坐标 Z→Y→X，同 rig.js）；
 *   - position 是 texel 偏移（父空间平移）；scale 是围绕骨骼枢轴的三轴缩放（缺省 1）；
 *   - `linear` / `step` 按左关键帧的 interpolation；`catmullrom` 用非均匀 Catmull-Rom（前后键做切线，端点切线为 0）；
 *   - `bezier` 用关键帧自带的 `bezier_left_time / bezier_left_value / bezier_right_time / bezier_right_value`
 *     （三轴各一条三次贝塞尔；手柄全零时退化为缓入缓出）。和 Blockbench / 现有曲线手柄语义一致。
 *   - loop：`loop` 按 length 回卷；`once` / `hold` / `hold_on_last_frame` 停在最后一帧。
 */
//    GitHub@StarsailsClover

const NUM = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : (Number.isFinite(Number(v)) ? Number(v) : d));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const vec = (pt, neutral) => ({ x: NUM(pt?.x, neutral[0]), y: NUM(pt?.y, neutral[1]), z: NUM(pt?.z, neutral[2]) });
const arr = (v) => [v.x, v.y, v.z];

const NEUTRAL = {
  rotation: [0, 0, 0],
  position: [0, 0, 0],
  scale: [1, 1, 1],
};

/* Blockbench effects animator 的三个非变换通道（sound / particle / timeline=指令） */
export const EFFECT_CHANNELS = Object.freeze(['sound', 'particle', 'timeline']);

function hermite(v0, v1, m0, m1, dt, u) {
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * v0 + h10 * dt * m0 + h01 * v1 + h11 * dt * m1;
}

/* 三次贝塞尔 x(s) → 解出 s 再取 y(s)。控制点 x 夹在 [t0,t1] 内保证单调。 */
function bezierAxis(t0, v0, c1t, c1v, c2t, c2v, t1, v1, t) {
  const x0 = t0, x3 = t1;
  const x1 = clamp(c1t, t0, t1);
  const x2 = clamp(c2t, t0, t1);
  let lo = 0, hi = 1, s = clamp((t - t0) / (t1 - t0 || 1), 0, 1);
  for (let i = 0; i < 36; i++) {
    s = (lo + hi) / 2;
    const u = 1 - s;
    const xs = u * u * u * x0 + 3 * u * u * s * x1 + 3 * u * s * s * x2 + s * s * s * x3;
    if (xs < t) lo = s; else hi = s;
  }
  const u = 1 - s;
  return u * u * u * v0 + 3 * u * u * s * c1v + 3 * u * s * s * c2v + s * s * s * v1;
}

function sampleChannel(kfs, t, neutral) {
  const list = [...kfs].sort((a, b) => a.time - b.time);
  if (!list.length) return neutral.slice();
  const vOf = (k) => arr(vec(k.data_points?.[0], neutral));
  if (t <= list[0].time) return vOf(list[0]);
  if (t >= list[list.length - 1].time) return vOf(list[list.length - 1]);
  let i = 0;
  while (i < list.length - 2 && list[i + 1].time <= t) i++;
  const k0 = list[i], k1 = list[i + 1];
  const v0 = vOf(k0), v1 = vOf(k1);
  const dt = k1.time - k0.time;
  if (dt <= 1e-9) return v1;
  const u = clamp((t - k0.time) / dt, 0, 1);
  const mode = k0.interpolation || 'linear';
  if (mode === 'step') return v0;
  if (mode === 'catmullrom') {
    const kp = list[i - 1] || null, kn = list[i + 2] || null;
    const out = [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      const vp = kp ? vOf(kp)[j] : v0[j];
      const vn = kn ? vOf(kn)[j] : v1[j];
      const m0 = kp ? (v1[j] - vp) / (k1.time - kp.time || 1) : (v1[j] - v0[j]) / dt;
      const m1 = kn ? (vn - v0[j]) / (kn.time - k0.time || 1) : (v1[j] - v0[j]) / dt;
      out[j] = hermite(v0[j], v1[j], m0, m1, dt, u);
    }
    return out;
  }
  if (mode === 'bezier') {
    /* 下一帧可能不是 bezier 插值、没存手柄：左手柄默认与 Blockbench 一样取 -0.1s / 0 值偏移 */
    const lt = k1.bezier_left_time || [-0.1, -0.1, -0.1], lv = k1.bezier_left_value || [0, 0, 0];
    const rt = k0.bezier_right_time || [0.1, 0.1, 0.1], rv = k0.bezier_right_value || [0, 0, 0];
    const out = [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      const c1t = k0.time + NUM(rt[j], 0);
      const c2t = k1.time + NUM(lt[j], 0);
      const c1v = v0[j] + NUM(rv[j], 0);
      const c2v = v1[j] + NUM(lv[j], 0);
      out[j] = bezierAxis(k0.time, v0[j], c1t, c1v, c2t, c2v, k1.time, v1[j], t);
    }
    return out;
  }
  return [v0[0] + (v1[0] - v0[0]) * u, v0[1] + (v1[1] - v0[1]) * u, v0[2] + (v1[2] - v0[2]) * u];
}

export function findAnimation(doc, ref) {
  if (!doc || !Array.isArray(doc.animations)) return null;
  if (ref && typeof ref === 'object') return ref;
  return doc.animations.find((a) => a.name === ref || a.uuid === ref) || null;
}

/* 动画时间映射：loop 回卷，其余停在末帧；负时间从 0 起 */
export function animationTime(anim, time) {
  const len = Math.max(0, NUM(anim?.length, 0));
  let t = NUM(time, 0);
  if (!len) return 0;
  if (anim.loop === 'loop') {
    t = ((t % len) + len) % len;
    return Math.abs(t - len) < 1e-12 ? 0 : t;
  }
  return clamp(t, 0, len);
}

/* doc + 动画名/uuid + 秒 → 每个骨骼的通道值
 * options: { channels?: ['rotation','position','scale'] }（导出只需要 rotation 时可裁） */
export function sampleDocPose(doc, ref, time, options = {}) {
  const anim = findAnimation(doc, ref);
  if (!anim) return {};
  const t = animationTime(anim, time);
  const channels = options.channels || ['rotation', 'position', 'scale'];
  const out = {};
  for (const bone of Object.keys(anim.animators || {})) {
    const an = anim.animators[bone];
    if (an?.type === 'effect' || bone === 'effects') continue;
    const kfs = an?.keyframes || [];
    const pose = {};
    for (const ch of channels) {
      const list = kfs.filter((k) => k.channel === ch);
      pose[ch] = sampleChannel(list, t, NEUTRAL[ch] || [0, 0, 0]);
    }
    out[bone] = pose;
  }
  return out;
}

/* 一个骨骼某通道的轨道（排好序的拷贝）；effects animator 用 bone='effects' */
export function boneTrack(anim, bone, channel) {
  const kfs = anim?.animators?.[bone]?.keyframes || [];
  return kfs.filter((k) => k.channel === channel).sort((a, b) => a.time - b.time);
}

/* 任意时刻取某骨骼通道三轴值（不按 loop 回卷，供曲线视图直接画 0..length） */
export function sampleTrackCurve(kfs, channel, t) {
  return sampleChannel(kfs || [], t, NEUTRAL[channel] || [0, 0, 0]);
}