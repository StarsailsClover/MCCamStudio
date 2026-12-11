# Nether / overworld coordinate link

Everything below is read off the 26.4 classes in `client.jar`; no remembered values.

## Scales

`data/minecraft/dimension_type/*.json`:

| dimension | `coordinate_scale` | `min_y` | `height` | `logical_height` | `has_skylight` | `has_ceiling` | `skybox` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `overworld` | 1.0 | -64 | 384 | 384 | true | false | (default) |
| `the_nether` | 8.0 | 0 | 256 | 128 | false | true | `none` |
| `the_end` | 1.0 | 0 | 256 | 256 | true | false | `end` |

`DimensionType.getTeleportationScale(from, to)` is `from.coordinate_scale / to.coordinate_scale`, so
**overworld → nether divides x and z by 8, nether → overworld multiplies by 8, y is never scaled.**

`NetherPortalBlock.getPortalDestination` (26.4):

```java
double teleportationScale = DimensionType.getTeleportationScale(currentLevel.dimensionType(), newLevel.dimensionType());
BlockPos approximateExitPos = newWorldBorder.clampToBounds(entity.getX() * teleportationScale, entity.getY(), entity.getZ() * teleportationScale);
```

## Portal search

`PortalForcer.findClosestPortalPosition(pos, toNether, border)`:

- `radius = toNether ? 16 : 128` (`NETHER_PORTAL_RADIUS` / `OVERWORLD_PORTAL_RADIUS`), measured in **blocks** around the approximate exit.
- It queries the POI manager for `POI.NETHER_PORTAL` inside that square, keeps entries inside the world border whose block still has the `HORIZONTAL_AXIS` property, and picks the closest by squared distance, ties broken by lower `y`.
- Nothing found → `PortalForcer.createPortal(origin, axis)` spirals out to radius 16 and builds a frame of `FRAME_WIDTH 4` × `FRAME_HEIGHT 5` (search box 3), so a new portal can land up to 16 blocks away from the ideal spot.

## What that means for our archives

- The staged nether area is chunks `-16..15`, i.e. nether blocks `-256..255`. Through the 8:1 link that covers overworld blocks `-2048..2047` — far more than the demo overworld (blocks `-16..15`), which maps to nether blocks `-2..1`, comfortably inside.
- The demo overworld save has no `level.dat`, so there is no portal list to read; a future `?dim=nether` switch will start from the coordinate mapping, not from saved portals.

Code: `src/world/dimensions.js` (`DIMENSIONS`, `teleportScale`, `mapPosition`, `portalSearchRadius`, `clampY`),
tests in `scripts/portal-scale-test.mjs` (15 assertions).
