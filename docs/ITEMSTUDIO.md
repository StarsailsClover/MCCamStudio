# ItemStudio · a Texel Cube workbench for items

A workspace inside the unified shell (`index.html` → **物品**): any vanilla item or block is voxelised into
**Texel Cubes** (1 texel = one 1/16-block cube), edited in the browser, and exported three ways —
icon PNG, a `.mccsitem` project, and a **resource pack the vanilla client can load directly**.

```
npm run build && npm run preview     # open / and switch to 物品
node scripts/item-shot.mjs minecraft:apple out/apple.png --icon=256
node scripts/item-pack-test.mjs minecraft:apple out/apple.zip
```

## Why Texel Cubes

A vanilla flat item is not "one texture on a square". In 26.x `ItemModelGenerator` does this:

- `MIN_Z = 7.5f / MAX_Z = 8.5f` — the plate is **exactly one texel thick**;
- `bakeExtrudedSprite()` puts the sprite on both faces;
- `bakeSideFaces()` grows `SideFace{facing, startX, startY, endX, endY}` runs **only where the neighbour is
  transparent**, merging runs of the same column.

So a flat item already *is* a 16×16×1 voxel shell — vanilla just merges the faces. A block item is a 16³
shell. ItemStudio therefore edits **cubes**, not pixels: recolour, thicken, thin, place and delete all act on
one TC, drawn with six-face shading, then merged back when exported.

## Data model

```
Grid { w, h, d, color: Uint8Array(w*h*d*4), over: Map<idx, Uint8Array(24)> }
```

`color` is the base colour per TC (`alpha = 0` means empty); `over` only exists for "same TC, different
colour per face" (grass: green top, dirt sides). Serialised as RLE + base64.

## Voxelising (vanilla → grid)

| source | method | result |
|---|---|---|
| `generated` / `handheld` | per-layer sprite, every texel with alpha ≥ 128 becomes a cube | 16×16×1 (multi-layer items stack in z) |
| `block` | rasterise `blocks.json` face table onto a 16³ lattice, colour per face | 16×16×16 shell, interior filled |
| cross models (grass, flowers) | flattened to one plate | read-only |

Two traps worth recording:

1. **Grey textures need tinting.** `grass_block_top` and `grass_block_side_overlay` are greyscale in vanilla
   and are tinted by the biome colour provider. We reuse `tintOf(name)` from `blocks.js`: the top face and
   the overlay take `top`, everything else takes `all`. Skip this and grass renders as grey stone.
2. **Overlays must be alpha-composited**, not overwritten — `grass_block_side_overlay` only has pixels in the
   top rows; replacing the face turns the whole side green.

Rasterising a block yields a hollow shell. Invisible while rendering, but it invents hundreds of interior
faces on export. `fillInterior()` floods from outside and fills the enclosed cavity layer by layer from the
neighbour colour: grass goes 1,352 → 4,096 TCs and 2,712 → 1,536 quads.

![A face-painted heart on a grass block](assets/item-face.png)

Editing: orbit / paint / **face paint** (recolour a single face, stored in `over`) / clear face / add TC /
delete TC / pick. Whole-layer copy-paste-clear and X/Y/Z mirror; one stroke is one undo step (snapshot). The draft is
auto-saved to `localStorage` (600 ms debounce) and restored on reload; the world page links here from its
sidebar.

## Rendering

Pure WebGL2 (`src/item/render.js`, `src/item/mesh.js`) — runs on SwiftShader in CI, no WebGPU dependency.
28-byte vertices (`pos3 col3 shade`), six-face culling, optional AO. **Orthographic = icon, flat light**
(`shade = 1`); perspective = voxel view with per-face shading. Uniform locations are cached in a
`WeakMap<program, …>` — keying by `prog.toString()` collides across programs and blanks the screen.

## Export

- **Icon PNG** — orthographic flat render, 256×256, transparent. Acceptance is a per-texel diff against the
  vanilla sprite: apple **114/114 opaque texels at 0 error** (`scripts/item-diff.mjs`).
- **`.mccsitem`** — `{format:"mccs-item/1", grid, px:"<RLE base64>", over, display, guiLight}`; round-trips
  byte-identically.
- **Resource pack** — `pack_format: 104` (26.4 `version.json` → `resource_major 104`). One baked PNG per
  facing/plane (pixels = that face's colour), 2D greedy rectangle merge inside each facing, one 0.01-thick
  single-face element per rectangle, FNV dedupe of identical textures.

| item | grid | TCs | elements | textures | zip |
|---|---|---|---|---|---|
| apple | 16×16×1 | 114 | 180 | 24 | 47.5 KB |
| grass_block | 16×16×16 | 4,096 | 1,158 | 6 | 441 KB (stored) |
| blank 16×16 | 16×16×1 | 16 | 88 | 18 | 27 KB |

`scripts/item-pack-test.mjs` re-rasterises the exported `model.json` back into a front view and diffs it
against the source sprite — apple comes out at 0 error, so geometry and UVs are self-consistent.

In game: `/give @s minecraft:paper[minecraft:item_model="mccs:<name>"]`. Paper is only the carrier; the
`item_model` component (`DataComponents.ITEM_MODEL`, an `Identifier`) points at
`assets/mccs/items/<name>.json`. MCCS Only items are a **pure resource pack** — no mod.

## Library and whole-pack export

![Library](assets/item-library.png)

"Save to library" stores `{name, base, doc, thumb, ts}` in `localStorage`, with a 64×64 thumbnail rendered on
the spot; click a cell to reopen it, × to drop it. Once a few are in, "整包 .zip" packs them together — one
`pack.mcmeta`, per-item `items/` + `models/item/` + baked per-facing textures, and a `README.txt` listing the
`/give` line for each. The library caps at 24 items; grids are RLE so a 16×16×1 item is 0.2–0.6 KB.

## Coverage

837 block / 656 generated / 44 handheld items are editable (cross models read-only). 51 `special` items
(chest, bed, banner, shulker) and 97 `select` / `composite` / `range_dispatch` / `condition` items are not
rendered. `public/item/items.json` (270 KB) is baked by `scripts/build-items.mjs`, which reads the client jar
with its own zip reader (EOCD → central directory → inflateRaw), no third-party zip library.

## Known limits

- 0.01 thickness is a *visual* stand-in for the 1-texel plate (0.1% off under perspective);
- the pack is stored, not deflated, so block items ship a few hundred KB of JSON;
- cross models, `special` and `condition` items are read-only or unsupported;
- not done yet: placing a `.mccsitem` as a prop in the world scene, texture-swap-level mixing.
