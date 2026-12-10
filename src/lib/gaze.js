/* 眼动驱动：慢扫 + 单眼阶跃 + 高频微颤，输出以 texel 为单位的视线偏移
 *
 * 量自参考片（`_devdocs/research/2026-12-10-eye-and-anatomy.md`）：
 * - 6 s 一轮的缓慢上下扫，幅度 ±0.375 texel（top 在 80↔100 px 之间漂）
 * - 每轮两次单眼跳变，约 0.75 texel，跳上去再跳回来（滑车神经麻痹那一帧的病灶）
 * - 稳定区间里逐帧 |Δ| 中位数 0.43 px，符号翻转率 0.54——是噪声，不是慢动作
 *
 * 输出 x / y 是「相对眼窝中心」的 texel 偏移，正 y 向下的纹理方向（和贴图一致）。
 */
//    GitHub@StarsailsClover
export const GAZE_DEFAULTS = {
  amp: 0.375,        // 慢扫单边幅度（texel）
  ampX: 0.6,         // 水平漂移幅度：要比纵向往外一点才够跨过一个 texel 的取整
  period: 6,         // 慢扫周期（s）
  palsyAmp: 0.75,    // 单眼阶跃幅度（texel）
  palsyPeriod: 6,    // 阶跃周期（s）
  palsyHold: 0.4,    // 阶跃持续（s）
  tremor: 0.025,     // 微颤幅度（texel）
};

/* 三角波：0 → 1 → 0，周期 1 */
const tri = (u) => 1 - Math.abs(((u % 1) + 1) % 1 * 2 - 1);

/* 单个阶跃：在周期内的 [start, start+hold] 区间平滑上跳再落回 */
function stepPulse(phase, hold, soft = 0.10) {
  if (phase < 0 || phase > hold) return 0;
  const a = Math.min(1, phase / soft);
  const b = Math.min(1, (hold - phase) / soft);
  const k = Math.min(a, b);
  return k * k * (3 - 2 * k);
}

export function gazeAt(t, o = {}) {
  const c = { ...GAZE_DEFAULTS, ...o };
  /* 垂直：6 s 慢扫，三角波，居中 */
  const y = c.amp * (tri(t / c.period) - 0.5) * 2;

  /* 水平：更慢的漂移；MC 皮肤眼窝横向有眼白，这一维是真的能挪的 */
  const x = c.ampX * (tri(t / (c.period * 2.3) + 0.31) - 0.5) * 2;

  /* 微颤：两个不同频率的正弦叠加，比纯随机更像「眼皮底下细碎地颤」 */
  const tremble = c.tremor * (Math.sin(t * 37.1) * 0.6 + Math.sin(t * 53.7 + 1.3) * 0.4);

  /* 单眼阶跃：每 6 s 两次，左右交替，只作用一只眼 */
  const ph = ((t % c.palsyPeriod) + c.palsyPeriod) % c.palsyPeriod;
  const p1 = stepPulse(ph, c.palsyHold);
  const p2 = stepPulse(ph - c.palsyPeriod * 0.5, c.palsyHold);
  const palsyL = (p1 - p2) * c.palsyAmp * 0.5;

  return {
    x,
    y: y + tremble,
    /* 每只眼的额外偏移：错开的那只眼单独上跳 */
    L: { x: 0, y: palsyL },
    R: { x: 0, y: -palsyL },
  };
}
