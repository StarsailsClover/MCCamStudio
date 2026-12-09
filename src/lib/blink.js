/* 眨眼时间表：输出每只眼 0..1 的闭合量（3D 眼睑用连续量，不再量化到 texel） */
export const BLINK_T = { close: 0.08, hold: 0.05, open: 0.16 };
const DUR = BLINK_T.close + BLINK_T.hold + BLINK_T.open;

export function blinkAmount(dt) {
  if (dt < 0 || dt > DUR) return 0;
  const { close, hold } = BLINK_T;
  if (dt < close) { const k = dt / close; return k * k * (3 - 2 * k); }
  if (dt < close + hold) return 1;
  const k = 1 - (dt - close - hold) / BLINK_T.open;
  return k * k * (3 - 2 * k);
}

/* 双眨与先后眨混排；gap 是两眼的错开时长（0.12s ≈ 3.6 帧） */
export const BLINKS = [
  { t: 1.05, mode: 'sync' },
  { t: 2.35, mode: 'seq', first: 'L', gap: 0.12 },
  { t: 3.60, mode: 'sync' },
  { t: 4.85, mode: 'seq', first: 'R', gap: 0.12 },
  { t: 6.10, mode: 'sync' },
  { t: 7.15, mode: 'sync' },
];

export function blinkAt(t) {
  let L = 0, R = 0;
  for (const b of BLINKS) {
    if (b.mode === 'sync') {
      const a = blinkAmount(t - b.t);
      if (a > L) L = a;
      if (a > R) R = a;
    } else {
      const first = b.first === 'L' ? 'L' : 'R';
      const a1 = blinkAmount(t - b.t);
      const a2 = blinkAmount(t - b.t - b.gap);
      if (first === 'L') { if (a1 > L) L = a1; if (a2 > R) R = a2; }
      else { if (a1 > R) R = a1; if (a2 > L) L = a2; }
    }
  }
  return { L, R };
}
