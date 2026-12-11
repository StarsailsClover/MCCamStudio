# 下界与主世界的坐标联系

下面每一条都是从 `client.jar` 里 26.4 的类读出来的，没有凭记忆填的数。

## 比例

`data/minecraft/dimension_type/*.json`：

| 维度 | `coordinate_scale` | `min_y` | `height` | `logical_height` | `has_skylight` | `has_ceiling` | `skybox` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `overworld` | 1.0 | -64 | 384 | 384 | true | false | （默认） |
| `the_nether` | 8.0 | 0 | 256 | 128 | false | true | `none` |
| `the_end` | 1.0 | 0 | 256 | 256 | true | false | `end` |

`DimensionType.getTeleportationScale(from, to)` = `from.coordinate_scale / to.coordinate_scale`，
所以**主世界 → 下界 x、z 除以 8，下界 → 主世界乘 8，y 从不缩放。**

`NetherPortalBlock.getPortalDestination`（26.4）原文就是：

```java
double teleportationScale = DimensionType.getTeleportationScale(currentLevel.dimensionType(), newLevel.dimensionType());
BlockPos approximateExitPos = newWorldBorder.clampToBounds(entity.getX() * teleportationScale, entity.getY(), entity.getZ() * teleportationScale);
```

## 传送门搜索

`PortalForcer.findClosestPortalPosition(pos, toNether, border)`：

- `radius = toNether ? 16 : 128`（`NETHER_PORTAL_RADIUS` / `OVERWORLD_PORTAL_RADIUS`），单位是**方块**，围绕上面那个近似出口点。
- 在方形范围里查 POI 的 `POI.NETHER_PORTAL`，只留世界边界内、方块仍带 `HORIZONTAL_AXIS` 属性的，按距离平方取最近，同距离取更低的 `y`。
- 一个都没有 → `PortalForcer.createPortal(origin, axis)` 螺旋扩到半径 16 建门框，框是 `FRAME_WIDTH 4` × `FRAME_HEIGHT 5`（搜索盒 3），所以新门最远会落在理想点 16 格内。

## 对这两个存档意味着什么

- 已入库的下界区段是区块 `-16..15`，即下界方块 `-256..255`；按 8:1 覆盖主世界方块 `-2048..2047`，远大于演示主世界（方块 `-16..15`），后者映射到 `-2..1`，稳稳在范围内。
- 演示主世界没有 `level.dat`，也就没有存档里的门表可读；将来的 `?dim=nether` 只能从坐标换算起步，不靠存档里的门。

代码：`src/world/dimensions.js`（`DIMENSIONS`、`teleportScale`、`mapPosition`、`portalSearchRadius`、`clampY`），
测试 `scripts/portal-scale-test.mjs`（15 条断言）。
