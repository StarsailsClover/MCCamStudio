/* Star field and sunrise/sunset fan, ported from SkyRenderer (26.4).
 *
 * Stars: 1500 quads on a sphere of radius 100, seeded RandomSource(10842). The JOML call is
 *   new Matrix3f().rotateTowards(-center, up).rotateZ(-zRot)
 * which builds a lookAt basis (columns: left, up, zAxis = normalize(center)) and then rolls the
 * quad about its own normal. Vertex corners are (±size, ±size, 0).
 *
 * Fan: SkyRenderer.buildSunriseFan is an 18-vertex TRIANGLE_FAN — apex (0,100,0) white opaque,
 * ring of 17 points (sin·120, cos·120, −cos·40) white transparent — drawn after
 *   rotateDegrees(XP, 90) · rotateDegrees(ZP, 90 or 270) · scale(1,1,alpha)
 * Working that transform through puts the apex 100 blocks towards the sun's horizon azimuth and
 * the ring at +120·side +160·up from it. WebGPU has no triangle fans, so we emit a triangle list.
 */
//    GitHub@StarsailsClover
import { LegacyRandomSource } from './noise.js';

const normalize3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/* RandomSource.nextFloat = next(24) / 2^24 */
function nextFloat(rnd) {
  return rnd.next(24) / 16777216;
}

export function buildStars(seed = 10842) {
  const rnd = new LegacyRandomSource(seed);
  const out = [];
  const distance = 100;
  for (let i = 0; i < 1500; i++) {
    const x = nextFloat(rnd) * 2 - 1;
    const y = nextFloat(rnd) * 2 - 1;
    const z = nextFloat(rnd) * 2 - 1;
    const size = 0.15 + nextFloat(rnd) * 0.1;
    const lenSq = x * x + y * y + z * z;
    if (lenSq <= 0.010000001 || lenSq >= 1) continue;
    const c = normalize3([x, y, z]).map((v) => v * distance);
    const zRot = rnd.nextDouble() * Math.PI * 2;

    /* JOML lookAlong(-c, up): inside it negates dir, so zAxis = normalize(c) */
    const zAxis = normalize3(c);
    let left = cross([0, 1, 0], zAxis);
    if (Math.hypot(...left) < 1e-6) left = [1, 0, 0]; else left = normalize3(left);
    const up2 = cross(zAxis, left);

    const cosR = Math.cos(zRot), sinR = Math.sin(zRot);
    const corner = (sx, sy) => {
      /* v = R_z(-zRot) · (sx, sy, 0), then the lookAt basis */
      const vx = sx * cosR + sy * sinR;
      const vy = -sx * sinR + sy * cosR;
      return [
        left[0] * vx + up2[0] * vy + c[0],
        left[1] * vx + up2[1] * vy + c[1],
        left[2] * vx + up2[2] * vy + c[2],
      ];
    };
    const a = corner(-size, -size), b = corner(size, -size), d = corner(size, size), e = corner(-size, size);
    /* 4 floats a vertex: xyz + alpha (stars are always opaque, brightness comes from the uniform) */
    out.push(...a, 1, ...b, 1, ...d, 1, ...a, 1, ...d, 1, ...e, 1);
  }
  return new Float32Array(out);
}

/* Triangle list version of the vanilla fan: 16 triangles, apex alpha 1 -> ring alpha 0. */
export function buildSunriseFan() {
  const out = [];              // [x, y, z, a] * 48
  const RING = 16;
  const push = (p, a) => out.push(p[0], p[1], p[2], a);
  const center = [0, 100, 0];
  const ring = [];
  for (let i = 0; i <= RING; i++) {
    const ang = (i * Math.PI * 2) / RING;
    ring.push([Math.sin(ang) * 120, Math.cos(ang) * 120, -Math.cos(ang) * 40]);
  }
  for (let i = 0; i < RING; i++) {
    push(center, 1);
    push(ring[i], 0);
    push(ring[i + 1], 0);
  }
  return new Float32Array(out);
}

/* Place the baked fan around the sun's horizon azimuth.
 * Working the vanilla transform (XP 90 · ZP 90|270, apex local +Y) through gives
 *   apex  = 100·u          (u = horizontal unit vector towards the sun)
 *   ring  = 120·u         (outward, from local y)
 *         + 120·side      (lateral, from local x)
 *         −  40·up        (local z = −40cos, and local +Z maps to −Y)
 * i.e. a flat wedge hugging the horizon around the sun's azimuth — not a vertical disc.
 * Vanilla only ever has the sun on ±X, where its `sin(sunAngle) < 0 ? 180 : 0` flip is exactly
 * "always point at the sun"; using the sun vector keeps that true at any azimuth. */
export function placeSunriseFan(fan, sun, alpha = 1) {
  const az = normalize3([sun[0], 0, sun[2]]);
  const side = normalize3(cross([0, 1, 0], az));
  const out = new Float32Array(fan.length);
  for (let i = 0; i < fan.length; i += 4) {
    const x = fan[i], y = fan[i + 1], z = fan[i + 2];
    /* local (x, y, z) -> x·side + y·u − z·up, with the vanilla z-squash: modelViewStack.scale(1,1,alpha)
     * is applied in local space before the rotations, and local +Z ends up vertical, so the whole
     * wedge flattens as the sun climbs. */
    out[i] = x * side[0] + y * az[0];
    out[i + 1] = x * side[1] + y * az[1] - z * alpha;
    out[i + 2] = x * side[2] + y * az[2];
    out[i + 3] = fan[i + 3];
  }
  return out;
}

/* R_x(angle) as a 4x4 (rotation only), column-major: one layout for both backends.
 * Same angle as the sun: Timelines rotates sun, moon and stars by the same keyframes. */
export function starRotation(hour) {
  const a = ((hour - 6) / 12) * Math.PI;
  const c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
}

/* ---------------------------------------------------------------- celestial bodies
 * buildCelestialQuad: 4 corners at (±1, 0, ±1) with POSITION_TEX, then
 *   applyCelestialBodyTransform: translate(0, 100, 0) · scale(size, 1, size)
 * inside a pose that first does rotateDegrees(YP, -90) and then rotate(XP, angle).
 * Working that through (v = (sx, 0, sz), s = size):
 *   R_x: (s·sx, 100cos − s·sz·sin, 100sin + s·sz·cos) -> R_y(−90): (−100sin − s·sz·cos, 100cos − s·sz·sin, s·sx)
 * so the body orbits in the X-Y plane: east at θ = 270°, overhead at 0°, west at 90°.
 * Sun size 30 (renderSun), moon 20 (renderMoon) — both at height 100.
 */
const CELESTIAL = (theta, size, sx, sz) => {
  const c = Math.cos(theta), s = Math.sin(theta);
  return [-100 * s - size * sz * c, 100 * c - size * sz * s, size * sx];
};

/* 4 corners in the order buildCelestialQuad uses: (-1,-1) (1,-1) (1,1) (-1,1) in XZ */
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

function quad(theta, size, uvs) {
  const out = [];
  for (const [sx, sz] of CORNERS) {
    const p = CELESTIAL(theta, size, sx, sz);
    out.push(p[0], p[1], p[2]);
  }
  /* CORNERS is a quad strip order; emit two triangles */
  const idx = [0, 1, 2, 0, 2, 3];
  const res = new Float32Array(idx.length * 5);
  idx.forEach((k, i) => {
    const p = out[k * 3], q = out[k * 3 + 1], r = out[k * 3 + 2];
    res.set([p, q, r, uvs[k][0], uvs[k][1]], i * 5);
  });
  return res;
}

export function buildSunQuad(theta) {
  /* buildCelestialQuad 的 uv 顺序：(u0,v0) (u1,v0) (u1,v1) (u0,v1) */
  return quad(theta, 30, [[0, 0], [1, 0], [1, 1], [0, 1]]);
}

/* MoonPhase.index 决定贴图格子；buildMoonPhases 把 uv 翻转成 (u1,v1) (u0,v1) (u0,v0) (u1,v0) */
export function buildMoonQuad(theta, phase = 0) {
  const cols = 4, rows = 2;
  const u0 = (phase % cols) / cols, u1 = u0 + 1 / cols;
  const v0 = Math.floor(phase / cols) / rows, v1 = v0 + 1 / rows;
  return quad(theta, 20, [[u1, v1], [u0, v1], [u0, v0], [u1, v0]]);
}

/* 太阳角：正午 0、18:00 90°、6:00 270°、午夜 180°（与 Timelines.SUN_ANGLE 的相位一致） */
export const sunAngleOf = (hour) => ((hour - 12) / 24) * Math.PI * 2;
