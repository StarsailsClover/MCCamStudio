/* Sky / fog / cloud environment, straight from the vanilla attribute stack.
 *
 * Chain in 26.4 (all verified against the decompiled client):
 *   dimension_type/overworld.json  ->  default attribute values (sky #78a7ff, fog #c0d8ff, cloud #ccffffff)
 *   biome json                     ->  per-biome overrides (data/minecraft/worldgen/biome/*.json)
 *   Timelines.OVERWORLD_DAY        ->  time-of-day modifiers, baked into timelines.min.json
 *   AtmosphericFogEnvironment      ->  fog colour = lerp(fog_color, sky_color, 1 - pow(...))
 *
 * Everything here is a formula from the game code; nothing is hand-tuned.
 */
//    GitHub@StarsailsClover
import { Track, easingOf } from './timeline.js';

const rgb24 = (c) => [((c >>> 16) & 255) / 255, ((c >>> 8) & 255) / 255, (c & 255) / 255];
const alpha8 = (c) => ((c >>> 24) & 255) / 255;

/* ARGB.vector3fFromRGB24 / vector4fFromARGB32 */
export const rgbOf = (argb) => rgb24(argb >>> 0);
export const rgbaOf = (argb) => [...rgb24(argb >>> 0), alpha8(argb >>> 0)];

const lerpVec = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lerpNum = (a, b, t) => a + (b - a) * t;

/* ColorModifier.MULTIPLY_RGB / MULTIPLY_ARGB / FloatModifier.MULTIPLY / MAXIMUM */
const applyModifier = (mod, base, arg) => {
  switch (mod) {
    case 'multiply_rgb': return [base[0] * arg[0], base[1] * arg[1], base[2] * arg[2], base[3] ?? 1];
    case 'multiply_argb': return base.map((v, i) => v * arg[i]);
    case 'multiply': return base * arg;
    case 'maximum': return Math.max(base, arg);
    case 'override': return arg;
    default: throw new Error(`unknown modifier ${mod}`);
  }
};

export class SkyEnv {
  constructor(json) {
    this.period = json.period_ticks;
    this.source = json.source;
    this.tracks = {};
    for (const [name, c] of Object.entries(json.curves)) {
      const isVec = Array.isArray(c.keys[0][1]);
      this.tracks[name] = {
        modifier: c.modifier,
        track: new Track(c.keys, {
          period: this.period,
          easing: easingOf(c.easing),
          lerp: isVec ? lerpVec : lerpNum,
        }),
      };
    }
  }

  /* every curve at one tick */
  raw(tick) {
    const out = {};
    for (const [name, t] of Object.entries(this.tracks)) out[name] = t.track.sample(tick);
    return out;
  }

  /* tick + base colours (biome attribute or dimension default) -> final values */
  at(tick, base) {
    const r = this.raw(tick);
    const m = (name, b) => applyModifier(this.tracks[name].modifier, b, r[name]);
    return {
      tick,
      sky: m('sky_color', base.sky).slice(0, 3),
      fog: m('fog_color', base.fog).slice(0, 3),
      cloud: m('cloud_color', base.cloud ?? [1, 1, 1, 1]),
      sunriseSunset: r.sunrise_sunset_color,
      starBrightness: r.star_brightness,
      skyLightColor: m('sky_light_color', [1, 1, 1, 1]).slice(0, 3),
      skyLightFactor: m('sky_light_factor', 1),
      /* 这两个不是时间曲线，是按维度/群系的静态属性，原样带出即可 */
      blockLightTint: base.blockLightTint ?? [1, 1, 1],
      ambientLightColor: base.ambientLightColor ?? [0, 0, 0],
      skyLightLevel: m('sky_light_level', 15),
      sunAngle: r.sun_angle,
      moonAngle: r.moon_angle,
      starAngle: r.star_angle,
    };
  }
}

export async function loadTimelines(url = 'world/timelines.min.json') {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`timelines: ${res.status} ${url}`);
  return new SkyEnv(await res.json());
}

/* Hour (0..24, 6 = sunrise) -> vanilla tick (0 = 06:00, 6000 = noon). */
export function tickFromHour(hour) {
  const t = Math.round((hour - 6) * 1000);
  return ((t % 24000) + 24000) % 24000;
}

/* 介质雾（水下 / 岩浆）：照 26.4 的 WaterFogEnvironment / LavaFogEnvironment 抄。
 *   water: start = EnvironmentAttributes.WATER_FOG_START_DISTANCE（默认 -8）
 *          end   = WATER_FOG_END_DISTANCE（默认 96）* max(0.25, player.getWaterVision())
 *          color = WATER_FOG_COLOR（默认 #050533）
 *   lava : start 0.25 / end 1.0（抗火 0 / 5；旁观 -8 / renderDistance*0.5），color = #991900
 * 两个环境都把 skyEnd 与 cloudEnd 设成 environmentalEnd，所以雾色同时也是地平线色。 */
export const MEDIUM_FOG = {
  water: { start: -8, end: 96, color: [0x05 / 255, 0x05 / 255, 0x33 / 255] },
  lava: { start: 0.25, end: 1, color: [0x99 / 255, 0x19 / 255, 0x00 / 255] },
};

export function mediumFogRange(medium, {
  waterVision = 1, fireResistance = false, spectator = false, renderDistance = 0,
} = {}) {
  const base = MEDIUM_FOG[medium];
  if (!base) return null;
  if (medium === 'water') {
    /* LocalPlayer.getWaterVision() 最低 0.25 倍；没有玩家状态时按 1 倍 */
    return [base.start, base.end * Math.max(0.25, waterVision)];
  }
  if (spectator) return [-8, renderDistance * 0.5];
  if (fireResistance) return [0, 5];
  return [base.start, base.end];
}

/* 月相：原版 data/minecraft/timeline/moon.json（clock overworld，period 192000，每 24000 tick 一个
 * 键，键 0 = full_moon，键值就是 MoonPhase 的名字）。取样点 = 世界总 tick，与 Level.getMoonPhase()
 * 同义：`(int)(dayTime / 24000) % 8`。字符串轨道是阶跃取样，所以只要整除取整即可。 */
export function moonPhaseOf(totalTicks) {
  return ((Math.floor(totalTicks / 24000) % 8) + 8) % 8;
}

/* AtmosphericFogEnvironment.getBaseColor, minus the rain/sun-glare terms we do not model. */
export function atmosphericFog({ fog, sky, renderDistanceChunks, skyFogEnd = 512 }) {
  const skyFogEndChunks = Math.min(skyFogEnd / 16, renderDistanceChunks);
  let mix = Math.max(0, Math.min(1, skyFogEndChunks / 32));
  mix = 0.25 + (1 - 0.25) * mix;          // Mth.clampedLerp(x, 0.25, 1)
  mix = 1 - Math.pow(mix, 0.25);
  return lerpVec(fog, sky, mix);
}

/* FogRenderer.setupFog: the render-distance term is the one that hides the chunk edge. */
export function renderDistanceFog(radiusChunks) {
  const blocks = radiusChunks * 16;
  const span = Math.max(4, Math.min(64, blocks / 10));
  return [blocks - span, blocks];
}
