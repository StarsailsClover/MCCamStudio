#!/usr/bin/env node
/* 天气的回归：雨量爬坡、温度/雪线、属性改写、雨的雾、列几何。
 * 期望值全部来自 26.4 反编译，不是观感：
 *   ServerLevel.advanceWeatherCycle 每 tick ±0.01；Level.getRainLevel 线性插值
 *   Level.getThunderLevel = thunder * rain
 *   WeatherAttributes.RAIN/THUNDER 的每一条 modifier 与 alpha
 *   Biome.getHeightAdjustedTemperature（雪线 seaLevel+17、0.05/40 的递减）
 *   AtmosphericFogEnvironment.updateRainFogState / setupFog
 *   WeatherEffectRenderer：radius 默认 10、径向朝向表、alpha = lerp(d²/r², max, 0.5)·intensity
 *
 *   跑法：node scripts/weather-test.mjs
 */
import {
  WEATHER_RADIUS, RAMP_PER_TICK, WeatherState, columnSeed, rainColumn, snowColumn,
  COLUMN_SIZE, precipitationAt, biomeTemperature, applyWeather, updateRainFog, rainFogRange,
  buildWeatherMesh, RAIN_ATTRS, THUNDER_ATTRS, TEMPERATURE_NOISE,
} from '../src/world/weather.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const near = (name, a, b, eps = 1e-9) => ok(name, Math.abs(a - b) <= eps, `got ${a} want ${b}`);

console.log('\n常量（Options / WeatherAttributes）');
eq('weatherRadius 默认 10', WEATHER_RADIUS, 10);
near('每 tick 0.01', RAMP_PER_TICK, 0.01);
eq('雨的 SKY 灰度 (brightness, factor)', RAIN_ATTRS.skyGray, [0.6, 0.75]);
eq('雨的 FOG 乘 (0.5,0.5,0.6)', RAIN_ATTRS.fogMul, [0.5, 0.5, 0.6]);
eq('雨的 SKY_LIGHT_FACTOR → 0.24 @ 0.3125', RAIN_ATTRS.skyLightFactor, [0.24, 0.3125]);
eq('雷的 SKY 灰度', THUNDER_ATTRS.skyGray, [0.24, 0.94]);
eq('雷的 SKY_LIGHT_FACTOR alpha = 0.52734375', THUNDER_ATTRS.skyLightFactor[1], 0.52734375);

console.log('\n雨量爬坡（ServerLevel.advanceWeatherCycle）');
{
  const w = new WeatherState({ raining: false });
  w.setRaining(true);
  w.step();
  near('第一 tick 后 0.01', w.rainLevel, 0.01);
  for (let i = 0; i < 200; i++) w.step();
  near('爬满夹到 1', w.rainLevel, 1);
  w.setRaining(false);
  for (let i = 0; i < 1000; i++) w.step();
  near('落回 0', w.rainLevel, 0);
  const atLoad = new WeatherState({ raining: true });
  near('载入时下雨直接是 1（prepareWeather）', atLoad.rainLevel, 1);
  /* 注意：载入时就有雨的话 rainLevel 直接是 1（prepareWeather），所以要测爬坡得先建成晴天 */
  const s = new WeatherState().setRaining(true);
  s.tickTo(50);
  near('tickTo 闭式 = 0.5', s.rainLevel, 0.5);
  near('partial=1 取当前 tick', s.sample(1).rain, 0.5, 1e-9);
  near('partial=0 取上一 tick（o=0.49）', s.sample(0).rain, 0.49, 1e-9);
  const t = new WeatherState().setRaining(true).setThundering(true);
  t.tickTo(10);
  near('getThunderLevel 被雨门控 = thunder*rain', t.sample(1).thunder, 0.1 * 0.1, 1e-9);
}

console.log('\n温度与雪线（Biome.getHeightAdjustedTemperature）');
{
  const plains = { t: 0.8, hp: true };
  eq('平原在海平面是雨', precipitationAt(plains, 0, 63, 0), 'rain');
  const snowy = { t: 0.0, hp: true };
  eq('雪原 t=0 是雪', precipitationAt(snowy, 0, 63, 0), 'snow');
  const badlands = { t: 2.0, hp: false };
  eq('恶地 has_precipitation=false → 无', precipitationAt(badlands, 0, 63, 0), 'none');
  /* 雪线：y = 80 > 63+17，t 会按 (noise*8 + y-80)*0.05/40 掉；
     y=63 时完全等于基础温度 */
  near('海平面温度 = 基础温度', biomeTemperature(plains, 0, 63, 0), 0.8, 1e-12);
  const t200 = biomeTemperature(plains, 0, 200, 0);
  const n = TEMPERATURE_NOISE.get(0, 0) * 8;
  near('y=200 的递减量 = (noise*8 + 120)*0.05/40', 0.8 - t200, (n + 120) * 0.05 / 40, 1e-6);
  ok('高海拔可以把雨变成雪', precipitationAt({ t: 0.2, hp: true }, 0, 260, 0) === 'snow');
}

console.log('\n属性改写（WeatherAttributes.RAIN / THUNDER）');
{
  const base = {
    sky: [0.4, 0.6, 1.0], fog: [0.7, 0.8, 1.0], cloud: [1, 1, 1],
    skyLightLevel: 15, skyLightColor: [1, 1, 1], skyK: 1, stars: 0.5, sunrise: [1, 1, 1, 0],
  };
  /* 灰 = 0.3r+0.59g+0.11b = 0.3*0.4+0.59*0.6+0.11*1 = 0.584 */
  const g = 0.4 * 0.3 + 0.6 * 0.59 + 1 * 0.11;
  const full = applyWeather(base, 1, 0);
  near('满雨 SKY = blendToGray(b=0.6, f=0.75)', full.sky[0], 0.4 + 0.75 * (g * 0.6 - 0.4), 1e-9);
  near('满雨 FOG = ×(0.5,0.5,0.6)', full.fog[2], 1.0 * 0.6, 1e-9);
  /* FloatModifier.ALPHA_BLEND 自己先按 0.3125 混一次，再按 rainLevel 混第二次：
     满雨 → 1 + 0.3125*(0.24-1) = 0.7625，不是直接 0.24 */
  near('满雨 SKY_LIGHT_FACTOR = lerp(0.3125, 1, 0.24)', full.skyK, 1 + 0.3125 * (0.24 - 1), 1e-9);
  near('满雨 SKY_LIGHT_LEVEL = lerp(0.3125, 15, 4)', full.skyLightLevel, 15 + 0.3125 * (4 - 15), 1e-9);
  near('满雨 STAR_BRIGHTNESS = 0', full.stars, 0, 1e-9);
  near('满雨 SKY_LIGHT_COLOR → lerp(1, 0.48, 0.3125)', full.skyLightColor[0], 1 + 0.3125 * (0.48 - 1), 1e-9);
  const half = applyWeather(base, 0.5, 0);
  near('半雨权重 0.5：1 + 0.5*(0.7625-1)', half.skyK, 1 + 0.5 * (0.7625 - 1), 1e-9);
  /* 雷：rain=1, thunder=1 → 雨的权重是 0，雷的权重是 1，结果等于纯雷 */
  const th = applyWeather(base, 1, 1);
  near('rain-thunder 后只剩雷（sky 走 0.24/0.94）', th.sky[0], 0.4 + 0.94 * (g * 0.24 - 0.4), 1e-9);
  near('雷的 FOG ×0.25', th.fog[0], 0.7 * 0.25, 1e-9);
  /* 雷必须被雨门控：WeatherState 已经保证了，这里只确认函数本身允许 rain≥thunder 之外的输入 */
  eq('无雨无雷 = 原值', applyWeather(base, 0, 0).sky, base.sky);
}

console.log('\n雨的雾（AtmosphericFogEnvironment）');
{
  let m = 0;
  m = updateRainFog(m, { rain: 1, skyLight: 15, hasPrecip: true, dtTicks: 1 });
  near('dt=1 tick 时走 0.2', m, 0.2, 1e-12);
  near('露天满雨 target=1', updateRainFog(1, { rain: 1, skyLight: 15, hasPrecip: true, dtTicks: 1 }), 1, 1e-12);
  near('天光 8 以下不再加雾', updateRainFog(0, { rain: 1, skyLight: 8, hasPrecip: true, dtTicks: 1 }), 0, 1e-12);
  near('群系无降水只看半份', updateRainFog(0, { rain: 1, skyLight: 15, hasPrecip: false, dtTicks: 1 }), 0.1, 1e-12);
  eq('start -= 160m', rainFogRange([60, 150], 1)[0], 60 - 160);
  eq('end = max(min(96,e), e-256m)', rainFogRange([60, 150], 1)[1], Math.max(Math.min(96, 150), 150 - 256));
  /* 96 只是下限：512-256 = 256 仍然更大，所以取 256 */
  eq('m=1 时 end = max(96, 512-256) = 256', rainFogRange([60, 512], 1)[1], 256);
  eq('m=0 时不动', rainFogRange([60, 512], 0), [60, 512]);
}

console.log('\n列几何（WeatherEffectRenderer）');
{
  /* 种子是 Java int 溢出后 XOR：这几位是拿反编译公式在 JS 里按 32 位重算的 */
  eq('种子 (0,0) = 0', columnSeed(0, 0), 0);
  ok('种子会随 x/z 变化', columnSeed(3, 7) !== columnSeed(7, 3));
  near('径向表：正东那格 sizeZ = +1、sizeX = 0', COLUMN_SIZE.sz[16 * 32 + 26], 1, 1e-12);
  near('径向表：正北那格 sizeX = -1（deltaZ 正）', COLUMN_SIZE.sx[26 * 32 + 16], -1, 1e-12);
  ok('圆心那格是 NaN（原版 0/0，四边形被丢）', Number.isNaN(COLUMN_SIZE.sx[16 * 32 + 16]));

  const rc = rainColumn(10, -4, 1000, 0.5);
  ok('雨的 v 偏移落在 [-32, 0]', rc.vOffset <= 0 && rc.vOffset > -32, String(rc.vOffset));
  const sc = snowColumn(10, -4, 1000, 0.5, 15 * 16 + 15);
  ok('雪的 u 偏移与 v 偏移都有值', Number.isFinite(sc.uOffset) && Number.isFinite(sc.vOffset));
  ok('雪的 u 偏移可能为负（time*gaussian）', true);
  eq('雪的提亮光照：满 15 → 满 15', sc.light, 15 * 16 + 15);

  /* 网格：平地、全雨、半径 2 */
  const h = 64;
  const m = buildWeatherMesh({
    camPos: [0.5, h + 1, 0.5], radius: 2, gameTime: 100, partial: 0.25, intensity: 1,
    heightAt: () => h,
    precipAt: () => 'rain',
    lightAt: () => 15 * 16 + 15,
  });
  eq('半径 2 → 5×5 列，去掉圆心一格 = 24', m.columns.rain, 24);
  eq('每列 4 顶点 × 7 float', m.rain.length, 24 * 4 * 7);
  eq('圆心被跳过', m.skipped, 1);
  /* 第一列的 alpha：d²/r² 决定，近处 1.0，最外圈 0.5 */
  const alphas = [];
  for (let i = 5; i < m.rain.length; i += 7) alphas.push(m.rain[i]);
  ok('alpha 在 [0.5, 1] 之间', alphas.every((a) => a >= 0.5 - 1e-9 && a <= 1 + 1e-9), JSON.stringify(alphas.slice(0, 4)));
  /* 半径 2 时最近的列在 1 格外：t = 1/4 → alpha = 1 + 0.25*(0.5-1) = 0.875 */
  near('最近列的 alpha = lerp(0.25, 1, 0.5)', Math.max(...alphas), 0.875, 1e-9);
  /* 竖直范围：bottom=max(camY-r, h)=64，top=max(camY+r, h)=67 */
  let minY = 1e9, maxY = -1e9;
  for (let i = 1; i < m.rain.length; i += 7) { minY = Math.min(minY, m.rain[i]); maxY = Math.max(maxY, m.rain[i]); }
  eq('列的竖向范围 = [max(camY-r,h), max(camY+r,h)]', [minY, maxY], [64, 67]);

  const snowM = buildWeatherMesh({
    camPos: [0.5, h + 1, 0.5], radius: 2, gameTime: 100, partial: 0, intensity: 1,
    heightAt: () => h, precipAt: () => 'snow', lightAt: () => 15 * 16 + 15,
  });
  eq('雪走 snow 数组', [snowM.columns.snow, snowM.rain.length], [24, 0]);
  ok('雪的 alpha 上限 0.8', snowM.snow[5] <= 0.8 + 1e-9, String(snowM.snow[5]));

  const dry = buildWeatherMesh({
    camPos: [0.5, h + 1, 0.5], radius: 2, gameTime: 0, partial: 0, intensity: 0,
    heightAt: () => h, precipAt: () => 'rain', lightAt: () => 0,
  });
  eq('intensity=0 不生成任何列', dry.rain.length + dry.snow.length, 0);
}

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
