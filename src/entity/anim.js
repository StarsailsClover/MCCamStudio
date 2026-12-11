/* 关键帧插值（E1）：原版 AnimationDefinition 的一条通道 = [[秒, xRot, yRot, zRot], ...]
 * 这里只做线性插值 + 循环取模，够走/跑/挥手的近似；贝塞尔缓动等真做动画时再补。
 */
//    GitHub@StarsailsClover

/* track: [[t, x, y, z], ...] 时间升序；t 单位秒 */
export function sampleTrack(track, time) {
  if (!track || !track.length) return [0, 0, 0];
  const t = ((time % track[track.length - 1][0]) + track[track.length - 1][0]) % track[track.length - 1][0];
  if (t <= track[0][0]) return track[0].slice(1);
  for (let i = 1; i < track.length; i++) {
    const [t1, ...a] = track[i];
    if (t <= t1) {
      const [t0, ...b] = track[i - 1];
      const k = (t - t0) / (t1 - t0 || 1);
      return a.map((v, j) => b[j] + (v - b[j]) * k);
    }
  }
  return track[track.length - 1].slice(1);
}

/* anim: { length, parts: { right_arm: [[t,x,y,z],...], ... } } → 某时刻每根骨骼的欧拉角（度） */
export function poseAt(anim, time) {
  const out = {};
  for (const [part, track] of Object.entries(anim.parts || {})) out[part] = sampleTrack(track, time);
  return out;
}

/* 动作过渡：两个姿态按 k 混合（k=0 全 A，1 全 B），用于片段硬切时抹掉跳变 */
export function blendPose(a, b, k) {
  const out = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const A = a[key] || [0, 0, 0];
    const B = b[key] || [0, 0, 0];
    out[key] = A.map((v, i) => v + (B[i] - v) * k);
  }
  return out;
}

/* 片段切换：fade 秒内从 fromPose 过渡到 clip 的当前帧 */
export function crossFade(fromPose, clip, time, fade, elapsed) {
  const p = poseAt(clip, time);
  if (fade <= 0 || elapsed >= fade) return p;
  return blendPose(fromPose, p, elapsed / fade);
}
