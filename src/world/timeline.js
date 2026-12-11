/* Vanilla keyframe sampler, ported from net.minecraft.util.KeyframeTrackSampler (26.4).
 *
 * The rules matter more than the code:
 * - ticks are wrapped into [0, period) with floorMod before sampling;
 * - with a period, a synthetic segment is prepended (last keyframe at last-period -> first)
 *   and appended (last -> first+period), so the curve loops without a seam;
 * - duplicate ticks (e.g. SUN_ANGLE's `6000:360` + `6000:0`) produce zero-length segments,
 *   which are simply never selected;
 * - easing is per track and applied to the segment alpha, then the values are lerped.
 */
//    GitHub@StarsailsClover

/* EasingType.CubicBezier: solve x(t)=x with 4 Newton steps, then bisect. Copied step for step. */
function cubicBezier(x1, y1, x2, y2) {
  const curve = (v1, v2) => ({ a: 3 * v1 - 3 * v2 + 1, b: -6 * v1 + 3 * v2, c: 3 * v1 });
  const xc = curve(x1, x2);
  const yc = curve(y1, y2);
  const sample = (c, t) => ((c.a * t + c.b) * t + c.c) * t;
  const gradient = (c, t) => (3 * c.a * t + 2 * c.b) * t + c.c;
  const solveT = (x) => {
    let t = x;
    for (let i = 0; i < 4; i++) {
      const err = sample(xc, t) - x;
      if (Math.abs(err) < 1e-5) return t;
      const g = gradient(xc, t);
      if (g < 1e-5) break;
      t -= Math.max(-0.25, Math.min(0.25, err / g));
    }
    let t0 = 0, t1 = 1;
    let cur = t;
    while (t0 < t1) {
      const err = sample(xc, cur) - x;
      if (Math.abs(err) < 1e-5) return cur;
      if (err < 0) t0 = cur; else t1 = cur;
      cur = (t1 + t0) / 2;
    }
    return cur;
  };
  return (x) => sample(yc, solveT(x));
}

export const CONSTANT = () => 0;
export const LINEAR = (x) => x;

export function easingOf(spec) {
  if (!spec) return LINEAR;
  if (Array.isArray(spec)) return cubicBezier(spec[0], spec[1], 1 - spec[0], 1 - spec[1]); // symmetricCubicBezier
  if (typeof spec === 'string') {
    if (spec === 'constant') return CONSTANT;
    if (spec === 'linear') return LINEAR;
  }
  throw new Error(`unknown easing ${JSON.stringify(spec)}`);
}

const floorMod = (a, b) => ((a % b) + b) % b;

export class Track {
  /* keys: [[tick, value], ...] ascending; lerp: (a, b, t) -> value */
  constructor(keys, { period = 0, easing = LINEAR, lerp } = {}) {
    if (!keys.length) throw new Error('track needs keyframes');
    this.keys = keys.slice().sort((a, b) => a[0] - b[0]);
    this.period = period;
    this.easing = easing;
    this.lerp = lerp || ((a, b, t) => a + (b - a) * t);
    this.segments = this.#bake();
  }

  #bake() {
    const k = this.keys;
    const segs = [];
    const seg = (from, fromTick, to, toTick) => ({ from, fromTick, to, toTick });
    if (k.length === 1) return [{ from: k[0][1], fromTick: 0, to: k[0][1], toTick: Infinity }];
    if (this.period > 0) {
      const last = k[k.length - 1], first = k[0];
      segs.push(seg(last[1], last[0] - this.period, first[1], first[0]));
    }
    for (let i = 0; i < k.length - 1; i++) segs.push(seg(k[i][1], k[i][0], k[i + 1][1], k[i + 1][0]));
    if (this.period > 0) {
      const last = k[k.length - 1], first = k[0];
      segs.push(seg(last[1], last[0], first[1], first[0] + this.period));
    }
    return segs;
  }

  sample(ticks) {
    const t = this.period > 0 ? floorMod(ticks, this.period) : ticks;
    let s = this.segments[this.segments.length - 1];
    for (const seg of this.segments) {
      if (t < seg.toTick) { s = seg; break; }
    }
    if (t <= s.fromTick) return s.from;
    if (t >= s.toTick) return s.to;
    const alpha = (t - s.fromTick) / (s.toTick - s.fromTick);
    return this.lerp(s.from, s.to, this.easing(alpha));
  }
}
