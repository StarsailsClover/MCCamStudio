# Nether preparation

Goal: shoot a real `DIM-1` save and have it look like vanilla's Nether — red light with no
skylight, near fog, lava seas, bedrock ceiling.

Current state: the loader (`region.js`/`nbt.js`) and the mesher do not care about dimensions —
**give them the right path and blocks come out fine**. Everything missing sits in three layers:
how to light it, how to fill the sky, and how to draw lava.

---

## 0. Getting a `DIM-1` save without a client

The demo save has no `DIM-1`, and nothing here can be signed off without one. The vanilla server
that is already in `mcworld/srv` will generate it, no player needed:

```
java -jar server.jar nogui            # stdin driven, see cmd.in
execute in minecraft:the_nether run forceload add -32 -32 32 32
save-all flush
stop
```

Then copy `world/DIM-1/region/*.mca` next to the overworld regions and point the loader at
`world/DIM-1`. This is the same "generate it with vanilla, then read the file" route the overworld
save came from, so nothing about the geometry is guessed.

## 1. Differences from the overworld, point by point

### 1.1 Data paths
- Overworld `world/region/r.x.z.mca`; Nether `world/DIM-1/region/r.x.z.mca`; End `DIM1`.
- `loadWorld({ base })` already accepts any base; `App.jsx` hard-codes three `r.*` names in
  `DEFAULT_REGIONS`. Lifting `base` into a parameter is **almost free**.
- Height: Nether terrain is 0..127 (empty above), bedrock at y=0..4 and y=123..127. Our section
  table is sparse, so this works — but `topSolid` ("first opaque block from the top down") hits the
  ceiling first, so **`snap` and spawn points jump to the ceiling**. `topSolid` needs a
  search-downwards mode (or a `maxY` cap).

### 1.2 Lighting: skylight must be 0
`light.js` floods 15 down from a heightmap. The Nether has no skylight; that algorithm would flood
everything under the ceiling with daylight.

- Need `buildLight(world, { sky: false, ambient: 0.1 })`: skip the sky flood, record `sky = 0` everywhere.
- Shading computes `charLight = [lightFactor(sky) * atm.skyK, lightFactor(block)]`; with `skyK=0`
  only block light remains and the screen goes **black**. Vanilla gives the Nether
  `ambient_light = 0.1`, so we need a sky-independent floor term (put `ambient` in the UBO, or add a
  constant inside `lightFactor`).
- The emissive table already covers glowstone / lava / magma / shroomlight / soul_torch /
  crying_obsidian, which is enough.

### 1.3 Sky and fog
- No sun, no clouds: `clouds=off` already exists; `sky.js`'s sun direction should not participate.
- Fixed zenith/horizon colour (dark red-brown, around `#330808`), and **no day/night cycle**.
- Fog must be much shorter: vanilla's Nether fog starts around 16 blocks and ends well inside render
  distance, far nearer than the overworld's `[far*0.30, far*0.88]`. Start from `[10, 64]` and tune.
- General cave-shooting problem: indoors the view never reaches the sky, so fog colour should follow
  the nearest occluder. We only have two distance values, which will show up badly in the Nether.

### 1.4 Lava
Lava is an ordinary block in `blocks.min.json` → currently drawn as an **opaque static cube**.

- Needs a `LAVA` pass parallel to `WATER`: `alpha 1`, top face at `0.875`, tint as emissive orange
  (around `#ff8a2a`), `uv=(-1,-1)` flat colour — or an emissive flag so fog does not darken it.
- Lava's brightness should come through vertex `light` (`EMIT.lava = 15` is already in the table)
  rather than a self-lit texture, so the banks get lit.
- Flow direction / surface level (level 0..7) can wait; full 0.875 is fine for wide shots.

### 1.5 Blocks
The 1303 blocks already include netherrack / glowstone / soul_sand / nether_portal / magma / basalt /
crimson / warped / nether_bricks / obsidian / soul_torch, so the model layer needs nothing.

Three to verify:
- **Soul sand**: model height 14/16 (shorter than a full block); if we baked it as a full block the
  player will not sink into it.
- **Nylium**: needs a tint like grass, but the colour is a per-biome constant (two fixed colours).
- **Nether portal**: translucent + emissive. Does the `TRANSPARENT` regex include `_portal`?
  If not, it will render as an opaque block.

### 1.6 Coordinates
We do **not** need the 8:1 overworld↔Nether coordinate mapping (no cross-dimension linking, no
portal travel), but for "same place, two dimensions" comparisons, divide by 8 by hand.

---

## 2. Change list by file

| File | Change |
|---|---|
| `src/world/light.js` | `buildLight(world, opts)` with `sky:false`; `ambient` floor term |
| `src/world/scene.js` | `dimension` parameter `{ sky, ambient, fogNear, fogFar, zenith, horizon, clouds, sun }`; `charLight` falls back to ambient |
| `src/world/mesher.js` | `LAVA` pass (copy of `WATER`: alpha 1, emissive) |
| `src/world/world.js` | `topSolid` search-downwards / `maxY` cap; `loadWorld({ base })` from a parameter |
| `src/WorldApp.jsx` | `?dim=nether` → base `world/DIM-1`, its own default regions (`DEFAULT_REGIONS` is at line 39, mirrored in `src/app/useEngine.js`); a dimension toggle in the UI |
| `src/world/sky.js` | Allow a "no sun" mode returning a fixed zenith colour |
| `src/assets/blocks.js` | Add `_portal` to `TRANSPARENT`; add the non-full-block case for soul sand if needed |

---

## 3. Acceptance

1. **Three stills**: spawn platform (bedrock ceiling and red light), lava sea wide shot (fog and
   emissive lava), fortress corridor (pure block light).
2. **Numeric probe**: the same torch in overworld and Nether should differ only in the skylight term;
   any open Nether position should report `sky === 0`.
3. **Control**: shoot the overworld with the same `__cam` parameters to confirm fog and tint switch
   per dimension rather than globally breaking.

## 4. Risks

- **All black**: `sky=0` with ambient forgotten — ship ambient before turning skylight off.
- **Ceiling clipping**: `topSolid` hits bedrock and the character stands on the ceiling; cap `maxY`
  before testing spawn.
- **Fog too thick**: reusing the overworld fog formula makes the distance mush; end at 64 first, then tune per shot.
- **Opaque portal**: a portal treated as opaque shows a solid purple slab in the doorway and will be
  mistaken for a texture bug.

### Status, 2026-12-12

The vanilla 26.4 server has produced a real `the_nether` area and it is staged in the repo:

- `public/world/nether/region/r.{0,-1}.{0,-1}.mca`, four region files, 18 MB, chunks `-16..15` (1024 chunks).
- Generated with `execute in minecraft:the_nether run forceload add <box>` in four 256-chunk boxes,
  because `ForceLoadCommand` caps one command at 256 chunks (`maximum 256, but specified 1089` when asked for 33×33).
- `forceload` takes **block** coordinates, not chunk coordinates — `-256 -256 256 256` is 32×32 chunks, `-16 -16 16 16` is only 3×3.

`data/minecraft/dimension_type/the_nether.json` (26.4) gives the values the renderer must honour:

| field | value | what it changes here |
| --- | --- | --- |
| `ambient_light` | `0.1` | no sky light; keep a floor on block light |
| `has_skylight` | `false` | `buildLight` must run with `sky:false` |
| `has_ceiling` | `true` | no sky dome, no sun/moon/stars |
| `skybox` | `"none"` | celestial + stars off |
| `has_fixed_time` | `true` | no day/night curve |
| `height` / `min_y` / `logical_height` | `256` / `0` / `128` | section range 0..15 |
| `visual/fog_start_distance` / `fog_end_distance` | `10` / `96` | fog range |
| `visual/sky_light_color` / `sky_light_factor` | `#7a7aff` / `0.0` | sky light contributes nothing |
| `visual/ambient_light_color` | `#302821` | ambient tint |

The nether fog **colour** is not in the dimension type — it is per biome: `worldgen/biome/nether_wastes.json` carries
`minecraft:visual/fog_color: "#330808"`. Our `world.biomes.fogColor(id)` already reads biome fog colours, so the nether
only needs a nether biome bake; nothing in the shader has to change.

Still to do for `?dim=nether`: a dimension parameter for `scene.load` (base `world/nether`, regions from the four files),
celestial/stars off, `buildLight(..., { sky: false })`, the two fog distances above, and a nether biome table.
