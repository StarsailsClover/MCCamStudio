# Implementation notes

Companion to the README. Numbers below were measured on this build (SwiftShader, no GPU), not estimated.
<!--  GitHub@StarsailsClover -->

## Module map

| File | Responsibility |
|---|---|
| `src/world/nbt.js` | Big-endian NBT reader: TAG_End…TAG_Long_Array, compound/list recursion, no zlib |
| `src/world/region.js` | `.mca` 4 KiB header table → chunk inflate → NBT tree → per-section `palette` + packed `ids` |
| `src/world/blocks.js` | `atlas.png` + `blocks.json` → material table; `TRANSPARENT`, `CROSS`, `TOP_TINT`, `ALL_TINT` rules |
| `src/world/mesher.js` | Chunk → interleaved `Float32Array`; 6-face culling, per-corner AO, cross quads, tint per face |
| `src/world/world.js` | Chunk map, `blockNameAtWorld`, memoised `topSolid`, `findSpawn` scoring |
| `src/world/scene.js` | WebGL2: sky gradient, terrain program, shadow program, character program, fog, frustum culling |
| `src/lib/charGeom.js` | Skin pixels → character mesh (pos3, uv2, shade, part, overlay), head pivot |
| `src/lib/skin.js` | Skin decode / padding |
| `src/lib/encode.js` | `canvas` → `VideoFrame` → `VideoEncoder` → `mp4-muxer` |
| `src/App.jsx` | Panel state, preview loop, export, debug hooks |

## Measured

Radius 4 on the bundled save (`public/world/region/*.mca`, 4 files, 7.9 MB):

| Metric | Value |
|---|---|
| Chunks loaded | 65 |
| Quads | 180,621 |
| Vertex memory | 41.3 MB |
| Region parse + NBT | 1.3–2.0 s |
| Mesh + upload | 4.0–4.9 s |
| Export 10 s @ 1280×960 / 30 fps | 11.1 MB, ~190 s (≈17 fps) |
| Frame rate, preview | 55–60 fps |

Vertex layout, terrain: 10 floats (`pos3 uv2 shade alpha tint3`, stride 40). Character: 8 floats
(`pos3 uv2 shade part overlay`, stride 32).

## The bugs that mattered

**1. Transparent regex ate the grass block.** `TRANSPARENT = /grass|.../` matched `minecraft:grass_block`,
so every grass block was blended at 0.85, stopped occluding its neighbours, and `topSolid()` — which skips
transparent blocks — could not find it. Spawn search then reported `grass 0 / dirt 2135`. Fix: list plants
explicitly (`short_grass|tall_grass|fern|...`), never a bare `grass`.

**2. Grass tint leaked onto the sides.** One tint per material painted dirt sides green. The mesher now
takes `mat.tint.top` only on the `up` face and `mat.tint.all` for leaves/water/plants.

**3. Cross models were never baked.** `build-assets.mjs` skipped any model element with a rotation, which
is exactly what `block/cross` uses — so 227 plant blocks had no material and were dropped. They are now
detected (`rotation.axis === 'y'`) and recorded as `{ cross: true, tex }`; the mesher emits two diagonal
quads with the sprite UV and no culling.

**4. Character back faces were black.** Base-layer pixels with `a = 0` were written out as opaque black
(`mix(1.0, c.a, overlay)`), so a skin with a hollow back showed a black slab. Both layers now `discard`
below `a < 0.05`.

**5. The shadow hung over cliffs.** A flat quad at feet height floats in the air at a step-down. Each of
the six vertices now samples `topSolid` under itself, clamped to the centre height when the drop exceeds
0.55 blocks.

**6. The world edge showed as a wall.** Fog was `[0.55·far, far]` with `far = radius·16·0.92`; the last
chunk ring stayed visible. Now `[0.30·far, 0.88·far]` with `far = radius·16`.

## Spawn picking

`findSpawn` walks a ±56 block window and scores every candidate: grass block `+60`, ring openness
(8 directions × radius 3/6/9, counting same-height grass columns) `+2.2` each, distance from centre `−0.5`.
Without the openness term the character was placed on a terrace lip, looking into the void; it now lands on
open meadow. `topSolid` is memoised — the search itself makes ~30 k column queries.

## Known limits

- No `Light` section in 26.x saves → no sky light / block light falloff. Only face shading × AO.
- No shadow map: terrain does not cast shadows, the character only has its contact blob.
- Slabs, stairs, fences and doors are drawn as full cubes (their models are not axis-aligned or are
  multipart); the bundled world barely uses them.
- Biome tint is a single hard-coded grass green, because the palette in the save is not consulted.
