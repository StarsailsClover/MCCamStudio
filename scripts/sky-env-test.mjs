#!/usr/bin/env node
/* Sky / fog / cloud environment: the values must match the vanilla timeline and formulas.
 * Every expected number below is derived in the comment next to it from 26.4 source.
 * Usage: node scripts/sky-env-test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SkyEnv, tickFromHour, atmosphericFog, renderDistanceFog, rgbOf } from '../src/world/env.js';
import { sunDir } from '../src/world/sky.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const eq = (name, got, want, eps = 1e-6) => {
  const ok = Array.isArray(want)
    ? got.length === want.length && want.every((w, i) => Math.abs(got[i] - w) <= eps)
    : Math.abs(got - want) <= eps;
  if (ok) { pass++; return; }
  fail++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};

const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/world/timelines.min.json'), 'utf8'));
const env = new SkyEnv(json);
const BASE = { sky: rgbOf(0xff78a7ff), fog: rgbOf(0xffc0d8ff), cloud: [1, 1, 1, 0xcc / 255] };

/* ── clock ─────────────────────────────────────────────────────────── */
eq('tick 06:00', tickFromHour(6), 0);
eq('tick noon', tickFromHour(12), 6000);
eq('tick 18:00', tickFromHour(18), 12000);
eq('tick midnight', tickFromHour(0), 18000);
eq('tick 09:30 (UI default)', tickFromHour(9.5), 3500);
eq('tick wraps', tickFromHour(30), 0);

/* ── sun path: vanilla plane (cos a, sin a, 0) ─────────────────────── */
eq('sun east', sunDir(6), [1, 0, 0]);
eq('sun up', sunDir(12), [0, 1, 0]);
eq('sun west', sunDir(18), [-1, 0, 0]);
eq('sun down', sunDir(0), [0, -1, 0]);

/* ── noon: every modifier is 1, stars are off ──────────────────────── */
{
  const a = env.at(6000, BASE);
  eq('noon sky = biome sky', a.sky, BASE.sky, 1e-5);
  eq('noon fog = biome fog', a.fog, BASE.fog, 1e-5);
  eq('noon cloud a', a.cloud[3], 0xcc / 255);
  eq('noon sky light factor', a.skyLightFactor, 1);
  eq('noon sky light level', a.skyLightLevel, 15);
  eq('noon stars', a.starBrightness, 0);
}

/* ── night (tick 18000): Timelines NIGHT_* multipliers ─────────────── */
{
  const a = env.at(18000, BASE);
  eq('night sky is black', a.sky, [0, 0, 0], 1e-6);                       // 0xFF000000
  eq('night fog rgb x(0.06,0.06,0.09)', a.fog, [BASE.fog[0] * 0.06, BASE.fog[1] * 0.06, BASE.fog[2] * 0.09], 1e-5);
  eq('night cloud x0.10/0.15', a.cloud.slice(0, 3), [0.1, 0.1, 0.15], 1e-6);
  eq('night cloud keeps alpha', a.cloud[3], 0xcc / 255, 1e-6);
  eq('night sky light factor', a.skyLightFactor, 0.24, 1e-6);
  eq('night sky light level 4/15*15', a.skyLightLevel, 4, 1e-5);
  eq('night sky light colour', a.skyLightColor, [0.48, 0.48, 1.0], 1e-5);
  eq('midnight stars peak', a.starBrightness, 0.5, 1e-6);
}

/* ── dusk ramp: day until 11867, night by 13670 ────────────────────── */
{
  eq('dusk still day sky at 11867', env.at(11867, BASE).sky, BASE.sky, 1e-5);
  const mid = env.at(12800, BASE).skyLightFactor;
  const ok = mid < 1 && mid > 0.24;
  if (ok) pass++; else { fail++; console.log(`FAIL dusk ramp ${mid}`); }
  eq('dusk night at 13670', env.at(13670, BASE).sky, [0, 0, 0], 1e-6);
}

/* ── sunrise/sunset colour is an ARGB curve, alpha drives the horizon fan ── */
{
  /* ARGB 1609540403 = 0x5FEFA333 */
  eq('sunrise colour @71', env.at(71, BASE).sunriseSunset, [0xef / 255, 0xa3 / 255, 0x33 / 255, 0x5f / 255], 1e-6);
  /* 16770355 = 0x00FFFEB3: fully transparent by day */
  eq('morning has no sunset glow', env.at(3000, BASE).sunriseSunset[3], 0);
}

/* ── AtmosphericFogEnvironment mix ─────────────────────────────────── */
{
  const fog = atmosphericFog({ fog: BASE.fog, sky: BASE.sky, renderDistanceChunks: 4 });
  // skyFogEndChunks = min(512/16=32, 4) = 4; mix = 0.25 + 0.75*(4/32) = 0.34375;
  // k = 1 - 0.34375^0.25 = 0.23723...
  const k = 1 - Math.pow(0.34375, 0.25);
  eq('fog mix factor @radius4 = 1-0.34375^.25', k, 0.2342964, 1e-6);
  eq('fog colour @radius4', fog, BASE.fog.map((v, i) => v + (BASE.sky[i] - v) * k), 1e-6);
  const wide = atmosphericFog({ fog: BASE.fog, sky: BASE.sky, renderDistanceChunks: 32 });
  /* 红色通道最能看出方向：#c0d8ff -> #78a7ff 是往下压，混得越少红越高 */
  eq('wide render distance pulls less sky (skyFogEnd saturates)', wide[0] > fog[0], true);
}

/* ── FogRenderer render-distance term ──────────────────────────────── */
eq('fog span radius 4', renderDistanceFog(4), [57.6, 64]);
eq('fog span radius 32 (span clamped 51.2)', renderDistanceFog(32), [460.8, 512]);
eq('fog span tiny radius (span floor 4)', renderDistanceFog(1), [12, 16]);

/* ── the track loops without a seam ────────────────────────────────── */
{
  const a = env.at(23999, BASE).starBrightness;
  const b = env.at(1, BASE).starBrightness;
  if (Math.abs(a - b) < 0.002) pass++; else { fail++; console.log(`FAIL seam ${a} vs ${b}`); }
}

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
