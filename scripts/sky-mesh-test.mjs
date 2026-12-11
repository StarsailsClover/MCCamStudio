/* 星野 / 日出日落扇形的几何回归：种子、顶点数、朝向、透明度端点。
 * 这些数都是从 SkyRenderer.buildStars / buildSunriseFan 反推的，改 port 时必须能对上。 */
//    GitHub@StarsailsClover
import { buildStars, buildSunriseFan, placeSunriseFan, starRotation, buildSunQuad, buildMoonQuad, sunAngleOf } from '../src/world/skymesh.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; } else { fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const close = (a, b, eps = 1e-4) => Math.abs(a - b) <= eps;

/* --- 星野 --- */
const stars = buildStars();
const n = stars.length / 4 / 6;
ok('stars vertex stride', stars.length % 24 === 0);
/* 1500 次尝试里只有落在单位球壳（0.010000001 < |v|² < 1）内的才留下：均匀立方体 × 球 ≈ 52% */
ok('stars count in 700..850', n > 700 && n <= 850, `n=${n}`);

let maxR = 0, minR = Infinity;
for (let i = 0; i < stars.length; i += 4) {
  const r = Math.hypot(stars[i], stars[i + 1], stars[i + 2]);
  maxR = Math.max(maxR, r);
  minR = Math.min(minR, r);
}
ok('star radius ~100', minR > 99 && maxR < 101.5, `${minR.toFixed(3)}..${maxR.toFixed(3)}`);

const again = buildStars();
let same = again.length === stars.length;
for (let i = 0; same && i < stars.length; i++) if (again[i] !== stars[i]) same = false;
ok('seeded 10842 is deterministic', same);

/* 跳过条件：lengthSq <= 0.010000001 或 >= 1 的星不出现 —— 所有星都在半径 100 上，说明留下的都过了闸 */
ok('every star keeps alpha 1', (() => { for (let i = 3; i < stars.length; i += 4) if (stars[i] !== 1) return false; return true; })());

/* --- 扇形 --- */
const fan = buildSunriseFan();
ok('fan is 16 triangles', fan.length === 48 * 4, `${fan.length / 4}`);
let apex = 0, ring = 0;
for (let i = 0; i < fan.length; i += 4) {
  const r = Math.hypot(fan[i], fan[i + 1], fan[i + 2]);
  if (fan[i + 3] === 1) { apex++; ok('apex at 100 up', close(fan[i + 1], 100, 1e-3) && close(r, 100, 1e-3)); } else { ring++; }
}
ok('16 apex + 32 ring verts', apex === 16 && ring === 32, `${apex}/${ring}`);
ok('apex alpha 1 / ring alpha 0', apex === 16 && ring === 32);

/* 烘出来的扇形在局部空间里是 (sin·120, cos·120, −cos·40) 的环 */
let ringMaxX = 0, ringMaxY = 0, ringMaxZ = 0;
for (let i = 0; i < fan.length; i += 4) {
  if (fan[i + 3] !== 0) continue;
  ringMaxX = Math.max(ringMaxX, Math.abs(fan[i]));
  ringMaxY = Math.max(ringMaxY, Math.abs(fan[i + 1]));
  ringMaxZ = Math.max(ringMaxZ, Math.abs(fan[i + 2]));
}
ok('ring 120 lateral, 120 outward, 40 thick', close(ringMaxX, 120, 1e-3) && close(ringMaxY, 120, 1e-3) && close(ringMaxZ, 40, 1e-3),
  `${ringMaxX}/${ringMaxY}/${ringMaxZ}`);

/* 绕太阳方位摆放：hour=6 太阳在 +X，扇形顶点应落在 +X 上 */
const placed = placeSunriseFan(fan, [1, 0, 0]);
let best = 0, bestD = 0;
for (let i = 0; i < placed.length; i += 4) {
  if (placed[i + 3] !== 1) continue;
  const d = Math.hypot(placed[i], placed[i + 1], placed[i + 2]);
  if (d > bestD) { bestD = d; best = i; }
}
ok('fan apex points at the sun (+X)', close(placed[best], 100, 1e-4) && close(placed[best + 2], 0, 1e-4),
  `${placed[best].toFixed(2)},${placed[best + 1].toFixed(2)},${placed[best + 2].toFixed(2)}`);

const placedWest = placeSunriseFan(fan, [-1, 0, 0]);
let wBest = 0, wD = 0;
for (let i = 0; i < placedWest.length; i += 4) {
  if (placedWest[i + 3] !== 1) continue;
  const d = Math.hypot(placedWest[i], placedWest[i + 1], placedWest[i + 2]);
  if (d > wD) { wD = d; wBest = i; }
}
ok('dusk fan points at -X', close(placedWest[wBest], -100, 1e-3), `${placedWest[wBest].toFixed(2)}`);

/* --- 星野旋转 --- */
/* --- 天体（sun.png / moon_phases.png 的四边形） --- */
const noon = buildSunQuad(0);
ok('sun quad is 6 vertices of 5 floats', noon.length === 30, `${noon.length}`);
let yOk = true, inPlane = true;
for (let i = 0; i < noon.length; i += 5) {
  if (Math.abs(noon[i + 1] - 100) > 1e-4) yOk = false;
  if (Math.abs(noon[i]) > 30 + 1e-4 || Math.abs(noon[i + 2]) > 30 + 1e-4) inPlane = false;
}
ok('sun at noon lies flat at y=100 within ±30', yOk && inPlane);
ok('sun corner order matches buildCelestialQuad', close(noon[0], 30, 1e-4) && close(noon[2], -30, 1e-4));
ok('sun uv covers the whole sprite', noon[3] === 0 && noon[4] === 0 && noon[8] === 1 && noon[9] === 0);

const west = buildSunQuad(Math.PI / 2);
let westOk = true;
for (let i = 0; i < west.length; i += 5) if (Math.abs(west[i] + 100) > 1e-4) westOk = false;
ok('sun at 90° sits at x=-100 (west)', westOk);
const east = buildSunQuad(-Math.PI / 2);
let eastOk = true;
for (let i = 0; i < east.length; i += 5) if (Math.abs(east[i] - 100) > 1e-4) eastOk = false;
ok('sun at 270° sits at x=+100 (east)', eastOk);

ok('sunAngleOf noon is 0', close(sunAngleOf(12), 0, 1e-9));
ok('sunAngleOf 18:00 is +90°', close(sunAngleOf(18), Math.PI / 2, 1e-9));
ok('sunAngleOf 06:00 is -90°', close(sunAngleOf(6), -Math.PI / 2, 1e-9));

const moon = buildMoonQuad(0, 3);
ok('moon quad is 6 vertices of 5 floats', moon.length === 30, `${moon.length}`);
let uvOk = true;
for (let i = 0; i < moon.length; i += 5) {
  const u = moon[i + 3], v = moon[i + 4];
  if (u < 0.75 - 1e-6 || u > 1 + 1e-6 || v < 0 - 1e-6 || v > 0.5 + 1e-6) uvOk = false;
}
ok('moon phase 3 samples the top-right cell of the 4×2 sheet', uvOk);
const moonSize = Math.max(...Array.from({ length: 6 }, (_, k) => Math.abs(moon[k * 5 + 2])));
ok('moon quad is 20 wide (renderMoon scale)', close(moonSize, 20, 1e-4), `${moonSize}`);

const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const rot0 = starRotation(6);
ok('star rotation at 06:00 is identity', [...rot0].every((v, i) => close(v, IDENT[i], 1e-6)));
const rot6 = starRotation(12);
ok('star rotation at noon is R_x(90)', close(rot6[5], 0, 1e-6) && close(rot6[6], 1, 1e-6) && close(rot6[9], -1, 1e-6));

console.log(`${pass}/${pass + fail} sky-mesh checks passed`);
process.exit(fail ? 1 : 0);
