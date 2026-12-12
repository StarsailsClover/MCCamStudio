# MCCamStudio

A Minecraft **world / animation studio that runs in the browser**. Load a real save, put a skinned
character in it, frame a shot, export H.264 — no server, no ffmpeg, no Java at runtime.

The shell is a Blender 4.x impression: splittable areas, per-area headers, F3 operator search, drag-to-scrub
number fields, G/R modal transforms, a dope sheet with draggable keyframes.

The world is not a mock-up: it is a vanilla-generated Anvil region package, read straight out of the
`.mca` byte arrays, meshed on the main thread and drawn by a single scene that shares one depth buffer
between terrain and character — on **WebGPU**, with WebGL2 as the fallback.

![Studio](docs/assets/ui.png)

```bash
npm i
npm run dev            # http://localhost:5173
npm run build          # static bundle in dist/
```

Debug hooks for headless capture: `window.__cam(az, el, dist)`, `window.__char(x, y, z, yaw)`,
`window.__fog(near, far)`, `window.__world()`, `window.__sec(s)`, `window.__exportB64()`.

## What works today (v26.2.0-alpha.58)

- **Real save → real geometry.** Region files are parsed (header table, zlib chunk, NBT), sections become a
  6-face-culled mesh with per-corner AO, one VAO per chunk. Radius 4 on the bundled save:
  **65 chunks / 186,363 quads / 46.9 MB VRAM** (props + water included), load **1.8 s**, mesh **2.9 s**, light **0.16 s** (SwiftShader, no GPU).
- **Baked vanilla atlas.** `blocks.json` + `atlas.png` are generated from the client jar by
  `mcworld/build-assets.mjs` (1,152 blocks / 882 textures, 16 px tiles, half-pixel inset). Cross models
  (grass, flowers, crops) are tagged `cross: true` and drawn as two diagonal quads — otherwise meadows are
  bare green carpet.
- **Character in the scene.** Same skin decoder as the old meme generator, geometry extracted into
  `src/lib/charGeom.js`, drawn with a head pivot so pitch/yaw are animatable. `public/skins/character.png`
  is the default (the *Dissociate* character from TNPmeme); `Steve` maps to the synthetic test skin and
  `debug` to a colour grid, `?hide=minecraft:cornflower` (or `?hide=cross`) drops geometry for debugging.
- **Base-layer hole fill.** A vanilla skin's base layer is opaque by construction; a transparent texel
  there is a hole you see *through*. The shipped `character.png` leaves the right arm's back half
  unpainted (two of four columns) and its overlay is empty on the arms, so from behind you look straight
  into the hollow box — reported as "my right arm's texture is broken". `bleedBaseLayer` (inside
  `decodeSkin`) flood-fills every transparent cell in `BASE_RECTS` from its nearest painted neighbour:
  64 holes (rarm 24, larm 24, body+legs 16) go to 0. Overlay rects are never touched — a transparent
  texel there means "no shell here", not a hole. `holeCount()` / `__holes()` read the texture that is
  actually on screen, so the regression is a number (`hole-test`, 17 cases), not a screenshot verdict.
- **HUDStudio asset workspace.** The eighth workspace indexes all **572 GUI PNGs / 55 mcmeta / 48 nine-slice**
  extracted from the 26.4 client jar: HUD 84, container 155, widget 135, misc 198, plus 41 status-effect icons. Integer-scale pixel preview,
  checker/dark/light backdrops, nine-slice stretch preview, animated sprite playback, live hotbar/hearts/food/XP
  composition, and 28 container layouts with 18 px slot overlays. Selected assets or a full category can be
  exported as a vanilla resource-pack zip (PNG + `.mcmeta`), and the composition / nine-slice definition can be
  exported as JSON. A 4:3 overlay preview composes the real Boss bar, status-effect column, Toast, locator bar, tooltip, player
  list, jump bar and spectator hotbar sprites with eight independent toggles. The H3.8 creative inventory opens as a 320×240 Screen layer: 14 tabs, 5×9 palette,
  9-slot hotbar, search field, scrollbar and an Inventory tab with the real skin doll; palette items can be dragged into
  the hotbar, and that remains a preview-only sample.
- **Blender-style N sidebar and area corners.** `N` opens a 252px sidebar with 条目 / 工具 / 视图 tabs: live character transform, active tool and snapping, camera/lens and overlay switches. Drag the left edge to resize it. Every area now has a Blender corner grip: drag it out to split, Ctrl/⌘-drag to join.
- **Split tangents.** A keyframe used to carry one `tan`, so the approach and the exit always shared a
  slope — "accelerate, then stop dead" needed a throwaway extra key. `tanIn`/`tanOut` now pin the two arms
  separately (`tan` is still read as "both", so every cached track keeps its exact shape). The curve
  editor draws each arm on its own slope, the key square gets a halo when the two differ, dragging the
  left dot edits only the incoming segment, and a `←in | out→` readout plus a 两侧同值 button sit next to
  the numeric field (`tangent-split-test`, 23 cases).
- **Export length aligned to whole loops.** An action is written as one loop; 1.5 loops cuts the take
  mid-air. `alignToLoops()` rounds up to the next whole loop, guards the float case and clamps to the
  60 s export ceiling; the export panel has a 对齐整循环 button with a `4.00s × 2 = 8.00s` readout
  (`loop-align-test`, 12 cases).
- **Action preview inside the unified shell.** Until now `/` could only sway the head: the full pose
  pipeline lived in `world.html`. `lib/preview.js` is that pipeline as a pure function — `previewAt(id, t)`
  returns `{pose, face}` (idle breathing + the action track, auto blink and gaze always on) — and the
  shell feeds it per frame. Time is locked to the frame while an action is selected, so scrubbing is
  deterministic and the same frame always evaluates the same pose. The export path (`poseAt`) uses the
  same function, because a viewport that waves and an MP4 that stands still is worse than no action at
  all.
- **And edit it.** 复制为可编辑 clones the built-in action into a real track (`state/anim.js`, same shape as
  the world page: `{duration, loop, keys:[{t,pose,face}]}`), so `editor.js`'s writers and `timeline.js`'s
  evaluator are reused as-is — the shell has no second track implementation. Scrubbing moves "which key
  am I editing" to the nearest one, so a bone slider always writes to a frame you can see; 打关键帧
  inserts one. Two traps worth remembering: selecting an action has to update both the dropdown state
  and the pose source (only the former means nothing moves), and the idle breathing is still merged on
  top of the track, so a key value of 0.9 reads back as ~0.88 (`shell-anim`, 21 cases).
- **Brows as a channel.** An 8×8 face has two information sources (eyes and mouth), and "angry" and
  "sad" are the *same* mouth arc — only the brows separate them. `brow` (−1 angry · +1 worried) and
  `browH` (0..1 raised) paint one row of skin above the eyes (not touching them — a bar glued to the
  eyeball reads as an eye socket): angry drops the inner end and lifts the outer,
  worried does the opposite, `browH` lifts the whole line one row. Colour is derived from the skin
  (15% skin average + 85% of the outline, itself at 85%) rather than hardcoded. At 0/0 nothing is painted, so a skin that
  already has brows keeps them (`brow-test`, 21 cases, incl. "never touch the eye row"). Two new
  presets — 生气 and 惊讶 — come with it.
- **Two tracking tiers.** `pose_landmarker_lite` (5.6 MB) stays the default; `pose_landmarker_full`
  (9.4 MB) is now localised next to it and selectable in the video-tracking panel — better on small
  figures, side-on shots and crouches. Both `.task` files ship in `public/models`, because
  `storage.googleapis.com` is unreachable from China; the CDN entry is only a fallback when the local
  file is missing. The choice is remembered in `localStorage`, and switching tiers rebuilds the
  `PoseLandmarker` (`track-tier-test`, 13 cases + 6 UI assertions in `pose-video`).
- **Contact shadow.** A per-frame quad that follows the ground under the feet, clamped across step-downs so
  it does not hang off a cliff.
- **Native action track.** A tracked video becomes a keyframe track on the world stage: a native dock reuses
  the same curve editor as the animation workspace, with a channel list, stage playhead, scrubbing and Space
  playback. `ui:assert` guards the dock height, channel count and seek behaviour.
- **Sky + fog.** Full-screen gradient rebuilt from the camera basis (horizon → zenith + sun glow); fog is
  tied to the load radius so the world edge never shows up as a cut plane. As of alpha.40 the sun direction
  and both endpoint colours come from one `skyAt(hour)` table, so `?time=18` gives a sunset and the studio
  shares the same sky shader.
- **Light + props.** `light.js` bakes sky and block light with BFS (emissive table + translucent damping);
  `props.js` plants a tree and torches around spawn. Terrain vertices grow to 11 floats
  (`sky*16+blk`), and both backends unpack them into separate sky / warm block-light curves.
  `?light=off` / `?props=off` give A/B controls.
- **Water pass.** Water is split out of the terrain into a translucent pass (`waterQuads`), drawn last
  without depth writes; lava stays skipped so a surface pool cannot swallow the meadow.
- **Clouds.** `clouds.js` bakes a 128×128 tileable block-noise texture; the backends sample it with
  REPEAT + nearest and intersect the view ray with the y=192 plane in the fragment shader, so clouds are
  geometry-free and never clip at the far plane. `?clouds=off` disables them; View → Overlay → Clouds toggles them live.
- **Studio mode.** View → 摄影棚（无世界） (or `?world=off`) skips the save and draws a 1-unit ring floor
  with eight fading grid lines and a centre accent, keeping the contact shadow under the feet.
- **Unified shell merged.** `index.html` boots the seven-workspace Blender-style shell. The **世界** workspace
  now mounts a native `WorldScene` stage (orbit camera, load / reload, time of day, teleport, skin, PNG);
  video tracking, voice, BVH import, 30/60 fps export and structure pasting live in the same shell.
  The old `world.html` is no longer supported or linked; it is kept only as a frozen
  engine-test harness and is not part of the default production build. Use
  `npm run build:legacy` only when an old engine script needs it. See
  `docs/LEGACY.zh-CN.md` for the retired-entry policy.
- **Item resource pack.** A voxel block exports as a `.zip` with `pack.mcmeta`, an `item_model` entry,
  per-face baked textures and a model, ready for `resourcepacks/`; `npm run item:pack` checks the zip
  structure and CRC.
- **Voxel item engine.** Blocks now render as 16³ vertex-coloured voxel shells (`catalog` / `voxelize` /
  `mesh` / `pick`), while the 47 curated sprites keep the quad renderer. `?block=minecraft:stone`
  opens any block; hovering reports voxel coordinates.
- **World workspace (native stage).** A seventh tab owns its own `WorldScene` and canvas: backend picker,
  radius load, day cycle, X/Y/Z teleport, skin apply/upload, orbit camera, current-frame PNG and BVH import.
  **Enter 操控** attaches the shared player controller in-place: WASD / sprint / sneak, mouse-look, dig/attack/place,
  hotbar keys and wheel, with a crosshair, dig meter and 9-slot hotbar over the stage; **E** opens the native 176×166 inventory screen (`InventoryScreen` + `inventoryLayout` + `skinDoll`), pauses the controller and releases pointer lock, then E/Esc resumes. Leaving disposes every listener.
  WebGPU device loss falls back to WebGL2 by remounting the canvas. Video tracking, voice, 30/60 fps export
  and structure paste are native. The old WorldApp page is frozen and unsupported.
- **Entity workspace.** A sixth workspace renders the real humanoid rig (head / body / arms / legs, 42 quads)
  with box UVs, seven animation clips, a scrubber, an AI demo and the full 26.4 gear stack: 8 armor materials,
  trims with 18 patterns, leather dye and the leather overlay pass; zombie / skeleton / villager / player
  have their own 64×64 skins. Drag to orbit, wheel to zoom; `?armor=diamond&trim=gold&pattern=coast` deep-links
  a dressed character.
- **Frame budget on the status bar.** Clicking `帧 P50 / P95 ms` opens the last 240 raw frame intervals,
  with 16.7 / 33.3 ms budget lines, a P50 rule and max — spikes are visible, not averaged away.
  `npm run perf:check` plays 4 s and compares timeline advance (29.1 fps of 30) against frame timing.
- **One registry for every command.** New capabilities are entries in `ops` (`src/App.jsx`); the top bar,
  the viewport header and F3 search all read the same table, with ✓ state carried by `checked`.
  F3 groups the full table by menu, puts the last five executed on top, and highlights the match.
  Fixed on the way: `.topbar { overflow: hidden }` used to clip dropdowns into invisibility.
- **Item picker with groups.** 47 items bucketed into recent / blocks / tools / food / materials / misc,
  searchable by name or id, ↑↓ + Enter, last six kept in `localStorage`. Fixed on the way:
  `.area-hd { overflow: hidden }` clipped the picker to its search row.
- **Struct rail with real thumbnails.** Six NBT samples bucketed into 建筑 / 遗迹 / 构件, each row
  carrying a 76px render (not a screenshot), plus a contact sheet export — `npm run struct:sheet`
  writes 1152×820 / 411 KB in 0.7 s.
- **In-page H.264.** `encodeCanvas` → WebCodecs + `mp4-muxer`. 1280×960 @ 30 fps, 10 s clip = **11.1 MB**,
  ~190 s of encode on SwiftShader (~17 fps). The encoder, not the renderer, is the bottleneck.

![Clouds](docs/assets/clouds.png)

![Meadow](docs/assets/frame-meadow.png)

Studio mode (`?world=off`) and the 18:00 sky (`?time=18`):

![Studio](docs/assets/studio.png)
![Sunset](docs/assets/studio-sunset.png)

## The editor shell: Blender's grammar, not its code

Blender is GPL; none of its source is here. What is borrowed is the *layout language* — the conventions that
make an editor feel like an editor:

- **Areas are a binary tree.** Each editor is a leaf, `split(dir, a, b)` a node, one child pinned in pixels
  and the other taking the remainder (`src/state/layout.js`). Split, join and drag the 5 px seam to resize;
  double-click a header (or Ctrl+Space) to maximize. Maximizing only flips styles on the existing DOM, so the
  canvas is never remounted and the world is not rebuilt.
- **One header per area**, 26 px: editor-type switcher on the left, area menu on the right, everything the
  editor needs in between.
- **F3 opens operator search** over the same op table the menus are built from — type to filter, ↑↓ / Enter / Esc.
- **Number fields drag to change, click to type.** The one interaction every Blender user tries first.
- **G / R are modal transforms**: move the character in the screen plane, rotate its yaw; LMB confirms,
  RMB or Esc cancels, with the hint in the status bar.
- **Timeline / dope sheet**: frame ruler, one lane per channel (azimuth, elevation, distance, yaw), draggable
  diamonds, a playhead, scrub anywhere. Space plays, ←→ steps, I keys the frame, Alt+I removes the key.
- **Camera passepartout**: the viewport and the render share one camera and one vertical FOV and differ only
  in aspect, so the rendered frame is a centred crop of the viewport — no second projection matrix. Outside the
  frame is dimmed, the corner carries `1280 x 960`, and the 90% safe area follows the frame instead of the viewport.
- **Icons are Lucide** (`lucide-react`, 13–15 px, 1.7 stroke) so the chrome has a single drawing hand.
- **Palette is a 4-step ladder** — topbar `#191919` < area header `#222` < editor body `#2d2d2d` < widget
  `#383838`, 1 px hard edges, near-zero radii, `#4772b3` for selection. The exact greys are eyeballed; the
  *ladder* is what makes it read as Blender.

## The mark

`src/brand/mark.js` is a mathematical reconstruction of the **NDBlockConnect** avatar, not a trace. Its 21
outline vertices turned out to be the pairwise intersections of twelve lines — six verticals
(x = −124.5, −90.5, −29, 0, 36, 124.5) and a family of ±5/8 diagonals — so the path is *emitted from
parameters* and scales to any size. `node scripts/brand-check.mjs` rasterises the result at 460 px, decodes
the reference PNG and reports **IoU 0.9795** (area 30,681 px² vs 30,820, −0.45 %); the only disagreement
left is the 1 px antialiasing rim. The mark ships as the favicon (`public/brand/mccs-mark.svg`), as the
17 px topbar logo, and as `docs/assets/brand/ndbc-460.png` for comparison.

![NDBlockConnect mark · reference vs replica](docs/assets/brand/compare.png)

## ItemStudio: from client.jar to usable icons

The topbar has a fourth workspace, **物品** (Items): the whole area is an item editor. It reads the real
thing — `scripts/items-build.mjs` opens client.jar, merges models along their `parent` chain, copies the
textures verbatim and normalises geometry to one block = 1.0, baking 47 items / 58 textures into a 16 KB
`items.json`.

![ItemStudio](docs/assets/itemstudio.png)

The area header also carries **物品编辑 / 方块编辑**: those mount the full
`src/item/ItemStudio.jsx` inside the shell (catalog, brush, layers, cube state picker, pottery patterns,
library, pack export). Its CSS is scoped under `.mccs-studio`, so the standalone pages and the shell no
longer fight over `:root`/`body`. The embedded editor picks stone in cube mode and a diamond sword in item
mode on first open, so the viewport is never a blank rectangle.

![CubeStudio embedded in the workbench](docs/assets/cube-editor.png)

Items get their own renderer (`src/item/render.js`, ~300 lines): orthographic camera, transparent
background, per-face shading. The world renderer assumes chunks, one atlas, fog and perspective; forcing
items through it would corrupt both. Three things worth remembering:

- **One VBO for every quad**, drawn in per-texture ranges. One VBO per group with global indices leaves
  every group after the first reading garbage — cubes collapse into two sheets of paper.
- **Export renders into an offscreen FBO**, never the on-screen canvas: resizing `canvas.width` resets the
  WebGL context, and batch exports lose the device.
- **UVs come from each face's (u, v) axes**, not from pairing "vertex 1 with UV 1". The latter rotates every
  block 180° — grass ends up on the bottom edge.

Icon mode uses the model's own `display.gui` (`rot 30/225 · scale 0.625`, X outside Y), and face shading
follows Minecraft's old table (top 1.0 / N-S 0.8 / E-W 0.6 / bottom 0.5) evaluated in object space, because
the light is baked into the faces and must not swing with the camera.

![Item icons](docs/assets/item-icons.png)

```bash
npm run items:build -- --jar=/path/to/client.jar   # re-bake the assets
npm run items:icons                                # export 64 px icons
```

Design notes and the roadmap (Blockbench models, biome tint, full pack export) live in
[`docs/ITEMSTUDIO.zh-CN.md`](docs/ITEMSTUDIO.zh-CN.md).

## Animation workspace: dope sheet + curves

The third workspace treats camera motion as something you cut: viewport and right column on top,
and underneath a horizontal split — dope sheet on the left (600 px wide, frame ruler plus one lane per
channel), curve editor on the right. Both are views over the same `shot` state, so an edit in either one
shows up in the other immediately.

![Animation workspace](docs/assets/anim.png)

- **Each of the four channels owns a colour**: azimuth `#7fa8e8`, elevation `#7dc9a4`, distance `#e0b25f`,
  yaw `#cf8fd0`. Diamonds in the dope sheet and dots in the graph share it, so you never re-match names
  between the two panels.
- **Curves are normalised per channel**: distance is 6.8–11.5 m, azimuth is −3.3–3.3 rad; sharing one axis
  would flatten both into lines along the floor. Each curve stretches to full height by its own `min/max`,
  the active channel is opaque with its range labelled, the other three sit at 26 % as reference. Click a
  chip to switch channels, `Alt+click` to toggle one on or off.
- **Dragging a key edits frame and value together**: writing only the value can land on an existing key at
  the same frame and silently swallow it, so `editKey(shot, ch, from, to, v)` takes the old frame number,
  removes that key first, then inserts the new one.
- **Double-click empty space to add a key; select and press Delete; `Alt+click` to delete outright.**
  Selection draws a thicker white ring, `Esc` clears it. All three were verified against the real DOM —
  `Delete` originally did nothing because the crosshair `<line>` sat on top of the key dots and ate the
  `pointerdown`; decorative SVG elements are all `pointer-events: none` now.
- **Three interpolation modes**: smooth (smoothstep, the default, soft starts and stops), linear (constant
  speed, for camera moves), constant (steps, for stop motion). Per-segment modes live in `shot.easings[id]`
  and `evalTrack(keys, f, mode)` reads them; segments without an entry stay smooth.
- **Multi-select is first class**: `Shift+drag` on empty space rubber-bands a whole patch of keys, `Shift+click`
  adds or removes one, and dragging any selected key moves the group. Vertical travel is a percentage of each
  channel's range, so all four curves rise level on screen. Landing on an occupied frame is first-come-first-served,
  and the group is written back through `moveKeys` (strip the old frames, then insert the new ones) — issuing
  single `editKey` calls would eat each other's keys. `Ctrl+C / Ctrl+V` pastes at the playhead, keeping relative
  frame offsets.
- **Bezier**: switch to `Bezier` and the selected key grows white control points on either side — Blender's
  F-curve handles. Horizontally a handle is clamped inside its own segment so it cannot flip behind a neighbour;
  vertically it is free. Unset handles default to a third of the segment, close to smooth but bendable. Evaluation
  solves "frame → parameter t" by bisection (there is no closed form); the curve is sampled every 2 px, so the
  error is invisible.
- **Auto-clamped tangents**: with the toggle on, each key's handles come from the slope between its neighbours, and
  local extrema flatten to horizontal — otherwise peaks and troughs overshoot before turning back. Dragging one
  handle mirrors the other side along the same slope, so acceleration stays continuous across every key. The
  `自动切线` chip switches back to hard handles for comparison, and a side you dragged by hand always wins.
- **F frames the selection, Home frames everything**: `F` pulls the time axis onto the selected keys with 15 %
  headroom, `Home` takes it back to all keys — the same muscle memory as Blender's Frame Selected / Frame All.
- **The ruler thins itself out**: at least 34 px per label, spacing picked from 10 / 15 / 30 / 60 / 120, so
  180 frames never collapse into `170180`.
- **Range is editable and looping can be turned off**: two number fields set start and end; the loop toggle
  is what sends the last frame back to the first.

```bash
SWIFTSHADER=1 node scripts/ui-shot.mjs out/anim.png 1440 900 --workspace=动画
```

## Structure editor: real NBT, samples and a generator

The fifth workspace reads vanilla structure files: `public/struct/*.nbt` goes through
`parseStructure` → `buildStructMesh` → `StructRenderer` and shares the decoded `blocks.min.json` plus the atlas with the
world, so palette, face shading and AO cannot drift apart.

![Structure editor](docs/assets/struct.png)

- **Sample rail plus canvas**: samples and their sizes on the left; drag to orbit, wheel to zoom, `F` to reset.
- **The generator is the same pipeline**: trees grown from a species and a seed take the exact same `paint`
  path as parsed NBT, so you can audition shapes without writing a file first.
- **Missing materials are loud**: blocks absent from the palette render magenta and are counted in the header
  as "N kinds without material" — magenta is not art, it is a bug report.
- **Assets moved with the merge**: `public/world/{blocks.min.json,atlas.png}` now come from the structure line —
  1,268 blocks, 512×528 atlas — which is what makes glass panes, wall torches and stair variants correct.
  The world itself is unchanged (180,621 quads).

The panel follows [`docs/UI.zh-CN.md`](docs/UI.zh-CN.md): a 26 px area header (title / controls / readouts) over a
rail + canvas body, using `.btn` / `.sel` / `NumberField` / `IconButton` rather than one-off styles. The spec is
enforced, not just written down — `npm run ui:audit` walks every workspace and measures header control heights,
icon sizes and corner radii, exiting 1 on any deviation. It caught two real bugs this round: the outliner's eye
icon was being squeezed to 5 px by flex, and the auto-key status dot used an 8 px radius.

## Architecture

```
src/App.jsx           editor orchestrator: engine + shot + UI state + op table + shortcuts
src/app/useEngine.js  canvas, backend choice, world load, render loop (pose fed per frame)
src/state/layout.js   area binary tree: split / join / resize / workspaces
src/state/shot.js     four keyframe channels + per-segment easing + editable keys
src/ui/*.jsx          AreaTree, Viewport, Outliner, Properties, Timeline, Graph, Item, Struct, TopBar, Search …
src/assets/blocks.js  asset layer: blocks.min.json (v2, decoded) + atlas + geometry conventions
src/struct/*.js       structure NBT parse, variant spin, mesh, WebGL2 renderer, tree generator
src/brand/mark.js     NDBlockConnect mark, reconstructed from line intersections
src/world/nbt.js      NBT reader (TAG_*, big-endian)
src/world/region.js   .mca header + chunk inflate → NBT tree → palette/ids per section
src/world/blocks.js   compatibility shim → re-exports src/assets/blocks.js
src/world/mesher.js   chunk → interleaved buffer (10 floats: pos3 uv2 shade alpha tint3)
src/world/world.js    chunk map, block lookup, height query, spawn picking
src/world/scene.js    camera, matrices, frustum culling, contact shadow (backend-agnostic)
src/world/backends/webgpu.js  WGSL pipelines, 4× MSAA, 320-byte UBO
src/world/backends/gl2.js     GLSL ES 3.0 pipelines (fallback)
src/world/backends/index.js   probe + auto selection (`?gpu=`)
src/lib/charGeom.js   skin pixels → 8-float character mesh (pos3 uv2 shade part overlay)
src/lib/encode.js     canvas → VideoFrame → VideoEncoder → mp4-muxer
```

## Renderers: WebGPU first, WebGL2 fallback

Both backends consume the *same* interleaved buffers and the same scene code — only the draw layer is
swapped (`src/world/backends/`). The side panel shows the live backend, the adapter string and a
capability probe; `?gpu=webgpu|webgl2|auto` (persisted in `localStorage`) forces one for debugging.

| | WebGPU | WebGL2 |
|---|---|---|
| Pipeline | WGSL, 4× MSAA resolve to the swapchain | GLSL ES 3.0, `antialias: true` |
| Uniforms | one 320-byte UBO, offsets hand-aligned to the WGSL struct | per-program `uniformMatrix4fv` |
| Depth | `depth24plus`, `depthBias -2 / slope -4` on the contact shadow | `DEPTH_TEST` + `polygonOffset(-2, -4)` |
| Export | canvas → 2D blit → `VideoFrame` | canvas → `VideoFrame` |
| Fallback | if `navigator.gpu` or the adapter is missing | always available |

Measured on an Intel Iris Xe (D3D12), 1280×960, radius 4 (65 chunks / 180,621 quads): **~174 fps preview,
2 s export in 4.8 s**. The cloud box has no GPU, so it exercises the WebGL2 path under SwiftShader.

![WebGPU backend](docs/assets/backend-webgpu.png)

## Two machines, one branch

Development alternates between a Windows desktop (`D:\Workspace\01-Active\MCCamStudio`) and a headless
Linux box; GitHub `v26.1` is the source of truth.

```bash
node scripts/sync.mjs push "feat(world): ..."   # commit + rebase pull + push
node scripts/sync.mjs pull                      # hard reset to origin/v26.1, npm install if the lockfile moved
node scripts/sync.mjs status

npm run capture:gpu    # out/world-webgpu.{mp4,png}
npm run capture:gl     # out/world-gl2.{mp4,png}
npm run mc:ref -- <instance> ref/x.png   # reference frame through mdl (MCDebugLauncher)
```

See [`docs/DEV.md`](docs/DEV.md) for the full workflow, the mdl command surface and the porting gotchas.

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
- **Uniform locations must be cached per program.** Keying by name alone made every pipeline reuse the
  first program's locations: terrain and character vanished, only the sky and the contact shadow survived.
- **UBO offsets must match the WGSL struct byte-for-byte.** Writing `fog.x` into `eye.w` (204 instead of
  208) turns fog into `smoothstep(56, 0, d)` and veils the whole frame in white.
- **A WebGPU canvas is not always readable in the same task.** The encoder blits to a 2D canvas before
  `VideoFrame`, otherwise it encodes the previous frame.
- **One canvas, one context type.** A failed `getContext('webgpu')` poisons the canvas; the app remounts a
  fresh `<canvas>` to fall back to WebGL2.
- **A 2-component pan buffer indexed with `[2]` silently NaN'd the camera.** `pan[2]` is `undefined`, the
  eye position became NaN, the sky still drew (it only needs the basis) and the terrain vanished. The
  screen-space pan is now resolved to world axes inside the pose function, where `az`/`el` are known.
- **Maximizing an area must not remount the canvas.** Tearing the subtree down swaps the DOM node, which
  means a new GL context and a full world reload. Hiding the off-path panes with `display:none` keeps the
  same node and the same scene.
- **One canvas, one 3D viewport.** The engine owns a single context, so the area-type menu greys out a second
  `3D 视口` instead of handing you a dead black rectangle.
- **`desynchronized: true` flips `VideoFrame(canvas)`.** The low-latency WebGL2 canvas was read back
  bottom-up: the MP4 exported upside down at a third of the expected bitrate. Removed.

## Checks

- `npm run ui:assert` — 15 个区域的冒烟断言：八个工作区 + 性能 / 操作表 / 动作轨道 / 物品选择器 / 结构样本条 / 内嵌编辑器
- `npm run check` — 先 `vite build`，再 ui:audit → ui:assert → anim:center → export-check，任一不合格退出码 1
- `npm run ui:audit` — 按 `docs/UI.zh-CN.md` 的尺寸表量真实 DOM，偏差即退出码 1
- `npm run anim:check` — 0–180 帧运镜端到端校验：曲线姿态 vs 渲染姿态、逐帧遮幅对照图
- `npm run anim:center` — 每帧差分测角色质心，偏离画面中心 >8px 即失败
- `npm run export:check` — 页内导出成片后用 ffprobe 验编码/帧数/时长，并抽帧对静帧算 RMSE
- `npm run perf:check` — 播放 4 秒，比对时间轴推进率与渲染帧时间分位
- `npm run struct:sheet` — 六个结构样本 → `out/struct-sheet.png`（1152×820）
- `npm run item:sheet` — 47 个物品 → `out/item-sheet.png`（1024×996，8 列带名字）
- `npm run item:pack` — 草方块 → `out/item-pack.zip`（原版 `item_model` 资源包，校验 zip / CRC）

## Notes

- The bundled save (`public/world/region/*.mca`, 7.9 MB) is a vanilla 26.4 world generated with a stock
  `server.jar`; the atlas is baked from the matching client jar. Both are Mojang assets — swap them for
  your own if you redistribute.
- Character and terrain share one context, so terrain occludes the character correctly. Terrain does not
  cast shadows (no shadow map yet) — only the character has a contact blob.
- Versioning: `v{YY}.{Major}-Alpha {N}`. The unified editor lives on `ui/workbench`; the world / studio
  pages live on `v26.1`. The rehearsal for merging them is in [`docs/MERGE-PLAN.zh-CN.md`](docs/MERGE-PLAN.zh-CN.md).

MIT. The `GitHub@StarsailsClover` watermark marks the origin of the source files.
