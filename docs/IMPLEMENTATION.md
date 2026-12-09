# Implementation notes

Companion to the README. Everything below was measured on the build in `dist/`, not estimated.
<!--  GitHub@StarsailsClover -->

## Module map

| File | Responsibility |
|---|---|
| `src/lib/gl.js` | 1024² offscreen canvas, two programs: `progTex` (skinned triangles) and `progLit` (flat-shaded solids), matrix helpers, `projectPoint`, `beginFrame` |
| `src/lib/geom.js` | `MeshBuilder`: `box` (centre + size), `tube` (polyline sweep with taper), `disc`, `quad`, `tri` |
| `src/lib/character.js` | Part table (`PARTS`, `FACE`), inner cubes + per-pixel overlay shell, `charCamera(pose)`, `charBBox` |
| `src/lib/anatomy.js` | Eyeball cube, cornea/iris/pupil plates, trochlea, superior oblique sweep, trochlear nerve |
| `src/lib/eyescene.js` | Two portrait eye cells, lid bands, iris block sized from the selection |
| `src/lib/skin.js` | `decodeSkin`, `autoDetect`, `sampleIris`, `sampleSclera`, `patchSkin`, `anchorToWorld` |
| `src/lib/slide.js` | 1280×960 composition: three GL passes, layout, dashed crosshairs |
| `src/lib/encode.js` | `VideoFrame(canvas)` → `VideoEncoder` → `mp4-muxer` |
| `src/App.jsx` | State, preview loop, export; `src/components/AtlasPicker.jsx` implements the two draggable rectangles |

## The three defects that mattered

**1. No drawing buffer on a WebGL canvas.**
The first React port rendered all three scenes and then blitted them. Every `drawImage` returned the
last-rendered scene — the eye pair — cropped three different ways. It looked like "the anatomical diagram
contains two eyeballs". Fix: blit immediately after each pass, before the next `beginFrame()`.

**2. AABB projection across the camera plane.**
`anatomyBBox` projected the eight corners of a guessed AABB. Corners behind the camera produce `w < 0`,
which flips and scales the result: the box came back as `[-1293, 1329] × [-42, 1942]`, so a 480×300
`contain` fit shrank the model to a thumbnail. Fix: project a small set of known extreme points and give
each scene its own frame.

**3. The head matrix never reached the annotation layer.**
`charCamera()` returns `{ proj, view, head }` — there is no `model`. `mapper.map()` passed `cam.model`
(undefined) to `projectPoint`, so the crosshair was projected onto the *unrotated* head and floated on the
forehead whenever the character tilted. Fix: `mapper(cam, bbox, x, y, w, h, mode, model)` with an explicit
model override.

## Geometry scale

The character is authored in Minecraft units: head 8³ at y 24–32, body 8×12 at y 12–24, limbs 4 wide.
One unit ≈ 27.5 px in the reference frame, so the full 32-unit figure is ~880 px tall against a 960 px
slide: the feet are meant to leave the frame. `cover` mode on the `(800,150,468,730)` box reproduces that.

The overlay shell is extruded at `inflate 0.5 + thick` per side. At `thick = 0.3` a head becomes 9.6 units
wide; the 8.6-unit silhouette growth is what makes the head read as "0.3 thick" rather than "flat texture".

## Selection semantics

`eye` is a *region*, not a point: `patchSkin` clips every write to it, so a sloppy rectangle cannot corrupt
the hair texture. `iris` is the moving block. Both are stored in 64-space integer pixels.

Auto-detection classifies iris pixels as `max < 92 && max - min < 34`, then picks the densest row and takes
±1 row, ties going to the lower row (bangs would otherwise win). Wilbur Soot's hair `#402612` satisfies that
predicate, which is why the eye rectangle must exclude the fringe by construction.

## Encoding

| Resolution | Codec string | Result |
|---|---|---|
| 512² | `avc1.42001f` | ok |
| 1280×720 | `avc1.42001f` | ok, borderline |
| 1280×960 | `avc1.42001f` | `VideoEncoder.close()` — Baseline L3.1 exceeds level limits |
| 1280×960 | `avc1.640028` | ok, 6 Mbps, ~1065 KB for 240 frames |

`new VideoFrame(canvas)` captures the canvas bitmap only: CSS backgrounds and DOM text are not included,
which is why the whole slide is drawn into one 2D canvas before encoding.

<!--  GitHub@StarsailsClover -->
## Performance

GPU-less container, Chromium + SwiftShader:

- rasterisation: 1.2 ms (512²), 1.4 ms (1024²), 1.7 ms (1440²) for 144 triangles
- `page.screenshot`: 74 ms / 155 ms / 264 ms — the capture path dominates
- `readPixels` + base64 over CDP: ~300 ms per frame — strictly worse than screenshotting
- in-page WebCodecs: 120 frames at 512² in 2.9 s; 240 frames at 1280×960 in **68 s**

WebGPU is unavailable in this container: headless, every flag combination, and Xvfb all report
`'gpu' in navigator === false`; Dawn under Node returns `VK_ERROR_INCOMPATIBLE_DRIVER`. WebGL2 is the only
viable path here, and for this workload it is not the constraint.

## Known gaps

- The character's jacket hem shows a "shelf" where the voxel side walls meet the bottom face.
- The trochlea-to-muscle junction is visually abrupt; the reference uses a single soft shape.
- The slide copy is hard-coded in `slide.js`; templating it is the next step.
