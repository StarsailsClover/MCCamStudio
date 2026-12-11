# Lightmap

Where the terrain brightness comes from in 26.4, and what this project has to do to match it.
Everything below is copied from the client jar (`net/minecraft/client/renderer/Lightmap.java`,
`LightmapRenderStateExtractor.java`, `assets/minecraft/shaders/core/lightmap.fsh`), not inferred.

## The shader

`lightmap.fsh` renders a 16×16 RGBA8 texture once per tick, then the terrain shader samples it with
`(blockLight, skyLight)`. The whole curve lives there:

```glsl
float get_brightness(float level) { return level / (4.0 - 3.0 * level); }

vec3 notGamma(vec3 color) {
  float m = max(max(color.x, color.y), color.z);
  float s = 1.0 - pow(1.0 - m, 4.0);
  return color * (s / m);
}

float block_level = floor(texCoord.x * 16) / 15;
float sky_level   = floor(texCoord.y * 16) / 15;
float block_brightness = get_brightness(block_level) * BlockFactor;
float sky_brightness   = get_brightness(sky_level)   * SkyFactor;

vec3 color = max(AmbientColor, nightVisionColor);
color += SkyLightColor   * sky_brightness;
color += mix(BlockLightTint, vec3(1.0), 0.9 * pow(2.0 * block_level - 1.0, 2.0)) * block_brightness;
color = mix(color, color * vec3(0.7, 0.6, 0.6), BossOverlayWorldDarkeningFactor);
color -= vec3(DarknessScale);
color  = clamp(color, 0.0, 1.0);
color  = mix(color, notGamma(color), BrightnessFactor);
```

Two things follow, and both differ from what `light.js` does today:

1. **The lightmap is additive, not multiplicative.** Ambient is a floor, sky and block light add on
   top, each with its own colour. A `max(sky, block)` product with a warm/cool tint is not the same
   function.
2. **The level curve is `l / (4 - 3l)`, not `pow(l/15, 1.8)`.** At `l = 1` both reach 1; in between,
   vanilla is much brighter at low levels (0.25 → 0.308 vs our 0.16 + 0.84·0.25^1.8 ≈ 0.22).

## The uniforms

`LightmapRenderStateExtractor.extract` fills them like this (no effects, no boss overlay):

| Uniform | Source |
|---|---|
| `BlockFactor` | `blockLightFlicker + 1.4F`; the flicker is a random walk `+= (r1 - r2)·r3·r3·0.1F` then `*= 0.9F` each tick |
| `SkyFactor` | `EnvironmentAttributes.SKY_LIGHT_FACTOR` (already baked into `timelines.min.json` as `sky_light_factor`) |
| `BlockLightTint` | `EnvironmentAttributes.BLOCK_LIGHT_TINT` |
| `SkyLightColor` | `EnvironmentAttributes.SKY_LIGHT_COLOR` (already baked as `sky_light_color`) |
| `AmbientColor` | `EnvironmentAttributes.AMBIENT_LIGHT_COLOR` |
| `NightVisionFactor` / `NightVisionColor` | 0 / white unless the player has the effect |
| `DarknessScale` | 0 unless the darkness effect is on |
| `BossOverlayWorldDarkeningFactor` | 0 |
| `BrightnessFactor` | the gamma option, `options.gamma()` (vanilla default 0.5) |

So three attributes are still missing from the baked data: `block_light_tint`, `ambient_light_color`
and the gamma default. The first two are static per dimension, so they can be lifted straight out of
the jar's `dimension_type/*.json` at bake time.

## Plan

1. `src/world/lightmap.js`: `lightmapParams(atm, { gamma })` and `lightColor(blockLight, skyLight,
   params)` — a direct port of the shader, pure functions, unit-testable without a GPU.
2. Bake `block_light_tint` / `ambient_light_color` next to the existing curves; keep
   `sky_light_factor` and `sky_light_color`.
3. Feed the four colours + factors through the UBO tail (there are spare vec4 slots) and swap
   `lightMix(p)` for `lightColour(p)` in both backends. The packed vertex attribute stays
   `sky*16 + block`.
4. `scripts/lightmap-test.mjs`: check the endpoints (0,0) → ambient, (15,15) → ambient + both
   colours clamped, monotonicity in each axis, and that `get_brightness` inverts to the documented
   values. Then re-shoot the dusk/noon stills and re-run `parity_dusk`.
5. Face shading: while in there, drop the last hand-picked constant — `mesher.js` uses 0.62 for the
   ±X faces where `FaceBakery` uses 0.60.
