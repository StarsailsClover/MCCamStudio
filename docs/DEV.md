# Development workflow (desktop + cloud)

MCCamStudio is developed on two machines and synced through GitHub `v26.1`. Both run the same
commands; only the browser differs.

| | Local | Cloud |
|---|---|---|
| OS | Windows 11 (`ZC的STRIKE6`) | Linux |
| Repo | `D:\Workspace\01-Active\MCCamStudio` | `/home/user/Doubao/chats/38459484614393602/mcskin-studio` |
| GPU | Intel Iris Xe (Gen-12LP) | none — Chromium + SwiftShader |
| Browser for capture | Edge / Chrome (`scripts/capture.mjs` auto-detects) | `/usr/local/bin/chromium` |
| Renderer that actually runs | **WebGPU** (WebGL2 also works, ANGLE/D3D11) | **WebGL2** (no `navigator.gpu` → auto-fallback) |

## Renderer selection

- `?gpu=auto|webgpu|webgl2` on the URL, persisted in `localStorage['mccam.backend']`.
- `auto` tries WebGPU first, then WebGL2. A WebGPU init failure cannot fall back on the same canvas
  (one canvas = one context type), so the app remounts a fresh `<canvas>` for the fallback.
- The side panel shows the live backend, the adapter string and a capability probe (adapter
  features/limits for WebGPU, unmasked renderer/limits/extensions for WebGL2).
- `window.__backend()` returns `{ name, info, caps, prefer }` for headless checks.
- Some environments hand out an adapter and a device that is lost on the first submit (headless Linux
  with SwiftShader does exactly this). `WebGpuBackend.init()` therefore runs a smoke test right after
  `configure` — empty `submit()` + `onSubmittedWorkDone()` with a 4 s timeout — and throws if it fails,
  so `auto` falls back to WebGL2 at the canvas mount instead of hanging mid-load. A `scene.render`
  throw during the RAF loop is caught too: the app switches to WebGL2 on a fresh canvas.

## Commands

```bash
npm run dev                 # vite dev server
npm run build               # dist/
npm run capture             # headless MP4 + still, auto backend
npm run capture:gpu         # force WebGPU   → out/world-webgpu.{mp4,png}
npm run capture:gl          # force WebGL2   → out/world-gl2.{mp4,png}
node scripts/capture.mjs out/x.mp4 6 out/x.png --gpu=webgpu
SWIFTSHADER=1 node scripts/capture.mjs out/x.mp4 6   # software rendering (cloud)
```

`capture.mjs` starts a static server over `dist/`, waits for `window.__world().stats`, prints the
backend/adapter, exports through the in-page encoder and writes the MP4.

The panel no longer pulls the region files on mount, so the hook `window.__load()` is what presses
「载入」 for a headless run. It has to wait, though: at the moment the hook is installed the scene does
not exist yet (WebGPU is still awaiting adapter/device), and `load()` would return silently on a null
`sceneRef` — the script then sits on `stats === false` until it times out with no clue why. So `__load`
now polls `sceneRef` for up to 30 s and throws `scene 未就绪` instead of doing nothing, `capture.mjs`
also waits for `window.__mccam.scene` before calling it, and it re-checks `stats` after the wait.

## mdl (MCDebugLauncher) integration

`mdl` 26.6.0-alpha.3 is on PATH on the Windows box. It is the reference-frame source: launch a real
instance, then screenshot the game window to compare against our renderer.

```bash
mdl help                                  # command surface
mdl list                                  # 98 instances on this machine
mdl launch <instance> --detach --agent --wait-ready
mdl game status <instance> --format json  # in-world state via Despotes
mdl game screenshot <instance> -o ref/x.png
npm run mc:ref -- <instance> ref/x.png    # same thing, one shot
npm run mc:doctor                         # environment health check
```

The first launch of `openlumin-fabric-26.1.2` downloads ~4,750 vanilla assets (a few minutes, one-off),
after which `--detach` comes up. Caveat measured: that instance draws its GUI as coloured blocks (an
incomplete resource pack) and its spawn point sits in lava, so entering the world kills the player. The
screenshot path itself works (`wgc`, 856×519), but that frame is useless as a vanilla reference — use a
clean vanilla instance for lighting comparisons.

## Syncing between the two machines

`scripts/sync.mjs` keeps GitHub as the single source of truth; it never prints or stores credentials
(Windows uses the credential manager, the cloud remote already carries its own token).

```bash
node scripts/sync.mjs push "feat(world): ..."   # commit + rebase pull + push
node scripts/sync.mjs pull                      # reset --hard origin/v26.1 + npm install if lockfile changed
node scripts/sync.mjs status                    # what is ahead/behind
```

Artifacts that must be visible from a phone (stills, short clips) go to `docs/assets/` (committed) and
are additionally uploaded to the CDN when they are part of a report.

## Measured on this machine (Intel Iris Xe, 1280×960)

| Backend | Preview | 2 s export (60 frames) | Notes |
|---|---|---|---|
| WebGPU (D3D12) | ~174 fps | 4.8–5.4 s | 4× MSAA, `bgra8unorm` swapchain |
| WebGL2 (ANGLE D3D11) | ~7 fps in headless probe* | 2.9 s | `preserveDrawingBuffer` costs; headless compositor throttles rAF |
| WebGPU, 6 s day cycle (180 frames) | ~175 fps | 12.4 s | one pinned camera, `?day=2&time=6` |
| WebGL2 + SwiftShader, same take (cloud) | — | 236.7 s | 240 frames, ~1 fps: software rasteriser |

\* headless `requestAnimationFrame` is throttled when nothing forces frames — the fps readout in a
headless window is not meaningful. Use a headed window for real numbers.

## Lighting: one grid, no shader changes

`src/world/light.js` bakes two `Uint8Array`s over the loaded bounding box (sky + block, 0..15) and the
mesher folds the result into the vertex `shade` float — so neither backend needed a new attribute or a
lightmap texture, and `tools` that read the mesh (probes, exporters) see it for free.

- **Skylight:** every cell above the column's top opaque block starts at 15; a six-way BFS floods from the
  first air cell under it with `-1` per step (`-2` through water/ice/leaves). Caves and overhangs darken,
  the surface stays 15.
- **Block light:** seeds from an emissive table (torch 14, lantern/glowstone/lava/campfire 15, …), same BFS.
- **Sampling:** per face, `lightAt(front cell)` × per-corner AO × face shade. The character samples at
  `feet + 1` and gets it through `u.charl` (UBO float 76 — the 320-byte block had exactly four spare floats).
- **Curve:** `0.16 + 0.84 * (l/15)^1.8`. Pure vanilla would put level 0 at ~0.05, which reads as black in a
  video; the floor is lifted so caves stay legible.
- **Cost:** 220 ms for 65 chunks (2.6 M cells); nothing at render time. `?light=off` skips it for A/B.

### Sun direction on the faces

The baked vertex `shade` is per-axis only (top 1.0, sides 0.8/0.6), so a 6:00 frame and a 12:00 frame differ
in overall sky light but not in *which* wall is lit. `scene.render` now hands the backends
`sunShade = sunShade * atm.sunUp`, and the terrain/character fragment shaders multiply by

```
k = 1 + 0.30 * (n.x * sun.x + n.z * sun.z)    // character: 0.18
```

- The normal comes from `cross(dFdx(w), dFdy(w))` on the interpolated world position, then flipped to face
  the eye — terrain only draws front faces, so this is the outward normal without a new vertex attribute
  and without touching either vertex layout.
- Only the **horizontal** component is used. Top faces stay exactly as baked (`n.xz = 0`), so changing the
  hour never shifts overall exposure; only east/west/north/south walls trade brightness. At noon the sun is
  overhead (`sun.xz ≈ 0`) and the term vanishes, at dawn/dusk it is the strongest.
- `atm.sunUp` fades the whole term to zero once the sun sets, so the moon position cannot light the walls.
- `?sunshade=off` pins it to zero for A/B stills. WebGPU reads the amount from `u.skyc.w` (the last spare
  float in the 720-byte UBO), WebGL2 gets it as `uSunShade` / `uSunDir`.
- Cost measured on the local Iris Xe at the meadow camera: **184 fps** median (was ~175), i.e. inside noise.

## Fluids are not blocks

`minecraft:water` never made it into `blocks.json`: the baker walks block *models*, and fluids have none.
So `palette.of('minecraft:water')` returns `-1` and every water block was silently skipped — lakes read as
empty pits with floating seagrass. `mesher.js` now builds water itself, as a separate vertex list:

- top face at **14/16** height (vanilla surface level), no top face when a water block sits above;
- faces culled against water *and* opaque solids, so a lake interior is one surface, not a cube farm;
- 0.78 alpha, tint `[0.25, 0.46, 0.89]`, per-face shade 1.00 top / 0.82 N-S / 0.70 W-E;
- UV is the sentinel **(-1, -1)**. Both fragment shaders branch on `uv.x < 0.0`: use the flat tint and skip
  the atlas sample entirely — no white pixel needed in the atlas, no extra pipeline;
- drawn as a **second pass** after opaque terrain, depth writes off (WebGL2 `depthMask(false)`), which
  keeps sorting trivial and lets the character stand in water without popping;
- fluid fragments use **0.55× fog** instead of 0.9× — otherwise a lake 30 blocks out turns white against
  the sky-coloured fog and the water reads as snow.

Bundled save at radius 4: 29 chunks carry water, 5,343 quads, +1.2 MB of vertex data.

## Two light channels in one float

The baker already produced two arrays (`sky`, `blk`); the renderer used to take `max()` of them and lose the
distinction. Now each vertex carries **one extra float**: `p = sky * 16 + block` (0…255, exact in float32).
The vertex layout went 40 → 44 bytes (`aLight` at offset 40), which takes the bundled save from 42.6 MB to 46.8 MB of vertex data, and both fragment shaders decode it:

```glsl
float s15 = floor(p / 16.0);       // not floor(p / 16.0 + 0.5)!
float b15 = p - s15 * 16.0;
```

The `+ 0.5` looks harmless and is a trap: `sky = 15, block = 8` packs to `248`, and `248/16 + 0.5 = 16.0`
rounds *up* to 16, which makes `b15 = -8` and `pow(-0.53, 1.8)` → `NaN` → a pitch-black character. Plain
integer division is correct because `block < 16` guarantees `p/16 ∈ [sky, sky+1)`.

Each channel gets the same curve (`0.16 + 0.84·(l/15)^1.8`), luminance is `max(sky, block)`, and the warm
tint `(1.0, 0.86, 0.67)` is mixed in by `clamp((b - s) / 0.6, 0, 1) * 0.85` — so sunlit grass stays neutral
white, a torch-lit cave floor goes gold, and a leaf-shaded lawn keeps its cold sky light.

## Props: blocks written before the bake

`src/world/props.js` mutates the voxel data directly (`section.pal` + `section.ids`) and must run **before**
`buildLight`, otherwise the new blocks are invisible to the flood fill. One oak (5 log + two canopy layers,
corners trimmed) and four torches; `?props=off|tree|torches` toggles them. Watch out: `pal`/`ids` are the
decoder's own layout (`Uint16Array` ids, `(y*16+z)*16+x`), so write through `setBlock` rather than poking
indices by hand.

## Clouds are a plane, not geometry

The cloud deck lives at **y = 192** and is drawn as a full-screen pass immediately after the sky, before the
terrain, with depth writes off and depth compare `always`:

- each fragment reconstructs its view ray from the same basis the sky uses (`right/up/fwd` + `tan`, `aspect`),
  then intersects the plane: `t = (192 - eye.y) / d.y`; a ray with `d.y < 0.02` is dropped, which is what
  produces the cloud horizon line without any fog masking;
- the hit point is converted into cloud texture space: `wxz / 1536 + (t * 0.0016, 0)` — one texture repeat is
  1536 blocks, so one 128-px texel is **12 blocks**, the same order as a vanilla cloud cell. The texture is
  NEAREST + REPEAT so the edges stay stepped like the original;
- alpha is `fade * 0.9` with `fade = 1 - smoothstep(620, 1500, dist)`, colour `(0.97, 0.975, 1.0)` — the far
  deck dissolves into the sky instead of ending on a rim;
- the texture is generated once in `src/world/clouds.js`: three tileable value-noise octaves (6/12/24 cells)
  over a 128×128 grid, alpha `255` above a 0.52 threshold, `0` below. No vanilla asset is needed, so the deck
  is ours to license.

Why not boxes: a real 4-block-thick cloud layer would need tens of thousands of boxes out to the fade radius,
and the camera sits 120 blocks below it — the parallax you would gain is invisible, the draw cost is not.
Cost measured on SwiftShader: the meadow shot drops from ~5 fps to ~4 fps at 1280×960.

## v2 blocks need the block-level texture

`blocks.min.json` v2 packs every face as `[geomId, texId]`, which collapses the duplicated stair and door
quads. Cross-shaped blocks have no faces at all — a tuft of grass is two quads built from the block's one
default texture — so their texture never enters the face pass. Forgetting to register it left `o.x`
undefined, `palette.uv(undefined)` fell back to the whole atlas, and every tuft in the meadow rendered the
entire 512×544 sheet smeared across the plant. Cross textures are now registered before packing; if a
plant ever looks like a rainbow, check `b.x` first.

## Time of day is a table, not a curve

One number — the hour, 0…24 — drives everything that used to be a shader constant. `src/world/sky.js` is
the only place that knows what a given hour looks like:

- **Sun arc.** `θ = (hour - 6) / 12 · π`, direction `(cosθ·cos AZ, sinθ, cosθ·sin AZ)` with `AZ = 0.83`
  (47.6°). That plane was chosen so the old fixed `SUN` vector `(0.42, 0.78, 0.46)` sits on it at
  09:25 — day shots look the same as before the feature landed.
- **Colour.** A 12-entry table of `[hour, horizon, zenith]` pairs, linearly interpolated, then handed to
  both backends as `skyh.xyz` / `skyz.xyz`. Fog colour *is* the horizon colour, and so is the GL clear
  colour, so nothing can peek through a seam.
- **`dayL`.** `smoothstep(-0.10, 0.30, sin θ)` — 0 at night, 1 in full sun, smooth across the two
  twilight hours. It scales the **sky channel only** (`skyK = 0.22 + 0.78·dayL`) inside `lightMix`, so
  caves and torch pools keep their contrast at midnight instead of being dimmed by the same factor.
  Packed light itself is untouched: no rebake when you drag the slider.
- **Sunset glow.** `sunset = 1 - |sinθ| / 0.22` tints the cloud colour toward `(0.98, 0.70, 0.55)` and
  turns the sun-disc glow from `(1.0, 0.92, 0.72)` to `(1.0, 0.45, 0.18)`; the disc itself is multiplied
  by `smoothstep(-0.05, 0.04, sun.y)` so it disappears when it sets.
- **Night is blue, not just dark.** `lightMix` returns a `vec3` now: the warm term is unchanged, and a cool
  term `(0.74, 0.84, 1.15)` is mixed in with `(1 - dayL) · (1 - w)`, where `w` is the block-light weight —
  moonlight lands on the open meadow, torch light stays gold.

Cost: three more `vec4` slots in the UBO (640 → 688 bytes) and one `uniform` set per pass; there is no
per-frame CPU work beyond the table lookup.

**Day cycle.** `?day=<hours per second>` advances the clock from `hourBase` along the *shot* clock:
`hour = hourBase + t · rate`, computed per frame from the same `t` the camera and the pose use. The
preview loop and `encodeCanvas` both start their clock at 0, so the exported clip sweeps the arc from
`hourBase`; pinning it to `performance.now()` would make the take unrepeatable. The rate lives on the
scene, the hour does **not**: an early version wrote the swept hour back to `this.hour`, and since the
preview loop and the export loop are two different clocks, each overwrote the other — the clip came out
frozen at one hour. Derive it, don't store it. The checkbox sets the rate to 1.5 h/s (16 s per day).

## Gotchas found while porting

- **Uniform cache must be per program.** Keying `getUniformLocation` by name alone made every program
  share the first program's locations: terrain and character silently disappeared, only the sky and
  the shadow quad survived.
- **UBO offsets must match the WGSL struct byte-for-byte.** Writing `fog.x` into `eye.w` (offset 204
  instead of 208) produced `smoothstep(56, 0, d)` and a 90 % fog veil over the whole frame.
- **WebGPU canvas + `VideoFrame`.** The presented frame is not guaranteed inside the same task, so the
  encoder blits through a 2D canvas first (`encodeCanvas(..., { blit: true })`).
- **One canvas, one context type.** Failed `getContext('webgpu')` poisons the canvas for WebGL2.
- **`blocks.json` has no fluids.** Water/`flowing_water` are absent because they have no block model; they
  must be meshed by hand (see above) or they vanish without an error.
- **`desynchronized: true` flips `VideoFrame(canvas)`.** A low-latency WebGL2 canvas is read back
  bottom-up by `VideoFrame`: the exported MP4 came out upside down (and at a third of the bitrate).
  The context no longer asks for `desynchronized`.

## Mobs ride the character pipeline

A vanilla zombie is not a different renderer, just a different mesh. `src/world/mobs.js` bakes
`textures/entity/{zombie,skeleton,zombie/husk,zombie/drowned}.png` from `client.jar` into one 128×128
atlas (`scripts/bake-entity.mjs`, four 64-px cells, 2×2), then emits the **same 8-float vertex layout**
the character uses: `pos3, uv2, shade, bone, overlay`. Both backends therefore draw a mob with `progC`
and the same 32-byte stride — no new program, no new attribute set.

- **Coordinates.** `buildRig(rigFor(kind))` hands back vanilla `ModelPart` corners: y-down, 1/16 block,
  feet at y = 24. Bone matrices carry the flip, the 0.9375 scale and the 1.5-block lift, exactly like
  `mobBones` does, so geometry and bones never disagree about where the model root is.
- **Rest pose is baked, not animated in**. A zombie's arms are the model rotated −90° about the shoulder;
  doing that in `buildMobGeometry` means the vertices already point forward and `mobBones` starts at 0.
  Pose values passed through `__mob(..., pose)` are therefore *deltas* from the rest pose.
- **Bend must be zeroed.** `uBend` is a leftover uniform from the character pass: mob arms sit below
  `BEND_POINT.arm`, so an inherited bend folds the whole arm around a joint that is not on the mob.
  The GL2 mob loop sets `uBend = 0` before drawing; WebGPU gets a fresh 720 B UBO per mob slot.
- **Old skins are 64×32.** The skeleton sheet predates the 64×64 layout: it is copied 1:1 into the top of
  its cell and all UVs stay normalised to 64, so the lower half of the cell is simply unused.
- **Facing.** `yaw = 0` puts the model's front at −z, i.e. away from a camera that sits at +z; a mob that
  should look at the lens needs `yaw = π`. `__mob(kind, x, y, z, yaw, pose)` returns the new count.

## One shadow per body, one gait per rig

The blob shadow used to be a single 30-float quad uploaded once at startup. It is now a small pool:
`shadowData()` writes the character at offset 0 and every mob after it, so a scene with three zombies
draws four quads from one buffer. Both backends grow the buffer (GL2 `bufferData` past `shCap`, WebGPU
`destroy` + recreate) and draw `shadow.length / 5` vertices, which keeps the character-only case free.

`mobAnimPose(kind, anim, t)` adds a walk cycle on top of whatever pose the caller passed. `anim` is
`{ walk: blocks per second, phase }`; the function returns **delta** angles in degrees, so a mob that
already has its arms baked forward only needs the small residual swing. Zombies and skeletons swing legs
±34° and arms ±18°, husks and drowned reuse the zombie branch.

The creeper is the first rig that is not a humanoid, and it fits the existing six-bone UBO: `head`,
`body` and four legs mapped onto `rarm / larm / rleg / lleg`. Bone indices carry no meaning — what has
to line up is the **pivot**, so `MOB_KINDS.creeper.pivot` overrides the humanoid table and each leg is
bound to the bone whose pivot sits on that leg. Diagonal legs share a phase, as in vanilla: front-left
travels with back-right. The UBO stays at 720 B, no offset moves.

`scene.mobGeomOf(kind)` rebuilds a rig without touching the GPU, which is how the four-leg pivots were
checked against the model before trusting a screenshot.

## Walking on a path

`__walk(kind, [[x,z], …], speed, { loop, snap, y, pose })` gives a mob a polyline. The position is a
pure function of the scene clock — `d = speed · (t − start)`, wrapped by the path's cumulative length —
so the same `?time=` always yields the same frame and an export cannot drift. `start` defaults to the
moment the mob is created; without that a page that has been open for 40 s would drop the mob straight
at the last vertex.

Heading is sampled 0.35 blocks ahead (and 0.35 behind once a `loop: false` walk is clamped at the end),
so corners turn without storing any per-mob state. `snap: true` (the default) puts the mob on the
highest solid block of its column, which is what lets a path walk up stairs. Legs stay in step with
distance because the cycle is driven by `walk = speed`: 4.2 rad per block, one stride per 1.5 blocks.

## Three one-shot clips: attack, hurt, death

A walk loops; a clip does not. A track in `WORLD_CLIPS` is `[[t, degrees], …]` on a bone name
(`head/body/rarm/larm/rleg/lleg`), and the angle is an offset from the rest pose. `sampleHold` pins the
last key instead of wrapping like the gait does, so a dead mob does not get back up.

`attack` (0.55 s) is a body lunge: `body` 0 → −9° → 4° → 0, head dipping with it, arms adding 6°. The
first version raised the arm by −55° and looked like surrender — a zombie's arms are already baked
pointing forward, so raising them reads as a salute.

`hurt` (0.4 s) is the mirror image: `body` +14°, `head` +18°, both arms −22°.

`death` (0.9 s) adds a `tip` track (`[[0,0],[0.12,−6],[0.35,12],[0.9,88]]`, radians). It never touches
the UBO; it multiplies the model matrix: `model = trs(pos, yaw) · pivotRot([0,0,0], tip)`. The pivot is
the origin at the feet, so the body really falls over its own feet instead of leaning in place.

`scene.setClip(i, name, at, phase)` takes `at` for a start time on the scene clock (`t − at` becomes the
local time), or `phase` (0..1) to pin one exact moment — that is what makes a still verifiable, since the
same phase always renders the same frame. `__clip(i, name, at, phase)` is the debug entry point.

Hurt also carries two tracks that never touch a bone: `push` (blocks) and `flash` (0..1). `push` shoves the
mob 0.24 blocks backwards and is written back into the frame the sampler just produced — shadows read that
same `mobFrame`, so the shadow retreats with the body instead of needing a second code path. That write
had a trap: `MOBS_SAMPLE` used to `return m` unchanged for a mob with no path, so every frame pushed the
same object again and a standing mob drifted away. It now returns a shallow copy.

`flash` needs no shader change. A reddened copy of the atlas is baked at upload (`r*0.8+92`, green and blue
scaled to 0.55); while a mob flashes, WebGL2 just swaps `bindTexture` and WebGPU swaps in `bgRed` — same
slot, same UBO, different texture view. Zero uniform changes, the UBO stays at 720 B.

## A brain for the world: wander, notice, chase, strike

`src/world/brain.js` is a small state machine with four jobs: wander when alone, charge once the target is
in sight, strike at arm's length, and for a creeper, fuse instead. What separates it from the demo AI in
`entity/ai.js` is that the movement is real world movement — it has to stand on blocks and it has to be
pinnable to a frame.

Pinning works by stepping at a fixed 1/30 s from the moment the mob was spawned up to `t`, with all state
living in `mob.brainState`: the same `t` always yields the same result. `b.t0` stores the scene clock at
spawn — without it, a mob dropped into a page that has been running for ten seconds charges the camera the
instant it appears (which is exactly what the first capture showed).

- Wander headings come from `hash01(seed + t)`, never `Math.random`; otherwise two frames of the same
  moment would disagree.
- At arm's length a normal mob strikes on a `cooldown`; a creeper sets `fuse = 1.4` and, when it burns
  out, `gone = true` — the scene filters it out of `mobFrame`, which drops its shadow too.
- The gait is not a second system: `anim = { walk: 1, phase: accumulated − t·4.2 }`, and `mobAnimPose`
  recovers exactly the phase that matches the distance travelled.

Debug hooks: `__agent(kind, x, z, {sight, speed, hp, cooldown})`, `__hit(i, dmg)`, `__brain(i)`.

## Walking × clips: hold windows

A path and a clip are two separate things, and stacking them exposes a sliding-feet problem: an `attack`
lean while still moving at constant speed reads like ice skating. So a clip can carry `hold: true`;
`setClip` records `{at, len}` into `motion.holds`, and `MOBS_SAMPLE` subtracts **elapsed hold time** from
the path clock. It stays a pure function of `t` — the clock is just paused for a while.

The attack also gets a forward `push` (−0.1 blocks): the chest edges in while the feet stay planted, which
reads as a strike instead of a slide. Hurt's push is positive (0.24 blocks backwards); both use the same
offset track with a different sign and curve.

## The dead stop walking, the creeper swells

Path distance and clips are two independent timelines, so a dead mob kept walking. `MOBS_SAMPLE` now
honours `mt.freeze` and computes distance from `min(t, freeze)`. Before sampling, the scene sets `freeze`
to `clip.at` for every mob whose `clip.name === 'death'` and whose phase is not pinned — the corpse stops
on the block where it died and everything stays a pure function of `t`, so a still never drifts.

`swell` is a creeper priming: a `scale` track from 1 to 1.3 that never touches a bone but multiplies the
model matrix (`trs(pos, yaw, s)`). It grows about the feet, so the model cannot lift off the ground, and it
composes with `tip` for free.

## Face UVs come from a projection, not from the vertex order

`buildRig` hands each face four corners in the order top-right → bottom-right → bottom-left → top-left,
which is not the order a naive `[u0v0, u1v0, u1v1, u0v1]` assignment expects. `buildMobGeometry` used to
do exactly that, which rotated every face by 90°: the zombie's two eyes stacked vertically and the creeper
stopped looking like a creeper. The texture was never wrong — it comes straight out of client.jar.

Everything now goes through `boxUV.faceUV(dir, corners, rect)`: front u runs left, back u runs right, east u
runs +z, west −z, top v runs +z, bottom −z, and v always follows the model's downward y. The world mobs and
the EntityStudio in `entity.html` share that one table.

Shadows went from 0.52 to 0.66 alpha with the edge tightened from `smoothstep(0.05, 0.98, r)` to
`(0.28, 1.0)`: enough contrast to read on grass without turning into a black disc.

## Calibrated against 26.4

Decompiled `client.jar` (26.4, unobfuscated) and compared every constant — see `docs/AUDIT-26.4.md`.
This pass only touched numbers, not structure:

- **Scale**: only the player has `0.9375` (`AvatarRenderer.scale()`); zombies/skeletons/creepers are
  plain 1/16. `mobs.js` now uses `S = 1/16`, the character scales by `0.9375/16` in `scene.js`.
  This also fixed a hidden one: `LIFT`'s `1.5` is exactly the foot at `24/16`, so with 0.9375 mobs
  were floating 0.094 blocks.
- **Shadows**: vanilla uses `super(..., 0.5F)` for player, zombie, skeleton and creeper — all 0.5 now.
- **Gait**: `targetSpeed = min(4d, 1)`, `position += speed`, legs `cos(pos·0.6662)·1.4·speed` —
  2.665 rad per block, amplitude scales with speed and only saturates at 0.25 blocks/tick.
  Vanilla has no body/head side sway, so those two tracks are gone.
- **Zombie arms**: `-π/2.25` = -80° (was baked at -90°); skeleton hangs at 0°.
- **Death**: `fall = sqrt((deathTime-1)/20*1.6)` clamped to 1, rotate 90° about **Z** (side axis),
  flat in 0.675 s. We used to tip backwards about X by 88° with bone tracks — vanilla keeps the
  skeleton still while dying.
- **Hurt flash**: vanilla does `mix(overlayColor.rgb, color.rgb, 0.7)` = 0.7 base + 0.3 pure red,
  keeping detail. The red atlas is now baked with that formula. Dying is red too (`hasRedOverlay`).

Gotcha: `__mob(kind,x,y,z,yaw,pose,anim)` takes seven args — `__mob('zombie',0,1,0,0,{}, {walk:...})`.
An extra `0` shifts `pose` into `anim` and the legs simply never move.
