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
- 皮革可染色层：未染色时 `color_when_undyed = -6265536 = #a06540`，着色器用 `uTint` 乘上去；其它材质 tint 为白。
- 只有挂了 `HumanoidArmorLayer` 的实体才画甲：zombie / husk / drowned / skeleton / stray / wither_skeleton；村民和苦力怕没有。

## 已知差异

1. 头盔的 hat 子层没画：所有原版盔甲贴图在 (32,0) 的 hat 区域都是透明的，暂时无影响；自定义材质如果画了帽子层会缺。
2. `equipment/*.json` 的 `trim_overrides`（同材质纹饰用 `trim/<material>_darker` 色板）没实现，目前所有纹饰都用标准 8 色板。
3. `leather_overlay` 第二层没画（52 个不透明像素的缝线层）。
4. 纹饰的 `decal` 模式（silence/vex 等贴花型图案）没有单独的 RenderType，统一按普通混合画。

## 复现

```bash
node scripts/bake-armor.mjs --jar <client.jar>   # 或 MC_JAR=... npm run entity:armor
npm run gl:shot -- "entity.html?mob=zombie&armor=iron&trim=gold&pattern=coast" out/armor.png
```

URL 参数：`armor=<material>`、`trim=<material>`、`pattern=<pattern>`、`nobase=1`（只画甲，调试用）、`t=<秒>`。
控制台钩子：`__armor(mat, trim, pattern)`、`__gear()`。
