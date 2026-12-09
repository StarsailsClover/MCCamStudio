# mcskin-slide-studio

Render a Minecraft skin into a **medical-slide style meme video**: white background, light sans-serif type,
an anatomical 3D diagram, a pair of 3D eyes, and the character tilting its head while one eye drifts up.

Built with **Vite + React 18 + WebGL2**. Everything — geometry, rasterisation, compositing and H.264
encoding — happens in the browser. No server, no ffmpeg.

![Palsy frame](docs/assets/frame-palsy.png)

## Quick start

```bash
npm i
npm run dev            # http://localhost:4173
npm run build          # static bundle in dist/
npm run export         # headless Chromium -> out/trochlear_slide.mp4
```

`npm run export` needs a Chromium binary and a local HTTP server (the skin texture is refused under
`file://` with a `SecurityError`). Point `executablePath` in `scripts/export.mjs` at your build.

## What it actually does

1. **Decode the skin.** A 64×32 legacy skin is padded to 64×64. Auto-detection proposes two rectangles;
   both are draggable, because no two skins put the eyes in the same place.
2. **Two selections, not one.**
   - *Eye region* — the area that gets repainted when the iris moves, and the sample area for the sclera colour.
   - *Iris region* — the pixels that shift, and the colour average that tints both 3D irises.
3. **Patch the texture.** The iris block is lifted by `step` px, the vacated rows are filled with the sampled
   sclera colour. Two textures are uploaded and hard-switched on `env(t) > 0.4`.
4. **Render three scenes** into one offscreen GL canvas: the character (inner cubes + per-pixel extruded
   overlay shell), the anatomical model, and the eye pair.
5. **Composite** at 1280×960 with Inter Light, dashed red crosshairs projected from the actual 3D anchors.
6. **Encode in-page** with WebCodecs + `mp4-muxer` (`avc1.640028` above 720p; Baseline dies past 1280×720).

| Neutral | Palsy |
|---|---|
| ![neutral](docs/assets/frame-neutral.png) | ![palsy](docs/assets/frame-palsy.png) |

## Layout numbers

Not eyeballed — measured off the reference frames (960×720, scaled ×4/3):

| Element | Value |
|---|---|
| Title / section / label | 62 px @ w400, 46 px @ w300, 34 px @ w300 |
| Anatomy frame | `(292,150,470,360)`, contain-fit |
| Eye panel | `(65,623,420,237)`, model 394×219 |
| Character | `(800,150,468,730)`, cover-fit — the body runs off the bottom edge on purpose |

## Gotchas worth knowing
<!--    GitHub@StarsailsClover -->

- **A WebGL canvas has no drawing buffer.** Render a scene and `drawImage` it immediately. Render three,
  then blit three, and all three blits return the *last* scene.
- **Bounding boxes across the camera plane explode.** Projecting an AABB that straddles `w = 0` yields
  values in the thousands and crushes the model. Project known extremes instead.
- **`charCamera()` carries `head`, not `model`.** Skip the head matrix in `projectPoint` and your
  crosshair sits on the forehead forever.
- 3D skin layers follow [`tr7zw/3d-Skin-Layers`](https://github.com/tr7zw/3d-Skin-Layers): every opaque
  overlay pixel becomes a voxel (front quad + four side walls, side luminance ×0.72). `thick` defaults to
  0.3 — at 0.8 the jacket inflates into a cardboard box.
- Measured on a GPU-less container (SwiftShader): 240 frames at 1280×960 encode in ~68 s. Rasterisation is
  not the bottleneck; the three readbacks plus compositing are.

## Roadmap

- `v26.0-Alpha 1` — first public cut, slides + two selections + voxel layers.
- Split the slide text into a config object so other meme templates can reuse the pipeline.

## License

<!--    GitHub@StarsailsClover -->
MIT — see [LICENSE](LICENSE).

中文说明见 [README.zh-CN.md](README.zh-CN.md)。
