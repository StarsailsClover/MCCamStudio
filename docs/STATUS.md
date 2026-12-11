# Status and plan

Self-audit of the 26.4 calibration pass, plus what comes next. Written 2026-12-11.

Everything below is either "done and checked", "done but only eyeballed", or "not done".
Nothing is listed as done on the strength of it compiling.

---

## 1. What exists

| Area | State | How it was verified |
|---|---|---|
| Anvil loading (region + NBT, sparse palettes, block states) | done | Loads a real 26.4 save and renders it |
| Block models (1303 blocks, six-face UV, non-cube geometry) | done | Rendered side by side with vanilla screenshots |
| Meshing (culling, per-corner AO, `FaceBakery` shading, one draw call per chunk) | done | Visual + frame time |
| Terrain lighting (26.4 `lightmap.fsh` port, `?gamma=`) | done | Unit test + end-to-end ratio against hand computation |
| Water pass, sky, two-level fog | done | Visual |
| Clouds (26.4 12×4×12 cell grid, `clouds.png` mask, scroll, per-face shade, cloud fog) | done | `cloud-test` + stills at noon/dusk/night, fancy and fast |
| Character rig (boxes, UVs, pose, clips, timeline) | done | Rendered against `HumanoidModel`/`PlayerModel` values |
| Mob rigs (zombie, skeleton, creeper) | done | Rendered against `HumanoidRenderer` etc. |
| World clips (attack / hurt / swell / death) and `sampleHold`/`phase` freeze | done | Frame stills at fixed phases |
| Behaviour machine (`brain.js`) | done | Two-frame behaviour stills |
| Walk-along-polyline (`__walk`) | done | Rendered sequence |
| GL2 backend | done | Every still in this repo |
| WebGPU backend | **verified on hardware** | Clear/night frames match GL2 (mean 0.63 / 0.57); weather is down from 8.76 to 8.45 after the canvas-alpha fix, and the `solid` probe from 4.93 to 1.955 |
| MP4 export at 60 fps | done | End-to-end regression |
| 26.4 calibration (scale, shadow, gait, death, hurt flash) | done | Values read from decompiled source, then rendered |
| Two test skins (`?skin=a`, `?skin=b`) | done | Rendered, and used to settle the mirror question |

## 2. Defects found while auditing my own work

1. **Arm strip (fixed, `496142a`).** The pale band on the right arm was not a texture bug: every
   second-layer pixel was inflated by 0.5, so the body overlay's outermost column cleared the
   shoulder line and floated in front of the arm. Fixed by using vanilla arm boxes
   (`[-7,-3]`/`[3,7]`) and inflating only the head shell, where the hair needs the volume.
2. **Mob scale** (fixed in `7fe8691`): `RIG_ROOT` had the player's 0.9375 applied to mobs too,
   which also made them hover 0.094 blocks because `LIFT` assumes 24/16.
3. **Hurt flash** was a palette rewrite that destroyed shading; replaced with the vanilla
   `0.7 texture + 0.3 red` mix in both backends.
4. **Death** was a lean back around X; vanilla falls sideways around Z with a sqrt ease.
5. **Creeper swell** (fixed): was uniform 1.3 with no wobble and no white flash. Now
   `CreeperRenderer.scale` verbatim — `wobble = 1 + sin(swelling·100)·swelling·0.01`,
   x/z `(1 + 0.4·swelling⁴)·wobble`, y `(1 + 0.1·swelling⁴)/wobble`, `swelling = fuse/28`
   over a 1.5 s fuse, plus `getWhiteOverlayProgress` flashing white on alternate tenths.
   Measured silhouette at full swell: 1.393 × 1.134 against a predicted 1.396 × 1.103.
6. **`docs/*` language**: three audits were committed in Chinese only, breaking the repo's
   "English primary + `.zh-CN` copy" convention. Fixed in this commit.
7. **WebGPU clouds: two bootstrapping bugs, both only visible on real hardware.**
   The cloud draw was gated on `this.cloudBuf`, but that buffer is created *by* `setCloudMesh`
   inside the same block, so the pass never ran: 36 708 quads in the scene, zero pixels on screen,
   while WebGL2 looked fine. Once that gate was lifted, `setCloudMesh` computed its capacity as
   `this.cloudCap * 2` with `cloudCap` still `undefined` → `NaN` → `createBuffer({size: NaN})`
   threw, the frame died and the whole page fell back to the WebGL2 studio, which reads as
   "WebGPU is unavailable" rather than "the cloud buffer is wrong".
   Both are now guarded by text assertions in `wgsl-layout-test` (no `if (this.cloudBuf && …)`
   gate; capacity growth must use `this.cloudCap || 0`).

## 3. Process lessons worth keeping

- `__mob(kind, x, y, z, yaw, pose, anim)` takes **seven** arguments. An extra `0` shifts `pose`
  into `anim` and the legs simply never move — which looks exactly like "the animation is not wired
  up". Check argument count before debugging animation.
- A uniform that does not exist is **silent in GL2 and fatal in WebGPU**. The lightmap parameters
  were missing on the `!this.env` fallback path; `gl.uniform3fv(null, …)` just did nothing, while the
  WGSL backend threw on `lm.ambient[0]`, lost the device and bounced the page back to WebGL2 — which
  looks exactly like "WebGPU is not available today". Spread the base object instead of listing keys.
- `out/still.mjs` evaluates a **synchronous** `new Function`; anything that needs to await must go
  through `out/probe3.mjs`, or use the `waitMs` argument.
- `?time=` only changes the sky colour, it does not advance the scene clock. Freeze a pose with
  `{phase: ...}`, not by leaning on `t`.
- `az=3.1416` looks at a **character** from behind (character yaw 0 faces −z) but at a **mob** from
  the front (mobs use the opposite yaw convention). Easy to mislabel a screenshot.
- Cloud "long take" captures time out around 600 s at 3–4 fps; shoot stills, assemble locally.

## 4. Plan

Ordered by "what unblocks the most".

1. ~~Creeper swell to vanilla~~ — done, see defect 5.

2. **Save lighting** — implemented behind `?lightsrc=save|bake|auto` (default auto) and covered by
   `scripts/world-light-test.mjs`. `auto` only trusts the save when every chunk is `isLightOn` and
   every section carries both light arrays; otherwise it bakes.
   **Finding: the demo save cannot exercise it.** 24 chunks hold 576 sections but only 31 sky
   arrays and 30 block-light arrays, and the arrays that exist are stale (a section at Y=4 reports
   full skylight 15 underground). Forcing `?lightsrc=save` turns the world almost black — which is
   the proof the gate is doing its job. Need a save from a played session to validate for real.
3. ~~Biome tints~~ — **done**. Values come from the shipped data, not from memory:
   - 26.4 stores biomes **per block** (16×16×16 per section, `Strategy.createForBiomes` uses
     `bitsPerAxis = 4`), not the old 4×4×4. `region.js:biomeOfSection` decodes that, and
     `ChunkAccess.getBiome` reads it back at block coordinates.
   - Grass/foliage/dry-foliage colours are colormap lookups —
     `rain *= temp; x = ⌊(1-temp)·255⌋; y = ⌊(1-rain)·255⌋; pixels[y<<8|x]` — from
     `ColorMapColorUtil`, with the biome overrides and the `dark_forest` / `swamp` modifiers taken
     verbatim from `BiomeSpecialEffects.GrassColorModifier`. Swamp needs
     `Biome.BIOME_INFO_NOISE` (legacy simplex, seed 2345); `src/world/noise.js` ports
     `LegacyRandomSource` + `GradientNoise`/`SimplexNoise` and matches the real class to 1e-7 on
     five probe points run against `client.jar`.
   - Averaging is `ClientLevel.calculateBlockTint`: a square window of radius
     `Options.biomeBlendRadius`, default **2** → 5×5, averaged per column.
   - Which blocks get tinted at all is `BlockColors.createDefault()` copied row by row
     (`blocks.js:TINT_LAYERS`); `tintindex` now survives the bake, so grass_block tints its top
     **and** its four side overlays while the dirt below stays untinted.
   - The pickaxe-side constants (`spruce_leaves` 0xFF619961, `birch_leaves` 0xFF80A755, lily pad
     0xFF206030 …) are the same numbers as vanilla, not approximations.
   - Regression: `scripts/biome-tint-test.mjs` (29 assertions) — colormap values for
     plains/forest/jungle/taiga/desert, swamp both branches, water colours, the 5×5 average,
     noise against Java output, tintindex in the baked face table, and a real section's biome
     palette. `?tint=flat` keeps the old constant pipeline for before/after stills.
   **Sky, fog and cloud colour: done on the same axis.** `SkyRenderer.extractRenderState` reads
   `EnvironmentAttributes.SKY_COLOR` / `SUNRISE_SUNSET_COLOR` from a probe; the time-of-day shaping
   lives in `Timelines.OVERWORLD_DAY` as keyframe modifier tracks. `scripts/bake-timelines.mjs`
   transcribes those tracks (sky/fog/cloud multipliers, sky-light colour/factor/level, star
   brightness, the sunrise-sunset ARGB curve, and the angle curves for reference) into
   `public/world/timelines.min.json`; `src/world/timeline.js` is a step-for-step port of
   `KeyframeTrackSampler` (period wrap, duplicate ticks, cubic-bezier easing); `src/world/env.js`
   applies the modifiers to the biome colours and implements
   `AtmosphericFogEnvironment.getBaseColor` (`fog = lerp(fog_color, sky_color, 1 - pow(...))`).
   The old hand-drawn `sky.js` gradient table and the 0.83 rad sun tilt are gone — the sun now
   travels the vanilla `(cos a, sin a, 0)` plane. Fog distances come from
   `FogRenderer.setupFog`'s render-distance term. Regression: `scripts/sky-env-test.mjs`
   (36 assertions: clock mapping, sun path, noon/night multipliers, dusk ramp, sunrise ARGB,
   fog mix, fog span, loop seam).
   **Sunrise/sunset fan and star field — done.** `src/world/skymesh.js` ports
   `SkyRenderer.buildStars` (1500 seeded quads, `RandomSource(10842)`, JOML `rotateTowards` basis,
   radius 100 → 780 survive the unit-shell filter) and `buildSunriseFan` (18-vertex fan, apex
   white opaque, ring white transparent, re-emitted as a triangle list because WebGPU has no fan).
   Working the vanilla `rotateDegrees(XP, 90) · rotateDegrees(ZP, 90|270)` transform through gives
   a *flat wedge hugging the horizon* around the sun's azimuth — apex 100·u, ring 120·u + 120·side
   − 40·up — not a vertical disc; the `scale(1,1,alpha)` squash is applied in local space so the
   wedge flattens as the sun climbs, and `BlendFunction.TRANSLUCENT` supplies the blend. Stars use
   `BlendFunction.OVERLAY` (`SRC_ALPHA, ONE`), and because vanilla feeds `ColorModulator =
   (b,b,b,b)` the additive term is `b²`, not `b`. Both backends draw them between the sky disc and
   the clouds. Regression: `scripts/sky-mesh-test.mjs` (29 assertions: seed determinism, 780 stars,
   radius 100, apex/ring alphas, ring extents, fan orientation at dawn and dusk, star rotation).
   `?skyext=off` turns both off for A/B stills.
   **Sun and moon discs — done, and the phase question is closed.** `scripts/bake-celestial.mjs`
   extracts `textures/environment/celestial/sun.png` and the eight `moon/*.png` sprites straight out
   of the jar (the `celestials` atlas is just that directory with an empty prefix) and packs the
   phases into one 4×2 sheet in `MoonPhase.index` order. `buildSunQuad` / `buildMoonQuad` reproduce
   `buildCelestialQuad` + `applyCelestialBodyTransform`: corners at (±1,0,±1), `translate(0,100,0)`
   then `scale(size,1,size)` (sun 30, moon 20), inside `rotate(YP,-90) · rotate(XP, angle)`. Working
   that through puts the body at `(−100·sin − s·sz·cos, 100·cos − s·sz·sin, s·sx)`, i.e. it orbits
   in the X-Y plane — east at 270°, overhead at 0°, west at 90°. That *is* the `SUN_ANGLE` curve's
   phase: `ang = (hour−12)/24·2π` reproduces 6:00 east / 12:00 overhead / 18:00 west / 24:00 below,
   so the clock and `Timelines` agree and no real-client check is needed for it. CELESTIAL uses
   `BlendFunction.OVERLAY`, so the discs add light over the sky; the stand-in glow in the sky shader
   is gone. Moon brightness is `rainBrightness` (1, no weather yet) and the phase is pinned to 0
   (`full_moon`) because the demo save carries no calendar.
   **Still missing on this axis:** nothing that the reverse-engineered sources define — what's left
   is the dimension abstraction below.
4. **Dimension abstraction + Nether** — see `NETHER.md`. Acceptance: the three stills listed there.
5. **WebGPU on real hardware — verified, and two real bugs fell out of it.** Local Windows box,
   Edge headless new, Intel Iris Xe (Gen-12LP). Both backends load the demo save (65 chunks /
   180 880 quads) and freeze the same frame at 17:33 (`time=17.55`); over the canvas region
   (591 358 px) the two images differ by mean |d| 0.543, max 45 and 0.001 % of pixels above 32 —
   a handful of one-pixel edges on the sun's glow rim, i.e. MSAA resolve rounding, not a feature
   difference. A same-backend control taken 3 s apart is bit-identical, so the scene itself is
   deterministic. Long runs on that machine: 71–177 fps depending on what is on screen.
   Harness: raw-CDP scripts on the local box (`_webgpu/`, no puppeteer needed) — not in the repo yet.
   Until `2428456` the same comparison read mean 6.78 / 23 % above 8 at dusk, and two independent
   faults were behind it:
   - **One pass, one uniform.** Sun and moon were drawn back to back inside a single render pass
     while sharing `extBuf[0]` and `celBuf`. `queue.writeBuffer` is queued immediately, so both
     draws saw the last write — the star pass's uniform, whose `cut.x` is `starCut`. At dusk that
     is ~0, so the entire sun quad was alpha'd out: WebGPU showed sky where WebGL2 showed a disc.
     Each body now owns a `celU` slot and a `CEL_STRIDE` slice of `celBuf`, all written before the
     first draw. `wgsl-layout-test` scans `render()` and fails if any buffer region is written twice.
   - **Two different sky-light factors.** The terrain shader multiplied the sky light term by
     `0.22 + 0.78 * dayL` (`gameplay/sky_light_level`), while the GL2 backend used
     `visual/sky_light_factor` (`atm.skyK`). Same frame, same save: WebGPU terrain came out about
     +7/+6/+4 levels per channel brighter. Both backends now read `atm.skyK`.
6. **Weather on WebGPU — measured, and still apart.** Same machine, same save, same frozen pose
   (`x 1.5, y 63.2, z −56.5`, orbit 1.1 rad / 0.38 / 9), canvas region 933×693:

   | frame | mean \|d\| | max | >8 | >32 |
   | --- | --- | --- | --- | --- |
   | 14:00 clear | 0.633 | 49 | 0.41 % | — |
   | 00:00 clear | 0.570 | 25 | 0.085 % | 0 |
   | 14:00 rain | **8.762** | 127 | 24.5 % | 16.7 % |
   | 14:00 thunder | **10.15** | 71 | 22.8 % | 17.0 % |

   The simulation is not the difference: both runs report `hour 14`, `rain 1`, `thunder 0/1`,
   `sky [0.405,0.449,0.536]`, `fog [0.376,0.424,0.600]`, `skyK 0.7625`, `dayL 0.771`,
   `skyLightLevel 11.563`, `fogRange [−102.4, 64]`, 440 rain columns, and the same 65 chunks /
   182 171 quads. So the gap is inside the rain draw or in what it does to the frame — the rain
   sprite itself, its blend, or the pass order — not in `WeatherState`, `applyWeather` or the mesh.
   Ruled out so far: camera/pose (identical eye, same pinned character), colour management (clear
   frames match to 0.6), uniforms (the numbers above are read from the same JS state both sides).

   **Isolated: it is the billboards and nothing else.** `?rainvis=off` (new flag in
   `src/world/scene.js`) keeps `buildWeatherMesh` running but skips the vertex upload, so the
   weather *state*, the fog ramp and the light stay live while the quads disappear. Same pose,
   same save: billboards off → `{mean 0.565, max 100, >8 0.03 %}`; billboards on → `{8.762,
   127, 24.5 %}`. The two backends agree to half a grey level until the rain sprite is drawn.

   **Not a sub-pixel shift either.** Take every pixel that is a bright streak in the GL2 frame
   but not in the WebGPU one (19 623 of them) and look for the cheapest match within a 5×5
   window in the WebGPU frame: `samePos 0 / shiftedByWindow 0 / stillDifferent 18 919`. A half-
   texel or half-quad offset would have produced thousands of near-matches; there are none, so
   the WebGPU quads are either absent at those pixels or shaded to near-invisibility.

   Why the shaders look the same on paper: `FS_RAIN` and `WGSL_RAIN` share the vertex layout
   (`pos3 uv2 alpha light` at 0/12/20/24, confirmed by dumping `weatherMesh.rain` — the alpha is
   a flat 0.5 and the light byte is 241 = sky 15 / block 1), the same `lightColour` port of
   `lightmap.fsh` (the lightmap block *is* uploaded: `u[t+60..75]` in `writeUniform`), the same
   `smoothstep(fogp)*0.9` ramp, the same nearest/wrap sampler, the same premultiplied-off upload
   and the same `src-alpha / one-minus-src-alpha` blend. So the next measurement has to separate
   *coverage* from *intensity*: capture each backend with the billboards on and off and compare
   how many pixels each one actually paints, before touching either shader.

   **Harness trap that cost an hour:** Chrome's `/json/new?<url>` splits on `&`, so
   `…/world.html?gpu=webgpu&time=0&weather=rain` silently becomes `?gpu=webgpu` — every "rain /
   thunder / night" comparison came back byte-identical because none of the parameters had been
   applied. Encode the target URL (`encodeURIComponent`) before opening the tab; the cloud
   puppeteer scripts were never affected because `page.goto` does it for you.

   Frame rates on the Iris Xe at this pose: GL2 52–54 fps, WebGPU 137 fps.

   **Round 2 — one root cause found, one probe withdrawn.**

   - **Root cause (fixed): the WebGL2 canvas was not opaque.** `gl2.js` called
     `getContext('webgl2', {antialias:true, preserveDrawingBuffer:true})`, so `alpha` defaulted to
     `true` and the browser composited the drawing buffer over the page background a second time
     using its alpha channel — exactly where the rain pass had left pixels semi-transparent. The
     WebGPU swapchain is `alphaMode:'opaque'` and skips that step, so the two backends were being
     asked different questions. `alpha:false` is now passed explicitly.
     Effect on `?raindbg=solid` (white quads at a constant 0.5 — geometry and blend only):
     mean **4.93 → 1.955**, max 165, >8 8.55 %, and the white-pixel share matches to a tenth of a
     point (GL2 48.74 % / WebGPU 48.64 %).
   - **What is left.** The normal rain frame moved only 8.762 → **8.45** (24.4 % >8, 16.8 % >32), so
     the canvas accounted for about a tenth of the gap. Two new probes bracket the remainder:

     | probe | what the rain fragment returns | mean | >8 |
     | --- | --- | --- | --- |
     | `?raindbg=lit` | opaque, `lightColour + fog` only | 0.219 | 0.74 % |
     | `?raindbg=alpha` | white, alpha `= texA·vA` | 8.463 | 24.46 % |

     Colour, lightmap and fog are clean; the residual is entirely in the alpha that reaches the
     blender, or in how many such fragments survive depth.
   - **A probe that had to be withdrawn.** `?raindbg=vtxa|texa|aprod|afine` (values 9–12 on the same
     `rainFlat` slot) return an opaque grey so that vertex alpha and texture alpha can be compared
     separately. On this machine all four draw the world **black** — sky, terrain and clouds gone,
     only rain streaks and the character left — identically on both backends, so every number they
     produced (0.49–0.52) compares two black frames and is not evidence. They were deleted from
     both shaders. Caveat for next time: `rainFlat` rides in `lmf.w`, and that slot is evidently not
     free — further splitting needs a dedicated debug uniform, not a bigger magic number.
   - **Next instrument (not built yet).** Render the rain pass into an offscreen `rgba16float`
     target on both backends and read it back with `readPixels` / `copyTextureToBuffer`. That gives
     the real per-pixel alpha and fragment count instead of a blended 8-bit inference.

## 5. Lightmap port (this pass)

`docs/LIGHTMAP.md` has the shader text; what changed here:

- `src/world/lightmap.js` is the port (`get_brightness`, `notGamma`, additive ambient + sky +
  block-tinted mix, gamma mix). Both backends multiply terrain by `lightColour(packed)`; the old
  `0.16 + 0.84·(l/15)^1.8` fit, the `max(sky, block)` warm/cool product and the `0.30·side`
  sun-direction term are gone, and `mesher.js` dropped its last hand-picked constant (0.62 → 0.60).
- Uniforms come from `LightmapRenderStateExtractor`: `blockLightTint` / `ambient_light_color` are
  static per dimension (now in `scene.js`'s `base`), `sky_light_color` / `sky_light_factor` were
  already in `timelines.min.json`, `BlockFactor = 1.4`, `BrightnessFactor = options.gamma()`
  (default 0.5, overridable with `?gamma=`).
- **Colour space, checked instead of assumed.** `MainTarget` allocates `GpuFormat.RGBA8_UNORM`
  (not `SRGB8_ALPHA8`) and `TextureAtlas` allocates `RGBA8_UNORM` too, so vanilla 26.4 neither
  decodes block textures to linear nor encodes the output — the whole block pass runs in the same
  encoded space as our WebGL2 canvas. Sampling the lightmap in that space is therefore correct, and
  no gamma conversion is missing.
- Verified: `scripts/lightmap-test.mjs` (30 assertions) plus an end-to-end measurement — a sky-lit
  face at 00:30 reads 0.278 / 0.278 / 0.505 of its 12:00 value, which is the hand-computed
  `mix(c, notGamma(c), 0.5)` for `c = 0.0392 + [0.48, 0.48, 1]·0.24`. Uniforms were dumped back out
  of the linked program to rule out a null location silently reading 0.

Real hardware after the port (local Windows box, Edge headless new, Intel Iris Xe), both backends
on the same save and the same frozen frames, canvas region only:

| time | mean abs | max | > 8 | > 32 |
|---|---|---|---|---|
| 12:00 | 0.335 | 54 | 0.057 % | 0.003 % |
| 17:33 | 0.581 | 52 | 0.049 % | 0.002 % |
| 19:36 | 0.719 | 15 | 0.014 % | 0 |
| 00:30 | 0.385 | 50 | 0.021 % | 0.001 % |

Open on this axis: `blockLightFlicker` pinned to 0, night vision / darkness / boss overlay pinned
to 0, `EMIT` still a name table instead of `Blocks.lightEmission`, and characters/mobs still on the
old `lightMix` + `1 + 0.18·side`.

## 6. Clouds (this pass)

The procedural noise plane is gone; `clouds.js` builds the vanilla mesh out of
`textures/environment/clouds.png` (`scripts/bake-clouds.mjs` bakes the alpha mask to
`public/world/clouds.min.json`, 18 103 of 65 536 cells filled, 11 KB):

- Cells are `12×4×12` blocks; `prepare`'s scroll is `gameTime % (w*400) + partial` ticks, `0.03`
  blocks per tick, `+3.96` on z, wrapped by `w*12` / `h*12`. Vertices are cell-relative and the grid
  origin is a uniform, so scrolling never rebuilds.
- Face rules are `buildExtrudedCell` verbatim: `UP` unless `BELOW_CLOUDS`, `DOWN` unless
  `ABOVE_CLOUDS`, a side only when that neighbour is empty *and* the cell is on the camera's half,
  plus the six interior faces for the `|x|<=1 && |z|<=1` ring. `FAST` is `buildFlatCell` — one
  `DOWN` quad carrying the **top** colour.
- Shading is `clouds.vsh`'s `0.7 / 1.0 / 0.8 / 0.8 / 0.9 / 0.9` per direction; interior faces keep
  their own direction's shade (`FLAG_USE_TOP_COLOR` is flat-only). The old per-frame noise texture
  upload and the ray/plane intersection are deleted from both backends.
- `cloudRange` defaults to **128** chunks (vanilla `IntRange(2,128)`) and the fog end is
  `min(range*16, 2048)`. This matters: `clouds.fsh` fades linearly **from distance 0**, so a smaller
  radius washes the entire layer out — the first screenshots after the port showed no clouds at all
  for exactly that reason, not because of a draw bug (a solid-colour debug shader confirmed the
  geometry was there).
- Cost: 36 718 quads / 3.36 MB at full 128-chunk range, 37 ms rebuild, and a rebuild only when the
  camera crosses a 12-block cell.

Regression: `scripts/cloud-test.mjs` (42 assertions: constants, bit order, wrap-around scroll,
`partialTicks`, cell-relative origin, the three camera positions, the six cull conditions, the
interior ring, flat-mode shading, vertex ranges, and a build of the real atlas at 128 chunks).

## 7. Weather (this pass)

`src/world/weather.js` is a straight port of the 26.4 rain/snow path; every constant comes from a
class named in the audit table. What the pass settled:

- **Ramp semantics.** `advanceWeatherCycle` moves the *client* value by 0.01 per tick and keeps the
  previous tick's value as `oRainLevel`; `getRainLevel(partial)` is the lerp of the two. So a
  scrubbed timeline needs the ramp evaluated at `tick-1` and `tick`, not a single sample — the state
  machine stores both.
- **`ALPHA_BLEND` is applied twice.** `FloatModifier.ALPHA_BLEND` already mixes by its own alpha,
  then the level mixes the attribute by the rain level. Reading it once gives `skyK = 0.24` at full
  rain instead of the correct `1 + 0.3125·(0.24−1) = 0.7625` — and the same trap turns
  `skyLightLevel` into 4 instead of 11.5625, which doubles as a lightmap bug. Both are pinned by
  assertions.
- **Column geometry is radial, not billboard.** The 32×32 table in `WeatherEffectRenderer` gives
  `(−(z−16)/d, (x−16)/d)` for one quad per block, with `d = 0` producing NaN (vanilla lets the quad
  collapse; we skip and count it). The centre column is that singular case — 440 of the 441 columns
  in a radius-10 patch survive.
- **Snow is not rain with a different texture.** Its `u/v` are `nextDouble + t·gauss`, its `v` offset
  runs off `(ticks & 511)`, its alpha ceiling is 0.8, and it brightens the sampled block/sky light by
  `(l·3+15)/4`. Sharing the rain formula would have looked nearly right and been wrong everywhere.
- **Fog.** `rainFogMultiplier` is a first-order lag (`·dt·0.2`) of
  `rain · clamp((skyLight−8)/7) · (precip ? 1 : 0.5)`, then `start −160m` and
  `end = max(min(96,end), end−256m)`. At radius 4 that drives `start` negative, which is correct and
  looks like the game: close fog, everything washed toward `fogColor`.
- **`LegacyRandomSource.nextDouble` was wrong by 2^22.** It had `4.65e-10` (2^-31); vanilla is
  `((next(26)<<27)+next(27)) · 1.110223E-16` (2^-53). Stars never noticed — the angle is taken mod
  2π either way — but the Gaussian rejection loop in the snow path could never accept a sample, so
  the page would have hung. Fixed and covered by the weather test.

Verification: `scripts/weather-test.mjs` (57 assertions) + `test-all --node` 29/29, and four GL2
frames in `out/wx_{clear,rain,thunder,rain_fast}.png` taken through SwiftShader. WebGPU is still
unverified in the cloud (no `navigator.gpu`); it needs the local box.

Known gaps kept on purpose: `blockLightFlicker` is pinned to 0 (the flicker is a random per-frame
term, not a timeline attribute), and `?weather=` is still the only entry point — nothing reads
`level.dat`'s `raining` / `rainTime`, because the shipped save has no level data at all.

## 8. Save entities (this pass)

The save was never read for entities because nothing had a model. This pass closes the loop for the
four farm animals plus armor stands, and ships a save that actually contains them.

- **Entities live in their own region.** `EntityStorage` writes `entities/r.x.z.mca` with
  `Position` + `Entities`; it is *not* inside the chunk NBT. So `loadWorld` now loads the same region
  names twice — once for blocks, once for entities — and a missing entity region is a normal, empty
  answer, not an error.
- **Orientation.** The scene's mob matrix uses a model that faces `−Z`, vanilla's yaw 0 faces `+Z`
  and `LivingEntityRenderer` renders with `rotateY(180 − yaw)`. Copying that one line is the whole
  conversion; deriving it from `atan2` again would have been a second, subtly different convention.
- **Boxes, not vibes.** `entity/animalParts.js` is a literal transcription of the `addBox` calls in
  `CowModel`, `PigModel`, `SheepModel`/`SheepFurModel` and `AdultChickenModel`, including the two
  `CubeDeformation` values on the sheep's wool and the per-animal mirroring that
  `QuadrupedModel.createLegs` chooses. Multi-box parts (the cow's snout and two horns) needed
  `buildRig` to take a box list and a static `PartPose.rotation`.
- **`CubeDeformation` inflates geometry but not UVs.** The wool texture is laid out for the
  *uninflated* 8×16×6 body; using the inflated 11.5×19.5×9.5 to compute the cube's UV layout pushes
  it off the 64×32 texture and the sheep's coat comes out with transparent holes. Each box may now
  carry its own `uv` dims.
- **A save to look at.** The demo save has zero entities, so `public/world_srv` ships one region from
  a real 26.4 server (`/summon` through the console) with a row of animals, an armor stand, a
  villager, an item frame, a painting, a chest, a written sign, a lit furnace and a bed.
  `?base=world_srv` loads it; assets still come from `world/`.

Known gaps, deliberately left: villagers, item frames and paintings are filtered out of
`SAVE_KINDS` instead of being drawn wrong; the animals are static (no `setupAnim` walk cycle, since a
save only gives you a pose); `NoAI` is stored but not interpreted; climate variants
(`pig_cold`, `cow_warm`, …) all read the temperate texture.

Verification: `scripts/entity-test.mjs` (47 assertions) reads the shipped `.mca` byte-for-byte and
checks counts, positions, yaw conversion, every model's bounding box against the vanilla numbers, and
that the sheep's vertices really land in two different atlas cells. Six frames in `out/ent_*.png`.

## 9. Shader packs (study, no code)

`docs/SHADERPACKS.md` answers the question that came with this pass. The short version: a pack is a
pipeline, not a shader — shadow → gbuffers (MRT) → deferred → composite → final, with `colortex0..15`,
`mc_Entity` as a vertex attribute, and GLSL written against `#version 330 compatibility`. The current
forward renderer cannot host it; WebGL2 could host a deferred renderer in principle but has no compute
stages and no `sampler2DShadow`, WebGPU has the features but needs every program translated to WGSL.

Recommendation recorded there: keep the 26.4-faithful forward path, and if packs become a must, freeze
a written subset first (`colortex0..7`, no compute, no `shadowcolor`, `RGBA16F`/`RGBA8`) and put two
real packs on the acceptance list. The cheapest honest step is a shadow pass of our own, labelled as a
deliberate deviation from vanilla — not as "pack support". Nothing was implemented this pass.

## 10. Open questions for the owner

- Do we rewrite the four Chinese commit messages from this pass? Their hashes are interleaved with
  commits from the other machine, so rewording rewrites other people's hashes. Current decision:
  leave history alone, use English conventional commits from now on.
- SSH commit signing is required by the workflow doc but the cloud box has no signing key
  (`~/.ssh` only holds `known_hosts`). Either provision a key or record an explicit exception.
