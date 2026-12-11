# 主世界完成度审计

范围：`src/world/*`（加载、群系、网格、光照、天空）+ `src/assets/*`（方块资产）+ 两个后端的着色。
基线：**Minecraft Java 26.4**，全部对着反编译客户端和随包数据核过——下表每个数字要么来自原版某个类，
要么来自烘出来的资源，并注明出处。

结论：**方块世界、天气、存档里的动物都做到逆向基线了；告示牌文字已经接进世界，只剩箱盖、床合并、
熔炉火焰这类动态方块实体细节。** 方块路径上已经没有「看着差不多」的常数，只剩第二节逐个点名、且都写清替的是
原版哪个字段的那几个开关。

---

## 一、已经对得上的

| 能力 | 实现 | 原版出处 |
|---|---|---|
| Anvil 读档 | `region.js` + `nbt.js`：读 `r.x.z.mca`、稀疏 palette、`block_states.data` 位宽自适应、单值 section 快路径 | `RegionFile`、`PalettedContainer` |
| 方块模型 | `blocks.min.json` 由 26.4 资源烘出，**1303 个方块**，六面 UV 加非立方几何（楼梯、台阶、栅栏、门、告示牌…） | `blockstates/` + `models/` |
| 方块状态 | `facing` / `half` / `open` / `waterlogged` 一路传到网格化 | `BlockState` 属性 |
| 网格化 | `mesher.js`：六面邻接剔除、每角 AO、面朝向明暗 1.00 / 0.80 / 0.60 / 0.50，每顶点 11 float，每区块一个 draw | `FaceBakery`、`AmbientOcclusionCalculator` |
| 群系数据 | `region.js#biomeOfSection` 读 section 的 `biomes` palette（16³，`bitsPerAxis = 4`） | `PalettedContainer<Holder<Biome>>` |
| 群系着色 | `biome.js`：`ColorMapColorUtil` 索引 `y<<8\|x`、`calculateBlockTint` 5×5 混合、沼泽 `SimplexNoise(LegacyRandomSource(2345L), true)`、红石 `getColorForPower` 16 档、多层 `TINT_LAYERS`（`pink_petals`、`wildflowers`） | `BiomeColors`、`ColorMapColorUtil`、`RedstoneWireBlock` |
| 光照输入 | `light.js` 读存档里的 `SkyLight`/`BlockLight` DataLayer（2048 B，`i = (y·16+z)·16+x`，偶格低半字节），带覆盖率闸门：每个区块 `isLightOn` **且**每个 section 两种光都有数组，否则退回高度图 BFS | `ChunkSerializer`、`DataLayer`、`LevelLightEngine` |
| 天空 / 雾 / 云色 | `env.js` + 由 26.4 烘出的 `timelines.min.json`：`KeyframeTrackSampler`（CubicBezier，四次牛顿后二分）、`MULTIPLY_RGB` / `MULTIPLY_ARGB` / `MULTIPLY` / `MAXIMUM`、`atmosphericFog` 走 `srgbLerp`、`renderDistanceFog` | `Timelines.OVERWORLD_DAY`、`AtmosphericFogEnvironment`、`FogEnvironment` |
| 按群系的天空 | `scene.js#atmosphere` 取 `dimension_type/overworld.json` 的 `sky_color` / `fog_color` / `cloud_color` 作基色，再叠群系覆写 | `EnvironmentAttributes`、`BiomeSpecialEffects` |
| 日出日落扇形 | `skymesh.js#buildSunriseFan` 把原版 18 顶点扇形烘成 48 顶点三角列表，`100u / 120u+120side−40up`，`placeSunriseFan` 按太阳方位旋转，顶点 alpha 1 → 外圈 0 | `SkyRenderer#buildSunriseFan` |
| 星空 | 种子 10842，1500 次尝试 → **780 颗**，半径 100，JOML `lookAt` 基底，OVERLAY 混合所以贡献是 `b²` | `SkyRenderer#buildStars`、`BlendFunction.OVERLAY` |
| 太阳 / 月亮 | 贴图抽到 `world/env/sun.png`（32×32）和 `moon_phases.png`（4×2），`buildCelestialQuad` + `applyCelestialBodyTransform`（角点 ±1、`translate(0,100,0)`、缩放 30/20）；`sunAngleOf(hour) = (hour−12)/24·2π` | `SkyRenderer#buildCelestialQuad`、`Timelines.SUN_ANGLE` |
| 云 | `clouds.js`：由烘出的 `clouds.png` alpha 掩码决定 12×4×12 格子，`prepare` 的滚动（每格 400 tick、每 tick 0.03 格、z 偏 3.96），`buildExtrudedCell` 的面规则，`clouds.vsh` 的逐面明暗，0 到 `min(range*16, 2048)` 的线性雾 | `CloudRenderer`、`clouds.vsh` |
| 水 | 单独一趟，alpha 0.78，水面 0.875，走纯色 tint 不采样图集 | `LiquidBlockRenderer` |
| 接触阴影 | 每个角色脚下一块 0.5 半径的阴影 | 原版实体阴影 |
| 后端一致性 | 真机 `parity_dusk`：平均 \|d\| **0.543**、最大 45、画布 0.001% 像素差 >32，且都在太阳光晕边缘一像素 | — |

回归覆盖：`scripts/test-all.mjs --node`（28 组）、`wgsl-layout-test`（16）、`cloud-test`（42）、`lightmap-test`（32）、`sky-mesh-test`（41）、
`sky-env-test`（36）、`biome-tint-test`（29）。

---

## 二、方块路径上还带近似的地方

### 2.1 光照贴图已移植，还剩两个开关是我们的
`src/world/lightmap.js` 现在就是 `lightmap.fsh` 的移植（`get_brightness`、`notGamma`、
环境光 + 天光 + 方块光染色的加法混合），参数来自 `LightmapRenderStateExtractor`：
`blockLightTint` / `ambient_light_color` 取 `EnvironmentAttributes`，`sky_light_color` 和
`sky_light_factor` 取烘好的时间曲线，`BlockFactor = blockLightFlicker + 1.4`，
`BrightnessFactor = options.gamma()`。两个后端的地形都乘这张表；旧的 `0.16 + 0.84·(l/15)^1.8`
拟合、`max(sky, block)` 的冷暖相乘和 `0.30·side` 太阳方向项都删掉了（原版方块没有方向光，
只有 `FaceBakery` 的逐面常数）。

故意还没做满的地方：

- `blockLightFlicker` 钉在 0。原版是每 tick 的随机游走；钉住意味着火把光不闪，但定格可复现。
- 夜视 / 黑暗 / boss 遮罩都是硬 0（这一版没有药水效果）。
- `EMIT` 仍是约 20 个方块名的手写表：表内亮度是对的，没列到的方块不发光。
- gamma 默认 0.5（`options.gamma()`）；`?gamma=0` 走线性，`?gamma=1` 最亮。

端到端核过、不靠眼：00:30 露天地面读数是正午的 0.278 / 0.278 / 0.505，正好等于
`mix(c, notGamma(c), 0.5)`、`c = 0.0392 + [0.48, 0.48, 1]·0.24` 的手算值。

### 2.2 云换成了 26.4 的格子，不再是贴图平面
`clouds.js` 现在建的是原版云网格。旧版是在片元里拿 128×128 可平铺噪声去和 `y = 192` 平面求交，
原版根本没有这层平面。

`CloudRenderer` 真正做的事，和我们逐条对上：

- **格子是 12×4×12 格方块**（`CELL_SIZE_IN_BLOCKS = 12`、`relativeTopY = relativeBottomY + 4`）。
  `textures/environment/clouds.png` 该位置 `ARGB.alpha >= 10` 才算有云（`isCellEmpty`）；贴图
  256×256，一张平铺周期 3072 格。
- **网格落在哪**（`prepare`）：`offset = gameTime % (width*400) + partialTicks`、
  `cloudX = camX + offset*0.03`、`cloudZ = camZ + 3.96`，再按 `width*12` / `height*12` 取模，
  拆成 `cellX/cellZ` 与 `xInCell/zInCell`。我们的顶点烘的是格内坐标，网格原点走 uniform，
  所以滚动一次重建都不用。
- **画哪些面**（`buildExtrudedCell`）：相机 `BELOW_CLOUDS` 时不画 `UP`、`ABOVE_CLOUDS` 时不画
  `DOWN`；侧面只在该邻居为空**且**格子在相机那一半时画（`NORTH` 要 `z > 0`、`WEST` 要
  `x > 0`……）；相机周围 `|x|<=1 && |z|<=1` 的九格再补六面内壁。`FAST` 是 `buildFlatCell`：
  只画一个 `DOWN` 四边形，但用**顶面**颜色。
- **明暗**（`clouds.vsh`）：`DOWN 0.7 / UP 1.0 / NORTH 0.8 / SOUTH 0.8 / WEST 0.9 / EAST 0.9`，
  再乘 `CloudColor`。内壁**不**换色——`FLAG_USE_TOP_COLOR` 只有 flat 那条路会置。
- **半径与雾**：网格半径 `ceil(cloudRange*16/12)` 格，`cloudRange` 默认 **128** 区块
  （`options.renderCloudsDistance = IntRange(2,128)`），`cloudEnd = min(cloudRange*16,
  visual/cloud_fog_end_distance = 2048)`，`clouds.fsh` 是 `alpha *= 1 - linear_fog_value(d, 0,
  cloudEnd)`——**从 0 距离就开始衰减**，所以半径给小了整层云会淡到看不见。默认取 128 而不是
  「对演示存档友好」的小数字，原因就在这。

数字：128 区块整圈是 36,718 个四边形 / 3.36 MB 顶点，重建一次 37 ms，而重建只在相机跨过
12 格方块时发生（云漂移 0.6 格/秒，也就是 20 秒一次）。默认值可以用 `?clouds=fancy|fast|off`、
`?cloudrange=2..128` 覆盖。

### 2.3 雨柱高度用的是两条件替身

`world.js#motionBlockingHeight` 取第一块「非空气且烘焙模型不是 `cross`」的方块（花草跳过，
水/树叶/雪层会挡住搜索）。原版问的是 `Level#getHeight(MOTION_BLOCKING, x, z)`，走的是真正的
`BlockState#isSolid` / `blocksMotion` 判定，还带上流体自身高度。替身在这次截图涉及的每一列上
都和原版一致，但它是判定近似、不是 heightmap——天气这条路里唯一剩下的非原版条款，写在这里
免得被当成移植。

### 2.4 兜底光照烘焙比原版光引擎粗
存档光照不可用时，走高度图 BFS，水/树叶/冰做一次衰减。原版 `LevelLightEngine` 按方块不透明度做 16 级传播。

- **看得出来的地方**：不带光照数据的存档里，洞穴和屋檐下亮得偏均匀。
- **成本**：中；只影响没有光照数据的存档（演示存档是带光的，所以定格看到的是存档那条路）。

---

## 三、整块还缺的

按「一帧里多容易被看出来」排序。

1. **存档实体里的装饰类** —— 猪/牛/羊/鸡和盔甲架已经能从存档里出来，但村民、物品展示框、画还没有骨架，`SAVE_KINDS` 会把它们过滤掉，而不是画错。它们也没有动画：存档给的就是一个静止姿态。
2. **方块实体** —— 数据已经读了（`blockents.js`：牌面正反面文字、熔炉计时、箱子内容）。告示牌正反面文字已接（`signmesh.js` + `scene.js:signTextData`，立牌/墙挂/悬挂三种模型共用）；箱子仍保持关闭（静态存档的 `openCount` 本来就是 0），床是两个方块状态半边、模型本来就对得上，熔炉的燃烧面来自方块状态（`lit=true`），mesher 一直认这个。
3. **月相 / 日历** —— `scene.moonPhase` 钉在 0（`full_moon`）；原版从世界天数读 `EnvironmentAttributes.MOON_PHASE`。
4. **流体高度** —— 水面一律画在 0.875；原版按 `FluidState.getOwnHeight()`（流动水每级降 0.125，拐角取平均）。
5. **区块流式加载** —— 半径在载入时定死（默认 4 → 9×9 区块），没有增量加载/卸载，长镜头推不出去。
6. **水下 / 岩浆雾** —— `atmosphericFog` 只建模空气情况，进水里、进岩浆里不换雾色和距离。
7. **维度抽象** —— 现在全是主世界。`NETHER.md` 有验收标准；原先的卡点是 bedrock 顶下的天光没有意义，这条现在由存档光照那条路顺带解决了（下界的 `SkyLight` 数组本来就是 0）。

---

## 四、演示存档验不了的东西

`public/world/region/r.{0.0,0.-1,-1.0,-1.-1}.mca` 共 8.8 MB：65 个区块，群系只有 ocean 1125 / plains 761 /
forest 149，零实体，没有 `DIM-1`，level 数据里没有天气和日历。所以沼泽与樱花着色、实体渲染、下界、下雨，
都得换一份存档才能靠眼睛验收。

---

## 五、「主世界做完」的验收标准

1. ~~光照贴图按 `LightTexture` 移植完；发光亮度从 jar 烘表；代码里不再有 `pow(l/15, 1.8)`。~~
2. ~~云改成 `clouds.png` + 滚动 + 维度高度。~~
3. ~~天气（雨雪粒子、天空压暗、光照贴图去饱和）。~~
4. ~~存档实体至少覆盖静态那几种（盔甲架、物品展示框、画、村民）。~~ 盔甲架和四种农场动物已接；展示框/画/村民还没接。
5. 方块实体覆盖箱子 / 告示牌 / 床 / 熔炉；告示牌已完成，箱盖与床合并未做。
6. ~~月相从世界天数读。~~ 改从 `timeline/moon.json` 取样；在有 `level.dat` 之前日历从 day 0 起。
7. 一份带沼泽、樱花林、洞穴、下雨的存档，用来眼验上面全部。

---

## 六、2026-12-11 复核

对着代码核，不对着计划核。§三 里六项仍未完成，每行都写了证明它的那一行代码，以及动手前必须先读的源码。

| # | 项目 | 状态 | 证据 | 「做完」需要什么 |
|---|---|---|---|---|
| 1 | ~~月相~~ **已完成** | 原来是常量 0 | 从 jar 里的 `data/minecraft/timeline/moon.json` 取样（周期 192000，每 24000 tick 一个键，键 0 = `full_moon`，键值就是图集顺序的 `MoonPhase` 名）：`env.js:moonPhaseOf(totalTicks)`，`?moon=0..7` 可钉相拍定格，`scripts/moon-phase-test.mjs` 42 条断言。演示存档没有 `level.dat`，日历从 day 0 起算；接上 `DayTime` 是同一个式子 |
| 2 | ~~流体液面高度~~ **已完成** | 原来是 `WATER_TOP = 0.875` | 按反编译出来的 26.4 方法体逐条落地：`FlowingFluid.getOwnHeight = amount / 9`（`AMOUNT_MAX` 9）、`getHeight = hasSameAbove ? 1 : ownHeight`、`FluidRenderer.getHeight`（实心邻居 `-1`、可穿过 `0`）、`calculateAverageHeight`（≥0.8 记十份、负值丢弃）、顶面 `0.001` 内缩。算术在 `src/world/fluid.js`，`mesher.js` 逐角喂高度，`scripts/fluid-height-test.mjs` 28 条断言。方块状态映射：`amount = level >= 8 ? 8 : 8 - level` |
| 3 | ~~水下 / 岩浆雾~~ **已完成** | 缺 | 按 `WaterFogEnvironment`（start -8、end 96 × max(0.25, waterVision)、颜色 #050533）与 `LavaFogEnvironment`（0.25 / 1.0，抗火 0 / 5，旁观 -8 / 渲染距离一半，颜色 #991900）落地。`env.js` 里是 `mediumFogRange`，`scene.mediumAt(eye)` 按眼睛方块判介质；这两个环境都把 `skyEnd = cloudEnd = environmentalEnd`，所以雾色同时当地平线色。`?medium=water|lava|air` 可以强制介质拍定格，`scripts/medium-fog-test.mjs` 10 条断言。没有玩家属性，waterVision 钉 1 |
| 4 | 方块光闪烁 | 完全没有 | `grep blockLightFlicker src/` 零命中——不是「钉 0」，是这一项不存在 | `LightTexture.updateLightTexture` 的抖动项；归在光照贴图那条线，视觉优先级低 |
| 5 | ~~区块流式加载~~ **原型** | 缺 | `?stream=1`（配 `?streamradius=`、`?loadradius=`）下的流式原型：`RegionSource` 每个区段文件只取一次，`loadStreamChunk` 先把 8 个邻居的**数据**补齐再建网格（面剔除和 AO 才对），每 700ms 补 2 个区块；`dropStreamChunk` 在区块离开 `radius + 1` 时回收 GL 缓冲并把计数减回去。光照直接用存档里的，不重算。还差：移动机位的黄金测试、按 section 粒度 |
| 6 | 维度抽象 | 缺 | `WorldApp.jsx:39` 写死三个主世界 `r.*`；没有 `?dim=` | `NETHER.md` 的改动清单，已按真正持有区段列表的文件更正 |

这一轮**关掉**两件事：§2.3 的雨柱高度仍是两段式近似，但已经不是雨帧里最大的视觉误差（现在是 WebGPU 的 alpha 差）；告示牌文字已从 `blockents.js` 的数据层接到世界渲染，箱盖/床合并仍按线边界留在范围之外。

「主世界做完」的诚实排序：先 1 → 2 → 3（普通定格图里就看得见），再 5（一摇镜头就需要），最后 4。6 根本不是主世界的事，它是下界的前置，跟 `NETHER.md` 一起排。


---

## 七、2026-12-12 告示牌文字

- `src/shared/signText.js`：从 ItemStudio 抽出 `BANNER_DYE` 与 `signTextPixels`，UI 与世界共用同一套
  26.4 字体光栅化（拉丁 `MC Bitmap` 16px、Unifont 11px；立牌/墙挂 90×10、悬挂牌 60×9）。
- `src/world/signmesh.js`：把像素水平连续段拆成四边形，走世界顶点 `uv=(-1,-1)` 的纯色 + tint 通路，
  不新建纹理；正反两面 z 偏移 0.08 格，`glowing` 只抬到 `light=1000`，不用 canvas shadow 以避免白块。
- `src/world/scene.js`：`updateAnim` 每 20 Hz 从 `world.blockEntities` 筛 sign/hanging_sign，按坐标、
  方块名、状态、正反面文本缓存顶点，和书/附魔符文共用 `animHandle`。
- `src/assets/blocks.js`：`ofState` 认 `rotation`（22.5° 一档），立牌/悬挂牌的模型和文字一起转。
- 测试：`npm run world:sign`（几何/UV/亮度）、`npm run motion:test`；`test:node` 37 组全过。
- 验收截图：`out/world-sign-final2.png`（立牌，rotation=0，MCCS/Hello/世界/26.4 可读）；墙挂与悬挂牌
  只做几何 bounds，未单独拍图。
- 边界：存档没有 `block_entities` 时仍空白；文字无原版柔光；深度偏移靠 0.08 格，极远距离仍可能
  z-fighting。箱盖开合、床合并、熔炉动态火焰仍未做。
