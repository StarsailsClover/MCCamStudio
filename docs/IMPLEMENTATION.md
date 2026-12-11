# Implementation notes

Companion to the README. Numbers below were measured on this build (SwiftShader, no GPU), not estimated.
<!--  GitHub@StarsailsClover -->

## Module map

| File | Responsibility |
|---|---|
| `src/world/nbt.js` | Big-endian NBT reader: TAG_End…TAG_Long_Array, compound/list recursion, no zlib |
| `src/world/region.js` | `.mca` 4 KiB header table → chunk inflate → NBT tree → per-section `palette` + packed `ids` |
| `src/world/blocks.js` | `atlas.png` + decoded `blocks.min.json` → material table; `TRANSPARENT`, `CROSS`, `TOP_TINT`, `ALL_TINT` rules |
| `src/world/mesher.js` | Chunk → interleaved `Float32Array`; 6-face culling, per-corner AO, cross quads, tint per face |
| `src/world/world.js` | Chunk map, `blockNameAtWorld`, memoised `topSolid`, `findSpawn` scoring |
| `src/world/scene.js` | Backend-agnostic scene: camera, matrices, sky basis, frustum culling, contact-shadow quad |
| `src/world/backends/webgpu.js` | WGSL pipelines (terrain/char/sky/shadow), 4× MSAA, 640-byte UBO, dynamic shadow buffer |
| `src/world/backends/gl2.js` | GLSL ES 3.0 pipelines, per-program uniform cache, `polygonOffset` shadow |
| `src/world/backends/index.js` | Capability probe, `?gpu=` preference, auto selection with canvas remount on failure |
| `src/world/palette.js` | Sky / zenith / sun constants shared by both shading languages |
| `src/lib/charGeom.js` | Skin pixels → character mesh (pos3, uv2, shade, bone, overlay); bone index per part |
| `src/lib/pose.js` | Six rigid joints: pivots, parent links, per-bone matrices, idle motion |
| `src/lib/blink.js` | Blink schedule: smoothstep close-hold-open, staggered eye pairs |
| `src/lib/gaze.js` | Gaze: slow sweep + monocular steps + tremor |
| `src/lib/face.js` | Expression atlas: iris-free base (`blank`, iris cells swapped for sclera), iris repainted per frame at the gaze offset, then lid blend by closure |
| `src/lib/eyePair.js` | Eye-screen geometry: socket (sclera + lids) / iris (iris + pupil + highlight) / shutter, vertices `pos3 nor3 col3`; all colours sampled from the current skin |
| `src/lib/skin.js` | Skin decode / padding |
| `src/lib/encode.js` | `canvas` → `VideoFrame` → `VideoEncoder` → `mp4-muxer` |
| `src/App.jsx` | Panel state, preview loop, export, debug hooks |

## Measured

Radius 4 on the bundled save (`public/world/region/*.mca`, 4 files, 7.9 MB):

| Metric | SwiftShader (cloud, WebGL2) | Intel Iris Xe (local, WebGPU) |
|---|---|---|
| Chunks loaded | 65 | 65 |
| Quads | 180,621 | 180,621 |
| Vertex memory | 41.3 MB | 41.3 MB |
| Region parse + NBT | 1.3–2.0 s | 0.9–1.1 s |
| Mesh + upload | 4.0–4.9 s | 3.3–3.6 s |
| Frame rate, preview | 55–60 fps (small canvas) | ~174 fps @ 1280×960, headless |
| Export 10 s @ 1280×960 / 30 fps | 11.1 MB, ~190 s (≈17 fps) | — |
| Export 2 s @ 1280×960 / 30 fps | 38 s (extrapolated from the 10 s run) | 4.8–5.4 s |

The encoder, not the renderer, is the bottleneck on the cloud box; on a real GPU the export is limited by
the MSAA resolve plus the 2D blit per frame.

Vertex layout, terrain: 10 floats (`pos3 uv2 shade alpha tint3`, stride 40). Character: 8 floats
(`pos3 uv2 shade bone overlay`, stride 32) — the fifth float is a bone index into `uBones[6]`.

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

**7. Uniform locations were cached across programs.** The WebGL2 refactor cached `getUniformLocation`
by `name` only; every program then reused the first program's locations, `uVP`/`uModel` went nowhere and
terrain plus character disappeared while the sky and the shadow quad still drew. The cache is now a
`WeakMap<program, Map<name, loc>>`.

**8. The WebGPU UBO was misaligned.** `fog.x` was written at float index 51 (`eye.w`, byte 204) instead
of 52 (byte 208), so the shader read `fog = (56.3, 0)`; `smoothstep` with reversed edges returned ≈0.92
at ten blocks and the whole frame was veiled in fog colour. Offsets are now documented next to the WGSL
struct and written as `u[52] = fog[0]; u[53] = fog[1]`.

**9. WebGPU canvas + `VideoFrame` can encode a stale frame.** Presentation is not part of the rendering
task, so the encoder first blits the canvas into a 2D canvas (`encodeCanvas(..., { blit: true })`).

**10. One canvas, one context type.** A failed `getContext('webgpu')` cannot be undone, so `App` remounts
a fresh `<canvas>` (React `key`) before retrying with WebGL2. `StrictMode` was removed for the same
reason: its double-mounted effect fought over the same context.

**11. `desynchronized: true` produced an upside-down MP4.** With a low-latency WebGL2 canvas,
`VideoFrame(canvas)` reads rows bottom-up, so `world-gl2.mp4` decoded flipped (and at 1.3 MB / 6 s
instead of 5.2 MB). Dropping the context option restores both orientation and bitrate. WebGPU never hit
this because its frames go through a 2D blit.

## Backend layer

`WorldScene` owns everything that is not a draw call (camera, `vp`, sky basis, frustum culling, shadow
vertex generation, model and bone matrices) and hands one frame state object to a backend:

```
{ W, H, vp, eye, fog, sky:{right,up,fwd,tan,aspect}, chunks, shadow, model, bones, t }
```

`bones` is a 6×16 column-major `Float32Array`, already multiplied down the parent chain. Both backends
just upload it verbatim and index it from the per-vertex bone id — `u.bones[i]` in WGSL, `uBones[i]`
in GLSL.

- WebGPU: 4× MSAA colour + `depth24plus`, resolve to `bgra8unorm`; sky pipeline uses `depthCompare:
  'always'` and `depthWriteEnabled: false`; the contact shadow uses `depthBias: -2`,
  `depthBiasSlopeScale: -4`; vertex layouts mirror the GL strides (40 / 32 / 20 bytes) so both backends
  read the same `Float32Array`s.
- WebGL2: unchanged geometry path, `polygonOffset(-2, -4)` for the shadow.

Capability probe (`src/world/backends/index.js`) reports the WebGPU adapter vendor/architecture/features
and the WebGL2 unmasked renderer, limits and extension count; the panel prints it as JSON.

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
