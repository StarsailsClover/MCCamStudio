#!/usr/bin/env node
/* Lightmap: the ported curve must equal 26.4's lightmap.fsh.
 * Every expected number below is written out by hand from the shader, not captured
 * from our own output — otherwise the test would only prove the code agrees with itself.
 * Usage: node scripts/lightmap-test.mjs
 */
import { getBrightness, notGamma, lightmapParams, lightColour } from '../src/world/lightmap.js';

let pass = 0, fail = 0;
const eq = (name, got, want, eps = 1e-6) => {
  const ok = Array.isArray(want)
    ? got.length === want.length && want.every((w, i) => Math.abs(got[i] - w) <= eps)
    : Math.abs(got - want) <= eps;
  if (ok) { pass++; return; }
  fail++;
  console.log(`FAIL ${name}\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; return; }
  fail++;
  console.log(`FAIL ${name}${extra ? '\n  ' + extra : ''}`);
};

/* ── get_brightness(l) = l / (4 - 3l) ─────────────────────────────── */
eq('brightness 0', getBrightness(0), 0);
eq('brightness 0.5 = 0.5/2.5', getBrightness(0.5), 0.2);
eq('brightness 1 = 1/1', getBrightness(1), 1);
/* 曲线是凸的：中点必须低于线性 0.5（原版就是靠这个让暗部更暗） */
ok('brightness is convex', getBrightness(0.25) < 0.25 && getBrightness(0.75) < 0.75,
  `0.25→${getBrightness(0.25)}, 0.75→${getBrightness(0.75)}`);

/* ── notGamma: c * (s/m), s = 1-(1-m)^4 ───────────────────────────── */
eq('notGamma of white is a no-op', notGamma([1, 1, 1]), [1, 1, 1]);
eq('notGamma of black stays black', notGamma([0, 0, 0]), [0, 0, 0]);
/* m=0.2 → s = 1-0.8^4 = 0.5904，缩放 s/m = 2.952 */
eq('notGamma lifts 0.2 by 0.5904/0.2', notGamma([0.2, 0.1, 0]), [0.5904, 0.2952, 0]);
/* 三个通道同乘一个系数，色相不变 */
{
  const c = [0.3, 0.18, 0.06];
  const g = notGamma(c);
  const k = g[0] / c[0];
  ok('notGamma keeps hue', Math.abs(g[1] / c[1] - k) < 1e-9 && Math.abs(g[2] / c[2] - k) < 1e-9);
  ok('notGamma never darkens', g.every((v, i) => v >= c[i] - 1e-12));
}

/* ── uniform 组：默认值就是 EnvironmentAttributes 的默认值 ─────────── */
{
  const atm = {
    skyK: 1, skyLightColor: [1, 1, 1], blockTint: [1, 1, 1], ambient: [0, 0, 0],
  };
  const p = lightmapParams(atm);
  eq('skyFactor = visual/sky_light_factor', p.skyFactor, 1);
  /* blockLightFlicker + 1.4F，无药水时 flicker 每 tick 归零 */
  eq('blockFactor = flicker + 1.4', p.blockFactor, 1.4);
  /* options.gamma() 默认 0.5 */
  eq('brightness = options.gamma()', p.brightness, 0.5);
  /* scene.atmosphere() 用的是 skyK，env.at() 用的是 skyLightFactor，两个入口都得认 */
  eq('skyFactor also accepts skyLightFactor', lightmapParams({ skyLightFactor: 0.24 }).skyFactor, 0.24);
}

/* ── lightColour：手算的四个端点 ───────────────────────────────────── */
const P = {
  ambient: [0.0392, 0.0392, 0.0392],          // #0a0a0a ≈ 10/255
  skyColor: [0.48, 0.48, 1],                  // 夜间 visual/sky_light_color
  blockTint: [1, 0.847, 0.549],               // #ffd88c
  skyFactor: 0.24,                            // 夜间 sky_light_factor
  blockFactor: 1.4,
  brightness: 0,
};
/* 满方块光 + 白天：bb = 1*1.4 被 clamp 到 1，tint 在 b=1 处 = 0.1·tint+0.9 ≈ 白 */
eq('packed 15 (block full) → 方块光满亮', lightColour(15, P), [1, 1, 1], 2e-3);
/* 零光：只剩 ambient */
eq('packed 0 → 只剩 ambient', lightColour(0, P), [0.0392, 0.0392, 0.0392]);
/* 天光满 + 夜间系数 0.24：0.0392 + 0.48*0.24 = 0.1544，蓝通道 0.0392+1*0.24 = 0.2792 */
eq('packed 240 (sky full, skyFactor .24)', lightColour(240, P), [0.1544, 0.1544, 0.2792]);
/* 同一格打开 gamma：m=0.0392 → s=1-0.9608^4=0.14781，三通道一起抬 */
eq('packed 0 with gamma 1', lightColour(0, { ...P, brightness: 1 }),
  [0.14781, 0.14781, 0.14781], 1e-5);
/* b=1 的 tint 权重：mix(tint,1,0.9)，绿通道 0.847+0.153*0.9 = 0.9847。
 * 用 blockFactor 0.5 看（1.4 会把三通道全推到 clamp 之后，看不出色偏——
 * 也就是说原版满方块光就是纯白，这一点单独断言） */
eq('block tint tends to white at b=1',
  lightColour(15, { ...P, skyFactor: 0, ambient: [0, 0, 0], blockFactor: 0.5 }),
  [0.5, 0.49235, 0.47745], 1e-5);
ok('full block light saturates to white at blockFactor 1.4',
  lightColour(15, { ...P, ambient: [0, 0, 0] }).every((v) => v === 1));
/* sky 与 block 是两张独立的轴：sky 那半格不影响 block 的暖色权重 */
ok('sky level does not change block tint weight',
  Math.abs(lightColour(15, P)[2] - lightColour(15 + 16, P)[2]) < 1e-3);

/* ── 单调性：两条轴各自往上抬，亮度不许下降 ───────────────────────── */
{
  let bad = 0;
  for (let sky = 0; sky < 16; sky++) {
    let prev = -1;
    for (let blk = 0; blk < 16; blk++) {
      const v = lightColour(sky * 16 + blk, P)[0];
      if (v < prev - 1e-9) bad++;
      prev = v;
    }
    const lo = lightColour(sky * 16, P)[0];
    const hi = lightColour(sky * 16 + 15, P)[0];
    if (hi < lo - 1e-9) bad++;
  }
  ok('block axis is monotonic', bad === 0, `${bad} violations`);
}
{
  let bad = 0;
  let prev = -1;
  for (let sky = 0; sky < 16; sky++) {
    const v = lightColour(sky * 16, P)[2];
    if (v < prev - 1e-9) bad++;
    prev = v;
  }
  ok('sky axis is monotonic', bad === 0, `${bad} violations`);
}
/* 白天天光就是原版那个 1.0：skyFactor=1、skyColor=白时，天光满 = 白 */
eq('daylight sky is white', lightColour(240, { ...P, skyFactor: 1, skyColor: [1, 1, 1] }), [1, 1, 1]);

/* ── 后端接线：两个 shader 都必须真的用这个函数，且不许再留自造方向光 ── */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
{
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const gl2 = fs.readFileSync(path.join(ROOT, 'src/world/backends/gl2.js'), 'utf8');
  const gpu = fs.readFileSync(path.join(ROOT, 'src/world/backends/webgpu.js'), 'utf8');
  ok('gl2 terrain multiplies by lightColour', /\*\s*lightColour\(vLight\)/.test(gl2));
  ok('webgpu terrain multiplies by lightColour', /\*\s*lightColour\(i\.light\)/.test(gpu));
  ok('gl2 terrain has no sun-side term', !/0\.30\s*\*\s*side/.test(gl2));
  ok('webgpu terrain has no sun-side term', !/0\.30\s*\*\s*side/.test(gpu));
  ok('gl2 uploads the four lightmap uniforms',
    /uLmAmb/.test(gl2) && /uLmF/.test(gl2) && /lm\.brightness/.test(gl2));
  ok('webgpu writes the lightmap tail', /u\[t \+ 72\] = lm\.skyFactor/.test(gpu));
  /* 没有 timelines 时 atmosphere 走兜底对象：那里漏一项就会带着 undefined 进 UBO。
   * GL2 的 uniform 位置为空只是静默，WebGPU 直接读数组崩掉、整页退回 WebGL2——踩过 */
  const scene = fs.readFileSync(path.join(ROOT, 'src/world/scene.js'), 'utf8');
  ok('atmosphere fallback spreads base (no hand-picked key list)',
    /:\s*\{\s*\.\.\.base,/.test(scene));
  ok('lightmapParams survives a bare atmosphere object',
    lightmapParams({}).blockTint.length === 3
    && lightmapParams({}).skyColor.length === 3
    && lightmapParams({}).ambient.length === 3);
  ok('both backends keep the emissive short-circuit',
    /p >= 1000\.0\) return vec3\(1\.0\)/.test(gl2) && /packed >= 1000\.0/.test(gpu));
}

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
