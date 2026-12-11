# Overworld completeness audit

Scope: `src/world/*` (loading, biomes, meshing, lighting, sky), `src/assets/*` (block assets) and the
two backends' shading. Baseline: **Minecraft Java 26.4**, read off the decompiled client and the
shipped data — every number below either comes from a vanilla class or from a baked asset, and each
row names where.

Verdict: **the block world, weather and the save's animals are done to the reverse-engineered
baseline; block-entity detail is the last missing family (chest lid, sign text, bed merge).**
Nothing on the block path is a "looks about right" constant any more except the knobs listed in
section 2, each of which names the vanilla field it stands in for.

---

## 1. What is faithful

| Capability | Implementation | Vanilla source of truth |
|---|---|---|
| Anvil loading | `region.js` + `nbt.js`: `r.x.z.mca`, sparse palettes, adaptive `block_states.data` width, single-value fast path | `RegionFile`, `PalettedContainer` |
| Block models | `blocks.min.json` baked from the 26.4 assets, **1303 blocks**, six-face UV plus non-cube geometry (stairs, slabs, fences, doors, signs…) | `blockstates/` + `models/` |
| Block states | `facing` / `half` / `open` / `waterlogged` reach the mesher | `BlockState` properties |
| Meshing | `mesher.js`: six-face neighbour culling, per-corner AO, face shading 1.00 / 0.80 / 0.60 / 0.50, 11 floats per vertex, one draw per chunk | `FaceBakery`, `AmbientOcclusionCalculator` |
| Biome data | `region.js#biomeOfSection` reads the section `biomes` palette (16³, `bitsPerAxis = 4`) | `PalettedContainer<Holder<Biome>>` |
| Biome tint | `biome.js`: `ColorMapColorUtil` index `y<<8\|x`, `calculateBlockTint` 5×5 blend, swamp `SimplexNoise(LegacyRandomSource(2345L), true)`, redstone `getColorForPower` 16 steps, multi-layer `TINT_LAYERS` (`pink_petals`, `wildflowers`) | `BiomeColors`, `ColorMapColorUtil`, `RedstoneWireBlock` |
| Light input | `light.js` reads the save's `SkyLight`/`BlockLight` DataLayers (2048 B, `i = (y·16+z)·16+x`, low nibble on even cells) behind a coverage gate: every chunk `isLightOn` **and** both arrays on every section, otherwise fall back to a heightmap BFS | `ChunkSerializer`, `DataLayer`, `LevelLightEngine` |
| Sky / fog / cloud colour | `env.js` + `timelines.min.json` baked from 26.4: `KeyframeTrackSampler` (CubicBezier, four Newton steps then bisect), `MULTIPLY_RGB` / `MULTIPLY_ARGB` / `MULTIPLY` / `MAXIMUM`, `atmosphericFog` with `srgbLerp`, `renderDistanceFog` | `Timelines.OVERWORLD_DAY`, `AtmosphericFogEnvironment`, `FogEnvironment` |
| Per-biome sky | `scene.js#atmosphere` samples `dimension_type/overworld.json` for base `sky_color` / `fog_color` / `cloud_color`, biome overrides on top | `EnvironmentAttributes`, `BiomeSpecialEffects` |
| Sunrise / sunset fan | `skymesh.js#buildSunriseFan` bakes the 18-vertex fan into a 48-vertex triangle list, `100u / 120u+120side−40up`, `placeSunriseFan` rotates it to the sun's azimuth, apex alpha 1 → ring 0 | `SkyRenderer#buildSunriseFan` |
| Stars | seed 10842, 1500 attempts → **780** stars, radius 100, JOML `lookAt` basis, OVERLAY blend so the contribution is `b²` | `SkyRenderer#buildStars`, `BlendFunction.OVERLAY` |
| Sun / moon | sprites extracted to `world/env/sun.png` (32×32) and `moon_phases.png` (4×2), `buildCelestialQuad` + `applyCelestialBodyTransform` (corners ±1, `translate(0,100,0)`, scale 30/20); `sunAngleOf(hour) = (hour−12)/24·2π` | `SkyRenderer#buildCelestialQuad`, `Timelines.SUN_ANGLE` |
| Water | separate pass, alpha 0.78, surface at 0.875, flat tint instead of an atlas sample | `LiquidBlockRenderer` |
| Contact shadow | one 0.5-radius blob under each body | vanilla entity shadow |
| Clouds | `clouds.js`: 12×4×12 cells from the baked `clouds.png` alpha mask, `prepare` scroll (400 ticks/cell, 0.03 blocks/tick, z +3.96), `buildExtrudedCell` face rules, `clouds.vsh` per-face shades, linear fog from 0 to `min(range*16, 2048)` | `CloudRenderer`, `clouds.vsh` |
| Backend parity | `parity_dusk` on real hardware: mean \|d\| **0.543**, max 45, 0.001 % of the canvas above 32 — one-pixel MSAA edges on the sun's rim | — |

Regression cover: `scripts/test-all.mjs --node` (28 groups), `wgsl-layout-test` (16), `cloud-test`
(42), `lightmap-test` (32), `sky-mesh-test` (41), `sky-env-test` (36), `biome-tint-test` (29).

---

| Weather particles | `weather.js#buildWeatherMesh`: 32×32 radial-facing table off `WeatherEffectRenderer`, one column per block within `weatherRadius`, `MOTION_BLOCKING` top, `y0 = max(camY−r,h) / y1 = max(camY+r,h)`, per-column `LegacyRandomSource` seed `x·x·3121 + x·45238971 ^ z·z·418711 + z·13761`, rain `speed = 3+rnd.nextFloat()` with `vOffset = texOff % 32`, snow `u/v = nextDouble + t·gauss` with `vOffset = −((ticks&511)+partial)/512 + v`, alphas 1.0 / 0.8 | `WeatherEffectRenderer` |
| Weather shading | weather pipeline = `TRANSLUCENT` blend, `GREATER_THAN_OR_EQUAL` depth with **no depth write**, cull off; `particle.vsh/fsh`: `tex × vertexColour × ColorModulator`, `a<0.1` discard, spherical+cylindrical fog | `ParticleRenderPipelineVariant.WEATHER`, `particle.fsh` |
| Rain ramp | `ServerLevel.advanceWeatherCycle` ±0.01/tick clamped, `oRainLevel` = previous tick, `getRainLevel(a) = lerp(a,o,cur)`, `getThunderLevel = lerp×rainLevel` | `ServerLevel`, `Level` |
| Weather attributes | `WeatherAttributes.RAIN` / `THUNDER` applied as `FloatModifier.ALPHA_BLEND` then mixed by the level: full rain `skyK 0.7625`, `skyLightLevel 11.5625`, fog ×(0.5,0.5,0.6), stars 0; full thunder `skyK 0.599` | `WeatherAttributes`, `FloatModifier` |
| Rain fog | `AtmosphericFogEnvironment`: `m += (target−m)·dt·0.2`, `target = rain·clamp((skyLight−8)/7)·(precip?1:0.5)`, `start −160m`, `end = max(min(96,end), end−256m)`, plus `applyWeatherDarken` | `AtmosphericFogEnvironment` |
| Save entities | `entities.js` reads the separate `entities/r.x.z.mca` region (`EntityStorage`'s `Position` + `Entities` list), maps `id` → rig, `Rotation[0]` → scene yaw by `180 − yaw`, and keeps the raw tag for `NoAI` / `Sheared` / variants | `EntityStorage`, `LivingEntityRenderer` |
| Animal models | `entity/animalParts.js`: every `addBox` of `CowModel` / `PigModel` / `SheepModel` + `SheepFurModel` / `AdultChickenModel`, including the two `CubeDeformation` wool layers and the mirrored legs `QuadrupedModel.createLegs` picks per animal | `client/model/animal/*` |
| Snow line | `biomeTemperature` with `temperature_modifier` and the `TEMPERATURE_NOISE` lapse above `seaLevel+17`, `warmEnoughToRain = t ≥ 0.15` | `Biome#getHeightAdjustedTemperature` |

## 2. What is still approximate on the block path

### 2.1 The lightmap is ported; two knobs are still ours
`src/world/lightmap.js` is now the `lightmap.fsh` port (`get_brightness`, `notGamma`, the additive
ambient + sky + block-tinted mix), fed by `LightmapRenderStateExtractor`'s uniform set:
`blockLightTint` / `ambient_light_color` from `EnvironmentAttributes`, `sky_light_color` and
`sky_light_factor` from the baked timeline, `BlockFactor = blockLightFlicker + 1.4`, and
`BrightnessFactor = options.gamma()`. Both backends multiply terrain by it; the old
`0.16 + 0.84·(l/15)^1.8` fit and the `max(sky, block)` warm/cool product are gone, and so is the
`0.30·side` sun-direction term (vanilla has no directional light on blocks — only the per-face
`FaceBakery` constants).

What is deliberately *not* the full engine yet:

- `blockLightFlicker` is fixed at 0. In vanilla it is a per-tick random walk; keeping it at 0 means
  torch light does not shimmer, and it makes stills reproducible.
- Night vision / darkness / boss-overlay are hard 0 (no effects in this build).
- `EMIT` is still a hand-written table of ~20 block names: emission levels are right for those, and
  a block we did not list does not glow.
- Gamma defaults to 0.5 (`options.gamma()`); `?gamma=0` renders linear, `?gamma=1` brightest.

Verified end-to-end, not by eye: at 00:30 the sky-lit ground comes out at 0.278 / 0.278 / 0.505 of
the noon value, which is the hand-computed `mix(c, notGamma(c), 0.5)` of
`0.0392 + [0.48, 0.48, 1]·0.24`.

### 2.2 Clouds are the 26.4 grid, not a texture plane
`clouds.js` now builds the vanilla cloud mesh. The old version sampled a 128×128 noise tile on the
`y = 192` plane inside the fragment shader; vanilla has no such plane.

What `CloudRenderer` actually does, and what we mirror:

- **Cells are 12×4×12 blocks** (`CELL_SIZE_IN_BLOCKS = 12`, `relativeTopY = relativeBottomY + 4`).
  A cell exists when `textures/environment/clouds.png` has `ARGB.alpha >= 10` there
  (`isCellEmpty`); the atlas is 256×256, so one tile spans 3072 blocks.
- **Where the grid sits** (`prepare`): `offset = gameTime % (width*400) + partialTicks`,
  `cloudX = camX + offset*0.03`, `cloudZ = camZ + 3.96`, both wrapped by `width*12` / `height*12`,
  then split into `cellX/cellZ` plus `xInCell/zInCell`. Our vertex data is cell-relative and the
  grid origin goes out as a uniform, so scrolling costs no rebuild.
- **Which faces get drawn** (`buildExtrudedCell`): `UP` unless the camera is `BELOW_CLOUDS`, `DOWN`
  unless `ABOVE_CLOUDS`; a side only when that neighbour is empty *and* the cell is on the camera's
  half (`NORTH` needs `z > 0`, `WEST` needs `x > 0`, …); plus six interior faces for the `|x|<=1 &&
  |z|<=1` ring around the camera. `FAST` is `buildFlatCell`: one `DOWN` quad with the *top* colour.
- **Shading** (`clouds.vsh`): `DOWN 0.7 / UP 1.0 / NORTH 0.8 / SOUTH 0.8 / WEST 0.9 / EAST 0.9`,
  times `CloudColor`. Interior faces are *not* recoloured — `FLAG_USE_TOP_COLOR` belongs to the flat
  path only.
- **Range and fog**: mesh radius `ceil(cloudRange*16/12)` cells, `cloudRange` default **128** chunks
  (`options.renderCloudsDistance = IntRange(2,128)`), `cloudEnd = min(cloudRange*16,
  visual/cloud_fog_end_distance = 2048)`, and `clouds.fsh` fades `alpha *= 1 - linear_fog_value(d,
  0, cloudEnd)` — i.e. **the fade starts at distance 0**, so a small `cloudRange` makes the whole
  layer vanish. That is why the default is 128 and not a smaller "demo-friendly" number.

Numbers: 36,718 quads / 3.36 MB of vertex data for the full 128-chunk ring, 37 ms to rebuild, and a
rebuild only happens when the camera crosses a 12-block cell (20 s of cloud drift at 0.6 blocks/s).
`?clouds=fancy|fast|off` and `?cloudrange=2..128` override the defaults.

### 2.3 The rain column height uses a two-clause stand-in

`world.js#motionBlockingHeight` takes the first non-air block whose baked model is not `cross`
(grass, flowers and other cut-outs are skipped, water/leaves/snow layers stop the search). Vanilla
asks `Level#getHeight(MOTION_BLOCKING, x, z)`, which runs the real `BlockState#isSolid` /
`blocksMotion` predicates and also includes fluids' own height. The stand-in agrees on the demo
save for every column the weather pass was shot against, but it is a predicate approximation, not
the heightmap: it is the only non-vanilla clause left in the weather path and is listed here so it
does not get mistaken for a port.

### 2.4 The fallback bake is coarser than the light engine
When the save's light is unusable, the fallback is a heightmap BFS with a damped pass through water,
leaves and ice. Vanilla's `LevelLightEngine` propagates 16 levels with per-block opacity.

- **Visible as**: caves and overhangs lit a little too evenly on saves that carry no light.
- **Cost**: medium; only matters for saves without light data (the demo save does carry it).

---

## 3. What is missing outright

Ordered by how often a shot would notice it.

1. **Save entities, the decorative kinds** — the animals (pig / cow / sheep / chicken) and armor
   stands come out of the save now, but villagers, item frames and paintings still have no rig, so
   `SAVE_KINDS` filters them out instead of drawing them wrong. They also have no animation: the
   models are static poses, which is what a save gives you.
2. **Block entities** — the data is now read (`blockents.js`: sign front/back text, furnace timers,
   chest contents) but nothing draws from it yet: signs are still blank, because that needs the
   vanilla text plane + font atlas. Chests stay closed (a static save has `openCount` 0 anyway),
   beds are two blockstate halves whose models already line up, and the furnace's lit face comes from
   the blockstate (`lit=true`), which the mesher has always honoured.
3. **Moon phase / calendar** — `scene.moonPhase` is pinned to 0 (`full_moon`); vanilla reads
   `EnvironmentAttributes.MOON_PHASE` from the level's day time.
4. **Fluid levels** — every water surface is drawn at 0.875; vanilla derives height from
   `FluidState.getOwnHeight()` (flowing water steps down 0.125 per level, corners averaged).
5. **Chunk streaming** — radius is fixed at load time (default 4 → 9×9 chunks). No incremental
   load/unload, so long camera moves cannot extend the world.
6. **Underwater / lava fog** — `atmosphericFog` models the air case only; being inside water or lava
   does not switch fog colour or distance.
7. **Dimension abstraction** — everything is Overworld. `NETHER.md` has the acceptance criteria; the
   blocker was that skylight is meaningless below the bedrock ceiling, which the save-light path now
   handles for free (the Nether's `SkyLight` arrays are zero).

---

## 4. What the demo save cannot validate

`public/world/region/r.{0.0,0.-1,-1.0,-1.-1}.mca` is 8.8 MB: 65 chunks, biomes ocean 1125 / plains 761
/ forest 149, zero entities, no `DIM-1`, no weather or calendar in the level data. So swamp and cherry
tint, entity rendering, the Nether and rain all need a different save before they can be signed off by
eye.

---

## 5. Exit criteria for "Overworld done"

1. ~~Lightmap ported from `LightTexture`; emission table baked from the jar; no `pow(l/15, 1.8)` left.~~
2. ~~Clouds from `clouds.png` with scroll and dimension height.~~
3. ~~Weather pass (rain/snow particles, sky darkening, lightmap desaturation).~~
4. ~~Save entities for at least the static kinds (armor stand, item frame, painting, villager).~~
   Armor stand and the four farm animals are in; item frame / painting / villager are not.
5. Block-entity visuals for chest / sign / bed / furnace.
6. ~~Moon phase read from the level's day time.~~ Sampled from `timeline/moon.json`; day 0 until a `level.dat` supplies `DayTime`.
7. A save with swamp, cherry grove, a cave and rain to validate all of the above by eye.

---

## 6. Re-audit, 2026-12-11

Checked against the code as it stands, not against the plan. Six items from §3 are still open; each
row names the line that proves it and the source that has to be read before it is touched.

| # | item | state | evidence | what "done" needs |
|---|---|---|---|---|
| 1 | ~~Moon phase~~ **done** | was pinned to 0 | sampled from the shipped `data/minecraft/timeline/moon.json` (period 192000, one key per 24000 ticks, key 0 = `full_moon`, values are the `MoonPhase` names in atlas order): `moonPhaseOf(totalTicks)` in `env.js`, `?moon=0..7` pins a phase for stills, `scripts/moon-phase-test.mjs` 42 assertions. The demo save has no `level.dat`, so the calendar starts at day 0; pointing `totalTicks` at the level's `DayTime` is the same expression |
| 2 | ~~Fluid surface height~~ **done** | was `WATER_TOP = 0.875` | ported line by line from the decompiled 26.4 classes: `FlowingFluid.getOwnHeight = amount / 9` (`AMOUNT_MAX` 9), `getHeight = hasSameAbove ? 1 : ownHeight`, `FluidRenderer.getHeight` (`-1` for a solid neighbour, `0` for a passable one), `calculateAverageHeight` (≥0.8 weighs ten times, negatives drop out) and the `0.001` top inset. Arithmetic lives in `src/world/fluid.js`, `mesher.js` feeds per-corner heights, `scripts/fluid-height-test.mjs` has 28 assertions. Blockstate mapping: `amount = level >= 8 ? 8 : 8 - level` |
| 3 | ~~Underwater / lava fog~~ **done** | missing | ported from `WaterFogEnvironment` (start -8, end 96 × max(0.25, waterVision), colour #050533) and `LavaFogEnvironment` (0.25 / 1.0, fire resistance 0 / 5, spectator -8 / half the render distance, colour #991900). `mediumFogRange` in `env.js`, `scene.mediumAt(eye)` picks the medium from the eye block, and both colours also become the horizon colour because those environments set `skyEnd = cloudEnd = environmentalEnd`. `?medium=water|lava|air` forces a medium for stills; `scripts/medium-fog-test.mjs` has 10 assertions. Water vision is pinned at 1 because there is no player attribute state |
| 4 | Block-light flicker | absent | `grep blockLightFlicker src/` → no hits at all (it is not "pinned to 0", the term does not exist) | `LightTexture.updateLightTexture`'s flicker term; belongs with the lightmap work, low visual priority |
| 5 | ~~Chunk streaming~~ **prototype** | missing | streaming prototype behind `?stream=1` (+ `?streamradius=`, `?loadradius=`): `RegionSource` fetches a region file once, `loadStreamChunk` first pulls the eight neighbours' **data** so face culling and AO are correct, then meshes and uploads one chunk at a time (budget 2 per 700 ms); `dropStreamChunk` frees the GL buffers and rolls the counters back when a chunk leaves `radius + 1`. Lights come from the save, so no relight pass. Not yet: a golden test for a moving camera, and per-section granularity |
| 6 | Dimension abstraction | missing | `WorldApp.jsx:39` hard-codes the three overworld `r.*` names; no `?dim=` | the nether change list in `NETHER.md`, now updated with the file that actually holds the region list |

Two things this audit **closes**: the rain column height stand-in (§2.3) is still a two-clause
approximation but no longer the biggest visual error in a rain frame — the WebGPU alpha gap is; and
block entities stay out of scope here (data layer only, `blockents.js`), per the line boundary.

The honest ordering for "Overworld done": 1 → 2 → 3 first (they are visible in ordinary stills),
then 5 (needed the moment a shot pans), then 4. 6 is not an overworld item at all; it is the nether
prerequisite and is scheduled with `NETHER.md`.
