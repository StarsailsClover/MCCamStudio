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

## Coverage (`npm run struct:test`)

- Five samples: sizes and NBT entry counts all match;
- All 1,511 structures: palette coverage against `public/world/blocks.json` is **94.9% (18,189 / 19,173)**;
- Top misses: `wall_torch 359`, `chest 310`, `water 123`, `lava 55`, `oxidized_copper_chest 49`, `banner 34`.
  Water and lava are handled by the fluid branch; the rest are block-entity renderers (chests, banners, beds).

Blocks that failed to bake are **never dropped silently**: they render as magenta placeholder cubes and
are listed in the header stats.

## S0 limits

- Stairs render as `straight` only — `inner` / `outer` need the `oak_stairs_inner` / `_outer` models baked
  separately, so roof corners have gaps;
- Fences / walls bake as full blocks; connection shapes are not restored;
- Door top halves / hinges and trapdoor states are not handled;
- Chests, banners, beds are magenta placeholders (vanilla uses BlockEntityRenderer).
