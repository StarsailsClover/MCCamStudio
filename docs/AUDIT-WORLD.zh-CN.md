# 主世界完成度审计

范围：`src/world/*`（加载、群系、网格、光照、天空）+ `src/assets/*`（方块资产）+ 两个后端的着色。
基线：**Minecraft Java 26.4**，全部对着反编译客户端和随包数据核过——下表每个数字要么来自原版某个类，
要么来自烘出来的资源，并注明出处。

结论：**方块世界这层已经做到逆向基线；还差的两处保真度是光照贴图曲线和云，缺的整块功能是天气、
存档实体和方块实体细节。** 方块路径上已经没有「看着差不多」的常数，只剩第二节点名的两个。

---

## 一、已经对得上的

| 能力 | 实现 | 原版出处 |
|---|---|---|
| Anvil 读档 | `region.js` + `nbt.js`：读 `r.x.z.mca`、稀疏 palette、`block_states.data` 位宽自适应、单值 section 快路径 | `RegionFile`、`PalettedContainer` |
| 方块模型 | `blocks.min.json` 由 26.4 资源烘出，**1303 个方块**，六面 UV 加非立方几何（楼梯、台阶、栅栏、门、告示牌…） | `blockstates/` + `models/` |
| 方块状态 | `facing` / `half` / `open` / `waterlogged` 一路传到网格化 | `BlockState` 属性 |
| 网格化 | `mesher.js`：六面邻接剔除、每角 AO、面朝向明暗 1.00 / 0.80 / 0.62 / 0.50，每顶点 11 float，每区块一个 draw | `FaceBakery`、`AmbientOcclusionCalculator` |
| 群系数据 | `region.js#biomeOfSection` 读 section 的 `biomes` palette（16³，`bitsPerAxis = 4`） | `PalettedContainer<Holder<Biome>>` |
| 群系着色 | `biome.js`：`ColorMapColorUtil` 索引 `y<<8\|x`、`calculateBlockTint` 5×5 混合、沼泽 `SimplexNoise(LegacyRandomSource(2345L), true)`、红石 `getColorForPower` 16 档、多层 `TINT_LAYERS`（`pink_petals`、`wildflowers`） | `BiomeColors`、`ColorMapColorUtil`、`RedstoneWireBlock` |
| 光照输入 | `light.js` 读存档里的 `SkyLight`/`BlockLight` DataLayer（2048 B，`i = (y·16+z)·16+x`，偶格低半字节），带覆盖率闸门：每个区块 `isLightOn` **且**每个 section 两种光都有数组，否则退回高度图 BFS | `ChunkSerializer`、`DataLayer`、`LevelLightEngine` |
| 天空 / 雾 / 云色 | `env.js` + 由 26.4 烘出的 `timelines.min.json`：`KeyframeTrackSampler`（CubicBezier，四次牛顿后二分）、`MULTIPLY_RGB` / `MULTIPLY_ARGB` / `MULTIPLY` / `MAXIMUM`、`atmosphericFog` 走 `srgbLerp`、`renderDistanceFog` | `Timelines.OVERWORLD_DAY`、`AtmosphericFogEnvironment`、`FogEnvironment` |
| 按群系的天空 | `scene.js#atmosphere` 取 `dimension_type/overworld.json` 的 `sky_color` / `fog_color` / `cloud_color` 作基色，再叠群系覆写 | `EnvironmentAttributes`、`BiomeSpecialEffects` |
| 日出日落扇形 | `skymesh.js#buildSunriseFan` 把原版 18 顶点扇形烘成 48 顶点三角列表，`100u / 120u+120side−40up`，`placeSunriseFan` 按太阳方位旋转，顶点 alpha 1 → 外圈 0 | `SkyRenderer#buildSunriseFan` |
| 星空 | 种子 10842，1500 次尝试 → **780 颗**，半径 100，JOML `lookAt` 基底，OVERLAY 混合所以贡献是 `b²` | `SkyRenderer#buildStars`、`BlendFunction.OVERLAY` |
| 太阳 / 月亮 | 贴图抽到 `world/env/sun.png`（32×32）和 `moon_phases.png`（4×2），`buildCelestialQuad` + `applyCelestialBodyTransform`（角点 ±1、`translate(0,100,0)`、缩放 30/20）；`sunAngleOf(hour) = (hour−12)/24·2π` | `SkyRenderer#buildCelestialQuad`、`Timelines.SUN_ANGLE` |
| 水 | 单独一趟，alpha 0.78，水面 0.875，走纯色 tint 不采样图集 | `LiquidBlockRenderer` |
| 接触阴影 | 每个角色脚下一块 0.5 半径的阴影 | 原版实体阴影 |
| 后端一致性 | 真机 `parity_dusk`：平均 \|d\| **0.543**、最大 45、画布 0.001% 像素差 >32，且都在太阳光晕边缘一像素 | — |

回归覆盖：`scripts/test-all.mjs --node`（25 组）、`wgsl-layout-test`（14）、`sky-mesh-test`（41）、
`sky-env-test`（36）、`biome-tint-test`（29）。

---

## 二、方块路径上还带近似的地方

### 2.1 光照曲线是拟合，不是光照贴图
`light.js#lightFactor` 是 `0.16 + 0.84·(l/15)^1.8`，`EMIT` 是一张手写的 20 个方块名、「原版量级」亮度表。
原版两样都不这么做：`LightTexture` 每帧用 `skyDarken` 和方块光颜色生成一张 **16×16 RGB 光照贴图**，
地形着色器按 `(blockLight, skyLight)` 查表；发光亮度写在 `Blocks.java` 的 `lightEmission`，一个方块一个值。

- **看得出来的地方**：火把照的房间衰减略偏；没列进表的发光方块（蜡烛、别的状态的铜灯、重生锚…）完全不亮。
- **成本**：中。移植 `LightTexture`（约 120 行），发光亮度改成从 jar 烘表而不是手敲，然后两个后端统一查表。
- 这是地形路径上最后一个「看着差不多」的常数，排第一。

### 2.2 云是程序噪声，不是原版云贴图
`clouds.js` 生成 128×128 可平铺格点噪声，片元里按视线与 `y = 192` 平面求交。原版是从
`textures/environment/clouds.png` 取图的云平面，自带滚动速度，高度取 `dimension_type`，颜色走时间曲线。

- **看得出来的地方**：云形状永远和真实客户端对不上，没有滚动漂移，换维度也没有高度差。
- **成本**：小。抽出贴图，加一个滚动 uniform，视线求交保留。

### 2.3 兜底光照烘焙比原版光引擎粗
存档光照不可用时，走高度图 BFS，水/树叶/冰做一次衰减。原版 `LevelLightEngine` 按方块不透明度做 16 级传播。

- **看得出来的地方**：不带光照数据的存档里，洞穴和屋檐下亮得偏均匀。
- **成本**：中；只影响没有光照数据的存档（演示存档是带光的，所以定格看到的是存档那条路）。

---

## 三、整块还缺的

按「一帧里多容易被看出来」排序。

1. **天气** —— 没有雨雪，`rainBrightness` 钉在 1，没有雨天雾修正，没有 `WeatherAttributes`。原版下雨还会压暗天空、给光照贴图去饱和。
2. **存档实体** —— `Entities/*.mcs` 完全没读。村民、物品展示框、画、盔甲架、存档里的生物都不会出现。成本是要建一张「实体类型 → 模型/贴图」注册表。
3. **方块实体** —— 箱子永远是关的，告示牌是空的，床是四个独立方块，熔炉没有燃烧态；旗帜、头颅、潜影盒、饰纹陶罐都是静态。目前只有 `bookmesh.js` 一个专门网格。
4. **月相 / 日历** —— `scene.moonPhase` 钉在 0（`full_moon`）；原版从世界天数读 `EnvironmentAttributes.MOON_PHASE`。
5. **流体高度** —— 水面一律画在 0.875；原版按 `FluidState.getOwnHeight()`（流动水每级降 0.125，拐角取平均）。
6. **区块流式加载** —— 半径在载入时定死（默认 4 → 9×9 区块），没有增量加载/卸载，长镜头推不出去。
7. **水下 / 岩浆雾** —— `atmosphericFog` 只建模空气情况，进水里、进岩浆里不换雾色和距离。
8. **维度抽象** —— 现在全是主世界。`NETHER.md` 有验收标准；原先的卡点是 bedrock 顶下的天光没有意义，这条现在由存档光照那条路顺带解决了（下界的 `SkyLight` 数组本来就是 0）。

---

## 四、演示存档验不了的东西

`public/world/region/r.{0.0,0.-1,-1.0,-1.-1}.mca` 共 8.8 MB：65 个区块，群系只有 ocean 1125 / plains 761 /
forest 149，零实体，没有 `DIM-1`，level 数据里没有天气和日历。所以沼泽与樱花着色、实体渲染、下界、下雨，
都得换一份存档才能靠眼睛验收。

---

## 五、「主世界做完」的验收标准

1. 光照贴图按 `LightTexture` 移植完；发光亮度从 jar 烘表；代码里不再有 `pow(l/15, 1.8)`。
2. 云改成 `clouds.png` + 滚动 + 维度高度。
3. 天气（雨雪粒子、天空压暗、光照贴图去饱和）。
4. 存档实体至少覆盖静态那几种（盔甲架、物品展示框、画、村民）。
5. 方块实体覆盖箱子 / 告示牌 / 床 / 熔炉。
6. 月相从世界天数读。
7. 一份带沼泽、樱花林、洞穴、下雨的存档，用来眼验上面全部。
