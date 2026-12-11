# 下界准备

目标：能把 `DIM-1` 的真实存档拍出原版下界的样子——无天光的红光、近雾、岩浆海、基岩顶板。
现状：加载器（`region.js`/`nbt.js`）与网格器不关心维度，**只要给对路径就能读出方块**，缺的全在「怎么打光、怎么铺天、怎么画岩浆」这三层。

---

## 零、不要客户端也要拿到 `DIM-1` 存档

演示存档里没有 `DIM-1`，而这里的东西没有它一项都签不了字。`mcworld/srv` 里那份原版服务端就能生成，不需要玩家：

```
java -jar server.jar nogui            # 走 stdin，见 cmd.in
execute in minecraft:the_nether run forceload add -32 -32 32 32
save-all flush
stop
```

然后把 `world/DIM-1/region/*.mca` 跟主世界区段放一起，让 loader 指到 `world/DIM-1`。这条路线跟主世界存档同源——**用原版生成，再读文件**，几何上没有任何猜测。

## 一、和主世界的差异（逐条对着代码说）

### 1. 数据路径
- 主世界 `world/region/r.x.z.mca`；下界 `world/DIM-1/region/r.x.z.mca`；末地 `DIM1`。
- `loadWorld({ base })` 已经能接任意 base，`WorldApp.jsx:39`（另有 `src/app/useEngine.js` 一份副本）里 `DEFAULT_REGIONS` 写死了三个区段——把 base 提成参数即可，**这一步几乎零成本**。
- 高度：下界地形 0..127（更高处是空），基岩在 y=0..4 与 y=123..127 两层。我们的 section 表是稀疏的，天然支持；但 `topSolid` 的「从上往下找第一个不透明」会先撞到顶板基岩 → **`snap` 贴地、角色出生点都会跳到天花板**，需要给 `topSolid` 加一个「向下找」的模式（或封顶 y）。

### 2. 光照：天光必须是 0
`light.js` 的天光是「高度图往下灌 15」。下界没有天光，照这套算法会把顶板以下的整片空间照亮成白昼。

- 需要：`buildLight(world, { sky: false, ambient: 0.1 })`——不灌天光，所有位置的 `sky` 记 0。
- 着色器里 `charLight = [lightFactor(sky) * atm.skyK, lightFactor(block)]`；`skyK=0` 时只剩方块光，会**全黑**。原版下界给 `ambient_light = 0.1`，所以还要一个与天色无关的底光项（把 `ambient` 加进 UBO，或在 `lightFactor` 里加常数项）。
- 自发光表已经覆盖 glowstone / lava / magma / shroomlight / soul_torch / crying_obsidian，够用。

### 3. 天空与雾
- 没有太阳、没有云：`clouds=off` 已经支持；`sky.js` 的太阳方位不该参与。
- 天顶/地平线色固定（暗红褐 `#330808` 量级），并且**没有昼夜**。
- 雾距要短：原版下界雾起点约 16 格、终点跟着渲染距离收，比主世界的 `[far*0.30, far*0.88]` 近得多；建议 `[10, 64]` 起步再调。
- 洞穴摄影的通用问题：在封闭空间里视线打不到天，雾色应该跟着「最近遮挡」走——现在只有两档距离雾，下界会更明显地穿帮。

### 4. 岩浆
`blocks.min.json` 里 lava 是个普通方块 → 现在会画成**不透明的静态立方体**。

- 需要一条和 `WATER` 平行的 `LAVA` 通道：`alpha 1`、顶面 `0.875`、tint 用自发光橙（`#ff8a2a` 量级）、`uv=(-1,-1)` 走纯色，或者干脆上 emissive 标记让它不吃雾的暗化。
- 岩浆的「亮」应该体现在顶点 `light` 上（`EMIT.lava = 15` 已在表里），而不是贴图自发光——这样岸边会被照亮。
- 流动方向/液面高度（level 0..7）暂不做，先按满格 0.875 处理，拍远景够。

### 5. 方块
1303 个方块里已含 netherrack / glowstone / soul_sand / nether_portal / magma / basalt / crimson / warped / nether_bricks / obsidian / soul_torch 等，模型层不用补。

要单独确认的三件：
- **灵魂沙**：模型高度 14/16（比整格矮），如果烘焙时按整格处理，人会陷不进去。
- **菌岩（nylium）**：和草方块一样需要 tint，但颜色来自群系常量（下界是固定的两个色）。
- **传送门**：半透明 + 自发光，`TRANSPARENT` 正则里有 `_portal` 吗？没有的话会被当不透明块。

### 6. 坐标与联动
主世界:下界 = 8:1 的坐标换算我们**不需要**（不做双维度联动、不做传送门穿越），但截图里如果要「同一地点对照」，得自己按 8 除。

---

## 二、改动清单（按文件）

| 文件 | 改动 |
|---|---|
| `src/world/light.js` | `buildLight(world, opts)` 支持 `sky:false`；`ambient` 常数项 |
| `src/world/scene.js` | `dimension` 参数：`{ sky, ambient, fogNear, fogFar, zenith, horizon, clouds, sun }`；`charLight` 用 ambient 兜底 |
| `src/world/mesher.js` | `LAVA` 通道（照 `WATER` 抄一条，alpha 1、emissive） |
| `src/world/world.js` | `topSolid` 增加向下搜索 / `maxY` 封顶；`loadWorld({ base })` 由参数给 |
| `src/WorldApp.jsx` | `?dim=nether` → base `world/DIM-1`，默认区段换一套；UI 加维度开关 |
| `src/world/sky.js` | 允许「无太阳」模式，返回固定天顶色 |
| `src/assets/blocks.js` | `TRANSPARENT` 补 `_portal`；必要时补灵魂沙的非整格判定 |

---

## 三、验收

1. **三张定格**：出生点平台（看基岩顶板与红光）、熔岩海远景（看雾与岩浆自发光）、要塞走廊（看纯方块光照亮）。
2. **数值探针**：同一支火把在主世界与下界，`lightFactor` 输出应只差天光项；下界任意露天位置 `sky === 0`。
3. **对照**：主世界同一相机参数（`__cam`）拍一张，确认雾距与色调是「按维度」切换而不是全局改坏。

## 四、风险

- **全黑**：`sky=0` 且 ambient 忘了加，画面直接黑屏——先上 ambient 再关天光。
- **顶板穿模**：`topSolid` 撞基岩，角色会站到天花板；先加封顶再测出生点。
- **雾过浓**：下界雾距如果照主世界公式给，远景会糊成一片；先用 64 收尾再按镜头调。
- **传送门**当不透明块会在门口出现一整块实心紫色，很容易被当成「贴图错了」。

### 2026-12-12 现状

原版 26.4 服务端已经真的生成出一片 `the_nether`，并放进仓库：

- `public/world/nether/region/r.{0,-1}.{0,-1}.mca` 四个区段文件，18 MB，区块 `-16..15`（1024 个）。
- 用 `execute in minecraft:the_nether run forceload add <box>` 分四次 256 区块的框生成——`ForceLoadCommand`
  单条命令上限 256 区块（要 33×33 会直接报 `maximum 256, but specified 1089`）。
- `forceload` 收的是**方块**坐标不是区块坐标：`-256 -256 256 256` 才是 32×32 区块，`-16 -16 16 16` 只有 3×3。

`data/minecraft/dimension_type/the_nether.json`（26.4）里必须照着做的字段：

| 字段 | 值 | 在这里影响什么 |
| --- | --- | --- |
| `ambient_light` | `0.1` | 没有天光，方块光要留底 |
| `has_skylight` | `false` | `buildLight` 要按 `sky:false` 跑 |
| `has_ceiling` | `true` | 不要天空穹顶、太阳月亮星星 |
| `skybox` | `"none"` | 天体与星野关掉 |
| `has_fixed_time` | `true` | 没有日夜曲线 |
| `height` / `min_y` / `logical_height` | `256` / `0` / `128` | 区段范围 0..15 |
| `visual/fog_start_distance` / `fog_end_distance` | `10` / `96` | 雾的起止 |
| `visual/sky_light_color` / `sky_light_factor` | `#7a7aff` / `0.0` | 天光不贡献亮度 |
| `visual/ambient_light_color` | `#302821` | 环境光染色 |

下界的雾**颜色**不在 dimension_type 里，是按群系给的：`worldgen/biome/nether_wastes.json` 带
`minecraft:visual/fog_color: "#330808"`。我们的 `world.biomes.fogColor(id)` 本来就是读群系雾色，
所以下界只差一份下界群系表，着色器一行都不用改。

`?dim=nether` 还差：`scene.load` 支持维度参数（base 指 `world/nether`、区段用这四个文件）、天体与星野关掉、
`buildLight(..., { sky: false })`、上面那两条雾距离、以及下界群系表。
