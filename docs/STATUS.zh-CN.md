# 现状与计划

对「照 26.4 校准」这一轮的自我审计，以及后面的安排。写于 2026-12-11。

下面每一条都只有三种状态：已做完且验过、已做完但只看了图、没做。
没有一条是「能编译所以算完成」。

---

## 一、已经有的东西

| 模块 | 状态 | 怎么验的 |
|---|---|---|
| Anvil 读档（region + NBT、稀疏 palette、方块态） | 完成 | 读真实 26.4 存档并渲染 |
| 方块模型（1303 个、六面 UV、非立方体几何） | 完成 | 与原版截图并排比对 |
| 网格（剔除、逐角 AO、面朝向明暗、一区块一 draw call） | 完成 | 目视 + 帧时间 |
| 水通道、天空、云、两档雾 | 完成 | 目视 |
| 角色骨骼（盒子、UV、姿态、片段、时间轴） | 完成 | 按 `HumanoidModel`/`PlayerModel` 数值渲染比对 |
| 怪物骨骼（僵尸、骷髅、苦力怕） | 完成 | 按 `HumanoidRenderer` 等数值渲染比对 |
| WorldClip（attack/hurt/swell/death）与 `sampleHold`/`phase` 定格 | 完成 | 定相位出帧 |
| 行为机（`brain.js`） | 完成 | 两帧行为图 |
| 沿折线行走（`__walk`） | 完成 | 连续帧 |
| GL2 后端 | 完成 | 仓库里所有定格图都是它 |
| WebGPU 后端 | **写了，没在真机上验过** | 云端只有 SwiftShader，3–4 fps |
| 60 fps MP4 导出 | 完成 | 端到端回归 |
| 26.4 校准（体型、影子、步态、死亡、红闪） | 完成 | 数值取自反编译源码，再渲染 |
| 两张测试皮肤（`?skin=a`、`?skin=b`） | 完成 | 渲染，并用来结掉 mirror 那个悬案 |

## 二、自查出来的问题

1. **手臂碎条（已修，`496142a`）**：不是贴图坏了，是第二层**每个像素**都外胀 0.5，
   躯干最外一列因此越过肩线、横在手臂前面。改成原版手臂盒 `[-7,-3]`/`[3,7]`，
   且只给头部壳留外胀（头发需要体积）。
2. **怪物体型**（`7fe8691` 修的）：`RIG_ROOT` 把玩家的 0.9375 也套给了怪物，
   顺带因为 `LIFT` 按 24/16 算，怪物还浮空了 0.094 格。
3. **红闪**原本是重烘调色盘，把明暗全洗掉了；改成原版 `0.7 本色 + 0.3 纯红`，两个后端都改。
4. **死亡**原本绕 X 后仰；原版是绕 Z 侧倒 + sqrt 缓动。
5. **苦力怕膨胀**（已修）：原本是等比 1.3、无抖动、无闪白。现在照 `CreeperRenderer.scale`
   逐行抄：`wobble = 1 + sin(swelling·100)·swelling·0.01`、x/z `(1 + 0.4·swelling⁴)·wobble`、
   y `(1 + 0.1·swelling⁴)/wobble`、`swelling = fuse/28`、引信 1.5 s，外加
   `getWhiteOverlayProgress` 的隔格闪白。满胀实测轮廓 1.393 × 1.134，公式预测 1.396 × 1.103。
6. **`docs/*` 语言**：三份审计只写中文，违反仓库「英文为主 + `.zh-CN` 副本」的约定，本提交修掉。

## 三、值得留下的经验

- `__mob(kind, x, y, z, yaw, pose, anim)` 是**七参**。多写一个 `0` 会把 `pose` 顶到 `anim` 位，
  腿就不动了——看起来跟「动画没接上」一模一样。调动画前先数参数。
- `out/still.mjs` 的 eval 是**同步** `new Function`；要等异步就得走 `out/probe3.mjs` 或用 `waitMs`。
- `?time=` 只改天色，不推进场景时钟。定格要用 `{phase: ...}`，别指望 `t`。
- `az=3.1416` 对**角色**是从背后看（角色 yaw=0 朝 −z），对**怪物**却是正面（两边 yaw 约定相反）。
  截图很容易标反。
- 云端长镜头 capture 到 600 s 就超时（3–4 fps），只能拍定格、回本地合成。

## 四、计划

按「解锁的东西多少」排序。

1. ~~苦力怕膨胀对齐原版~~ —— 已完成，见问题 5。
2. **存档光照** —— 已实现，挂在 `?lightsrc=save|bake|auto`（默认 auto），
   测试在 `scripts/world-light-test.mjs`。只有「每个区块 isLightOn 且每个 section 两套光齐全」才信存档，否则回落烘焙。
   **发现：这张演示存档验不了这条路。** 24 个区块共 576 个 section，只有 31 个天光数组、30 个方块光数组，
   而且存下来的值是假的（Y=4 的地下格子报天光 15）。强制 `?lightsrc=save` 整片发黑——正好证明这道闸门有用。
   要真验，得拿一份真正玩过的存档。
3. ~~群系 tint~~ —— **已完成**。数值全部来自随包数据，不靠记忆：
   - 26.4 的群系是**逐方块**存的（每 section 16×16×16，`Strategy.createForBiomes` 的
     `bitsPerAxis = 4`），不再是老的 4×4×4；`region.js:biomeOfSection` 按这个口径解，
     `ChunkAccess.getBiome` 本来就是按方块坐标取。
   - 草/叶/枯叶色是色图取样 —— `rain *= temp; x = ⌊(1-temp)·255⌋; y = ⌊(1-rain)·255⌋;
     pixels[y<<8|x]` —— 照 `ColorMapColorUtil`；群系覆盖与 `dark_forest` / `swamp` 修饰器
     逐字照 `BiomeSpecialEffects.GrassColorModifier`。沼泽要用 `Biome.BIOME_INFO_NOISE`
     （旧版 simplex，种子 2345），`src/world/noise.js` 移植了 `LegacyRandomSource` +
     `GradientNoise`/`SimplexNoise`，拿真类跑五个点对比，误差 < 1e-7。
   - 平均是 `ClientLevel.calculateBlockTint`：半径取 `Options.biomeBlendRadius`，默认 **2** → 5×5。
   - 哪些方块吃色是 `BlockColors.createDefault()` 逐条抄的（`blocks.js:TINT_LAYERS`）；
     `tintindex` 现在能穿过烘焙，所以草方块只染顶面和四个侧面 overlay，底下泥土不染。
   - 云杉叶 0xFF619961、白桦叶 0xFF80A755、睡莲 0xFF206030 这些常数就是原版那几个整数。
   - 回归：`scripts/biome-tint-test.mjs`（29 条）—— 平原/森林/丛林/针叶林/沙漠的色图值、
     沼泽两支、水色、5×5 平均、噪声对 Java、烘焙面表里的 tintindex、真实 section 的群系调色板。
     `?tint=flat` 保留旧的常数管线，用来看前后对照。
   **同一条线上还没做：** 天空与雾色。26.4 把它们搬进了 `EnvironmentAttributes`
   （`minecraft:visual/sky_color|fog_color|water_fog_color`，默认值在
   `dimension_type/overworld.json`），再由 `timelines` 关键帧调制；`SkyRenderer` 读的是探针值，
   不是写死的渐变。这是下一步，群系表里三种颜色已经烘好了。
4. **维度抽象 + 下界**：见 `NETHER.md`，验收就是那里列的三张定格。
5. **WebGPU 真机验证**：后端到现在没在硬件上跑过。要本地 Windows + Edge 跑 60–98 fps，
   再加一个数值探针，确认同一帧 GL2 与 WebGPU 出的是同一批像素。

## 五、需要拍板的两件事

- 这一轮四个中文提交要不要改写？它们的 hash 与另一台机器的提交交错，改写会连带改别人的 hash。
  当前做法：历史不动，从这次起用英文 conventional commit。
- 工作流文档要求 SSH 签名提交，但云端没有签名密钥（`~/.ssh` 只有 `known_hosts`）。
  要么配一把，要么明确记一条例外。
