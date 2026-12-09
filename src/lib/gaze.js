/* 眼动驱动（迷因版，双眼正常）
 * 每只眼给出一个 0..1 的横向位置 p：0 = 虹膜在眼窝外侧，1 = 贴内眼角
 * 两眼互为镜像，所以同一 p 意味着「同时向外 / 同时向内」
 * 结构：缓慢漂移 + 高频震颤 + 每 ~3s 单眼抽动
 */
const TAU = Math.PI * 2;
export const GAZE_CYCLE = 6.0;

function hash(t, s) {
  const v = Math.sin(t * 12.9898 + s * 78.233) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}

function kick(t, t0, dur) {
  const u = (t - t0) / dur;
  return u < 0 || u > 1 ? 0 : Math.sin(Math.PI * u);
}

const KICKS = [
  { t: 1.75, side: 'R', amp: 0.55 },   // 单眼抽一下：往内眼角挤
  { t: 4.45, side: 'L', amp: -0.45 },  // 另一只往外飘
];

export function gazeAt(t, side, amp = 1) {
  const ph = ((t % GAZE_CYCLE) + GAZE_CYCLE) % GAZE_CYCLE / GAZE_CYCLE;
  let p = 0.5 - 0.5 * Math.cos(ph * TAU);        // 缓慢漂移
  const s = side === 'L' ? 1 : 2;
  p += 0.10 * hash(Math.floor(t * 30) * 0.37, s); // 震颤
  for (const k of KICKS) if (k.side === side) p += k.amp * kick(t, k.t, 0.55);
  p = 0.5 + (p - 0.5) * amp;
  return Math.max(0.02, Math.min(0.98, p));
}
