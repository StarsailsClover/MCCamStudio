#!/usr/bin/env node
/* Bake the vanilla day timeline into public/world/timelines.min.json.
 *
 * Source of truth: net.minecraft.world.timeline.Timelines#OVERWORLD_DAY (26.4 client.jar,
 * decompiled with vineflower). Every number below is copied from that method; nothing here
 * is tuned by eye. Ticks are vanilla game ticks (0 = 06:00, 6000 = noon, 12000 = 18:00,
 * 18000 = midnight, period 24000).
 *
 * Colour tracks store the *argument* of the modifier, not the final colour: the renderer
 * multiplies the base colour (biome attribute or dimension_type default) by it.
 *   visual/sky_color         MULTIPLY_RGB   day 1.0          night 0xFF000000 (black)
 *   visual/fog_color         MULTIPLY_RGB   day 1.0          night (0.06, 0.06, 0.09)
 *   visual/cloud_color       MULTIPLY_ARGB  day 1.0          night (0.10, 0.10, 0.15)
 *   visual/sky_light_color   MULTIPLY_RGB   day 1.0          night (0.48, 0.48, 1.0)
 *   visual/sky_light_factor  MULTIPLY       day 1.0          night 0.24
 *   gameplay/sky_light_level MULTIPLY       day 1.0          night 0.26666668 (15 -> 4)
 *   visual/star_brightness   MAXIMUM        base 0           peaks 0.5 from 13228 to 22772
 *   visual/sunrise_sunset_color  override   full ARGB curve, no modifier
 * Angles (SUN_ANGLE / MOON_ANGLE / STAR_ANGLE) are kept for reference; the renderer derives
 * the sun direction from the clock instead (see src/world/env.js).
 *
 * Usage: node scripts/bake-timelines.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public/world/timelines.min.json');

/* ARGB int -> [r, g, b, a] 0..1, the same mapping as ARGB.vector4fFromARGB32 */
const argb = (v) => {
  const u = v >>> 0;
  return [((u >>> 16) & 255) / 255, ((u >>> 8) & 255) / 255, (u & 255) / 255, ((u >>> 24) & 255) / 255];
};
const rgb = (v) => argb(v).slice(0, 3);
const rgba = (r, g, b, a = 1) => [r, g, b, a];

const WHITE = [1, 1, 1];
const NIGHT_SKY = rgb(-16777216);
const NIGHT_FOG = rgba(0.06, 0.06, 0.09);
const NIGHT_CLOUD = rgba(0.1, 0.1, 0.15);
const NIGHT_SKY_LIGHT = rgba(0.48, 0.48, 1.0);
const NIGHT_SKY_LIGHT_FACTOR = 0.24;
const NIGHT_SKY_LIGHT_LEVEL = 0.26666668;

const data = {
  period_ticks: 24000,
  source: 'net.minecraft.world.timeline.Timelines#OVERWORLD_DAY',
  comment: 'ticks: 0=06:00 6000=noon 12000=18:00 18000=midnight',
  curves: {
    sky_color: { modifier: 'multiply_rgb', keys: [[133, WHITE], [11867, WHITE], [13670, NIGHT_SKY], [22330, NIGHT_SKY]] },
    fog_color: { modifier: 'multiply_rgb', keys: [[133, WHITE], [11867, WHITE], [13670, NIGHT_FOG], [22330, NIGHT_FOG]] },
    cloud_color: { modifier: 'multiply_argb', keys: [[133, rgba(1, 1, 1)], [11867, rgba(1, 1, 1)], [13670, NIGHT_CLOUD], [22330, NIGHT_CLOUD]] },
    sky_light_color: { modifier: 'multiply_rgb', keys: [[730, WHITE], [11270, WHITE], [13140, NIGHT_SKY_LIGHT], [22860, NIGHT_SKY_LIGHT]] },
    sky_light_factor: { modifier: 'multiply', keys: [[730, 1], [11270, 1], [13140, NIGHT_SKY_LIGHT_FACTOR], [22860, NIGHT_SKY_LIGHT_FACTOR]] },
    sky_light_level: { modifier: 'multiply', keys: [[133, 1], [11867, 1], [13670, NIGHT_SKY_LIGHT_LEVEL], [22330, NIGHT_SKY_LIGHT_LEVEL]] },
    star_brightness: {
      modifier: 'maximum',
      keys: [[92, 0.037], [627, 0], [11373, 0], [11732, 0.016], [11959, 0.044], [12399, 0.143],
        [12729, 0.258], [13228, 0.5], [22772, 0.5], [23032, 0.364], [23356, 0.225], [23758, 0.101]],
    },
    sunrise_sunset_color: {
      modifier: 'override',
      keys: [[71, 1609540403], [310, 703969843], [565, 117167155], [730, 16770355], [11270, 16770355],
        [11397, 83679283], [11522, 268028723], [11690, 703969843], [11929, 1609540403], [12243, -1310226637],
        [12358, -857440717], [12512, -371166669], [12613, -153261261], [12732, -19242189], [12841, -19440589],
        [13035, -321760973], [13252, -1043577037], [13775, 918435635], [13888, 532362547], [14039, 163001139],
        [14192, 11744051], [21807, 11678515], [21961, 163001139], [22112, 532362547], [22225, 918435635],
        [22748, -1043577037], [22965, -321760973], [23159, -19440589], [23272, -19242189], [23488, -371166669],
        [23642, -857440717], [23757, -1310226637]].map(([t, v]) => [t, argb(v)]),
    },
    /* Angle curves: `.addKeyframe(6000, 360).addKeyframe(6000, 0)`, easing symmetricCubicBezier(0.362, 0.241).
     * Kept verbatim for later cross-checks of the sun/moon azimuth; the renderer does not use them yet. */
    sun_angle: { modifier: 'override', easing: [0.362, 0.241], keys: [[6000, 360], [6000, 0]] },
    moon_angle: { modifier: 'override', easing: [0.362, 0.241], keys: [[6000, 540], [6000, 180]] },
    star_angle: { modifier: 'override', easing: [0.362, 0.241], keys: [[6000, 360], [6000, 0]] },
  },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(data));
console.log(`wrote ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(1)} KB, ${Object.keys(data.curves).length} curves)`);
