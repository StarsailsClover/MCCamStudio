# MCCamStudio

A Minecraft **world / animation studio that runs in the browser**. Load a real save, put a skinned
character in it, frame a shot, export H.264 — no server, no ffmpeg, no Java at runtime.

The world is not a mock-up: it is a vanilla-generated Anvil region package, read straight out of the
`.mca` byte arrays, meshed on the main thread and drawn by **one** WebGL2 context that shares a depth
buffer between terrain and character.

![Studio](docs/assets/ui.png)

```bash
npm i
npm run dev            # http://localhost:5173
npm run build          # static bundle in dist/
```

Debug hooks for headless capture: `window.__cam(az, el, dist)`, `window.__char(x, y, z, yaw)`,
`window.__fog(near, far)`, `window.__world()`, `window.__sec(s)`, `window.__exportB64()`.

## What works today (v26.1.0-alpha.1)

- **Real save → real geometry.** Region files are parsed (header table, zlib chunk, NBT), sections become a
  6-face-culled mesh with per-corner AO, one VAO per chunk. Radius 4 on the bundled save:
  **65 chunks / 180,621 quads / 41.3 MB VRAM**, load **1.9 s**, mesh **4.3 s** (SwiftShader, no GPU).
- **Baked vanilla atlas.** `blocks.json` + `atlas.png` are generated from the client jar by
  `mcworld/build-assets.mjs` (1,152 blocks / 882 textures, 16 px tiles, half-pixel inset). Cross models
  (grass, flowers, crops) are tagged `cross: true` and drawn as two diagonal quads — otherwise meadows are
  bare green carpet.
- **Character in the scene.** Same skin decoder as the old meme generator, geometry extracted into
  `src/lib/charGeom.js`, drawn with a head pivot so pitch/yaw are animatable.
- **Contact shadow.** A per-frame quad that follows the ground under the feet, clamped across step-downs so
  it does not hang off a cliff.
- **Sky + fog.** Full-screen gradient rebuilt from the camera basis (horizon → zenith + sun glow); fog is
  tied to the load radius so the world edge never shows up as a cut plane.
- **In-page H.264.** `encodeCanvas` → WebCodecs + `mp4-muxer`. 1280×960 @ 30 fps, 10 s clip = **11.1 MB**,
  ~190 s of encode on SwiftShader (~17 fps). The encoder, not the renderer, is the bottleneck.

![Meadow](docs/assets/frame-meadow.png)

## Architecture

```
src/world/nbt.js      NBT reader (TAG_*, big-endian)
src/world/region.js   .mca header + chunk inflate → NBT tree → palette/ids per section
src/world/blocks.js   atlas + blocks.json → material table, tint rules, transparent/cross sets
src/world/mesher.js   chunk → interleaved buffer (10 floats: pos3 uv2 shade alpha tint3)
src/world/world.js    chunk map, block lookup, height query, spawn picking
src/world/scene.js    WebGL2: sky, terrain, shadow, character, fog, frustum culling
src/lib/charGeom.js   skin pixels → 8-float character mesh (pos3 uv2 shade part overlay)
src/lib/encode.js     canvas → VideoFrame → VideoEncoder → mp4-muxer
```

## Gotchas that cost real time

- **26.x save format.** Sections only carry `block_states` and `biomes` — there is no `Light` array, so
  lighting is face shading × corner AO and nothing else. Root `Status` became lowercase `status`, and the
  overworld lives under `dimensions/minecraft/overworld/region/`, not `world/region/`.
- **`|grass|` eats `grass_block`.** A substring regex for transparent blocks makes the grass block itself
  translucent: it stops occluding neighbours and `topSolid()` never finds it. Whitelist plants explicitly.
- **Only the top face of a grass block is tinted.** Tinting the whole material paints the dirt sides green.
  Split into `TOP_TINT` (up face) and `ALL_TINT` (leaves, water, plants).
- **Cross models need the baker.** Cubes were baked, plants were skipped, so the world looked like a golf
  course. A rotated-Y model is now recorded as `cross` and the mesher emits the two 45° planes.
- **Network skin sources lie.** `mc-heads.net/skin/Steve` and `crafatar` both return a *greyscale* texture
  for the canonical UUID (RGB 0 became opaque black → an all-black character). Ship a local PNG.
- **World edge reads as a cut plane.** Fog far ≈ load radius, otherwise the last ring of chunks shows as a
  wall against the sky.

## Notes

- The bundled save (`public/world/region/*.mca`, 7.9 MB) is a vanilla 26.4 world generated with a stock
  `server.jar`; the atlas is baked from the matching client jar. Both are Mojang assets — swap them for
  your own if you redistribute.
- Character and terrain share one context, so terrain occludes the character correctly. Terrain does not
  cast shadows (no shadow map yet) — only the character has a contact blob.
- Versioning: `v{YY}.{Major}-Alpha {N}`, one branch per major.

MIT. The `GitHub@StarsailsClover` watermark marks the origin of the source files.
