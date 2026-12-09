# ToDo — 2026-12-10T01:36+08:00

Request: publish the finished `mcskin-studio` renderer as a new public repository under `StarsailsClover`.

- [x] Apply repo conventions (version tag, branch, `.gitignore`, EN + zh-CN docs, watermark, MIT license)
- [x] Replace the bundled third-party skin with a generated neutral `public/default.png`
- [x] Strip debug entry points (`debug.html`, `src/debug.jsx`, `shotdbg.mjs`) and reference frames
- [x] Re-verify: `vite build` passes, headless export still produces the 1280×960 clip
- [x] Push `main` + `v26.0` and tag `v26.0-Alpha 1`
- [ ] Template the slide copy out of `slide.js` (next alpha)
