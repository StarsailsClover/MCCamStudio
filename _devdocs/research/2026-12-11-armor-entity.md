# 实体盔甲与纹饰（26.4 equipment 资产）

//    GitHub@StarsailsClover

上一轮把盔甲纹饰接到了 **物品图标**；这一轮接到 **实体穿戴**。结论先说：26.4 的盔甲不再走
`textures/models/armor/*_layer_1.png`，而是 equipment 资产，贴图目录换了、UV 还是人形盒子那一套。

## 资产位置（client.jar）

| 用途 | 路径 | 尺寸 |
|---|---|---|
| 头盔 / 胸甲 / 靴 | `textures/entity/equipment/humanoid/<material>.png` | 64×32 |
| 护腿 | `textures/entity/equipment/humanoid_leggings/<material>.png` | 64×32 |
| 纹饰蒙版（上身） | `textures/trims/entity/humanoid/<pattern>.png` | 64×32，8 级灰 |
| 纹饰蒙版（护腿） | `textures/trims/entity/humanoid_leggings/<pattern>.png` | 64×32，8 级灰 |

`assets/minecraft/equipment/<material>.json` 只描述「哪个槽用哪张贴图 / 是否可染色 / trim_overrides」，
没有 UV。材质共 8 种：leather、chainmail、copper、diamond、gold、iron、netherite、turtle_scute；
`leather_overlay` 是皮革的第二层（不是独立材质）。

## 模型（javap `HumanoidModel.createArmorMeshSet`）

四个槽用同一套 `createMesh` 的盒子，只改 `CubeDeformation` 和保留的部件：

| 槽 | 部件 | 形变 |
|---|---|---|
| HEAD | head（+hat 子节点） | outer 1.0 |
| CHEST | body、left_arm、right_arm | outer 1.0 |
| LEGS | left_leg、right_leg、body | inner 0.5 |
| FEET | left_leg、right_leg | outer 1.0 |

腿部在 `createBaseArmorMesh` 里额外 `deformation.extend(-0.1)`，pivot y=12、x=∓1.9；所以腿甲比人形腿瘦 0.1 texel。
`ModelLayers` 的 `*_ARMOR` 都是 `HumanoidModel.createArmorMeshSet(INNER_ARMOR_DEFORMATION, OUTER_ARMOR_DEFORMATION)`。

关键坑：**形变只放大几何，不能改 UV**。我们的 `buildRig` 原来用盒子的 w/h/d 算 UV，盒子一膨胀 UV 就整体漂移，
袖子会被采样成一条 2 texel 高的横板。现在 part 可以带 `uvBox: {w,h,d}`，UV 用原始尺寸、几何用膨胀后的尺寸。

## 渲染

- 每帧按当前 pose 重建四套盒子（HEAD/CHEST/LEGS/FEET），先画装备本体，再用同一套几何外扩 0.2 texel 画纹饰，避免共面 z-fighting。
- 纹饰蒙版按 `trim_material` 的 8 色板逐像素上色（与物品图标共用 `src/shared/trim.js` 的 `TRIM_HEX`），开混合、只画 alpha>0.1。
- 皮革可染色层：未染色时 `color_when_undyed = -6265536 = #a06540`，着色器用 `uTint` 乘上去；其它材质 tint 为白。`leather_overlay` 第二层（缝线）在染色层之后、纹饰之前叠一遍，保持不染色。
- 同材质纹饰：`equipment/<material>.json` 的 `trim_overrides` 会换用 `trim/<material>_darker` 8 色板（铜/钻石/金/铁/下界合金 5 套），实体与物品图标共用 `trimHex(material, armorMat)`。
- 头盔同时画 head 和 hat 子节点（hat 再 +0.5），与原版 `createMesh` 的 `extend(0.5)` 对齐；原版贴图在 (32,0) 区域透明，所以视觉上暂时无差异。
- 只有挂了 `HumanoidArmorLayer` 的实体才画甲：zombie / husk / drowned / skeleton / stray / wither_skeleton；村民和苦力怕没有。

## 已知差异

1. 纹饰的 `decal` 模式没有单独 RenderType：不过 26.4 的 18 个 `trim_pattern/*.json` 全是 `"decal": false`，暂时不会触发。
2. 皮甲没有「玩家皮肤覆盖」层（`use_player_texture` 只用于鞘翅 wings），不涉及。
3. 盔甲架已接入（见下节），但未做原版 `pose`（arms / 各部位欧拉角）与手持物品。

## 复现

```bash
node scripts/bake-armor.mjs --jar <client.jar>   # 或 MC_JAR=... npm run entity:armor
npm run gl:shot -- "entity.html?mob=zombie&armor=iron&trim=gold&pattern=coast" out/armor.png
```

URL 参数：`armor=<material>`、`trim=<material>`、`pattern=<pattern>`、`nobase=1`（只画甲，调试用）、`t=<秒>`。
控制台钩子：`__armor(mat, trim, pattern)`、`__gear()`。


## 盔甲架（ArmorStandModel / ArmorStandArmorModel）

`ArmorStandModel.createMesh` 的盒子（贴图 `textures/entity/armorstand/armorstand.png`，64×64）：

| part | tex | box | pose |
|---|---|---|---|
| head | (0,0) | (-1,-7,-1, 2,7,2) | (0,1,0) |
| body | (0,26) | (-6,0,-1.5, 12,3,3) | 0 |
| right_arm | (24,0) | (-2,-2,-1, 2,12,2) | (-5,2,0) |
| left_arm | (32,16) mirror | (0,-2,-1, 2,12,2) | (5,2,0) |
| right_leg | (8,0) | (-1,0,-1, 2,11,2) | (-1.9,12,0) |
| left_leg | (40,16) mirror | (-1,0,-1, 2,11,2) | (1.9,12,0) |
| right_body_stick | (16,0) | (-3,3,-1, 2,7,2) | 0 |
| left_body_stick | (48,16) | (1,3,-1, 2,7,2) | 0 |
| shoulder_stick | (0,48) | (-4,10,-1, 8,2,2) | 0 |
| base_plate | (0,32) | (-6,11,-6, 12,1,12) | (0,12,0) |

盔甲层由 `ArmorStandArmorModel` 提供：复用 humanoid 的全尺寸甲盒，但 pivot 不同——头 y=1、腿 y=11，身体/手臂沿用 humanoid 默认。`armorFaces()` 在 `mobSel.value === 'armor_stand'` 时改这两处 pivot，几何用 `ARMOR_STAND` 骨架的静态 pose（不跑 AI/行走）。

裸模型黑剪影的根因不是贴图：上一帧画皮革甲会把 `uTint` 留在染色值上，裸模型复用了同一 program 却没复位，等于乘 0。现在 `draw()` 在画本体前显式 `uniform4f(uTint, 1,1,1,1)`。盔甲架 PNG 仍从原版 P 模式转成了 RGBA，避免浏览器索引色解码差异。
