# Shader packs: what it would take

Scope: can a browser tab load a Minecraft **Java Edition shader pack** (OptiFine / Iris layout, the
one behind `shaders/gbuffers_terrain.vsh`, `composite1.fsh`, `shadow.vsh`, …) and render MCCamStudio's
world with it? This is a feasibility note plus a recommendation, not an implementation.

Short answer: **not with the current forward renderer.** A pack is not "a nicer lighting model we
can paste into `terrain.fsh`"; it is an entire *pipeline* that replaces ours. Loading one for real
means building a deferred GBuffer renderer with a shadow pass, a pass graph driven by the pack's own
files, and a GLSL compatibility layer — a project the size of the world renderer we already have.
Loading a *subset* of packs is possible and is the only version worth starting.

---

## 1. What a pack actually is

A pack is a directory of GLSL programs plus a `shaders.properties`. The stages Iris/OptiFine run, in
order:

| Stage | Files | What it does |
|---|---|---|
| shadow | `shadow.vsh/fsh`, `shadowcomp*` | renders the world from the sun into `shadowtex0/1` (+ `shadowcolor0/1`) |
| prepare | `prepare*.vsh/fsh` | fills `colortex`/`depthtex` inputs other stages read |
| gbuffers | `gbuffers_basic/terrain/textured_lit/water/entities/hand/skytextured/block/beacon/…` | the forward-with-MRT pass: each geometry class writes albedo/normal/lightmap/… into `colortex0..15` via `/* DRAWBUFFERS:0123 */` |
| deferred | `deferred*.vsh/fsh` | full-screen passes, usually lighting + volumetrics, still full resolution |
| composite | `composite*.vsh/fsh`, `composite*l*.vsh/fsh` | full-screen passes, `l` = half resolution |
| final | `final.vsh/fsh` | tonemap, bloom, DOF, then the only stage allowed to write the screen |

The contract between the pack and the engine is a pile of state we currently do not have:

- **Framebuffers.** `colortex0..15`, `depthtex0/1/2`, `shadowtex0/1`, `shadowcolor0/1`, `noisetex`,
  each with declared `format`/`type`/`clear`/`mipmap` in `shaders.properties`. Typical packs run
  `RGBA16F` + `RGBA16` normals + `R32F` depth-like planes: 8–10 float targets at 1080p.
- **Shader directives.** `/* DRAWBUFFERS:0123 */`, `const int shadowMapResolution`, `shadowMapFov`,
  `sunPathRotation`, `wetness`, `moonPhase`, `frameCounter`, `screen`/`depthtex` samplers, custom
  uniforms from `shaders/uniforms.glsl`, and `#define`/`#include` preprocessing.
- **Vertex attributes.** `mc_Entity` (block id + metadata for every block), `mc_midTexCoord` (for
  connected textures), `at_tangent`, `at_midBlock`, `mc_chunkFade`. Our mesher writes
  `pos/uv/shade/light` and nothing else; `mc_Entity` alone means re-baking every chunk with a
  per-block id attribute.
- **Fixed-function uniforms.** `gbuffers_*` in most existing packs are written against
  `#version 120/330 compatibility`: `gl_ModelViewMatrix`, `gl_ProjectionMatrix`, `ftransform()`,
  `gl_MultiTexCoord0`, `gl_FragData[n]`, `texture2D()`. That is not GLSL that compiles on WebGL2 or
  WGSL; it needs a preprocessor that maps those symbols onto our uniforms.
- **Camera-space conventions.** `shadowModelView` / `shadowProjection` are provided by the engine and
  packs *derive* their matrices from them (`gbufferProjectionInverse`, `gbufferModelViewInverse`, …).
  Getting these subtly wrong yields a pack that runs and looks wrong, which is the worst outcome.

## 2. What the browser gives us

| Need | WebGL2 | WebGPU |
|---|---|---|
| MRT into float targets | `drawBuffers` + `EXT_color_buffer_float` (4–8 attachments typical) | native, up to 8 colour attachments per pass |
| Sampling depth as a texture | only via `WEBGL_depth_texture`, no `sampler2DShadow` compare in GLSL ES 3.0 | `texture_depth_2d` + `textureSampleCompare` |
| Compute | none | compute pipelines, storage textures |
| Half-res passes | render to smaller FBO, fine | fine |
| Binding many textures | 16+ units, fine | bind groups, generous |
| Shader language | GLSL ES 3.00 — **not** GLSL 1.20/3.30; no `gl_ModelViewMatrix`, no `ftransform()` | WGSL — packs must be translated, not compiled |
| Compile time | per-program, blocking; 30–60 programs per pack | pipeline creation is async but heavy; PSO caching helps |

The hard blockers are language and pipeline shape, not bandwidth: **WebGL2 can host a deferred
renderer** (many packs work on GL 3.3 hardware with the same feature set), but it cannot host a pack's
GLSL verbatim, and it has no compute for the `shadowcomp`/compute-style packs Iris allows. WebGPU can
host everything except the GLSL dialect, and adds compute, but every WGSL program must be generated.

## 3. Three possible scopes

**A. Pack-aware pipeline, our own shaders.** Keep our forward renderer, read the pack's
`shaders.properties` for a handful of scalars (shadow resolution, sun path, wetness) and its textures
(`noisetex`, custom `colortex` defaults), then apply a fixed approximation. Cheap; not "loading a
pack". Rejected: it would look like a pack selector that lies.

**B. Deferred host, subset of packs.** Build the real pass graph (shadow → gbuffers → deferred →
composite → final), MRT float targets, `mc_Entity` as a vertex attribute, and a GLSL→(GLSL ES 3.0 |
WGSL) compatibility preprocessor that handles the common OptiFine idioms. Then support packs that
stay inside a declared subset (no compute stages, no `shadowcolor`, no custom `uniform` arrays,
`#version 330 compatibility` only). This is the only scope that can honestly say "loads Java shader
packs".

**C. Full Iris parity.** Compute stages, `shadowcomp`, custom images, `iris.features`, buffer
format negotiation, per-dimension pack switching. Out of scope for a camera tool.

## 4. What B costs, concretely

1. **Render graph** (`src/world/graph.js`): passes with declared inputs/outputs, target allocation
   from a format table, resizing on canvas resize, and a debug view per target. ~600 lines.
2. **Deferred geometry pass**: the mesher gains an `mc_Entity` attribute (block id per face, 1 float
   is enough for our 1303 blocks if we index `blocks.min.json`), and the backends gain MRT. Touches
   `mesher.js`, both backends' vertex layouts, and every vertex shader. ~500 lines changed.
3. **Shadow pass**: an orthographic sun camera with the same cascade-less scheme vanilla uses
   (`shadowMapFov` 70°, `sunPathRotation`), depth-only rendering of terrain/entities, and a manual
   depth-compare path for WebGL2. ~300 lines.
4. **GLSL compatibility layer**: a source preprocessor (line-preserving, so compiler errors still
   point at the pack's own lines) mapping `gl_ModelViewMatrix` & co onto uniforms, `ftransform()`,
   `gl_MultiTexCoord0`, `gl_FragData`, `texture2D`, `#include`, `#define` blocks from
   `shaders.properties`, and `/* DRAWBUFFERS */` into `layout(location=N) out`. Then a WebGPU path
   that translates the *same* preprocessed GLSL to WGSL — realistically a second, narrower
   translator, or WGSL-only for a hand-picked pack list. ~1200 lines, and it is the part that will
   eat the schedule.
5. **Uniform provider**: `cameraPosition`, `sunPosition`, `moonPosition`, `shadowLightPosition`,
   `frameTimeCounter`, `worldTime`, `rainStrength`, `wetness`, `eyeBrightnessSmooth`, `fogColor`,
   `skyColor`, `screen`, `depthtex*`, `shadowtex*`, all in the exact spaces packs assume. ~200 lines,
   plus the discipline to derive each from the decompiled client instead of guessing.
6. **Content rules**: packs ship their own `shaders/lang`, sometimes textures that collide with the
   block atlas. Needs a per-pack asset overlay and a clear "this pack changes textures" switch.

Total: roughly the size of the weather + cloud + lightmap work combined, with a much worse
verification story: the acceptance criterion is "looks like the pack in the real game", and we have
no in-game reference to diff against on this box.

## 5. Recommendation

- **Do not port the light system now.** The current forward renderer is faithful to 26.4's own
  pipeline (`SkyRenderer`, `LightTexture`, weather variants) and that is the product's baseline. A
  deferred rewrite would put every number in `docs/AUDIT-WORLD.md` back in play.
- **If shader packs become a requirement, start with B and freeze the subset in writing** before
  writing the translator: `#version 330 compatibility`, no compute, no `shadowcolor`, `colortex0..7`
  only, `RGBA16F`/`RGBA8` only. Pick two real packs (one "vanilla-plus" like Complementary Lite, one
  heavy like BSL) and treat them as the acceptance set.
- **Cheap intermediate that is honest**: a "pack assets" mode that only reads `noisetex`, custom
  skies and `shaders.properties` scalars, and says so in the UI. It scratches the itch without
  pretending to run the pack's programs.
- **Where it would pay off first**: shadows. A single shadow pass + `shadowtex` sampling is ~10% of
  the work of B and is visible in every frame. If the goal is "shots look like shader-pack shots",
  do shadows as a 26.4-faithful feature (vanilla has none; that is a deliberate deviation and must be
  labelled as such) rather than as "pack support".

## 6. Open questions for the owner

- Is the goal "run a specific pack" or "shots that look like shader screenshots"? The second is much
  cheaper (shadows + bloom + tonemap of our own) and does not need the GLSL layer.
- WebGPU-only packs, or WebGL2 too? WebGL2 rules out compute stages and forces the manual
  depth-compare path, but it is the fallback on machines without `navigator.gpu`.
- Is a pack allowed to replace block textures? That collides with the baked atlas and with
  `blocks.min.json` UVs.
