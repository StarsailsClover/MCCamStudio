# Overworld completeness audit

Scope: `src/world/*` (loading, biomes, meshing, lighting, sky), `src/assets/*` (block assets) and the
two backends' shading. Baseline: **Minecraft Java 26.4**, read off the decompiled client and the
shipped data — every number below either comes from a vanilla class or from a baked asset, and each
row names where.

Verdict: **the block world is done to the reverse-engineered baseline; the two remaining fidelity
gaps are the lightmap curve and clouds, and the missing feature families are weather, save entities
and block-entity detail.** Nothing on the block path is a "looks about right" constant any more
except the two called out in section 2.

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
| Backend parity | `parity_dusk` on real hardware: mean \|d\| **0.543**, max 45, 0.001 % of the canvas above 32 — one-pixel MSAA edges on the sun's rim | — |

Regression cover: `scripts/test-all.mjs --node` (25 groups), `wgsl-layout-test` (14), `sky-mesh-test`
(41), `sky-env-test` (36), `biome-tint-test` (29).

---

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

### 2.2 Clouds are a procedural noise, not the vanilla cloud texture
`clouds.js` generates a 128×128 tileable lattice noise and the fragment shader intersects the view
ray with `y = 192`. Vanilla draws a textured cloud plane from `textures/environment/clouds.png` with
its own scroll, height from `dimension_type` and colour from the timeline.

- **Visible as**: cloud shapes that never match a real client, no scroll drift, no cloud-height
  differences between dimensions.
- **Cost**: small. Extract the texture, add the scroll uniform, keep the ray/plane intersection.

### 2.3 The fallback bake is coarser than the light engine
When the save's light is unusable, the fallback is a heightmap BFS with a damped pass through water,
leaves and ice. Vanilla's `LevelLightEngine` propagates 16 levels with per-block opacity.

- **Visible as**: caves and overhangs lit a little too evenly on saves that carry no light.
- **Cost**: medium; only matters for saves without light data (the demo save does carry it).

---

## 3. What is missing outright

Ordered by how often a shot would notice it.

1. **Weather** — no rain or snow, `rainBrightness` is pinned to 1, no rain fog modifiers, no
   `WeatherAttributes`. Vanilla also darkens the sky and desaturates the lightmap while raining.
2. **Save entities** — `Entities/*.mcs` is never read. Villagers, item frames, paintings, armor
   stands and mobs in the save do not appear. Costs an entity-type → model/texture registry.
3. **Block entities** — chests are always closed, signs are blank, beds are four separate blocks,
   furnaces have no lit state; banners, skulls, shulker boxes and decorated pots are static.
   `bookmesh.js` is the only bespoke block-entity mesh so far.
4. **Moon phase / calendar** — `scene.moonPhase` is pinned to 0 (`full_moon`); vanilla reads
   `EnvironmentAttributes.MOON_PHASE` from the level's day time.
5. **Fluid levels** — every water surface is drawn at 0.875; vanilla derives height from
   `FluidState.getOwnHeight()` (flowing water steps down 0.125 per level, corners averaged).
6. **Chunk streaming** — radius is fixed at load time (default 4 → 9×9 chunks). No incremental
   load/unload, so long camera moves cannot extend the world.
7. **Underwater / lava fog** — `atmosphericFog` models the air case only; being inside water or lava
   does not switch fog colour or distance.
8. **Dimension abstraction** — everything is Overworld. `NETHER.md` has the acceptance criteria; the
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

1. Lightmap ported from `LightTexture`; emission table baked from the jar; no `pow(l/15, 1.8)` left.
2. Clouds from `clouds.png` with scroll and dimension height.
3. Weather pass (rain/snow particles, sky darkening, lightmap desaturation).
4. Save entities for at least the static kinds (armor stand, item frame, painting, villager).
5. Block-entity visuals for chest / sign / bed / furnace.
6. Moon phase read from the level's day time.
7. A save with swamp, cherry grove, a cave and rain to validate all of the above by eye.
