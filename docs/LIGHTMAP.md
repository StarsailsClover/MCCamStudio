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

None of these are missing anymore: `block_light_tint` and `ambient_light_color` live in
`scene.js`'s `base` (they are static per dimension, so they are not baked into the timeline), and
gamma is a scene option with `options.gamma()`'s default.

## Colour space

One thing worth checking rather than assuming: does vanilla shade in linear light? It does not.
`MainTarget` creates its colour attachment with `GpuFormat.RGBA8_UNORM` and `TextureAtlas` uses
`RGBA8_UNORM` for the block atlas, so neither the sampled texture nor the render target is sRGB —
the block pass multiplies encoded values and writes encoded values, exactly like a plain WebGL2
canvas. Sampling the lightmap in encoded space is therefore correct.

## Status

Done:

1. `src/world/lightmap.js` — `getBrightness`, `notGamma`, `lightmapParams`, `lightColour`; pure
   functions, no GPU needed.
2. The two static colours ride on `env.at()` → `scene.atmosphere()` → `lightmapParams()`, the two
   timeline curves were already baked.
3. Both backends take the four colours + three factors: WebGPU in four extra `vec4f` tail slots
   (`lma lms lmb lmf`, `UBO_TAIL_VEC4` 15 → 19), GL2 as `uLmAmb/uLmSky/uLmBlk/uLmF`. Terrain in
   both multiplies by `lightColour(packed)`; the old fit, the warm/cool product and the
   `0.30·side` sun-direction term are deleted. The packed attribute is still `sky*16 + block`, and
   the `p >= 1000` full-bright marker still short-circuits to white.
4. `scripts/lightmap-test.mjs` — 30 assertions: endpoints, convexity, `notGamma` hue preservation,
   four hand-computed `lightColour` values, monotonicity on both axes, and text guards that both
   backends really multiply by the new function and have no sun-direction term left.

Verification that does not rely on eyeballing: at 00:30 a sky-lit surface face reads 0.278 / 0.278 /
0.505 of its 12:00 value — the hand-computed `mix(c, notGamma(c), 0.5)` for
`c = 0.0392 + [0.48, 0.48, 1]·0.24`. The uniforms were also dumped back out of the linked GL
program (`getUniform`) to rule out a silently-null location.

Still open:

- `blockLightFlicker` is pinned to 0 (vanilla random-walks it every tick).
- Night vision / darkness / boss overlay are hard 0.
- `EMIT` is still a name table instead of `Blocks.java`'s `lightEmission`.
- Character and mob shading still use the old `lightMix` + a `1 + 0.18·side` term; only terrain was
  moved to the lightmap.
