/* 眨眼：时间表 + 贴图闭眼 + 3D 眼睑联动
   贴图侧按 texel 量化（MC 皮肤本身只有 2 行眼睛），3D 面板侧用连续量。 */
import { SKIN } from './skin.js';

const P = (x, y) => (y * 64 + x) * 4;

/* 一次眨眼的时间表：close 60ms / hold 40ms / open 150ms */
export const BLINK_T = { close: 0.06, hold: 0.04, open: 0.15 };
const DUR = BLINK_T.close + BLINK_T.hold + BLINK_T.open;

export function blinkAmount(dt) {
  if (dt < 0 || dt > DUR) return 0;
  const { close, hold } = BLINK_T;
  if (dt < close) return dt / close;
  if (dt < close + hold) return 1;
  return 1 - (dt - close - hold) / BLINK_T.open;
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
      const second = first === 'L' ? 'R' : 'L';
      const a1 = blinkAmount(t - b.t);
      const a2 = blinkAmount(t - b.t - b.gap);
      if (first === 'L') { if (a1 > L) L = a1; if (a2 > R) R = a2; }
      else { if (a1 > R) R = a1; if (a2 > L) L = a2; }
    }
  }
  return { L, R };
}

/* 0..1 → 覆盖几行 texel（眼睛只有 h 行，量化后是硬切，正是 MC 的观感） */
export const blinkRows = (a, h) => (a <= 0.22 ? 0 : a >= 0.78 ? h : Math.max(1, Math.round(h * 0.5)));

/* 取眼带上方的肤色当眼睑，下缘压一条暗线 */
function lidColors(tex, eye) {
  let r = 0, g = 0, b = 0, n = 0;
  // 优先取眼带下方的脸颊（闭合眼皮该是肤色），取不到再退回上方
  const y = Math.min(63, eye.y + eye.h);
  for (let x = eye.x; x < eye.x + eye.w; x++) {
    const i = P(x, y);
    if (tex[i + 3] < 24) continue;
    r += tex[i]; g += tex[i + 1]; b += tex[i + 2]; n++;
  }
  if (!n) return { lid: [235, 210, 190], lash: [92, 78, 74] };
  const lid = [r / n, g / n, b / n];
  // 睫毛线不该是一整行死黑：和眼皮混 45%
  const mix = 0.45;
  return { lid, lash: [lid[0] * (1 - mix) + 38 * mix, lid[1] * (1 - mix) + 30 * mix, lid[2] * (1 - mix) + 32 * mix] };
}

/* 直接在贴图上闭眼：按眼区分左右半，各自从上往下盖 */
export function applyBlink(tex, eye, amounts) {
  const { L, R } = amounts;
  const mid = eye.x + eye.w / 2;
  const { lid, lash } = lidColors(tex, eye);
  const rowsL = blinkRows(L, eye.h);
  const rowsR = blinkRows(R, eye.h);
  if (!rowsL && !rowsR) return tex;

  const paint = (x, y, c) => {
    const i = P(x, y);
    tex[i] = c[0]; tex[i + 1] = c[1]; tex[i + 2] = c[2]; tex[i + 3] = 255;
  };

  for (let y = eye.y; y < eye.y + eye.h; y++) {
    for (let x = eye.x; x < eye.x + eye.w; x++) {
      const left = x < mid;
      const rows = left ? rowsL : rowsR;
      const k = y - eye.y;
      if (k < rows) paint(x, y, k === rows - 1 ? lash : lid);
    }
  }
  return tex;
}
