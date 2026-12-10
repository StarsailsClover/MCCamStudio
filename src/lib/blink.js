/* 眨眼时间表：输出每只眼 0..1 的闭合量
 *
 * 参考片里一次完整眨眼约 0.29 s（close 0.08 / hold 0.05 / open 0.16），
 * 而且不是每下都双眼齐眨——夹着「先左后右」「先右后左」的错开眨。
 * 30fps 下 0.29 s ≈ 9 帧，太快会糊、太慢会像困，按这个时长刚好。
 */
//    GitHub@StarsailsClover
export const BLINK_T = { close: 0.08, hold: 0.05, open: 0.16 };
const DUR = BLINK_T.close + BLINK_T.hold + BLINK_T.open;

/* 0..1 闭合量：smoothstep 进、hold 顶住、smoothstep 出 */
export function blinkAmount(dt) {
  if (dt < 0 || dt > DUR) return 0;
  const { close, hold } = BLINK_T;
  if (dt < close) { const k = dt / close; return k * k * (3 - 2 * k); }
  if (dt < close + hold) return 1;
  const k = 1 - (dt - close - hold) / BLINK_T.open;
  return k * k * (3 - 2 * k);
}

/* 12 秒一轮的排期：6 次同步 + 3 次错开，落在成片长度（2~12 s）里都够密 */
export const BLINK_LOOP = 12;
export const BLINKS = [
  { t: 1.05, mode: 'sync' },
  { t: 2.35, mode: 'seq', first: 'L', gap: 0.12 },
  { t: 3.60, mode: 'sync' },
  { t: 4.85, mode: 'seq', first: 'R', gap: 0.12 },
  { t: 6.10, mode: 'sync' },
  { t: 7.15, mode: 'sync' },
  { t: 9.30, mode: 'sync' },
  { t: 10.70, mode: 'seq', first: 'L', gap: 0.10 },
];

/* 逐眼闭合量；t 自动按 BLINK_LOOP 循环 */
export function blinkAt(t) {
  const tt = ((t % BLINK_LOOP) + BLINK_LOOP) % BLINK_LOOP;
  let L = 0, R = 0;
  for (const b of BLINKS) {
    const dt = tt - b.t;
    /* 快进到下一轮时，末位的眨眼可能跨过循环点，这里补一次回绕 */
    for (const d of [dt, dt + BLINK_LOOP]) {
      if (b.mode === 'sync') {
        const a = blinkAmount(d);
        if (a > L) L = a;
        if (a > R) R = a;
      } else {
        const a1 = blinkAmount(d);
        const a2 = blinkAmount(d - b.gap);
        if (b.first === 'L') { if (a1 > L) L = a1; if (a2 > R) R = a2; }
        else { if (a1 > R) R = a1; if (a2 > L) L = a2; }
      }
    }
  }
  return { L, R };
}
