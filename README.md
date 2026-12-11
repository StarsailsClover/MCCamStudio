# MCCamStudio

A Minecraft **world / animation studio that runs in the browser**. Load a real save, put a skinned
character in it, frame a shot, export H.264 — no server, no ffmpeg, no Java at runtime.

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
`window.__fog(near, far)`, `window.__time(hour)`, `window.__world()`, `window.__sec(s)`,
`window.__exportB64()`. `?time=18.2` pins the clock of day.
`node scripts/capture.mjs out/x.mp4 4 out/x.png --cam=1.55,0.72,30` pins the camera for a headless take.

## What works today (v26.1.0-alpha.60)

- **Real save → real geometry.** Region files are parsed (header table, zlib chunk, NBT), sections become a
  6-face-culled mesh with per-corner AO, one VAO per chunk. Radius 4 on the bundled save:
  **65 chunks / 180,621 quads / 46.8 MB VRAM**, load **1.1 s**, mesh **2.9 s** (SwiftShader, no GPU).
- **Baked vanilla atlas.** `blocks.json` + `atlas.png` are generated from the client jar by
  `mcworld/build-assets.mjs` (1,187 blocks / 917 textures, 16 px tiles, half-pixel inset). Cross models
  (grass, flowers, crops) are tagged `cross: true` and drawn as two diagonal quads — otherwise meadows are
  bare green carpet.
- **Character in the scene.** Same skin decoder as the old meme generator, geometry in
  `src/lib/charGeom.js`, skeleton in `src/lib/pose.js`. Six rigid joints (head / torso / arms / legs)
  each rotate about their own pivot, with one level of inheritance (head and arms ride the torso bob);
  the per-vertex bone index indexes straight into the bone-matrix array uploaded per frame — the same
  rigid-bone model Bedrock geometry uses. `idlePose(t)` layers breathing-scale motion on top, and an
  optional **action track** (`src/lib/actions.js`) writes only the delta against the rest pose, so the
  character keeps breathing through a wave or a bow; four presets (wave / nod / look / bow) are picked
  from a dropdown, and a **timeline panel** gives a scrub head, play/pause and the keyframe ticks —
  the preview clock is decoupled from wall time, so a pose can be held and inspected.
  Any preset can be cloned into an editable copy: 18 bone channels, 4 limb **bend** channels and
  4 face channels per keyframe, insert/delete/retime, export-import as `mccam-track/1` JSON.
  Keyframes can be **multi-selected** (Shift-click) and dragged as a block: the whole group moves by one
  delta so the timing between them survives, and the clamp at 0/duration is applied to the group rather
  than to each keyframe — otherwise hitting an edge would pile them onto the same instant and destroy the
  rhythm you were moving.
  Every edit is **undoable** (Ctrl+Z / Ctrl+Shift+Z, 120 steps): the editor only ever produces new immutable
  tracks, so history stores the previous *reference* instead of a reverse operation per channel. Consecutive
  changes carrying the same key (`drag`, `ch:rarm.rx`, `face:blinkL` …) collapse into one step, so a
  60-event drag undoes in one press; the key is cleared on `pointerup`, which is what keeps two separate
  slider drags two steps.
  A selection of two or more keyframes can also be **time-scaled** (×0.5 / ×0.8 / ×1.25 / ×2): the version
  is anchored at the leftmost selected key, so the entry point stays put and only the spacing after it
  changes. Unlike dragging, scaling does *not* snap to the 0.05 s grid — a 3-key ratio survives a
  continuous factor and dies on a snapped one. Growing past the track length is clamped and reported,
  never silently applied by changing `duration`.
  **BVH import** (`src/lib/bvh.js`) parses a mocap take and retargets six joints onto the six bones,
  so a Blender or CMU capture becomes an ordinary track you can then edit; forearms and shins in the
  source are turned into the bend channel instead of being thrown away.
  Each keyframe carries its own **easing** for the segment *leaving* it (`smooth` / `linear` / `in` /
  `out` / `hold` / `spline`). The curve hangs on the left key because animation is written forward in time: once a
  pose is set, the next decision is how to leave it. `hold` freezes until the next keyframe and then
  jumps — the MC-style hard cut — which is the one thing dense keyframes cannot fake. Default stays
  `smooth` (the same smoothstep this file always used), so the ten presets, BVH retargets and video
  mocap tracks all look exactly as before; only keys that deviate carry an `ease` field, and importing
  drops unrecognised values. Timeline keys are shape-coded (rounded = smooth, square = linear, square
  plus a bottom bar = hold, dome up/down = in/out, pill = spline) so the curve can be read without
  clicking.
  **`spline`** is a real cubic through the keys: tangents come from the two neighbours (weighted
  central difference, one-sided at the ends), so the segment keeps its shape when you cut it. Cutting
  a `smooth` segment flattens the tangent at the new key and the curve bulges; cutting a spline one
  moves the curve by 4e-4 rad. To get that, inserting a key into a spline segment pins the tangent of
  the three keys involved into `key.tan` (value/second) — the handle a curve editor would later drag.
  A moved key drops its pinned tangent and goes back to automatic. Splines intentionally overshoot:
  that is the follow-through a hand-keyed Minecraft rig cannot produce. Blink stays on the scalar
  curve — a 0..1 lid should not overshoot.
  Below the track sits a **curve view** for one channel at a time: the sampled value over the whole
  timeline, the keyframe dots, the playhead, and — for the selected key only — a tangent handle.
  It draws what actually plays (`evaluateTrack` samples, not a second interpolation), so a `hold`
  key, a `smooth` flattening and a spline overshoot all look exactly like they will on screen.
  Dragging the square changes that key's value; dragging an end of the handle changes the tangent and
  converts the two adjacent segments to `spline`, because a tangent on a smoothstep segment would
  change nothing and the drag would feel dead. Two number fields repeat the same two edits for when
  dragging is not precise enough (a tangent of 1.25 exactly), and `抬 / 压` offsets the selected keys
  by 0.05 in the current channel — "this crouch is not deep enough" is one sentence, not three drags. Only the selected key has handles: fifty tracked frames
  with fifty handles is a thicket, not a curve.
  A **总览** toggle draws every live channel of the current bone at once, each normalised to its own
  range — radians and block offsets cannot share a value axis, so this view compares *shape and key
  density*, not numbers. Each axis keeps a fixed colour and the legend chips are clickable (colour is
  the only cue for which line is which; a legend you cannot click would be a label, not a control).
  The key dots and tangent handle are suppressed in this mode: they belong to one channel and would
  stack into a thicket.
  Pressing on empty canvas and dragging **boxes a range of keys** in the current channel; grabbing any
  boxed key then moves the whole set, and `抬 / 压` prefers the boxed set over the timeline selection
  ("this stretch is too shallow" is one sentence). The box is kept in a ref as well as state because
  `pointerup` can arrive before the last `setCurveBox` has been committed, and a one-event-stale
  rectangle silently drops the last key you swept over. About a bug that cost a run: the `__curveSel`
  debug hook closed over the first render's empty array, so the feature worked while the test read `[]`
  — hooks must read from a ref, the same lesson as `__clock()` returning a copy.
  A selection can be **copied and pasted** (Ctrl+C / Ctrl+V) at the playhead. The clipboard is pure
  data with offsets relative to the leftmost copied key — absolute times only exist inside one track,
  and a clip has to survive being pasted somewhere else. Pasting onto an occupied instant replaces
  that keyframe (including its curve), and when the block does not fit it slides back as a whole
  instead of squashing, the same rule dragging uses.
  A track can be **saved to a local library** (`src/lib/library.js`, `localStorage` under
  `mccam:library:v1`): name it, and it survives a refresh — which is the whole point, because before
  this the only copy of an hour's work was a React state object and closing the tab lost it. What is
  stored is a `mccam-track/1` document, and reading it back goes through `fromFile()`, so the same
  validation that guards an imported file guards the store: a hand-edited or half-written entry is
  dropped instead of crashing the panel. Same name overwrites (two entries called 「走路」 are
  indistinguishable in a dropdown); the status line says which of the two happened. Loading an entry
  goes through the normal edit path, so it is undoable and the duration slider follows it.
  **Expressions** are two continuous face channels (`mouth` -1…1, `open` 0…1) rather than a set of
  pre-baked face textures: a texture can only hard-cut, and cutting mid-segment makes the whole face
  flick, while two numbers interpolate into "slowly breaks into a smile" and compose (smiling with an
  open mouth). The mouth is rasterised into the 8×8 face by `paintMouthInto`, with the line colour
  taken from the darkest pixel of the face — a hard-coded mouth colour would give itself away the
  moment a different skin loads. Five presets (自然 / 微笑 / 大笑 / 张嘴 / 难过) are just constants
  written into the selected keyframe, so they undo in one step and interpolate like any other channel.
  Two placement rules came out of testing: the mouth sits on rows 13–14 (**not** the bottom two —
  row 15 is the neck, and a collar covers it, leaving a one-pixel smudge on the chin), and it is drawn
  in **both** face paths: the per-frame 2D repaint and the eye-screen mode, where the face texture is
  the iris-free blank and would otherwise never show a mouth at all.
  **Speaking** is head nods, not mouth shapes. `mouth` stays as an *option*, but the technique the
  Blockbuster-era crowd actually uses — and what a viewer reads as "he is talking" — is one dip of the
  head per syllable, with uneven amplitudes and a beat of rest at the commas (`src/lib/speak.js`).
  It is an **additive layer**, like idle breathing: tick 「说话」 and it plays over whatever is loaded
  (built-in action, custom track, BVH, video-tracked), so a clip that had no speech in it can be made
  to talk without touching a key. The layer is deterministic (a hash of the syllable index — same `t`,
  same angle, or preview and export drift apart and nothing can be tested), amplitude jitters 0.35–1×
  so it does not read as a metronome, and ~18 % of syllables are silent so it breathes. Nodes are
  half-waves: the head only ever dips below the base pose and comes back, never above, which leaves a
  small downward DC bias (≈ 0.35 × amplitude) — that is the "head slightly lowered while talking" look,
  and the test pins the ceiling on it. Two ways to keep it: leave the checkbox on (preview only), or
  A **voice clip** can drive the rhythm instead of the synthetic beat: `voice.js` cuts syllables out
  of the waveform (10 ms RMS envelope → runs above a threshold that follows the noise floor and the
  peak, runs closer than 70 ms merged, segments shorter than 35 ms dropped), and the nod follows those
  onsets — one dip per syllable, depth from that syllable's loudness. The threshold is relative
  (`max(floor + 8 dB, peak − 20 dB)`), because a fixed one turns a quiet take into silence and a loud
  take into "every breath is a word". Baking a voice-driven track uses 30 fps rather than 20: a syllable
  is 100–200 ms and 20 fps simply does not sample its peak. Without a clip the layer falls back to the
  synthetic beat, so a character can still "talk" before anyone records anything.
  「烘说话点头」 which resamples the whole track at 20 fps and adds the nod into `head.rx` — after
  that it is ordinary keyframes, so it exports, saves to the library and can be hand-edited. Baking
  bakes the *whole* track, not just the head channel: a pose is a whole in this format, and writing
  only `head` would leave the other bones disagreeing with the original between samples. Baking twice
  doubles the nod — that is what baking means, and the tooltip says so.
  **Time-reverse** flips a selection inside its own span (`t' = lo + hi - t`) and swaps `in` ↔ `out`
  with it — played backwards, an ease-in *is* an ease-out, while `hold` / `linear` / `smooth` are
  self-symmetric. **Mirror left/right** swaps arm and leg pairs and negates `ry` / `rz` / `tx` but not
  `rx` or `bend`: rotation transforms as a pseudovector, so the component along the mirror normal keeps
  its sign — "raise the arm forward" mirrors to "raise it forward", "spread it out" mirrors to the
  other side. Faces are left alone; where the eyes look is not part of the limb pose.
  A span can be **cut out** or **opened up**: 「掐掉区间」 removes the selected span (or 0.5 s from the
  playhead) and pulls everything after it forward, shortening the duration — cutting a dead beat should
  not leave a second of nothing. 「插入 0.5s」 pushes everything at/after the playhead back instead.
  These edit **the timeline, not the values**, which is why they live in `editor.js` as pure functions
  with their own tests. Two boundaries are deliberate: a cut whose two sides would both be empty is
  refused (that is 「删帧」, not a cut), and the frame that crosses the cut loses its pinned `tan`
  (its left neighbour changed, so the tangent is stale and the curve would flick out at the seam).
  **Looping** is a checkbox next to the transport: on, the track wraps; off, it plays once and
  **stops at the end** rather than snapping back to 0 (the clock is told, not just the evaluator —
  `evaluateTrack` already clamped a non-looping track, so without the clock change the playhead
  showed as still running and the pause button looked broken). On a custom track the checkbox writes
  `loop` back into the track, so it survives export and shows up in the library; on a built-in action
  it only affects this preview — `loop` there is part of the preset.
  The track **zooms** (×1 → ×16, with horizontal scroll) and grows a second ruler line. This is not a
  nicety: a video-mocap take produces ~50 keyframes, and in a 287 px panel they sit 5.7 px apart while
  each block is 9 px wide — they physically overlap, so a drag grabs the neighbour and nothing on screen
  says so. Zoom is what makes 50 frames editable at all. Ruler density comes from real pixels per
  second rather than from the duration, and labels are left-aligned to their tick, because a centred
  label gets sliced into "50s" the moment it scrolls past the edge. While playing, the track scrolls
  itself to keep the playhead on screen — above ×4 a four-second track only shows one second at a
  time, so without following you watch the playhead leave the panel.
- **Onion skin.** The frame before and the frame after are drawn as flat ghosts — cool for the past,
  warm for the future — so you can see at a glance whether a pose connects to the next one. Two
  decisions matter here. First, the ghosts are drawn **before** the body and never write depth: the
  opaque body then covers them, leaving only the parts that actually moved. Drawing them afterwards
  (the obvious implementation) blends two nearly identical silhouettes and washes the whole torso in
  purple, which is the purple haze you get from every naive onion skin. Second, the step is a real
  timeline step, not a fixed 0.1 s of wall clock, so ghosts do not depend on frame rate — and the
  step is selectable as 1 / 2 / 3 frames (0.05–0.15 s): one frame judges a cut, three judge the
  arc through a slow move. Ghosts are suppressed while playing — during playback the two neighbours
  blur together into noise. They can also be limited to **one body part** (head / arms / legs / torso):
  the parts you did not pick are collapsed to a point by zeroing their bone matrices (all zeros with
  m33 = 1, so the vertices land on a single degenerate point — this rig is rigid per bone, no blended
  weights, so nothing leaks). Worth knowing when judging a screenshot: the ghosts are drawn *behind*
  the body, so hiding a part that the solid body already covers changes almost nothing on screen —
  at one jump frame, going from full body to arms-only moved 345 pixels out of ~3000 ghost pixels.
  Pick the limb that actually swings out if you want the difference to be obvious.
- **Limb bend (elbow / knee).** The rig is six bones, so a limb is one rigid box — but MC limbs fold
  halfway down, the way Mine-imator's *Bending* does. Each arm and leg carries a `bend` angle; the
  vertex shader folds everything below `BEND_POINT` around that height before the bone matrix is
  applied (`src/lib/bend.js` is the same maths in JS, and it is what the unit tests check). The
  geometry gets a pair of cross-section quads at the fold so the box does not open into a hollow
  shell, one pair pinned above the fold and one below it so each half keeps its own cap.
  Bone count stays six, so poses, actions and both backends needed no structural change. The default
  skin is `public/skins/character.png` (the *Dissociate* character from TNPmeme); `Steve` maps to the
  synthetic test skin and `debug` to a colour grid, `?hide=minecraft:cornflower` (or `?hide=cross`) drops
  geometry for debugging.
- **Video mocap.** Pick a video, get an editable track: BlazePose (MediaPipe Pose Landmarker) runs frame
  by frame in the browser, the 33 keypoints are turned into six bone rotations plus two bend angles
  (`src/lib/poseTrack.js` — a pure function, unit-tested against synthetic keypoints), and the result is an
  ordinary `mccam-track/1` track you can retime and edit like any other. The model ships in
  `public/models/` (5.7 MB) because `storage.googleapis.com` is unreachable from the mainland; the WASM
  runtime is loaded on demand from unpkg with jsdelivr as a fallback, so the 20 MB runtime never touches
  the bundle. GPU delegate falls back to CPU, CDN falls back to the second CDN. Vertical lift is **not**
  recovered — BlazePose puts the origin at the hips, so absolute up/down simply is not in the data.
  Sampling has two paths and picks one per video: **seek** when the file has an index (fast, one decode per
  keyframe), **realtime playback** when it does not — a `MediaRecorder` `.webm` typically never fires
  `seeked`, which used to hang the job silently at 0 %. Every seek carries a 2.5 s timeout, so a video
  without an index costs one timeout and then switches path; `duration === Infinity` is probed by poking
  `currentTime` far past the end. `report.sample` records which path ran, and the button reads 「实时抽帧」
  when it had to play the clip in real time. `mirror` (for footage shot from behind or the side) is a
  checkbox next to the button.
  Realtime sampling waits on `requestVideoFrameCallback` when the browser has it (Chrome does), so a
  frame is grabbed when it is actually presented and its `mediaTime` — not `currentTime` — becomes the
  timestamp; `rAF` is the fallback. Tracking is **cancellable**: an `AbortSignal` goes down through
  `sampleVideo` into both sampling loops, and the button turns into 「取消」 while it runs. Twenty
  seconds of realtime playback with no way out meant one wrong click cost the whole take.
- **Studio floor.** Before a world is loaded the character stands on a studio floor instead of floating in
  sky: a 240-block ground plane with a 1-block grid out to 16 and a coarse 8-block grid beyond that, the
  two axes drawn in the accent blue. The plane's alpha fades to zero between 34 and 112 blocks, so the
  horizon dissolves into the sky rather than ending in a hard edge. Drawn by its own `pos3 + col4`
  pipeline (`src/lib/studio.js` + `draw` in both backends) — deliberately the cheapest shader in the
  project, since axes, bounding boxes and IK targets will all reuse it. The grounding shadow is now built
  even without a world, which is what stops the character from looking pasted on.
- **Baked light.** A per-world light grid: skylight from the heightmap, flooded six-ways with 1/block decay
  (2 in water and leaves), plus block light seeded from torches, lanterns, glowstone, lava, campfires.
  Every face reads the light of the cell it faces, so caves, overhangs and underwater all fall off; the
  character samples light at its feet so it no longer glows in the dark. Sky light and block light are kept
  **separate** and packed into one extra float per vertex (`sky * 16 + block`): the shader takes the brighter
  channel for luminance and adds a warm tint `(1.0, 0.86, 0.67)` where block light wins, so a torch is gold
  and a cave mouth is cold. 65 chunks bake in **~220 ms**, +4 bytes/vertex, `?light=off` A/Bs it.
- **Water.** Fluids have no block model, so `mesher.js` builds them itself: top surface at 14/16 height,
  0.78 alpha, vanilla-ish blue tint, faces culled against water *and* against solids, drawn as a second
  pass after opaque terrain with depth writes off. The shader keys on `uv.x < 0` — a sentinel that means
  "fluid, use the flat tint, skip the atlas" — and gets a milder fog factor so lakes stay blue at range.
  Radius 4 on the bundled save: **29 chunks / 5,343 water quads / +1.2 MB VRAM**.
- **Glass family recovered.** 26.x writes `textures` layers as objects (`{sprite, force_translucent}`); the old
  baker only accepted strings, so `glass` / `glass_pane` and the 17 stained variants vanished from
  `blocks.json` (and therefore from the world). Unwrapping the object and tagging `force_translucent` brings the
  bake to **1,187 blocks / 917 textures, atlas 512×448 → 512×464**; all 1,152 previously baked blocks compare
  face-for-face identical.
- **Face: blinking and gaze.** No 3D eyeballs — the reference footage turns out to be a magnified crop of the
  skin texture, with the pupil sliding inside that crop. So we repaint a 64×64 expression atlas per frame and
  re-upload it (16 KB, negligible). `blink.js` schedules 12 s of blinks (smoothstep close-hold-open, including
  staggered L-then-R pairs); `gaze.js` drives a 6 s sweep plus two monocular steps per cycle plus tremor, and
  gaze also nudges the head, since an MC character has no eye bones and head motion is the only visible cue.
  `face.js` is built around an **iris-free base**: `createFaceRig` swaps the iris cells for sclera colour and
  keeps that as `blank`, then every frame starts from `blank` and paints the iris back as an independent layer
  at the gaze offset. The vacated cells are sclera by construction — no "patch the hole first" step — and a
  static frame is byte-identical to the original skin. Each eye closes over its own iris span, so the nose
  bridge between them is left untouched.
  **Eye screens.** To get vertical travel as well, the iris is lifted off the skin entirely and drawn as a
  pair of independent 3D screens (`src/lib/eyePair.js`) — sclera, lid and iris colours still sample the current
  skin, but the iris is its own geometry, so a per-frame matrix slides it anywhere in the socket instead of
  snapping to the 1-texel grid. The screens hang off the `head` bone and follow head motion; while they are on,
  the face texture switches to the iris-free base, and turns back into the per-frame atlas when they are off.
  **Cost**: eyes grow from a one-texel dot to a 2.05×1.62 screen, so they read more cartoonish than vanilla
  skin — TNPmeme's face looks the same way.
- **Contact shadow.** A per-frame quad that follows the ground under the feet, clamped across step-downs so
  it does not hang off a cliff.
- **Sky + fog.** Full-screen gradient rebuilt from the camera basis (horizon → zenith + sun glow); fog is
  tied to the load radius so the world edge never shows up as a cut plane.
- **Time of day.** `src/world/sky.js` turns one hour value into everything the sky family needs: sun
  direction on a tilted arc (6 → east horizon, 12 → 52° up, 18 → west), horizon/zenith colour from a
  12-entry lookup table, a `dayL` in 0…1, and the cloud tint. Both backends read the same numbers out of
  their uniforms — no shader constant survives. `dayL` also scales the **sky** light channel only
  (`skyK = 0.22 + 0.78 · dayL`), so a torch keeps its reach at midnight and the meadow goes moon-blue;
  fog and clear colour follow the horizon, and the sun disc fades out below the horizon. Drag the 时刻
  slider (or `?time=`) across 24 h without reloading the world; `?day=2` (or the 日夜循环 checkbox) sweeps
  the clock at 2 h/s, driven by the same shot clock the camera uses so the exported clip is repeatable.
- **Props.** `src/world/props.js` writes a handful of blocks into the loaded save *before* the light bake:
  one small oak (log trunk + two-layer canopy) and four torches (three around the spawn, one on the cave
  floor). They exist so the lighting has something to prove — canopy shadow on grass, warm pool around a
  torch. `?props=off` removes them, `?props=tree` / `?props=torches` keep only one kind.
- **Clouds.** The vanilla cloud deck at **y = 192**, drawn as a ray/plane intersection in the fragment stage
  rather than as geometry: every pixel casts its view ray, hits the plane, and samples a tileable 128×128
  block-noise texture (one repeat = 1536 blocks, 12 blocks per texel, NEAREST + REPEAT). Because there is no
  mesh, the deck can never be clipped by the camera's 600-block far plane, it never pops, and it costs two
  draw-call-free triangles. Drift is a UV offset (`0.0016/s`), distance fades into the sky between 620 and
  1500 blocks, `?clouds=off` A/Bs it.
- **In-page H.264.** `encodeCanvas` → WebCodecs + `mp4-muxer`. 1280×960 @ 30 fps, 10 s clip = **11.1 MB**,
  ~190 s of encode on SwiftShader (~17 fps). The encoder, not the renderer, is the bottleneck.
  The export is **cancellable** (an `AbortSignal` is checked every frame; the button turns into 「取消」)
  and it **asks `VideoEncoder.isConfigSupported()` before configuring**. That second part is not
  politeness: when `configure()` fails, Chrome does not make `encode()` throw — it makes `flush()` never
  resolve, so the symptom is a progress bar stuck at 0 % and a button greyed out forever, with no error
  anywhere. A machine without H.264 now gets one sentence instead of a hang.
  The frame rate is **30 or 60**, and the level is derived from the macroblock rate rather than guessed
  from the resolution: 1280×960 @ 30 fps is 144 000 MB/s and fits High 4.0 (`avc1.640028`), the same
  frame at 60 fps is 288 000 MB/s and needs 4.2 (`avc1.64002a`) — 4.0's ceiling is 245 760. Keyframes
  are one per second, not one per 60 frames, or a 60 fps clip gets a two-second GOP and scrubbing it
  visibly goes soft. 60 fps also raises the bitrate to 14 Mbps: twice the frames is not half the bits
  per frame at the same quantiser.
  A correction to an earlier note in this repo: the **cloud box can encode H.264 now**. Chromium 146
  ships a software encoder, and a real 2 s / 30 fps export finishes here — 2.0 MB in 66 s. The earlier
  "MP4 can only be verified on the local machine" was true of the older headless build, not of this
  one; `mp4-test` now parses the exported boxes (`ftyp`/`moov`/`mdat`, `hdlr=vide`, `mvhd` duration)
  on every run, with the draw callback stubbed so the test measures the encoder and not SwiftShader.
  「当前帧 PNG」 writes the playhead frame with `toDataURL` — no encoder involved, and it is
  **synchronous on purpose**: any `await`
  between `render()` and `toDataURL()` and the next animation frame has already been drawn, so the file
  would not be the frame you asked for. The headless suite downloads it and checks the PNG header and
  that the dimensions are the canvas's.
  The export button is gated on the renderer being up, not on a world being loaded: recording the
  character on the **studio floor** is the one take that needs no 7.7 MB region download, and until the
  gate moved it was silently disabled.

![Meadow](docs/assets/frame-meadow.png)

## Architecture

```
src/world/nbt.js      NBT reader (TAG_*, big-endian)
src/world/region.js   .mca header + chunk inflate → NBT tree → palette/ids per section
src/world/blocks.js   atlas + blocks.json → material table, tint rules, transparent/cross sets
src/world/mesher.js   chunk → interleaved buffer (10 floats: pos3 uv2 shade alpha tint3)
src/world/world.js    chunk map, block lookup, height query, spawn picking
src/world/scene.js    camera, matrices, frustum culling, contact shadow (backend-agnostic)
src/world/sky.js      hour → sun arc, horizon/zenith table, dayL, cloud tint
src/world/backends/webgpu.js  WGSL pipelines, 4× MSAA, 736-byte UBO (6 bone matrices + sky state + limb bend + ghost tint)
src/world/backends/gl2.js     GLSL ES 3.0 pipelines (fallback)
src/world/backends/index.js   probe + auto selection (`?gpu=`)
src/lib/charGeom.js   skin pixels → 8-float character mesh (pos3 uv2 shade bone overlay)
src/lib/pose.js       6 rigid bone joints: pivots, one-level inheritance, idle motion
src/lib/timeline.js   keyframe evaluation: per-channel tracks, per-key easing (smooth/linear/in/out/hold/spline), loop closure
src/lib/curve.js      curve view: channel list, sampling, value fit, tangent handles
src/lib/onion.js      onion skin: which two frames to ghost (t ± step) and in what colour
src/lib/actions.js    four built-in action presets written as delta tracks
src/lib/mat4.js       4×4 matrices (perspective / view / rigid pivot transform)
src/lib/encode.js     canvas → VideoFrame → VideoEncoder → mp4-muxer

src/item/grid.js      TexelCube grid (base colour + per-face over), RLE + base64
src/item/voxelize.js  vanilla sprite / block face table → voxels; tint, overlay compositing, interior fill
src/item/mesh.js      TC grid → pos3 col3 shade vertices (6-face culling, optional AO)
src/item/render.js    two WebGL2 programs (perspective / ortho), flat icon light, screen ray
src/item/pick.js      AABB + Amanatides-Woo voxel picking
src/item/pack.js      resource-pack export: 2D greedy rect merge + stored zip
```

## ItemStudio: a Texel Cube workbench

`item.html` is a second page: any vanilla item or block is voxelised into **Texel Cubes**
(1 texel = one 1/16-block cube), edited in the browser — recolour, thicken, thin, place, delete — and
exported three ways.

That is how vanilla models them already: `ItemModelGenerator` keeps the plate at `MIN_Z 7.5 / MAX_Z 8.5`,
exactly one texel, puts the sprite on both faces and merges side runs where the neighbour is transparent.
An apple is a 16×16×1 voxel shell (114 TCs / 282 quads), grass is a 16³ shell (4,096 TCs / 1,536 quads).

![ItemStudio](docs/assets/item-studio.png)

- **Texel-exact**: the 256×256 icon matches `textures/item/apple.png` per texel — all 114 opaque texels at
  0 error.
- **MCCS Only items**: start from any vanilla item or a blank 16×16 / 16³ plate; export a `.mccsitem`
  project, an icon, or a **pure resource pack** (`pack_format 104` + `items/<name>.json` + model + baked
  per-facing textures). In game: `/give @s minecraft:paper[minecraft:item_model="mccs:<name>"]`, no mod.
- **Library**: items are kept in `localStorage` with a 64×64 thumbnail; "whole pack" zips them together with
  a README listing every `/give` line.
- The exported `model.json` is re-rasterised back to a front view and diffed against the source sprite in CI
  — 0 error for the apple, so geometry and UVs are self-consistent.

Details, data model, coverage and limits: [docs/ITEMSTUDIO.md](docs/ITEMSTUDIO.md).

## StructureStudio: vanilla structures, straight from the jar

`struct.html` reads the structure NBT files that ship inside `client.jar` — **1,511 `.nbt` templates**
in 26.4 (village 483 / abandoned_camp 297 / trial_chambers 191 / bastion 167 …) — and renders them as
block grids. No conversion step: `src/world/nbt.js` parses the NBT, `src/struct/mesh.js` meshes it with
the same 10-float layout the world renderer uses.

![StructureStudio](docs/assets/struct-watchtower.png)

- **Palette coverage 99.0%** (18,987 / 19,173 entries over all 1,511 structures) against the baked block
  table; whatever is missing renders as a magenta placeholder and is named in the header — never dropped.
- **State-driven geometry**: `facing` follows the blockstate y rule (east 0 / south 1 / west 2 / north 3),
  log `axis` rotates 90°, water and lava go through a solid-colour fluid branch.
- **S0 limits**: stairs draw `straight` only (roof corners gap), fences bake as full blocks, chests / banners
  are placeholders. S1 adds the `inner` / `outer` stair models, brushes and the tree generator.

Details and acceptance numbers: [docs/STRUCTURE.md](docs/STRUCTURE.md).

## Renderers: WebGPU first, WebGL2 fallback

Both backends consume the *same* interleaved buffers and the same scene code — only the draw layer is
swapped (`src/world/backends/`). The side panel shows the live backend, the adapter string and a
capability probe; `?gpu=webgpu|webgl2|auto` (persisted in `localStorage`) forces one for debugging.

| | WebGPU | WebGL2 |
|---|---|---|
| Pipeline | WGSL, 4× MSAA resolve to the swapchain | GLSL ES 3.0, `antialias: true` |
| Uniforms | one 720-byte UBO, offsets hand-aligned to the WGSL struct | per-program `uniformMatrix4fv` (bone matrices in one call) |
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

npm test               # 24 groups: 13 node (1.5 s) + 11 gpu (~270 s)
npm run test:node      # pure logic only, no browser
npm run test:gpu       # real Chromium under SWIFTSHADER=1

npm run capture:gpu    # out/world-webgpu.{mp4,png}
npm run capture:gl     # out/world-gl2.{mp4,png}
npm run mc:ref -- <instance> ref/x.png   # reference frame through mdl (MCDebugLauncher)
```

**Driving the desktop Chrome through the browser-use tool:** its coordinates are **0-1000 normalized
over the viewport**, not CSS pixels. `getBoundingClientRect()` returns pixels, so every click and drag has
to go through `x / innerWidth * 1000` first — otherwise a drag aimed at a 9 px keyframe lands 17 % to the
right of it and quietly hits the rail instead (it looks like the drag handler is broken).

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
- **`desynchronized: true` flips `VideoFrame(canvas)`.** The low-latency WebGL2 canvas was read back
  bottom-up: the MP4 exported upside down at a third of the expected bitrate. Removed.
- **A throttled `requestAnimationFrame` is 0 fps, not 1.** Lose window focus (or sit on a remote desktop,
  or let the OS enter a power-saving state) and Chrome stops calling rAF entirely. The page still reports
  `就绪 · 65 区块`, every draw call is valid, and the canvas is never painted — it stays transparent black
  forever. `readPixels` returns `[0,0,0,0]` and there is no GL error to blame. The loop now arms a pair of
  rAF + 250 ms `setTimeout` per frame and lets whichever fires first push the frame, so a dead rAF degrades
  to a ~4 fps timer loop. `scripts/raf-fallback.mjs` stubs rAF out and asserts the pixels still follow.

## Notes

- The bundled save (`public/world/region/*.mca`, 7.9 MB) is a vanilla 26.4 world generated with a stock
  `server.jar`; the atlas is baked from the matching client jar. Both are Mojang assets — swap them for
  your own if you redistribute.
- Character and terrain share one context, so terrain occludes the character correctly. Terrain does not
  cast shadows (no shadow map yet) — only the character has a contact blob.
- Versioning: `v{YY}.{Major}-Alpha {N}`, one branch per major.

MIT. The `GitHub@StarsailsClover` watermark marks the origin of the source files.
