/* 眼动驱动：迷因版，不做临床偏斜——双眼都处于正常状态，只是眼球在动
 * 单位 = 皮肤 texel，返回 {dx, dy}（亚像素，贴图层面用浮点偏移绘制）
 * 结构（对齐参考片实测）：6s 一个共同漂移周期 + 高频震颤 + 每 3s 单眼抽动
 */
const TAU = Math.PI * 2;
export const GAZE_CYCLE = 6.0;

function hash(t, s) {
  const v = Math.sin(t * 12.9898 + s * 78.233) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}

/* 单眼抽动：t0 起 0.5s，平滑 0→1→0 */
function kick(t, t0) {
  const u = (t - t0) / 0.5;
  return u < 0 || u > 1 ? 0 : Math.sin(Math.PI * u);
}

const KICKS = [
  { t: 1.75, side: 'R', amp: 0.42 },
  { t: 4.45, side: 'L', amp: 0.38 },
];

export function gazeAt(t, side, amp = 1) {
  const ph = ((t % GAZE_CYCLE) + GAZE_CYCLE) % GAZE_CYCLE / GAZE_CYCLE;
  // 共同漂移：一圈里缓慢下移再回位
  let dy = 0.30 * (0.5 - 0.5 * Math.cos(ph * TAU));
  let dx = 0.16 * Math.sin(ph * TAU + 0.6);
  // 震颤：相邻帧符号乱跳，幅度 ~0.03 texel
  const s = side === 'L' ? 1 : 2;
  dy += 0.034 * hash(Math.floor(t * 30) * 0.37, s);
  dx += 0.030 * hash(Math.floor(t * 30) * 0.53, s + 4);
  // 单眼抽动
  for (const k of KICKS) {
    if (k.side !== side) continue;
    dy += k.amp * kick(t, k.t);
  }
  dy *= amp; dx *= amp;
  return {
    dx: Math.max(-0.24, Math.min(0.24, dx)),
    dy: Math.max(-0.45, Math.min(0.45, dy)),
  };
}
