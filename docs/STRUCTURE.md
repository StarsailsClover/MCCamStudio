# StructureStudio · vanilla structure preview

A third page next to the world scene and ItemStudio (`struct.html`): reads the structure NBT files
shipped in the vanilla `client.jar` and renders them as a block grid in the browser. S0 is read +
render only; editing (brushes, selection, tree generator) is S1.

```
npm run build && npm run preview     # open /struct.html
node scripts/struct-shot.mjs plains_house out/house.png --ui=1
node scripts/struct-test.mjs         # pure-node acceptance, no browser needed
```

## Why structures come for free

Structures are data, not code: `data/minecraft/structure/**/*.nbt`, **1,511 `.nbt` files** in 26.4
(village 483 / abandoned_camp 297 / trial_chambers 191 / bastion 167 …). The format is three fields:

```json
{ "size": [x, y, z],
  "palette": [ { "id": "minecraft:oak_log", "properties": { "axis": "y" } } ],
  "blocks":  [ { "pos": [x, y, z], "state": 0 } ] }
```

`state` indexes the palette; air takes a slot too. 26.4 uses `id` / `properties`, pre-1.20 used
`Name` / `Properties` — both are accepted. The repo's own `src/world/nbt.js` parses it; the browser
only adds `DecompressionStream('gzip')`.

## Pipeline

1. `nbtStruct.js` — gzip → NBT → `{size, palette, blocks: Uint16Array}` (0 = air, i+1 = palette[i]);
2. `mesh.js` — grid → vertices, 10 floats each (`pos3 uv2 shade alpha tint3`), same layout as the world;
   face culling, per-corner AO, two diagonal quads for cross plants, solid-colour fluid branch;
3. `variant.js` — properties → rotation. `facing` follows the blockstate y rule
   (east 0 / south 1 / west 2 / north 3); log `axis` rotates 90° about Z/X;
4. `render.js` — WebGL2, atlas sampling, bounding-box wireframe, orbit camera.

## Tree generator (`src/struct/tree.js`)

Trees in vanilla are worldgen features, not structure files. `minecraft:oak` is exactly:

```
straight_trunk_placer(base_height 4, height_rand_a 2, height_rand_b 0)
blob_foliage_placer(height 3, radius 2, offset 0) + oak_log / oak_leaves
```

We copy the parameters and emit the **same shape** the NBT parser produces, so the existing
mesher and renderer consume it unchanged:

```js
growTree({ species: 'oak', seed: 20261211 })
// → { size:[5,8,5], palette:[...], blocks:Uint16Array, meta:{ height:7, trunk:4, leaves:54 } }
```

- Three species: `oak` / `birch` (blob crown, radius 2) and `spruce` (conical, radius 3);
- Seed drives height and corner trimming — **byte-identical for the same seed** (`mulberry32`);
- Two deliberate choices: the trunk stops at the crown floor and the crown core is leaf-filled
  (otherwise birch bark shows through the leaf cutouts); crowns use a Euclidean radius with random
  corner trimming, like vanilla.

In the UI pick a species + seed and hit “Grow”; from the shell:
`node scripts/struct-shot.mjs gen:oak out/x.png --seed=7`.

![oak](./assets/tree-oak.png)

## Where the assets come from (reproducible)

`public/world/{blocks.json,atlas.png}` are baked from the vanilla resource pack by `scripts/bake-assets.mjs`:

```bash
MC_ASSETS=/path/to/assets/minecraft npm run bake:assets         # writes public/world
MC_ASSETS=… node scripts/bake-assets.mjs /tmp/bake              # or a custom output dir
```

The pack is just `assets/minecraft` inside `client.jar` (unzip it, no game launch needed):
1,268 blocks (51 of them synthetic) over 1,039 atlas tiles (512×528 atlas).

## Coverage (`npm run struct:test`)

- Five samples: sizes and NBT entry counts all match;
- All 1,511 structures: palette coverage against `public/world/blocks.json` is **99.0% (18,987 / 19,173)**;
- Top misses: `wall_torch 359`, `chest 310`, `water 123`, `lava 55`, `oxidized_copper_chest 49`, `banner 34`.
  Water and lava are handled by the fluid branch; the rest are block-entity renderers (chests, banners, beds).

Blocks that failed to bake are **never dropped silently**: they render as magenta placeholder cubes and
are listed in the header stats.

## Connectors (fences / walls)

Fences and walls are multipart in blockstates: a post plus four side pieces, and the connections live
in the block properties themselves (`north=true`, `north=low`, `north=tall`, `up=true`). No neighbour
guessing needed — the mesher just filters parts by props:

```json
"minecraft:oak_fence": {
  "faces": [ /* post, 6 faces */ ],
  "parts": [ { "when": { "north": "true" }, "faces": [ /* rail, 10 faces */ ] }, … ]
}
```

The bake only treats directional conditions (north/south/east/west/up) this way; anything else
(`flower_amount` and friends) falls back to the single-model path so petals don't render four times.

## Entity blocks (`synth: 1`)

Chests, banners and copper golem statues go through `builtin/entity` in vanilla — the resource pack has
no elements for them at all. They get **box approximations** instead:

| block | approximation |
| --- | --- |
| `*_chest` | body `(1,0,1)–(15,10,15)` + lid `(1,10,1)–(15,14,15)`, texture `oak_planks` / `oxidized_copper` |
| `*_wall_banner` / `*_banner` | thin slab `(7,2,0)–(15,14,1)` using the matching `*_wool` tile |
| `*_golem_statue` | small box `(3,0,3)–(13,12,13)` using `copper_block` |

They carry `synth: 1` in `blocks.json` and never take part in neighbour culling. What is still uncovered:
water/lava (fluid pass) plus eight decorative block entities (pots, skulls, dragon head).

## S0 limits

- Stairs render as `straight` only — `inner` / `outer` need the `oak_stairs_inner` / `_outer` models baked
  separately, so roof corners have gaps;
- Fences / walls bake as full blocks; connection shapes are not restored;
- Door top halves / hinges and trapdoor states are not handled;
- Chests, banners, beds are magenta placeholders (vanilla uses BlockEntityRenderer).
