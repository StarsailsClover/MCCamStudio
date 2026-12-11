# Development workflow (desktop + cloud)

MCCamStudio is developed on two machines and synced through GitHub `v26.1`. Both run the same
commands; only the browser differs.

| | Local | Cloud |
|---|---|---|
| OS | Windows 11 (`ZC的STRIKE6`) | Linux |
| Repo | `D:\Workspace\01-Active\MCCamStudio` | `/home/user/Doubao/chats/38459720109901314/MCCamStudio` |
| GPU | Intel Iris Xe (Gen-12LP) | none — Chromium + SwiftShader |
| Browser for capture | Edge / Chrome (`scripts/capture.mjs` auto-detects) | `/usr/local/bin/chromium` |
| Renderer that actually runs | **WebGPU** (WebGL2 also works, ANGLE/D3D11) | **WebGL2** (adapter exists, first submit loses the device → auto-fallback) |

## Renderer selection

- `?gpu=auto|webgpu|webgl2` on the URL, persisted in `localStorage['mccam.backend']`.
- `auto` tries WebGPU first, then WebGL2. A WebGPU init failure cannot fall back on the same canvas
  (one canvas = one context type), so the app remounts a fresh `<canvas>` for the fallback.
- Properties › Render and the status bar show the live backend, the adapter string and a capability probe (adapter
  features/limits for WebGPU, unmasked renderer/limits/extensions for WebGL2).
- `window.__backend()` returns `{ name, info, caps, prefer, fps }` for headless checks.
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

## Screenshots, smoke tests and the UI audit

```bash
npm run build
SWIFTSHADER=1 node scripts/ui-shot.mjs out/x.png 1440 900 --workspace=动画
```

```bash
npm run ui:audit                      # measure header controls / icons / radii; exit 1 on deviation
npm run ui:assert                     # 9 areas: five workspaces + perf / ops / item picker / struct rail
npm run perf:check                    # play 4 s, compare timeline advance against frame-time quantiles
npm run struct:sheet                  # six NBT samples → out/struct-sheet.png (1152×820)
npm run item:sheet                    # 47 items → out/item-sheet.png (1024×996)
npm run item:voxel                    # 12 blocks: voxel vs quad → out/item-voxel.png
npm run item:pack                     # grass block → out/item-pack.zip, zip/CRC check
npm run export:check                  # real MP4, ffprobe + still-frame RMSE
npm run check                         # all of the above, one command (~3 min on software rendering)
SWIFTSHADER=1 node scripts/ui-audit.mjs --workspace=结构
```

`--workspace=` takes any of the five top-bar names (`布局` / `动画` / `渲染` / `物品` / `结构`) and goes through
`window.__ws(w)`. The backend auto → webgl2 fallback reloads the page with a different URL, so the script
must wait for `__world().stats && __backend().name` before switching, or the switch gets wiped by the reload.

Debug hooks (only mounted in `import.meta.env.DEV` or with `?debug=1`):

| Hook | Purpose |
| --- | --- |
| `__shot()` | full shot state (keys / easings / range) |
| `__frameNow()` | current playhead frame (fractional while playing) |
| `__ws(name)` | switch workspace |
| `__cam / __char / __freeze / __hud` | pin camera, facing, time, HUD |

## Curve editor acceptance list

After touching `src/ui/Graph.jsx`, run these four — each one has bitten us:

1. Drag the frame-0 key to (35, 1.58) → `__shot().keys.az` loses the old frame, gains the new one, value follows.
2. Double-click empty space → three keys sorted by frame, `f` exactly where you clicked.
3. Click a key (radius becomes 4.6) → `Delete` → one key fewer.
4. Click a key → `Alt+click` the same key → one key fewer.
5. `Shift+drag` on empty space → selection count equals the keys inside the band; drag one of them → the whole
   group shifts by the same number of frames.
6. Select a few keys → `Ctrl+C` → click empty space to move the playhead → `Ctrl+V` → pasted keys land relative to
   the playhead, spacing preserved.
7. Switch to `Bezier` → the selected key grows white control points → drag one → the mid-curve height changes and
   `__shot().keys.az[0].hr` carries `df/dv`.
8. `F` tightens `range` onto the selection with headroom, `Home` takes it back to all keys.
10. Three keys, switch to Bezier with auto-clamped on, drag the middle key's right handle: the left handle must
    share the slope (`hl.dv ≈ (hr.dv / hr.df) * hl.df`).
9. Switch to `结构` and wait for `window.__struct.ready`: `__struct.stats().missing` must be empty and `blocks` > 0;
   `__struct.load('watchtower')` then updates `size`.

Step 3 once did nothing at all: the decorative crosshair `<line>` was drawn after the dots and swallowed the
`pointerdown`. Grid lines, curves, crosshair and playhead are all `pointerEvents="none"` now; only the dots
take events.

## Verifying WebGPU on the local machine

The cloud box can only reach WebGL2; real WebGPU has to be verified on the local Windows machine.
Both machines run the same script, so the output is directly comparable:

```bash
npm run build
npm run gpu:check        # one frame on WebGPU + one on WebGL2, then a pixel diff
node scripts/gpu-check.mjs --only=webgpu
node scripts/gpu-check.mjs --pair=out/gpu-webgpu.png,out/gpu-webgl2.png
```

Three things are pinned, otherwise the two shots never match: camera (`__cam(0.72, 0.22, 6.2)`),
character yaw (`__char(..., 0.4)`) and time (`__freeze(0)` — head bob is `sin(t)`). `__hud(false)` hides
the fps/axis readouts before capture, since those numbers legitimately differ between backends.

Artifacts: `out/gpu-webgpu.png`, `out/gpu-webgl2.png`, `out/gpu-diff.png` (white = identical, darker = worse)
and `out/gpu-report.json` (adapter string, fps, mean / pctOver8 / max). Read it as: `mean < 2` with
`< 4%` of pixels over 8 is the same picture. WebGPU's 4× MSAA and WebGL2 `antialias` genuinely differ
on grass edges — do not chase 0. On the cloud box the WebGPU leg records `available: true` but loses the
device on the first submit; the report keeps the reason and the WebGL2 leg still finishes with exit code 0.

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

\* headless `requestAnimationFrame` is throttled when nothing forces frames — the fps readout in a
headless window is not meaningful. Use a headed window for real numbers.

## Gotchas found while porting

- **Uniform cache must be per program.** Keying `getUniformLocation` by name alone made every program
  share the first program's locations: terrain and character silently disappeared, only the sky and
  the shadow quad survived.
- **UBO offsets must match the WGSL struct byte-for-byte.** Writing `fog.x` into `eye.w` (offset 204
  instead of 208) produced `smoothstep(56, 0, d)` and a 90 % fog veil over the whole frame.
- **WebGPU canvas + `VideoFrame`.** The presented frame is not guaranteed inside the same task, so the
  encoder blits through a 2D canvas first (`encodeCanvas(..., { blit: true })`).
- **One canvas, one context type.** Failed `getContext('webgpu')` poisons the canvas for WebGL2.
- **`desynchronized: true` flips `VideoFrame(canvas)`.** A low-latency WebGL2 canvas is read back
  bottom-up by `VideoFrame`: the exported MP4 came out upside down (and at a third of the bitrate).
  The context no longer asks for `desynchronized`.
