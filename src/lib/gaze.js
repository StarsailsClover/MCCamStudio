/* 眼动驱动：直接回放参考片逐帧轨迹（frame-level 复刻）
 * TRACK[i] = [pL, qL, pR, qR]，30fps，375 帧（12.5s）
 * p = 横向 0..1（0 外侧 / 1 内眼角），q = 纵向 0..1（0 上 / 1 下）
 * 视频超长时按 12.5s 循环。
 */
import { TRACK, TRACK_FPS } from './eyeTrack.js';

const N = TRACK.length;

export function gazeAt(t, side, amp = 1) {
  const f = ((t * TRACK_FPS) % N + N) % N;
  const i0 = Math.floor(f), i1 = (i0 + 1) % N;
  const u = f - i0;
  const a = TRACK[i0], b = TRACK[i1];
  const o = side === 'L' ? 0 : 2;
  const p = a[o] + (b[o] - a[o]) * u;
  const q = a[o + 1] + (b[o + 1] - a[o + 1]) * u;
  return {
    p: 0.5 + (p - 0.5) * amp,
    q: 0.5 + (q - 0.5) * amp,
  };
}

export const TRACK_LEN = N;
