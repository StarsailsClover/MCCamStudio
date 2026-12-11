/* 天气：26.4 的 rain/snow 列几何 + 天气对环境属性的改写 + 雨的雾
 *
 * 出处（全部反编译核过，没有任何"观感"常数）：
 *  - 列几何、UV、alpha、光照：WeatherEffectRenderer.extractRenderState / createRain|SnowColumnInstance /
 *    prepareInstances；半径是 Options.weatherRadius（IntRange(3,10)，默认 10 格）
 *  - 雨量爬坡：ServerLevel.advanceWeatherCycle（每 tick ±0.01，clamp 0..1），
 *    采样是 Level.getRainLevel(a) = lerp(a, oRainLevel, rainLevel)
 *  - 雷：Level.getThunderLevel(a) = lerp(a,o,cur) * getRainLevel(a)（雷永远被雨门控）
 *  - 天气改写属性：WeatherAttributes.RAIN / THUNDER 两张 EnvironmentAttributeMap，
 *    合成顺序是「雨先乘、雷再乘」，权重 rain-thunder / thunder
 *  - 雨的雾：AtmosphericFogEnvironment.updateRainFogState / setupFog
 *  - 雨滴贴图：textures/environment/rain.png（64×256）、snow.png（64×256）
 *
 * 顶点是 7 个 float：世界坐标 xyz + uv + alpha + 打包光照（sky*16+blk），
 * 和地形共用同一套光照贴图参数，所以雨在洞里/夜里是暗的。
 */
//    GitHub@StarsailsClover
import { LegacyRandomSource, SimplexNoise } from './noise.js';

/* Options.weatherRadius：IntRange(3, 10)，默认 10 —— 雨只画相机周围 21×21 格 */
export const WEATHER_RADIUS = 10;
export const RAMP_PER_TICK = 0.01;
/* Level.getSeaLevel()：主世界 63，群系温度按它算雪线 */
export const SEA_LEVEL = 63;
/* Timelines.NIGHT_SKY_LIGHT_COLOR */
export const NIGHT_SKY_LIGHT_COLOR = [0.48, 0.48, 1];
/* 雨/雪列的贴图 */
export const RAIN_TEX = 'textures/environment/rain.png';
export const SNOW_TEX = 'textures/environment/snow.png';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, c) => b + a * (c - b);

/* ── 随机源 ──
 * 原版 use `RandomSource.createThreadLocalInstance()`（SingleThreadedRandomSource，就是 LegacyRandomSource），
 * 每列 setSeed(seed) 后立刻取数；setSeed 会把高斯缓存一起清掉（MarsagliaPolarGaussian.reset），
 * 所以每列是独立可复现的。 */
class Gaussian {
  constructor(rnd) { this.rnd = rnd; this.nextNext = 0; this.has = false; }
  reset() { this.has = false; this.nextNext = 0; }
  next() {
    if (this.has) { this.has = false; return this.nextNext; }
    let x, y, r2;
    do {
      x = 2 * this.rnd.nextDouble() - 1;
      y = 2 * this.rnd.nextDouble() - 1;
      r2 = x * x + y * y;
    } while (r2 >= 1 || r2 === 0);
    const mul = Math.sqrt((-2 * Math.log(r2)) / r2);
    this.nextNext = y * mul;
    this.has = true;
    return x * mul;
  }
}

export class WeatherRandom extends LegacyRandomSource {
  constructor(seed = 0) {
    super(seed);
    this.gauss = new Gaussian(this);
  }
  /* 构造期 super() 里会先调一次 setSeed，那时 gauss 还没建出来 */
  setSeed(seed) { super.setSeed(seed); if (this.gauss) this.gauss.reset(); }
  /* BitRandomSource.nextFloat：next(24) / 2^24 */
  nextFloat() { return this.next(24) / 16777216; }
  nextGaussian() { return this.gauss.next(); }
}

/* ── 群系温度与降水 ──
 * Biome.getHeightAdjustedTemperature：基础温度 → temperature_modifier → 高海拔递减
 *   y > seaLevel+17 时 t -= (TEMPERATURE_NOISE(x/8,z/8)*8 + y-(seaLevel+17)) * 0.05/40
 * warmEnoughToRain：t >= 0.15；否则是雪
 * has_precipitation=false 的群系（恶地、玄武岩三角洲…）根本不下雨 */
export const TEMPERATURE_NOISE = new SimplexNoise(1234, 0);

/* Biome.FROZEN_TEMPERATURE_NOISE：三条 simplex 共用一个随机源（种子 3456），
 * 频率 1 / 0.5 / 0.25，幅度 1/7、2/7、4/7（NoiseStack）。 */
function makeFrozenNoise() {
  const rnd = new LegacyRandomSource(3456);
  const layers = [
    [new SimplexNoise(rnd, 0), 1.0, 1 / 7],
    [new SimplexNoise(rnd, 0), 0.5, 2 / 7],
    [new SimplexNoise(rnd, 0), 0.25, 4 / 7],
  ];
  return (x, z) => {
    let v = 0;
    for (const [n, f, a] of layers) v += a * n.get(x * f, z * f);
    return v;
  };
}
export const FROZEN_TEMPERATURE_NOISE = makeFrozenNoise();

/* Biome.TemperatureModifier.FROZEN：冰盖/海冰边缘不是冰的那一圈，温度抬到 0.2。
 * 只在 biomeTemperature 里用；这里保留一份独立导出的判定，方便测试单独核对。 */

/* additive: BIOME_INFO_NOISE（种子 2345）在原版是 @Deprecated 的全局常量，
 * 这里由调用方传进来（biome.js 已经在用它算沼泽草色），避免两份实现。 */
export function biomeTemperature(bio, x, y, z, seaLevel = SEA_LEVEL, infoNoise = null) {
  if (!bio) return 0.8;
  let t = bio.t ?? 0.8;
  if (bio.tm === 'frozen') {
    const large = FROZEN_TEMPERATURE_NOISE(x * 0.05, z * 0.05) * 7;
    const edge = infoNoise ? infoNoise.get(x * 0.2, z * 0.2) : 0;
    if (large + edge < 0.3) {
      const small = infoNoise ? infoNoise.get(x * 0.09, z * 0.09) : 1;
      if (small < 0.8) t = 0.2;
    }
  }
  const snowLevel = seaLevel + 17;
  if (y > snowLevel) {
    const v = TEMPERATURE_NOISE.get(x / 8, z / 8) * 8;
    t -= ((v + y - snowLevel) * 0.05) / 40;
  }
  return t;
}

/* Biome.Precipitation：'none' | 'rain' | 'snow' */
export function precipitationAt(bio, x, y, z, seaLevel = SEA_LEVEL, infoNoise = null) {
  if (!bio || bio.hp === false) return 'none';
  return biomeTemperature(bio, x, y, z, seaLevel, infoNoise) >= 0.15 ? 'rain' : 'snow';
}

/* ── 雨量状态机 ──
 * 原版在服务端每 tick 把 rainLevel 朝 isRaining() 推 0.01；客户端用 oRainLevel 做插值。
 * 这里保留同一条爬坡，只是为了 t 可复现：tickTo(tick) 一定会补齐中间所有 tick。 */
export class WeatherState {
  constructor({ raining = false, thundering = false } = {}) {
    this.raining = !!raining;
    this.thundering = !!thundering;
    /* ServerLevel.prepareWeather：世界一载入就在下雨的话，rainLevel 直接是 1 */
    this.rainLevel = this.raining ? 1 : 0;
    this.oRainLevel = this.rainLevel;
    this.thunderLevel = this.thundering ? 1 : 0;
    this.oThunderLevel = this.thunderLevel;
    this.tick = 0;
  }

  /* ?weather=rain|thunder|clear 是给演示存档用的开关：存档里没有 level.dat */
  setMode(mode) {
    const m = String(mode || '').toLowerCase();
    if (m === 'rain' || m === 'snow') { this.raining = true; this.thundering = false; }
    else if (m === 'thunder') { this.raining = true; this.thundering = true; }
    else { this.raining = false; this.thundering = false; }
    return this;
  }

  /* 世界一载入就按存档的天气定级（ServerLevel.prepareWeather：下雨直接 1）。
   * UI 上再切晴/雨走的是爬坡，不调用这个。 */
  snap() {
    this.rainLevel = this.oRainLevel = this.raining ? 1 : 0;
    this.thunderLevel = this.oThunderLevel = this.thundering ? 1 : 0;
    return this;
  }

  setRaining(on) { this.raining = !!on; return this; }
  setThundering(on) { this.thundering = !!on; return this; }

  step() {
    this.tick++;
    this.oThunderLevel = this.thunderLevel;
    this.thunderLevel = clamp01(this.thunderLevel + (this.thundering ? RAMP_PER_TICK : -RAMP_PER_TICK));
    this.oRainLevel = this.rainLevel;
    this.rainLevel = clamp01(this.rainLevel + (this.raining ? RAMP_PER_TICK : -RAMP_PER_TICK));
  }

  /* 把状态推进到第 tick 个 tick（导出/拖动时间轴时能一次跳很多帧） */
  tickTo(tick) {
    const n = Math.max(0, Math.floor(tick));
    if (n <= this.tick) return this;
    /* 一次跳几千 tick 时闭式求解，别循环 */
    const steps = n - this.tick;
    if (steps > 8) {
      /* oRainLevel 必须是「上一 tick」的值，不是跳之前的值：否则 partial 插值会把
       * 一次时间轴跳转摊成一帧的斜坡（导出时看得见） */
      const adv = (cur, on, k) => clamp01(cur + (on ? 1 : -1) * RAMP_PER_TICK * k);
      this.oThunderLevel = adv(this.thunderLevel, this.thundering, steps - 1);
      this.thunderLevel = adv(this.thunderLevel, this.thundering, steps);
      this.oRainLevel = adv(this.rainLevel, this.raining, steps - 1);
      this.rainLevel = adv(this.rainLevel, this.raining, steps);
      this.tick = n;
    } else {
      for (let i = 0; i < steps; i++) this.step();
    }
    return this;
  }

  /* Level.getRainLevel / getThunderLevel（雷被雨门控） */
  sample(partial = 0) {
    const rain = lerp(partial, this.oRainLevel, this.rainLevel);
    const thunderRaw = lerp(partial, this.oThunderLevel, this.thunderLevel);
    return { rain, thunder: thunderRaw * rain };
  }
}

/* ── 天气对属性的改写 ──
 * WeatherAttributes.RAIN / THUNDER 逐条照抄。颜色是 0..1 的 sRGB 浮点，lerp 是分量线性插值。 */
const grayscale = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
const scaleRGB = (c, sr, sg, sb) => [clamp01(c[0] * sr), clamp01(c[1] * sg), clamp01(c[2] * sb)];
const multiply = (c, k) => [clamp01(c[0] * k[0]), clamp01(c[1] * k[1]), clamp01(c[2] * k[2])];

/* ColorModifier.BLEND_TO_GRAY_*：先压成灰度再乘 brightness，再按 factor 与自身混 */
function blendToGray(c, brightness, factor) {
  const g = grayscale(c) * brightness;
  return [lerp(factor, c[0], g), lerp(factor, c[1], g), lerp(factor, c[2], g)];
}

/* ARGB.alphaBlend(destination, source)：src.a 当作混合权重，颜色按 lerp */
const alphaBlendColor = (c, src, a) => [
  lerp(a, c[0], src[0]), lerp(a, c[1], src[1]), lerp(a, c[2], src[2]),
];

export const RAIN_ATTRS = {
  skyGray: [0.6, 0.75],
  fogMul: [0.5, 0.5, 0.6],
  cloudGray: [0.24, 0.5],
  skyLightLevel: [4, 0.3125],
  skyLightColor: [NIGHT_SKY_LIGHT_COLOR, 0.3125],
  skyLightFactor: [0.24, 0.3125],
  sunriseMul: [0.5, 0.5, 0.6, 1],
};
export const THUNDER_ATTRS = {
  skyGray: [0.24, 0.94],
  fogMul: [0.25, 0.25, 0.3],
  cloudGray: [0.095, 0.94],
  skyLightLevel: [4, 0.52734375],
  skyLightColor: [NIGHT_SKY_LIGHT_COLOR, 0.52734375],
  skyLightFactor: [0.24, 0.52734375],
  sunriseMul: [0.25, 0.25, 0.3, 1],
};

function applyRainy(atm, A) {
  return {
    ...atm,
    sky: blendToGray(atm.sky, A.skyGray[0], A.skyGray[1]),
    fog: multiply(atm.fog, A.fogMul),
    cloud: blendToGray(atm.cloud, A.cloudGray[0], A.cloudGray[1]),
    skyLightLevel: lerp(A.skyLightLevel[1], atm.skyLightLevel, A.skyLightLevel[0]),
    skyLightColor: alphaBlendColor(atm.skyLightColor, A.skyLightColor[0], A.skyLightColor[1]),
    skyK: lerp(A.skyLightFactor[1], atm.skyK, A.skyLightFactor[0]),
    stars: 0,
    sunrise: [
      atm.sunrise[0] * A.sunriseMul[0], atm.sunrise[1] * A.sunriseMul[1],
      atm.sunrise[2] * A.sunriseMul[2], atm.sunrise[3] * A.sunriseMul[3],
    ],
  };
}

/* 合成顺序：雨的权重是 rain-thunder，雷的权重是 thunder（两者都在 0..1） */
export function applyWeather(atm, rainLevel, thunderLevel) {
  const t = clamp01(thunderLevel || 0);
  const r = Math.max(0, clamp01(rainLevel || 0) - t);
  let out = atm;
  if (r > 0) {
    const v = applyRainy(out, RAIN_ATTRS);
    out = {
      ...out,
      sky: out.sky.map((c, i) => lerp(r, c, v.sky[i])),
      fog: out.fog.map((c, i) => lerp(r, c, v.fog[i])),
      cloud: out.cloud.map((c, i) => lerp(r, c, v.cloud[i])),
      skyLightLevel: lerp(r, out.skyLightLevel, v.skyLightLevel),
      skyLightColor: out.skyLightColor.map((c, i) => lerp(r, c, v.skyLightColor[i])),
      skyK: lerp(r, out.skyK, v.skyK),
      stars: lerp(r, out.stars, v.stars),
      sunrise: out.sunrise.map((c, i) => lerp(r, c, v.sunrise[i])),
    };
  }
  if (t > 0) {
    const v = applyRainy(out, THUNDER_ATTRS);
    out = {
      ...out,
      sky: out.sky.map((c, i) => lerp(t, c, v.sky[i])),
      fog: out.fog.map((c, i) => lerp(t, c, v.fog[i])),
      cloud: out.cloud.map((c, i) => lerp(t, c, v.cloud[i])),
      skyLightLevel: lerp(t, out.skyLightLevel, v.skyLightLevel),
      skyLightColor: out.skyLightColor.map((c, i) => lerp(t, c, v.skyLightColor[i])),
      skyK: lerp(t, out.skyK, v.skyK),
      stars: lerp(t, out.stars, v.stars),
      sunrise: out.sunrise.map((c, i) => lerp(t, c, v.sunrise[i])),
    };
  }
  out.rain = clamp01(rainLevel || 0);
  out.thunder = t;
  return out;
}

/* ── 雨的雾 ──
 * AtmosphericFogEnvironment.updateRainFogState：每帧朝目标指数靠近，
 *   target = rainLevel * clamp((skyLight-8)/7,0,1) * (群系有降水 ? 1 : 0.5)
 *   m += (target - m) * deltaTicks * 0.2
 * setupFog：start += -160*m；end = max(min(96, end), end - 256*m)
 */
export function updateRainFog(prev, { rain, skyLight, hasPrecip, dtTicks }) {
  const k = clamp01((skyLight - 8) / 7);
  const target = clamp01(rain) * k * (hasPrecip ? 1 : 0.5);
  const m = prev + (target - prev) * Math.min(1, dtTicks * 0.2);
  return m;
}

export function rainFogRange([start, end], m) {
  const s = start - 160 * m;
  const e = Math.max(Math.min(96, end), end - 256 * m);
  return [s, e];
}

/* ── 列几何 ──
 * 32×32 的径向朝向表：每列是一个朝向圆心外侧的竖直片。
 * columnSizeX[z*32+x] = -(z-16)/d，columnSizeZ[z*32+x] = (x-16)/d，d 是到表心的距离。
 * 圆心那一格 d=0：原版是 0/0 = NaN，四边形直接被丢掉；这里显式跳过并记账。 */
export const COLUMN_SIZE = (() => {
  const sx = new Float32Array(1024);
  const sz = new Float32Array(1024);
  for (let z = 0; z < 32; z++) {
    for (let x = 0; x < 32; x++) {
      const dx = x - 16, dz = z - 16;
      const d = Math.hypot(dx, dz);
      sx[z * 32 + x] = d === 0 ? NaN : -dz / d;
      sz[z * 32 + x] = d === 0 ? NaN : dx / d;
    }
  }
  return { sx, sz };
})();

/* x*x*3121 + x*45238971 ^ z*z*418711 + z*13761 —— Java int 会 32 位溢出，必须 imul */
export function columnSeed(x, z) {
  const a = (Math.imul(Math.imul(x, x), 3121) + Math.imul(x, 45238971)) | 0;
  const b = (Math.imul(Math.imul(z, z), 418711) + Math.imul(z, 13761)) | 0;
  return a ^ b;
}

/* createRainColumnInstance：列内 v 偏移只跟 (x,z,gameTime) 有关。
 * 注意 tickOffset 是另一个表达式：它是四项相加再 &0xFF，和种子（两组相加后 XOR）不是一回事。 */
export function rainColumn(x, z, gameTime, partial) {
  const rnd = new WeatherRandom(columnSeed(x, z));
  const wrapped = gameTime & 131071;
  const speed = 3 + rnd.nextFloat();
  const tickOffset = (Math.imul(Math.imul(x, x), 3121) + Math.imul(x, 45238971)
    + Math.imul(Math.imul(z, z), 418711) + Math.imul(z, 13761)) & 0xff;
  const textureOffset = (-(wrapped + tickOffset + partial) / 32) * speed;
  return { vOffset: textureOffset % 32, uOffset: 0 };
}

/* createSnowColumnInstance：4 次取数（两对 double+gaussian），光照要单独提亮 */
export function snowColumn(x, z, gameTime, partial, lightPacked) {
  const rnd = new WeatherRandom(columnSeed(x, z));
  const wrapped = gameTime & 131071;
  const time = wrapped + partial;
  const u = rnd.nextDouble() + time * 0.01 * rnd.nextGaussian();
  const v = rnd.nextDouble() + time * rnd.nextGaussian() * 0.001;
  const vOffset = -((gameTime & 511) + partial) / 512 + v;
  const blk = Math.floor(lightPacked) % 16;
  const sky = Math.floor(lightPacked / 16);
  const light = Math.floor(((sky * 3 + 15) / 4)) * 16 + Math.floor((blk * 3 + 15) / 4);
  return { uOffset: u, vOffset, light };
}

/* 生成一帧的雨/雪顶点。
 * opts: { camPos, radius, gameTime, partial, intensity, heightAt(x,z), precipAt(x,z),
 *         lightAt(x,y,z) }
 * 返回 { rain, snow, columns: {rain, snow}, skipped }
 */
export function buildWeatherMesh({
  camPos, radius = WEATHER_RADIUS, gameTime = 0, partial = 0, intensity = 1,
  heightAt, precipAt, lightAt,
}) {
  const out = { rain: [], snow: [], columns: { rain: 0, snow: 0 }, skipped: 0 };
  if (!(intensity > 0.001) || !heightAt || !precipAt) {
    out.rain = new Float32Array(0);
    out.snow = new Float32Array(0);
    return out;
  }
  const cx = Math.floor(camPos[0]), cy = Math.floor(camPos[1]), cz = Math.floor(camPos[2]);
  const r2 = radius * radius;
  const push = (arr, col, light, relX, relZ, halfX, halfZ, maxAlpha) => {
    const d2 = relX * relX + relZ * relZ;
    const alpha = lerp(Math.min(d2 / r2, 1), maxAlpha, 0.5) * intensity;
    const x0 = col.x + 0.5 - halfX, x1 = col.x + 0.5 + halfX;
    const z0 = col.z + 0.5 - halfZ, z1 = col.z + 0.5 + halfZ;
    const y1 = col.topY, y0 = col.bottomY;
    const u0 = col.uOffset, u1 = col.uOffset + 1;
    const v0 = col.bottomY * 0.25 + col.vOffset;
    const v1 = col.topY * 0.25 + col.vOffset;
    /* 原版顶点序：(x0,y1,z0) (x1,y1,z1) (x1,y0,z1) (x0,y0,z0) */
    const quad = [
      [x0, y1, z0, u0, v0], [x1, y1, z1, u1, v0],
      [x1, y0, z1, u1, v1], [x0, y0, z0, u0, v1],
    ];
    for (const [x, y, z, u, v] of quad) arr.push(x, y, z, u, v, alpha, light);
  };

  for (let z = cz - radius; z <= cz + radius; z++) {
    for (let x = cx - radius; x <= cx + radius; x++) {
      const terrainHeight = heightAt(x, z);
      const y0 = Math.max(cy - radius, terrainHeight);
      const y1 = Math.max(cy + radius, terrainHeight);
      if (y1 - y0 === 0) continue;
      const precip = precipAt(x, cz, z);
      if (precip === 'none') continue;
      const lightY = Math.max(cy, terrainHeight);
      const light = lightAt(x, lightY, z);
      const idx = (z - cz + 16) * 32 + (x - cx + 16);
      const halfX = COLUMN_SIZE.sx[idx] / 2;
      const halfZ = COLUMN_SIZE.sz[idx] / 2;
      /* 圆心那一格原版是 NaN，直接丢 */
      if (Number.isNaN(halfX) || Number.isNaN(halfZ)) { out.skipped++; continue; }
      const relX = x + 0.5 - camPos[0];
      const relZ = z + 0.5 - camPos[2];
      if (precip === 'rain') {
        const c = rainColumn(x, z, gameTime, partial);
        push(out.rain, { ...c, x, z, bottomY: y0, topY: y1 }, light, relX, relZ, halfX, halfZ, 1.0);
        out.columns.rain++;
      } else {
        const c = snowColumn(x, z, gameTime, partial, light);
        push(out.snow, { ...c, x, z, bottomY: y0, topY: y1 }, c.light, relX, relZ, halfX, halfZ, 0.8);
        out.columns.snow++;
      }
    }
  }
  out.rain = new Float32Array(out.rain);
  out.snow = new Float32Array(out.snow);
  return out;
}
