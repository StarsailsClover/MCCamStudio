# Overworld completeness audit

Scope: `src/world/*` (loading, meshing, lighting, sky) + `src/assets/*` (block assets) + the two
backends' shading. Baseline: Minecraft Java 26.4 save format and look.

Short version: **we can shoot a real save, but three hard gaps remain — lighting is recomputed,
biomes are never read, and entities are never read.**

---

## 1. What already matches

| Capability | Implementation | Notes |
|---|---|---|
| Anvil loading | `region.js` + `nbt.js`: reads `r.x.z.mca`, sparse palettes, adaptive `block_states.data` bit width, single-value section fast path | Block properties are kept separately, so stair facing and door halves survive |
| Chunk clipping | `loadWorld({ regions, radius })`, default radius 4 blocks = 9×9 chunks | Out-of-range chunks are dropped |
| Block models | `blocks.min.json` baked from 26.4 assets, **1303 blocks**, six-face UV plus non-cube geometry (stairs, slabs, fences, doors, signs…) | Face table carries `CROSS` (cross plants) and `OPAQUE_SKIP`/`TRANSPARENT` |
| Block states | `facing`/`half`/`open`/`waterlogged` from the palette reach the mesher | Newest link: the mesher now asks for a block state, not just a name |
| Meshing | `mesher.js`: six-face neighbour culling, per-corner AO, face-direction shading (1.00/0.80/0.62/0.50), 11 floats per vertex | One draw call per chunk |
| Water | Separate pass, `alpha 0.78`, top face at `0.875`, `uv=(-1,-1)` for flat tint | Does not sample the atlas |
| Light baking | `light.js`: skylight heightmap BFS + block light BFS (18 emissive blocks), stored as two world-space Uint8 maps | **Recomputed, not read from the save** |
| Sky | `sky.js`: 12 key times of day with horizon/zenith colours, sun direction, sky intensity, cloud lighting | Numbers only; shared by both backends |
| Clouds | `clouds.js`: ray/plane intersection at y=192, tiled block noise | `?clouds=off` disables |
| Fog | `scene.fog = [far*0.30, far*0.88]`, follows render distance | Two values only; no biome or underwater fog |
| Mobs | `mobs.js` + `brain.js`: boxes, UVs, skeletons, six WorldClips, behaviour machine | Procedural, **no save entities** |
| Contact shadow | One 0.5-radius blob under each body | Aligned with 26.4 |

---

## 2. Gaps, ordered by visual impact

### 2.1 Lighting is recomputed, not read
`nbt.js` never reads a section's `SkyLight`/`BlockLight`; `light.js` re-runs BFS from a heightmap
plus a table of emissive blocks.

- **Symptoms**: redstone lamps, sea lanterns and command-placed lights do not glow; light that
  exists in a cave disappears; spots that are still 15 in the save but hidden by a build go dark.
- **Cost**: medium. Reading it means parsing the two 2048-byte arrays and feeding `lightAtWorld`,
  keeping the BFS as a fallback for missing chunks.
- **Also**: this is a prerequisite for the Nether — skylight is always 0 there, and recomputing
  would light the space under the bedrock ceiling.

### 2.2 Biomes are never read
The section `biomes` palette is not parsed; grass, leaves and water tints come from constants in
the model.

- **Symptoms**: snow biomes have green grass, deserts have green grass, swamp water is clear,
  cherry leaves never turn pink.
- **Cost**: small. Parse `biomes` next to `paletteOf` (same palette+data shape), sample one value
  per (x,z) into the chunk, and let the mesher look up a biome colour table instead of a constant.

### 2.3 Save entities are never read
Only blocks are read; `Entities`/`entities/*.mcs` are untouched. Villagers, item drops, paintings
and armor stands in the world never appear.

- **Cost**: large. Needs an entity-type → model/texture registry, i.e. growing `mobs.js` into a
  real entity registry.

### 2.4 Block entities only get their baked model
Chests are always closed, signs are blank, beds are four separate blocks, furnaces have no fire.
The model layer has no "change geometry from NBT" path.

### 2.5 Fluids: water only
Lava is an ordinary block in `blocks.min.json`, so it draws as an **opaque static cube**: it emits
no light (even though `EMIT` has lava=15, that only feeds block light), its surface does not sink,
and it has no flow direction.

### 2.6 Weather and time of day
No rain or snow. `hour` is a slider/URL parameter; it does not follow `DayTime` from `level.dat`
and time does not advance on its own.

### 2.7 The structure layer is a debug tool
`props.js` is a "put blocks into the world" debug interface (trees, torches), not a reader for
`structure`/`feature`. Structures already in the save are in the block data, so shooting is fine;
generating is not.

### 2.8 No dimension concept
`loadWorld`'s `base` is hard-coded to `'world'`, `DEFAULT_REGIONS` to three `r.*` names, with no
`DIM-1`/`DIM1` selection and no per-dimension height, sky or fog.

---

## 3. Suggested order

1. **Read lighting from the save** (2.1) — on its own it lifts "does it look right" a notch, and it
   is the ticket into the Nether.
2. **Biome tints** (2.2) — least effort, most visible payoff.
3. **Dimension abstraction** (2.8) — paves the way for the Nether by turning sky/fog/ambient/height
   into dimension parameters.
4. Fluids (2.5) and block entities (2.4) — only visible in close-ups.
5. Save entities (2.3) — once we actually want "a world with people in it".
