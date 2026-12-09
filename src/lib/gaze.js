/* 眼动驱动：回放参考片逐帧轨迹（左右眼共用同一条，30fps，12.5s 循环） */
import { TRACK, TRACK_FPS } from './eyeTrack.js';

const N = TRACK.length;

export function gazeAt(t, amp = 1) {
  const f = ((t * TRACK_FPS) % N + N) % N;
  const i0 = Math.floor(f), i1 = (i0 + 1) % N, u = f - i0;
  const a = TRACK[i0], b = TRACK[i1];
  const p = a[0] + (b[0] - a[0]) * u;
  const q = a[1] + (b[1] - a[1]) * u;
  return { p: 0.5 + (p - 0.5) * amp, q: 0.5 + (q - 0.5) * amp };
}
