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
| 网格（剔除、逐角 AO、`FaceBakery` 面朝向明暗、一区块一 draw call） | 完成 | 目视 + 帧时间 |
| 地形光照（26.4 `lightmap.fsh` 直译，`?gamma=`） | 完成 | 单测 + 端到端比值对手算 |
| 水通道、天空、两档雾 | 完成 | 目视 |
| 云（26.4 的 12×4×12 格子、`clouds.png` 掩码、滚动、逐面明暗、云雾） | 完成 | `cloud-test` + 正午/黄昏/午夜定格，fancy 与 fast 各一张 |
| 角色骨骼（盒子、UV、姿态、片段、时间轴） | 完成 | 按 `HumanoidModel`/`PlayerModel` 数值渲染比对 |
| 怪物骨骼（僵尸、骷髅、苦力怕） | 完成 | 按 `HumanoidRenderer` 等数值渲染比对 |
| WorldClip（attack/hurt/swell/death）与 `sampleHold`/`phase` 定格 | 完成 | 定相位出帧 |
| 行为机（`brain.js`） | 完成 | 两帧行为图 |
| 沿折线行走（`__walk`） | 完成 | 连续帧 |
| GL2 后端 | 完成 | 仓库里所有定格图都是它 |
| WebGPU 后端 | **真机验过** | 晴/夜两帧与 GL2 一致（平均差 0.63 / 0.57）；天气在画布 alpha 修好后从 8.76 降到 8.45，`solid` 档从 4.93 降到 1.955 |
| 60 fps MP4 导出 | 完成 | 端到端回归 |
| 26.4 校准（体型、影子、步态、死亡、红闪） | 完成 | 数值取自反编译源码，再渲染 |
| 两张测试皮肤（`?skin=a`、`?skin=b`） | 完成 | 渲染，并用来结掉 mirror 那个悬案 |
| 世界动作轨道（原生） | 完成 | 视频追踪轨道在 `WorldTrack` 打开；`ui:assert` 检查 8 通道、曲线、scrub 与播放，`world-track.png` 对照 |
| 世界 BVH（原生） | 完成 | 右栏“导入 BVH”走 `parseBVH` + `retarget`，真实上传 `wave.bvh` 后 20 帧 / 15fps 进 `WorldTrack`；`ui:assert` 检查轨道打开与帧数，`world-bvh.png` 对照 |
| 世界 60fps 输出（原生） | 完成 | “输出”区 30 / 60fps 分段、当前帧 PNG、MP4；`world-output.png` 对照 |
| HUDStudio（H1–H4.7） | 完成 | 572 GUI PNG + 41 效果图标；快捷栏/物品栏/28 容器/创造模式/控件/页签/滚动条/Boss/效果/Toast/定位条/工具提示/收纳袋/活跃玩家/附魔与药水文本样式/玩家列表含心形闪烁/旁观者/跳跃条；`hud:test` 坐标、样式与字节回归 |
| ModelStudio B0（ModelDoc） | 完成 | `src/model/{doc,bbmodel,javaModel}.js`：`mccs:model@1` 文档、`bbmodel` 5.0/4.x、`java_block` 26.4 往返逐字段一致（box UV、ZYX 旋转、rescale、inflate、26.3+ shade_direction_override、1.21.11+ 多轴旋转）；`model-doc` 进 `test:node`；路线见 `docs/MODELSTUDIO.zh-CN.md` |
| ModelStudio B1（结构工作区可编辑） | 完成 | `writeNBT`/typed NBT、`structDoc`（六样本 + 箱子方块实体往返、rotateY/mirror/resize/pruneAir）、`pick.js` 体素 DDA 拾取、Struct 工作区编辑面板（调色板/尺寸/选区/撤销重做/旋转/镜像/导出 .nbt）；`struct-edit` 进 `test:node`，`struct:edit-ui` 浏览器回归；见 `docs/STRUCT-EDIT.zh-CN.md` |
| ModelStudio B2（模型工作区） | 完成 | `model/{transform,mesh,pick,render,edit,exportPack}.js` + `ui/ModelStudio.jsx`（第九工作区「模型」）：WebGL2 渲染/点选/拖拽、逐面与 Box UV 编辑、原版贴图图集裁剪、像素画笔、`.bbmodel` 往返、资源包与 MCSE 导出（`patch-lines.txt`）；`model-render` + `model-edit` 进 `test:node`，`model:ui` 浏览器回归；`ui:audit`/`ui:assert` 已登记「模型」；见 `docs/MODELSTUDIO.zh-CN.md` |
| ModelStudio B3（实体骨骼与动画） | 完成 | `entity/{presetToDoc,modelMesh,docAnim,docEdit,exportMcse}.js`；EntityView 本体改消费 ModelDoc（与旧 buildRig 逐顶点/UV 相等、光栅 RMSE=0）；Entity 工作区骨架树/拖放父子/pivot 拖拽/关键帧时间线；`.bbmodel` + MCSE（Java 实体模型类 + 动画 JSON 表 + PNG + patch-lines）；`entity-model`（705 断言）进 `test:node`，`entity:model-ui` 浏览器回归；见 `docs/ENTITY-MODEL.zh-CN.md` |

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
7. **WebGPU 的云，两个引导期 bug，都只有真机才看得见。**
   云那一趟被 `this.cloudBuf` 挡住，可这个缓冲正是在同一个分支里由 `setCloudMesh` 建的，
   于是永远不建：场景里 36 708 个四边形，屏幕上一个像素都没有，而 WebGL2 一切正常。
   把这道门去掉之后，`setCloudMesh` 又用 `this.cloudCap * 2` 算容量，而 `cloudCap` 还是
   `undefined` → `NaN` → `createBuffer({size: NaN})` 抛异常，整帧挂掉、页面退回 WebGL2 摄影棚，
   看上去像「WebGPU 不可用」，其实只是云缓冲算错了。
   两条现在都有 `wgsl-layout-test` 的文本断言守着（不许 `if (this.cloudBuf && …)` 当门槛；
   扩容必须用 `this.cloudCap || 0`）。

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
   **天空 / 雾 / 云：同一条线已做完。** `SkyRenderer.extractRenderState` 读的是
   `EnvironmentAttributes.SKY_COLOR` / `SUNRISE_SUNSET_COLOR` 的探针值，昼夜形状来自
   `Timelines.OVERWORLD_DAY` 的关键帧修饰轨道。`scripts/bake-timelines.mjs` 把这些轨道
   （天空/雾/云倍率、天光色/强度/等级、星亮度、日出日落 ARGB 曲线、仅留档的角度曲线）
   原样烘进 `public/world/timelines.min.json`；`src/world/timeline.js` 逐行移植
   `KeyframeTrackSampler`（周期回绕、同 tick 关键帧、三次贝塞尔缓动）；`src/world/env.js`
   把修饰值乘到群系色上，并实现 `AtmosphericFogEnvironment.getBaseColor`
   （`fog = lerp(fog_color, sky_color, 1 - pow(...))`）。原来手画的 `sky.js` 渐变表和
   0.83 rad 太阳倾角都删了 —— 太阳现在走原版 `(cos a, sin a, 0)` 平面，雾距来自
   `FogRenderer.setupFog` 的渲染距离项。回归：`scripts/sky-env-test.mjs`（36 条）。
   **日出日落扇形 + 星空：已画。** `src/world/skymesh.js` 移植了 `SkyRenderer.buildStars`
   （1500 个种子四边形，`RandomSource(10842)`、JOML `rotateTowards` 基底、半径 100 —— 过单位
   球壳后剩 780 个）与 `buildSunriseFan`（18 顶点扇，中心白不透明、环白透明，因为 WebGPU 没有
   triangle-fan，这里展开成三角列表）。把原版 `rotateDegrees(XP, 90) · rotateDegrees(ZP, 90|270)`
   推到底会发现它不是竖着的圆盘，而是**贴地平的楔形**：顶点 100·u、环 120·u + 120·side − 40·up
   （u 指向太阳方位）；`scale(1,1,alpha)` 那一步在局部空间里压扁竖向，所以太阳升高时楔形跟着塌，
   混合用 `BlendFunction.TRANSLUCENT`。星点用 `OVERLAY`（`SRC_ALPHA, ONE`），而原版喂的
   `ColorModulator` 是 `(b,b,b,b)`，叠上去是 `b²` 不是 `b`。两个后端都在天球之后、云之前画。
   回归：`scripts/sky-mesh-test.mjs`（29 条：种子确定性、780 颗、半径 100、顶点/环透明度、
   环的范围、黎明与黄昏朝向、星野旋转）。`?skyext=off` 可整体关掉做 A/B。
   **太阳 / 月亮圆面：已画，相位问题也结了。** `scripts/bake-celestial.mjs` 直接从 jar 里取
   `textures/environment/celestial/sun.png` 和八张 `moon/*.png`（`celestials` 图集就是那个目录
   加空前缀），按 `MoonPhase.index` 顺序拼成 4×2 的一张图。`buildSunQuad` / `buildMoonQuad`
   复刻 `buildCelestialQuad` + `applyCelestialBodyTransform`：角点 (±1,0,±1)，先
   `translate(0,100,0)` 再 `scale(size,1,size)`（太阳 30、月亮 20），外面套
   `rotate(YP,-90) · rotate(XP, 角度)`。推完得到
   `(−100·sin − s·sz·cos, 100·cos − s·sz·sin, s·sx)`，即天体在 X-Y 平面里绕——270° 在东、
   0° 在头顶、90° 在西。这**就是** `SUN_ANGLE` 曲线的相位：`ang = (hour−12)/24·2π` 正好给出
   6:00 东 / 12:00 顶 / 18:00 西 / 24:00 地平线下，时钟和 `Timelines` 自洽，不用再拿真客户端校准。
   CELESTIAL 用 `BlendFunction.OVERLAY`，所以日月是叠亮在天空上的；天空着色器里那团替身光斑已删。
   月亮亮度取 `rainBrightness`（现在是 1，还没天气），月相钉在 0（`full_moon`）——演示存档没有日历。
   **这根轴上还缺：** 逆向源里定义的东西已经没有了，剩下的是下面的维度抽象。
4. **维度抽象 + 下界**：见 `NETHER.md`，验收就是那里列的三张定格。
5. **WebGPU 真机验证 —— 已完成，并因此揪出两个真 bug。** 本地 Windows、Edge headless new、
   Intel Iris Xe (Gen-12LP)。两个后端都能载入演示存档（65 区块 / 180 880 面）并冻结同一帧
   （17:33，`time=17.55`）；画布区域（591 358 像素）平均差 0.543、最大 45，超过 32 的只占
   0.001%，是太阳光晕边上零星几个单像素差（MSAA resolve 的舍入，不是功能差）。同后端相隔 3 秒的
   对照逐位相同，说明场景本身是确定的。同一台机器长跑 71–177 fps。采集脚本在本地 `_webgpu/`
   （裸 CDP，不依赖 puppeteer），暂未入库。
   在 `2428456` 之前，同一组对照在黄昏读出来是平均 6.78、23% 像素差 >8，背后是两个独立故障：
   - **一个 pass、一份 uniform。** 日月在同一个 render pass 里连着画，却共用 `extBuf[0]` 和
     `celBuf`。`queue.writeBuffer` 是立即入队的，所以两笔 draw 读到的都是最后一次写入——星野那份，
     它的 `cut.x` 是 `starCut`；黄昏时 `starCut` ≈ 0，整个太阳 quad 被 alpha 抹掉：WebGL2 有圆面，
     WebGPU 只剩天空。现在日月各占一份 `celU`、各占 `celBuf` 里一段 `CEL_STRIDE`，且都在第一笔
     draw 之前写完。`wgsl-layout-test` 会扫 `render()`，同一段 buffer 被写两次就直接失败。
   - **两个不同的天光系数。** 地形着色器把天光项乘 `0.22 + 0.78 * dayL`（`gameplay/sky_light_level`），
     而 GL2 用的是 `visual/sky_light_factor`（`atm.skyK`）。同一帧同一存档，WebGPU 的地形三个通道
     整体偏亮约 +7/+6/+4。现在两个后端都读 `atm.skyK`。
6. **WebGPU 跑天气 —— 量出来了，还没对上。** 同一台机器、同一存档、同一冻结机位
   （`x 1.5, y 63.2, z −56.5`，环绕 1.1 rad / 0.38 / 9），画布区域 933×693：

   | 帧 | 平均 \|d\| | 最大 | 差 >8 | 差 >32 |
   | --- | --- | --- | --- | --- |
   | 14:00 晴 | 0.633 | 49 | 0.41 % | — |
   | 00:00 晴 | 0.570 | 25 | 0.085 % | 0 |
   | 14:00 雨 | **8.762** | 127 | 24.5 % | 16.7 % |
   | 14:00 雷 | **10.15** | 71 | 22.8 % | 17.0 % |

   模拟层不是差异来源：两次跑的 `hour 14`、`rain 1`、`thunder 0/1`、
   `sky [0.405,0.449,0.536]`、`fog [0.376,0.424,0.600]`、`skyK 0.7625`、`dayL 0.771`、
   `skyLightLevel 11.563`、`fogRange [−102.4, 64]`、440 根雨柱、65 区块 / 182 171 面全部一致。
   也就是说差在雨那一笔 draw，或者它对整帧做了什么（竖片本身、混合、pass 顺序），不在
   `WeatherState` / `applyWeather` / 网格。已排除：机位（eye 与角色完全一致）、色彩管理
   （晴帧差 0.6）、uniform（上面的数就是从同一份 JS 状态读的）。

   **已隔离到竖片这一笔。** `?rainvis=off`（`src/world/scene.js` 新增）照常构建
   `weatherMesh`，只是不上传顶点，所以天气状态、雾程、光照都还活着，消失的只有那一片片竖片。
   同一机位同一存档：关竖片 → `{平均 0.565, 最大 100, >8 0.03 %}`；开竖片 → `{8.762,
   127, 24.5 %}`。也就是说只要不画雨精灵，两个后端差半个灰阶。

   **也不是亚像素错位。** 把 GL2 帧里亮、WebGPU 帧同点不亮的像素全挑出来（19 623 个），
   在 WebGPU 帧的 5×5 窗口里找最接近的匹配：`samePos 0 / shiftedByWindow 0 /
   stillDifferent 18 919`。真要是差半格纹理或半格相机，应当能找到成千上万个近邻匹配，
   结果一个都没有 —— WebGPU 在这些位置要么没画，要么被着成近乎不可见。

   纸面上两个着色器是一样的：`FS_RAIN` 与 `WGSL_RAIN` 共用顶点布局
   （`pos3 uv2 alpha light` 在 0/12/20/24，已 dump `weatherMesh.rain` 核对：alpha 恒 0.5、
   光照字节 241 即天光 15 / 方块光 1）、同一个照 `lightmap.fsh` 移植的 `lightColour`
   （光照贴图块确实上传了：`writeUniform` 里的 `u[t+60..75]`）、同一条
   `smoothstep(fogp)*0.9` 雾程、同样的 nearest/wrap 采样器、同样的非预乘上传与
   `src-alpha / one-minus-src-alpha` 混合。所以下一步要先把**覆盖像素数**和**亮度**分开量。

   **三个调试档把这一笔拆开，答案落在混合上。** `?raindbg=flat|solid|texonly`（两个后端都支持）
   分别把竖片画成不透明黑、纯白 alpha 0.5、贴图 rgb alpha 1。同一机位，gl2 对 webgpu：

   | 档位 | 隔离的是什么 | 平均 \|d\| | 最大 | >8 |
   | --- | --- | --- | --- | --- |
   | `flat` | 覆盖 + 深度 + pass 顺序 | **0.10**（IoU 0.997） | — | 0.2 % |
   | `texonly` | 贴图采样 | **0.524** | 149 | 0.82 % |
   | `solid` | alpha 混合 | **4.929** | 166 | 11.7 % |
   | 正常 | 全量 | 8.762 | 127 | 24.5 % |

   flat 档 GL2 覆盖 638 325 像素、WebGPU 637 596，交集 637 070 —— 竖片的并集差不到千分之二，
   说明网格、机位、深度测试、剔除和 pass 顺序全都一样；`texonly` 差半个灰阶，说明采样
   （wrap、过滤、上传路径）也一样。一换成 alpha 混合（`solid`：常量纯白 0.5，不取贴图不打光），
   两帧立刻差五个灰阶、八分之一画面。**差在两层透明怎么叠，不在画了什么。**

   flat 档有个前提要说清：它证明的是竖片**并集**一致，不是每一片都还在。440 根柱子互相重叠，
   被深度剔掉一片会被邻居盖住，所以「逐片存活」的差异在这里看不出来，但它恰好会表现为
   「层数少了、雨更淡」。两条后续检查把这个口子补上了，但没给出答案：

   - `?raindbg=index` 给每根柱子一个颜色、不透明。gl2 对 webgpu：平均 0.306、>8 占 0.97 %、
     98.66 % 的像素差在 2 级以内 —— 每个像素上「最前面那根柱子」是同一根。不透明会把后面
     的层挡住，所以这只排除了「柱子不同」，没排除「层数少」。
   - 两家报告的绘制完全一样：`rainCount 1760`（440 个四边形）、`snowCount 0`；在 GL2 的上下文上
     挂 `drawArrays` 计数，一秒 16 帧正好 16 次 1760 顶点的绘制。没有人把雨画两遍。

   能量出来的残差是饱和度：常量白 alpha 0.5 下，GL2 有 69.4 % 的画布变成纯白，WebGPU 只有
   48.6 %，而且整片都偏负（天空 −1.6、中部 −2.6、下三分之一 −5.2 级/通道）。同样的片、同样的
   顺序、同样的 alpha 常量、每帧各画一次 —— 那差的就是每层贡献了多少采样，也就是多重采样
   路径（GL2 混进默认帧缓冲，WebGPU 混进 4× MSAA 再 resolve），不是着色器。下一步实验：把
   雨这一笔改成 `SAMPLES 1` 再跑 `solid`；如果饱和度差塌掉，就是 MSAA resolve，修法是让两条
   混合路径对齐（或者接受并把差值写进文档），而不是继续改雨着色器。

   **踩了一个小时的坑：** Chrome 的 `/json/new?<url>` 会按 `&` 切参数，于是
   `…/world.html?gpu=webgpu&time=0&weather=rain` 静默变成 `?gpu=webgpu` —— 那几组「雨 / 雷 / 夜」
   对比读出来逐字节相同，因为参数一个都没生效。开标签页前先把目标 URL `encodeURIComponent`；
   云端那些 puppeteer 脚本没这个问题，`page.goto` 自己会编码。

   这台 Iris Xe 在该机位下的帧率：GL2 52–54 fps，WebGPU 137 fps。

   **视频追踪也在这台机器上验了。** `stand.mp4`（H.264 / avc1，2.5s）在 Edge 里加载后生成 50 帧 / 2.45s 的动作轨道。第一版卡在“读视频…”不是模型问题：脱离文档的 `<video>` 在 Edge 里不会派 `loadeddata`；现在把它以 1px 透明层挂进 DOM，`load()` 后等 `loadeddata` / `canplay`，抽完帧在 `finally` 里移除并释放 object URL。验证脚本还把“取消”按钮误当失败条件，已改成只认轨道或真正的错误文案。

   **第二轮 —— 找到一个根因，作废一个探针。**

   - **根因（已修）：WebGL2 的画布不是不透明的。** `gl2.js` 建上下文时只写了
     `{antialias:true, preserveDrawingBuffer:true}`，`alpha` 落在默认的 `true`，于是浏览器会拿画布的
     alpha 通道把它跟页面底色**再合成一次** —— 正好作用在雨这一笔留下的半透明像素上。WebGPU 的交换链是
     `alphaMode:'opaque'`，不吃这一步，两边其实一直在答两道不同的题。现在显式传 `alpha:false`。
     对 `?raindbg=solid`（恒 0.5 的白片，只剩几何+混合）的效果：平均差 **4.93 → 1.955**，最大 165，
     >8 占 8.55 %，白像素占比两边对齐到 0.1 个百分点（GL2 48.74 % / WebGPU 48.64 %）。
   - **剩下的部分。** 正常雨帧只从 8.762 动到 **8.45**（>8 占 24.4 %，>32 占 16.8 %），也就是画布这一项
     只占一成。两个新档把余量夹住了：

     | 档 | 雨片返回什么 | 平均差 | >8 |
     | --- | --- | --- | --- |
     | `?raindbg=lit` | 不透明，只有 `lightColour + fog` | 0.219 | 0.74 % |
     | `?raindbg=alpha` | 白片，alpha `= texA·vA` | 8.463 | 24.46 % |

     颜色、光照贴图、雾都是干净的；余量全在「送进混合器的那个 alpha」或「有多少这样的片元活下来」上。
   - **一个必须作废的探针。** `?raindbg=vtxa|texa|aprod|afine`（同一个 `rainFlat` 槽位上的 9–12）本该输出
     不透明灰度，好把顶点 alpha 和纹理 alpha 分开比。但这台机器上这四档把整个世界画成**全黑** —— 天空、
     地形、云全没了，只剩雨条和人物，两边一模一样 —— 所以它们给出的 0.49–0.52 是「两张黑图互相比」，
     不能当证据。四档已从两个后端删掉。记一笔：`rainFlat` 寄居在 `lmf.w`，这个槽位并不空闲，
     再往下拆要给一个独立的调试 uniform，而不是把魔数继续加大。
   - **下一件工具（还没做）。** 在两边把雨这一笔渲进离屏 `rgba16float` 目标，再用 `readPixels` /
     `copyTextureToBuffer` 读回来：拿到真实的逐像素 alpha 与片元数，而不是从 8 位混合结果里反推。

## 五、光照贴图移植（这一轮）

着色器原文见 `docs/LIGHTMAP.md`，这里只说改了什么：

- `src/world/lightmap.js` 是直译（`get_brightness`、`notGamma`、环境光+天光+方块光染色相加、最后按
  gamma 混一次）。两个后端的地形都改成乘 `lightColour(packed)`；旧的
  `0.16 + 0.84·(l/15)^1.8` 拟合、`max(sky, block)` 冷暖相乘、`0.30·side` 太阳方向项全部删除，
  `mesher.js` 也交出了最后一个手挑常数（0.62 → 0.60）。
- 参数来自 `LightmapRenderStateExtractor`：`blockLightTint` / `ambient_light_color` 是按维度静态的
  （现在写在 `scene.js` 的 `base`），`sky_light_color` / `sky_light_factor` 本来就在
  `timelines.min.json` 里，`BlockFactor = 1.4`，`BrightnessFactor = options.gamma()`（默认 0.5，
  `?gamma=` 可覆盖）。
- **色彩空间是查出来的，不是猜的。** `MainTarget` 的颜色附件是 `GpuFormat.RGBA8_UNORM`（不是
  `SRGB8_ALPHA8`），`TextureAtlas` 也是 `RGBA8_UNORM`——原版 26.4 既不解码方块贴图到线性，也不在
  输出时编码，整个方块管线就和普通 WebGL2 画布一样在编码空间里算。所以在这种空间里采光照贴图
  是对的，没有漏掉的 gamma 变换。
- 验证：`scripts/lightmap-test.mjs`（30 条断言）加端到端实测——00:30 一块露天面的读数是 12:00 的
  0.278 / 0.278 / 0.505，等于手算的 `mix(c, notGamma(c), 0.5)`，其中
  `c = 0.0392 + [0.48, 0.48, 1]·0.24`。另外把 uniform 从链接好的 program 读回来比对，排除位置为空、
  静默读 0。

移植后在真机上（本地 Windows，Edge headless new，Intel Iris Xe）两后端同存档、同帧，只比画布区域：

| 时刻 | 平均绝对差 | 最大 | > 8 | > 32 |
|---|---|---|---|---|
| 12:00 | 0.335 | 54 | 0.057 % | 0.003 % |
| 17:33 | 0.581 | 52 | 0.049 % | 0.002 % |
| 19:36 | 0.719 | 15 | 0.014 % | 0 |
| 00:30 | 0.385 | 50 | 0.021 % | 0.001 % |

这条线上还没做：`blockLightFlicker` 固定 0、夜视/黑暗/Boss 压暗固定 0、`EMIT` 仍是名字表而不是
`Blocks.lightEmission`、角色和生物还在旧的 `lightMix` 加 `1 + 0.18·side`。

## 六、云（这一轮）

程序噪声平面已经删掉，`clouds.js` 改成按原版建网格，数据来自 `textures/environment/clouds.png`
（`scripts/bake-clouds.mjs` 把 alpha 掩码烘成 `public/world/clouds.min.json`，65 536 格里 18 103 格
有云，11 KB）：

- 格子是 `12×4×12` 格方块；`prepare` 的滚动是 `gameTime % (w*400) + partial` tick、每 tick `0.03`
  格、z 加 `3.96`，再按 `w*12` / `h*12` 取模。顶点是格内坐标、原点走 uniform，所以滚动不重建。
- 面规则照抄 `buildExtrudedCell`：`BELOW_CLOUDS` 不画 `UP`、`ABOVE_CLOUDS` 不画 `DOWN`，侧面只在
  邻居为空**且**格子在相机那一半时画，相机周围 `|x|<=1 && |z|<=1` 再补六面内壁。`FAST` 走
  `buildFlatCell`——一个 `DOWN` 四边形，带**顶面**颜色。
- 明暗是 `clouds.vsh` 的 `0.7 / 1.0 / 0.8 / 0.8 / 0.9 / 0.9`；内壁不换色（`FLAG_USE_TOP_COLOR`
  只有 flat 用）。两个后端里旧的每帧噪声贴图和视线求交都已删除。
- `cloudRange` 默认 **128** 区块（原版 `IntRange(2,128)`），雾终点 `min(range*16, 2048)`。这条很
  关键：`clouds.fsh` 是**从 0 距离**开始线性衰减，半径给小了整层会被雾吃光——移植完头几张截图
  一片云都看不见就是这个原因，不是没画出来（纯色调试着色器证明几何是在的）。
- 代价：128 区块整圈 36 718 个四边形 / 3.36 MB，重建一次 37 ms，且只在相机跨 12 格方块时发生。

回归：`scripts/cloud-test.mjs`（42 条：常量、位序、整周期绕回、`partialTicks`、格内原点、三个
相机位置、六条剔除条件、内壁九格、flat 明暗、顶点范围，以及按 128 区块建一次真实贴图）。

## 七、天气（这一轮）

`src/world/weather.js` 是对 26.4 雨雪路径的直译，每个常数都来自审计表里点名的类。这一轮定下来的几件事：

- **爬坡语义**：`advanceWeatherCycle` 每 tick 只把**客户端值**挪 0.01，上一 tick 的值留作
  `oRainLevel`，`getRainLevel(partial)` 是两者的 lerp。所以时间轴拖动时要同时算 `tick-1` 与 `tick`
  两个采样，状态机两个都存。
- **`ALPHA_BLEND` 会混两遍**：`FloatModifier.ALPHA_BLEND` 先按自己的 alpha 混一次，再被雨量混第二次。
  只读一遍会得到满雨 `skyK = 0.24`，正确值是 `1 + 0.3125×(0.24−1) = 0.7625`；
  `skyLightLevel` 同理（4 vs 11.5625，后者错的话光照贴图也跟着错）。两条都写了断言。
- **雨柱是径向的，不是 billboard**：`WeatherEffectRenderer` 的 32×32 表给出
  `(−(z−16)/d, (x−16)/d)`，每方块一个四边形；`d = 0` 时是 NaN（原版让四边形自己塌掉，我们跳过并计数）。
  半径 10 的 441 列里，中心那一列正是这个奇异点，所以存活 440 列。
- **雪不是「换个贴图的雨」**：它的 `u/v` 是 `nextDouble + t·gauss`，`v` 偏移按 `(ticks & 511)` 走，
  alpha 上限 0.8，还会把采到的方块光/天光按 `(l·3+15)/4` 提亮。共用雨的公式会「看着差不多」，
  但处处都不对。
- **雾**：`rainFogMultiplier` 是 `rain · clamp((skyLight−8)/7) · (precip ? 1 : 0.5)` 的一阶滞后
  （`·dt·0.2`），再 `start −160m`、`end = max(min(96,end), end−256m)`。半径 4 时 `start` 会被推到负值，
  这是对的，看起来就是原版那种「雾压到眼前」。
- **`LegacyRandomSource.nextDouble` 大了 2^22 倍**：原来写 `4.65e-10`（2^-31），原版是
  `((next(26)<<27)+next(27)) · 1.110223E-16`（2^-53）。星空没暴露（角度反正要 mod 2π），
  但雪的高斯拒绝采样永远进不了接受域，页面会卡死。已修，并有测试盯着。

验证：`scripts/weather-test.mjs`（57 条）+ `test-all --node` 29/29，加上 SwiftShader 下的四张 GL2
定格 `out/wx_{clear,rain,thunder,rain_fast}.png`。WebGPU 侧云端仍无法自验（没有 `navigator.gpu`），
要等本地那台机器。

故意留着没做的：`blockLightFlicker` 固定 0（那是逐帧随机项，不是时间轴属性）；
`?weather=` 仍然是唯一入口——没有读 `level.dat` 的 `raining` / `rainTime`，因为随包存档压根没有 level 数据。

## 八、存档实体（这一轮）

存档里的实体一直没读，因为一个模型都没有。这一轮把四种农场动物和盔甲架接上了，并且**换了一份
真的有实体的存档**来验收。

- **实体单独存一份 region**：`EntityStorage` 写的是 `entities/r.x.z.mca`，里面是 `Position` +
  `Entities`，**不在区块 NBT 里**。所以 `loadWorld` 现在把同一批 region 名字读两次（一次方块、
  一次实体），实体 region 不存在就是空数组，不是错误。
- **朝向**：场景的 mob 矩阵约定「模型正面朝 −Z」，原版 yaw 0 朝 +Z，`LivingEntityRenderer` 是
  `rotateY(180 − yaw)`。照抄这一行就是全部换算——再用 `atan2` 推一遍只会多出第二套微妙不同的约定。
- **盒子照抄，不凭感觉**：`entity/animalParts.js` 是 `CowModel` / `PigModel` / `SheepModel` +
  `SheepFurModel` / `AdultChickenModel` 里每一条 `addBox` 的直译，包括羊身上那两个
  `CubeDeformation` 和 `QuadrupedModel.createLegs` 按动物挑的镜像腿。牛的头有吻和两只角，一个部位
  挂多个盒子，所以 `buildRig` 现在收盒子列表和静态 `PartPose.rotation`。
- **`CubeDeformation` 只放大几何、不放大 UV**：羊毛贴图是按**没膨胀**的 8×16×6 摊开的，
  用膨胀后的 11.5×19.5×9.5 去算展开就跑到 64×32 贴图外面，羊的毛会出现透明洞。
  现在每个盒子可以自带 `uv` 尺寸。
- **一份看得见的存档**：演示存档零实体，所以 `public/world_srv` 里放了一份 26.4 服务端用
  `/summon` 亲手写出来的 region：一排动物、盔甲架、村民、展示框、画、箱子、写了字的告示牌、
  点着的熔炉、床。`?base=world_srv` 载入它；资产仍然读 `world/`。

故意留着的缺口：村民、展示框、画直接不进 `SAVE_KINDS`（宁可不画，不画错）；动物是静止的
（存档只给一个姿态，走路循环是 `setupAnim` 的事）；`NoAI` 存下来了但没解释；气候变体
（`pig_cold` / `cow_warm` …）一律取 temperate 贴图。

验证：`scripts/entity-test.mjs`（47 条）逐字节读随包 `.mca`，核对数量、坐标、朝向换算、每种模型
对原版数字的包围盒，以及羊的顶点确实落在两个不同的图集格里。六张定格在 `out/ent_*.png`。

## 九、光影包（只做了研究，没写代码）

`docs/SHADERPACKS.zh-CN.md` 回答这一轮带过来的那个问题。简述：光影包是一整条**管线**、不是一个着色器——
shadow → gbuffers（MRT）→ deferred → composite → final，带 `colortex0..15`、`mc_Entity` 顶点属性，
GLSL 是照着 `#version 330 compatibility` 写的。现在的向前渲染器装不下；WebGL2 原则上能承载延迟渲染器，
但没有 compute 阶段、也没有 `sampler2DShadow`；WebGPU 特性够，但每个程序都得翻成 WGSL。

那份文档里记了建议：保留忠于 26.4 的向前路径；如果光影包变成硬需求，先把子集写成白纸黑字
（`colortex0..7`、无 compute、无 `shadowcolor`、`RGBA16F`/`RGBA8`），再拿两张真包当验收集。
最便宜且诚实的下一步是自己做一遍阴影 pass，并标明这是对原版的刻意偏离，而不是包装成「支持光影包」。
这一轮没有落地任何代码。

## 十、HUDStudio H1/H2/H3/H3.6/H3.7/H3.8/H4.0（已落盘）

新开一条 2D GUI 资产线：HUD、物品栏/容器、原版控件。H1 已把 26.4 的
`textures/gui/**` 原样落盘：`public/hud/gui/**` + `public/hud/assets.json`，共 **572 PNG / 55 mcmeta /
6 动画 / 48 九宫格**；`npm run hud:assets` 可重抽，`npm run hud:test` 逐张校验字节与尺寸。

H2 已接快捷栏与玩家物品栏：`src/ui/HudStudio.jsx` 统一界面工作区（旧 `hud.html` 仅作 LEGACY 夹具）、`src/hud/layout.js` 原版坐标、`drawHotbar` /
`drawInventory`。快捷栏 182×22 / 9 槽 / 选中框 24×23；物品栏 176×166 / 46 槽 / 空盔甲与副手图标。
H3 落生命/护甲/饥饿/氧气/经验条与准星（护甲与氧气同行），H3.6 落 26 个标准容器：
`containerLayout` + `drawContainer`，含工作台、三个炉子、箱子 1–6 行、潜影盒、漏斗、发射器/投掷器、酿造台、
铁砧、附魔台、信标、切石机、织布机、制图台、砂轮、锻造台、合成器、村民交易；熔炉火焰/进度按
`AbstractFurnaceScreen` 裁剪。H3.7 补马/鹦鹉螺坐骑容器：鞍/护甲/储物槽、`storageColumns` 0–5 动态列数、
空槽图标与 chest_slots overlay；H3.8 补创造模式物品栏（195×136、5×9 格、14 tab、滚动与搜索框），H4.0 补按钮/输入框/滑杆/复选框九宫格控件。
`npm run hud:layout` 校验坐标，`hud:shot` 出截图；物品图标与玩家 3D 预览留给玩法/实体线。

外壳与交互仍归 UI 线，HUDStudio 只交付资产、布局常量与绘制函数。

UI 线已把这份清单接成第八工作区「界面」：`src/ui/HudStudio.jsx` 直接读 `public/hud/assets.json`，按 HUD / 容器 / 控件 / 其他四类浏览 572 项资产，支持搜索、整数倍预览、九宫格/动画元数据、快捷栏组合和 H4.5/H4.6/H4.7 叠层（收纳袋、活跃玩家、附魔/药水文本）；`ui:assert` 已覆盖 4 分类、≥80 行和 236/286 双栏。H3.6 容器族 `drawContainer` 已落盘；效果图标、Boss 条、Toast 等叠加层仍在 H4。

## 十一、需要拍板的两件事

- 这一轮四个中文提交要不要改写？它们的 hash 与另一台机器的提交交错，改写会连带改别人的 hash。
  当前做法：历史不动，从这次起用英文 conventional commit。
- 工作流文档要求 SSH 签名提交，但云端没有签名密钥（`~/.ssh` 只有 `known_hosts`）。
  要么配一把，要么明确记一条例外。

## 十二、ModelStudio B0（ModelDoc 底座，已落盘）

Blockbench v5.2.4 官方仓库调研与分阶段路线写在 `docs/MODELSTUDIO.zh-CN.md`。B0 落盘 `src/model/doc.js`
（`mccs:model@1` 文档工厂 / 归一化、box UV、ZYX 旋转、rescale、角点）、`src/model/bbmodel.js`
（`.bbmodel` 5.0 读写 + 4.x 内联组）、`src/model/javaModel.js`（`java_block` 26.4 默认，含 26.3+
`shade_direction_override` 与 1.21.11+ 多轴旋转）；`scripts/model-doc-test.mjs` 进 `npm run test:node`（`model-doc`）。
B1（结构工作区，附件 P0）已落盘（`alpha.66`，见 `docs/STRUCT-EDIT.zh-CN.md` 与下节）；B2（模型工作区，P1）已落盘（`alpha.67`，见文末「十四」与 `docs/MODELSTUDIO.zh-CN.md` 的 B2 落盘说明）；B3（实体骨骼与动画，P2）已落盘（`alpha.68`，见「十五」与 `docs/ENTITY-MODEL.zh-CN.md`）；B4（进阶）也已落盘（`alpha.69`，见「十六」）；B5-1 组树与变换也已落盘（`alpha.70`，见「十七」）；B5-2 三轴手柄/框选/枢轴吸附已落盘（`alpha.71`，见「十八」）；B5-3 大纲交互补齐已落盘（`alpha.72`，见「十九」）；B5-4 旋转半圆弧/缩放平面/中心手柄已落盘（`alpha.73`，见「二十」）；B5-5 自由套索/框选增删已落盘（`alpha.74`，见「二十一」）；B5-6 拖拽悬停折叠组自动展开已落盘（`alpha.75`，见「二十二」）；B5-7 多组选择/变换/剪贴板删除已落盘（`alpha.76`，见「二十三」）；B5-8 旋转外圈 E / 缩放 ± 双向轴柄已落盘（`alpha.77`，见「二十四」）；B5-9 框选/套索按组选择已落盘（`alpha.78`，见「二十五」）；B5-10 组+立方体混合选择已落盘（`alpha.79`，见「二十六」），后续按 Blockbench 差异补齐推进。

## 十三、ModelStudio B1（结构工作区可编辑，已落盘）

- `src/world/nbt.js`：`parseTAG / untag / writeNBT / asTag / tag.*`（带类型节点，LONG 用 BigInt，LIST 带元素类型）；`parseNBT` 仍返回旧纯 JS 形状。
- `src/struct/structDoc.js`：`mccs:struct@1` 文档（`blockEntities:Map<cellIndex, typed>`、`entities:[]`、`dataVersion`）；`parseStructureDoc → serializeStructure`（DataVersion 默认 5141）与 `gzipStructure`；编辑 `setBlock/setBox/fillBox/eraseBox/replaceBlock/rotateY/mirror/resize/pruneAir`，旋转 / 镜像同步调色板 props（facing / axis / rotation / 四向布尔键 / 铁轨 shape / 楼梯 shape 与门 hinge 手性）；`nbtStruct.js` 委托。
- `src/struct/pick.js`：`rayFromView`（与渲染同一份 VP 求逆）+ `pickVoxel`（网格 DDA，返回命中格、法线、放置格）。
- `src/struct/render.js`：第二层线框 `setMark` + `boxLinesAt`；`src/ui/Struct.jsx`：左上工具条（撤销 / 重做 / 旋转 / 镜像 X·Z / 导出 .nbt / 面板开关）、右侧编辑面板（1303 方块搜索列表、尺寸、选区填充·擦除·取消）、新增 `window.__struct.doc()/marks()/project()` 与 `edit.*` 调试钩子；`.struct-rail` 版式与 `window.__struct` 旧方法保持兼容。
- 回归：`scripts/struct-edit-test.mjs`（193 断言，进 `test:node`）；`scripts/struct-edit-ui-check.mjs`（puppeteer 真鼠标放 / 删 / 吸管 / 框选 / 旋转 / 撤销 / 导出，`npm run struct:edit-ui`）。

## 十四、ModelStudio B2（模型工作区，已落盘）

- `src/model/transform.js`：`mat4Translate/Scale/RotateZYX/Pivot`、`elementMatrix/groupMatrix`、`modelMatrices`（节点全链矩阵，供 mesh 与 pick 共用；Ry90 与 `doc.js` 的 `elementPoint` 等价）。
- `src/model/mesh.js`：`buildModelMesh(doc,{includeHidden})` → `{layers:[{key,data:Float32Array(pos3+uv2+shade1)}], quads, bounds, cubes}`；六面四顶点顺序 / 三角索引 / UV 四角 / 面旋转 / box UV texel 防渗边 / `mirror_uv` 全部按 Blockbench v5.2.4 `cube.js` 与 `three_custom.js`；导出 `FACE_SHADE / FACE_NORMALS / rotateCornerUVs / resolveFaceUV / cubeOutline / modelBounds`。
- `src/model/pick.js`：`rayBox` + `rayCubes(doc,{o,d})` → 最近命中 `{uuid, t, face, point, normal, local}`（组与立方体旋转都走 `modelMatrices` 的逆矩阵）。
- `src/model/render.js`：`modelCamera / cameraRay / projectPoint` 纯函数 + `ModelRenderer(canvas)` WebGL2（贴图网格 + 线框两套 program，NEAREST，`UNPACK_FLIP_Y=false`，棋盘格兜底，贴图按 key+source 缓存）。
- `src/model/edit.js`：不可变操作（`insertCube/removeCube/duplicateCube/patchCube/patchFace/setCubeBoxUV/setModelBoxUV/addTexture/patchTexture/removeTexture/bindFaceTexture/bindCubeTexture/rotateFaceUVRect/modelStats`）；新立方体零 UV，绑贴图时自动铺满 `tex.uv_width×uv_height`。
- `src/model/exportPack.js`：zipStore 资源包（`pack.mcmeta`、`models/block|item`、`blockstates`、26.4 `items/<id>.json`、`textures/block|item`、`README.txt`）与 MCSE 预设（`sails` 命名空间 + `patch-lines.txt` 的 `resource-copy` 行）；`toBBModel` 根上加 `name`，`parseBBModel` 读回（缺省 `'model'`）。
- `src/ui/ModelStudio.jsx`：第九工作区「模型」。WebGL2 视口（点选 / 旋转 / 平移 / 滚轮缩放 / 移动工具拖 XZ、Shift 改 Y）、左轨立方体与贴图列表、右栏属性与逐面 UV、原版贴图选择器（图集裁剪）、像素画笔（16 色 + 取色器）、`.bbmodel` / Java JSON 导入、`.bbmodel` / 资源包 / MCSE 导出、撤销重做；`wheel` 用原生非 passive 监听（React `onWheel` 里 `preventDefault` 会报错）。
- 回归：`scripts/model-render-test.mjs`（148 断言）、`scripts/model-edit-test.mjs`（124 断言）进 `npm run test:node`（45/45 通过）；`scripts/model-ui-check.mjs`（`npm run model:ui`）真鼠标点选 / 拖拽 / 撤销 / Box UV / 画笔取色 / 原版贴图 / zip CRC / `.bbmodel` 往返 / 截图全过；`ui:audit` 已加「模型」到工作区列表（全部合规），`ui:assert` 增加「模型」用例（16 区域全过）。

## 十五、ModelStudio B3（实体骨骼与动画，已落盘）

- `src/entity/presetToDoc.js`：`presetToDoc(kind,{baby,parts,clips,clipNames})` → `mccs:model@1`（`modded_entity`，64×64 单贴图）。组=骨骼（origin=pivot、rotation=静态 PartPose 旋转），立方体=模型空间绝对坐标（prePivot 烘入、preRot 存立方体自身），六面 UV 按实体 boxUV 表写入；僵尸类手臂 -90° 进动画初值（同 mapPose），苦力怕通道映射 + 无臂兜底；共 12 个实体变体 + 猪/牛/鸡/羊预设。
- `src/entity/modelMesh.js`：`buildEntityMesh(doc,pose)` 输出与旧 `buildRig` 同形的面数组；`applyBone` 绕枢轴缩放→静态旋转→动画旋转→父空间平移（stat/anim 分开两次旋转，四足 body 90°+走路 z 摆也逐顶点一致）；`meshBounds`/`boneBounds`。
- `src/entity/docAnim.js`：rotation/position/scale 三通道采样，linear/step/catmullrom/bezier（Blockbench 手柄，缺省 ±0.1s 缓入缓出），loop 四态；`animationTime`/`boneTrack`。
- `src/entity/docEdit.js`：不可变编辑；`renameBone` 迁移全部动画 animator 键；`addBone`/`addCubeToGroup`/`removeNode`（连带子树立方体与动画）/`reparentNode`（防环）；关键帧/动画增删改。
- `src/entity/EntityView.js`：本体网格改走 `sampleDocPose + buildEntityMesh`；新增 `setDoc/setEditMode/setPlaying/projectModelPoint/screenDeltaToModel`；外层/盔甲/马铠/披风仍走 legacy 层。
- `src/ui/Entity.jsx`：顶栏「编辑」；右栏骨架树（组/盒、拖放改父子、拖「根」回根、可见性、重命名、增删、pivot/rotation/from/to 数字字段、可见/导出/锁定/镜像 UV）；画布金色 pivot 手柄拖动（相机平面）；底部时间线（播放/暂停、动画下拉、loop、时长、三通道关键帧菱形、点击拨时间、+ 加帧、插值/XYZ/删除、新建动画）；导出 `.bbmodel` 与 MCSE；`window.__entityEdit` 调试钩子。
- `src/entity/exportMcse.js`：`exportEntityJavaClass`（ModelPart/PartDefinition/PartPose/CubeListBuilder，UV 盒尺寸反推 + inflate/mirror + `_r` 子骨骼）、`exportAnimationTable`（`sails:entity_animation@1`）、`buildEntityMcsePack`（pack.mcmeta + 贴图 PNG + 动画 JSON + Java 源码 + patch-lines + README，zipStore）。
- 回归：`scripts/entity-model-test.mjs` 705 断言进 `test:node`（46/46 通过）；`scripts/entity-model-ui-check.mjs`（`npm run entity:model-ui`）真鼠标回归通过并出图 `out/entity-model.png`；`ui:audit` 全部合规；`ui:assert` 全部通过。

## 十六、ModelStudio B4（进阶，已落盘 `alpha.69`）

- 纯逻辑新增 `src/model/png.js`（RGBA8 PNG 编码器）、`tint.js`（8 色 tint 预设）、`texAnim.js`（帧数/帧序/mcmeta）、`display.js`（10 槽 display 往返与预览矩阵）、`mirror.js`（Blockbench `flipCube` / 镜像配对，支持左右命名兜底）、`samples.js`（门/路灯/栅栏/盔甲架 4 样本）、`deepLink.js`（`?model=`/`?sample=`）；`doc/mesh/render/bbmodel/javaModel/exportPack` 接入帧字段、tint 分层、display 变换与 `.png.mcmeta`。
- UI（`src/ui/ModelStudio.jsx`）：头部样本下拉与动态分辨率选项；左轨贴图动画（帧数/单帧尺寸/frametime/插值/loop·backwards·back_and_forth·custom/播放暂停/导 mcmeta）；右栏「展示」槽位与 rotation·translation·scale·mirror·重置；立方体镜像 X + UV 也镜像（默认开，同 Blockbench `mirror_uv`）；面 tintindex 选择器与色块；display 只读模式角标与 `focusAll` 重新取景；深链首屏进「模型」并加载。
- 差异报告：`docs/BLOCKBENCH-PARITY.zh-CN.md` 逐项对照 Blockbench v5.2.4 功能面与行为面（镜像触发/父子层级、display 场景参考与 `fit_to_frame`、mcmeta 帧数推断/插值/逐帧时间、tint 染色属扩展、贴图工具/UV 面板/动画系统差距等），并给出后续优先级。
- 回归：`model-b4-test` 310 断言、`test:node` 47/47 组、`model:ui` 旧回归、`model:b4-ui` 真实浏览器回归（样本/镜像/tint/4 帧动画/mcmeta 文件上传/exports/display/深链）均通过；`ui:audit`、`ui:assert` 全部合规；截图 `out/model-b4.png`、`out/model-b4-display.png`、`out/model-b4-anim.png`。

## 十七、ModelStudio B5-1（组树与变换，已落盘 `alpha.70`）

- 纯逻辑：新增 `src/model/hierarchy.js`（outliner 树、组/子组增删改、编组、拖放改父子与同层排序防成环、删组连带子树、自包含剪贴板 uuid 重映射与唯一命名）与 `src/model/transformEdit.js`（世界空间多选/组平移、旋转、缩放、枢轴移动，父组旋转逆矩阵换算，锁定节点与锁定组子树跳过；组无 scale）。`transform.js`/`doc.js`/`mesh.js`/`pick.js`/`mirror.js`/`javaModel.js` 接入继承的 visibility/locked/export 标志、`outlinerCubes({exportOnly})`、`buildModelMeshCached`（WeakMap 按 doc 对象缓存，同 doc 多选/拖拽不重建）、`cubesOutline`/`meshBuildStats`；镜像跳过祖先组锁定的立方体。
- UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）：左轨「大纲」嵌套树（折叠、文件夹/立方体行、显隐/锁定/导出继承开关、组行拖放改父子/排序、拖回根、重命名/origin/rotation/mirror_uv 面板、子组、复制/克隆/删除子树）；互斥三元选择（单 cube / 多选 cube / 单组）；工具栏扩展 移动/旋转/缩放/枢轴工具 + X/Y/Z 轴按钮，画布拖拽旋转（水平 0.5°/px，Shift 15° 吸附）、缩放（1+dx/120，Shift 0.1 吸附，最小 0.05）；金色枢轴手柄 `.model-pivot` 相机平面拖拽；全局快捷键 `Ctrl+C/V/D/G`、Delete、Ctrl+Z/Y 改 ref 稳定监听；多选面板 编组/复制/克隆/粘贴/删除 按钮；`window.__modelHost` 增 selection/rows/selectCubes/toggleCube/selectGroup/patchNode/patchGroup/moveNode/pivotScreen/meshBuilds 等调试钩子。
- 回归：新增 `scripts/model-b5-test.mjs` 124 断言（注册进 `test-all.mjs` 与 `model:b5-test`）；`scripts/model-b5-ui-check.mjs`（`model:b5-ui`）puppeteer 真鼠标/真键盘回归全过，截图 `out/model-b5.png`；旧 `model:ui`、`model:b4-ui` 重跑通过；`test:node` 48/48 组通过。
- 限制：无三轴对象 gizmo（工具条选轴 + 拖拽）、无框选/多行拖拽/右键菜单/行内双击改名（右栏改名）、枢轴无点吸附；撤销仍为快照粒度。

## 十八、ModelStudio B5-2（三轴手柄 / 框选 / 枢轴吸附，已落盘 `alpha.71`）

- 纯逻辑新增 `src/model/screenSelect.js`：立方体 8 角点世界/屏幕投影、屏幕 AABB、`marqueeSelectCubes`（相交即选、跳 hidden）、`snapCornerCandidates`、`snapPointNear`（10px 内最近可见立方体角点返回世界坐标）。
- UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）：三轴 SVG 手柄 `.model-gizmo`（X 红 / Y 绿 / Z 蓝直线箭头 + 透明加粗 hit 线），移动/旋转/缩放工具在选中对象时显示、选择工具隐藏、组选中缩放隐藏（组无 scale）；轴拖拽支持移动沿轴（Shift 1 单位吸附）、旋转沿轴（0.5°/px，Shift 15°）、缩放沿轴（1+px/120，Shift 0.1，最小 0.05），pointerup 一次入撤销；选择工具 Ctrl/Cmd+拖空白显示 `.model-marquee` 实时框，松手按屏幕包围盒相交选中（不污染撤销栈，旧左键拖空白旋转保留）；枢轴金点拖动在 10px 内自动吸附可见立方体角点、Alt 关闭吸附；`__modelHost.gizmoScreen()` 暴露手柄几何。
- 回归：`model-b5-test` 扩到 135 断言；新增 `scripts/model-b5-2-ui-check.mjs`（`npm run model:b5-2-ui`）真鼠标手柄拖拽/框选/吸附/组缩放隐藏/截图 `out/model-b5-2.png` 全过；旧 `model:ui`、`model:b4-ui`、`model:b5-ui` 全过；`test:node` 48/48 通过。
- 限制：箭头手柄非环形弧/平面中心手柄；轴拖为屏幕投影近似；框选需 Ctrl/Cmd 空白拖拽、无套索；大纲多行拖拽/行内双击改名/右键菜单留给 B5-3。

## 十九、ModelStudio B5-3（大纲交互补齐：行内改名 / 右键菜单 / 多选拖放，已落盘 `alpha.72`）

- 纯逻辑 `src/model/hierarchy.js` 新增 `moveNodes` / `moveNodesRelative`（批量移入组/根与相对排序，保持顺序，非法防环跳过）。
- UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）：大纲组/立方体名双击进入 `InlineRename`（自动聚焦全选，Enter/失焦提交、Esc 取消不冒泡、锁定守卫、可撤销）；组/立方体/根级右键菜单 `.model-ctxmenu` + 背景遮罩（重命名/新建子组/复制/克隆/折叠/删除；根级新建/粘贴；Esc 捕获关闭不清选择；菜单坐标 clamp）；多选立方体整体拖放（拖动多选任一立方体行按 outliner 顺序整批移动，进入组 / 相对 before-after / 根级一次快照撤销，禁止自身后代与锁定目标，`draggable` 用有效 locked）。
- 回归：`model-b5-test` 139 断言；新增 `scripts/model-b5-3-ui-check.mjs`（`npm run model:b5-3-ui`）真鼠标双击/右键/多选拖放/撤销/截图 `out/model-b5-3.png` 全过；旧 `model:ui`、`model:b4-ui`、`model:b5-ui`、`model:b5-2-ui` 全过；`test:node` 48/48 通过。
- 限制：多选只支持立方体；拖拽悬停折叠组不自动展开、无多行拖拽缩略；右键无二级子菜单；贴图行不支持行内改名。

## 二十、ModelStudio B5-4（旋转半圆弧 / 缩放平面 / 中心手柄，已落盘 `alpha.73`）

- 纯逻辑新增 `src/model/gizmoMath.js`：右手环基 `RING_BASIS`、朝向相机半圆弧 `ringPointsWorld(eye)`（对齐 Blockbench `TransformGizmoRotate` 的 `CircleGeometry arc=0.5` 朝向逻辑）、`projectRing`、`intersectRayPlane`、`ringAngleFromRay`、`wrapAngle`、`centerScaleFactor`、`scaleFactorsForPlane`、`SCALE_PLANES`；`transformEdit.js` 新增 `scaleCubesAxes` / `scaleSelectionAxes` 多轴缩放（只缩指定轴、锁定跳过、组不缩放）。
- UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）：旋转工具显示 X/Y/Z 3 条朝相机半圆弧（32 段、16px 透明 hit 弧），拖弧射线与旋转平面求交累计绕轴角度（Shift 15°）；缩放工具新增 XY/XZ/YZ 平面手柄（投影四边形，拖拽按射线平面交点世界位移同时缩放两轴，Shift 0.1）+ 中心手柄三轴等比；移动工具中心手柄相机朝向平面自由平移；`.model-gizmo` z-index 5 高于金色枢轴点，`__modelHost.gizmoScreen()` 增 rings/planes/center/pivot/worldBaseLen。
- 回归：`model-b5-test` 162 断言；`model-b5-2-ui` 旋转段升级为真鼠标拖半圆弧；新增 `scripts/model-b5-4-ui-check.mjs`（`npm run model:b5-4-ui`）验证旋转弧/撤销、XY 平面双轴缩放/撤销、中心等比/撤销、移动中心平面/撤销，截图 `out/model-b5-4-rotate.png`、`out/model-b5-4-scale.png`；旧 `model:ui`、`model:b4-ui`、`model:b5-ui`、`model:b5-3-ui` 全过；`test:node` 48/48 通过。
- 限制：无旋转 E 外圈屏幕自由旋转；缩放轴柄仍单侧 +；移动中心为相机平面非世界三平面；平面缩放按世界轴分量换算（组旋转下仍按本地 from/to，同原单轴口径）。

## 二十一、ModelStudio B5-5（自由套索 / 框选增删，已落盘 `alpha.74`）

- 纯逻辑 `src/model/screenSelect.js` 新增 `pointInPolygon`（奇偶规则+边界）、`rectPolygonOverlap`（角点/点/边相交）、`lassoSelectCubes`（投影 AABB 与套索多边形相交即选、跳 hidden、按 outliner 顺序）、`combineSelection`（replace / add / subtract）；纯测试扩到 182 断言。
- UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）：选择工具 Ctrl/Cmd+拖空白矩形框选；加 Shift 为加选（绿框）、加 Alt 为减选（红框且绕开 Alt 旋转分支）；工具栏新增套索切换按钮，激活后在空白拖拽生成 `.model-lasso` 实时半透明虚线多边形，松手用 `lassoSelectCubes` + `combineSelection` 提交选择；`SESSION.marqueeMode` 与 `__modelHost.marqueeMode()/setMarqueeMode` 持久化；套索/框选不改文档、不入撤销栈。
- 回归：`model-b5-test` 182 断言；新增 `scripts/model-b5-5-ui-check.mjs`（`npm run model:b5-5-ui`）真鼠标验证框选替换/加选/减选与相机不动、套索切换/实时 25 点/替换/加选/减选/清空/切回、不污染撤销栈，截图 `out/model-b5-5-lasso.png`、`out/model-b5-5-box-add.png`；旧 `model:ui`、`model:b4-ui`、`model:b5-ui`、`model:b5-2-ui`、`model:b5-3-ui`、`model:b5-4-ui` 全过；`test:node` 48/48 通过。
- 限制：按屏幕 AABB 判定（非逐像素轮廓），遮挡可见立方体也可能命中；仍只选立方体、不支持多组选择。

## 二十二、ModelStudio B5-6（拖拽悬停折叠组自动展开，已落盘 `alpha.75`）

- UI（`src/ui/ModelStudio.jsx`）：`dragRowOver` 命中折叠组的 inside 区后 500ms 自动展开（`patchGroup isOpen:true` + 非快照 `applyDoc`，不改选择、不移动节点、不入撤销栈）；离开 inside 区/切换目标行/drop/end/根级 drop/卸载均取消计时；展开后继续 drop 沿用 `moveNodes` 一次快照撤销。
- 回归：新增 `scripts/model-b5-6-ui-check.mjs`（`npm run model:b5-6-ui`）覆盖 320ms 不展开、移出 inside 取消、dragend 取消、620ms 展开显示子节点并保持高亮、松手前不移动、drop 进组并一次撤销后组仍展开，截图 `out/model-b5-6.png`；`model-b5-test` 182 断言、`test:node` 48/48、旧全部 ModelStudio 浏览器回归通过。

## 二十三、ModelStudio B5-7（大纲多组选择：变换 / 复制 / 克隆 / 删除，已落盘 `alpha.76`）

- 纯逻辑 `transformEdit.js` 新增 `selectionGroupUuids`，多组选择支持 pivot/平移/旋转/枢轴移动（逐组 reduce，锁定跳过），缩放仍返回原 doc；`model-b5-test` 扩到 196 断言。
- UI `ModelStudio.jsx`：`selGroups` 状态/ref + `applySelection` 第四参；Shift/Ctrl 点组行多选切换，主选 `.primary` 高亮；右侧「多选 N 个组」面板（列表/复制/克隆/粘贴/删除）；多选时画布手柄 `groupUuids` 批量移动/旋转、点击已选组内立方体保持多选、组多选轮廓合并；组右键在多选内时批量操作；`__modelHost.selection().groups` / `selectGroups` / `toggleGroup`。
- 回归：新增 `scripts/model-b5-7-ui-check.mjs`（`npm run model:b5-7-ui`）真鼠标验证 Ctrl/Shift 多选切换、主选高亮、多组面板、点立方体清空、多组 X 轴平移/Y 弧旋转及各一次撤销、多组复制粘贴/克隆/删除及撤销，截图 `out/model-b5-7.png`；旧 8 个 ModelStudio 浏览器回归全过；`test:node` 48/48 通过。
- 限制：组多选仅大纲 Shift/Ctrl；框选/套索仍只选立方体；无组+立方体混合选择；嵌套父子同选未做祖先去重；组无 scale。

## 二十四、ModelStudio B5-8（旋转外圈 E / 缩放 ± 双向轴柄，已落盘 `alpha.77`）

- 纯逻辑：`gizmoMath.js` 新增 `cameraRingBasis` / `ringPointsBasis` / `ringAngleFromRayBasis`；`transformEdit.js` 新增 `rotateCubesAroundAxis` / `rotateGroupAroundAxis` / `rotateSelectionAroundAxis`（父链逆矩阵换算轴 + Rodrigues 左乘 + ZYX 欧拉分解，锁定跳过、多组 reduce）；纯测试 212 断言。
- UI：旋转工具 64 段 E 外圈 `.gizmo-ering`（浅灰描边、16px hit、半径 1.24×baseLen），拖拽绕相机法向自由旋转、不改轴按钮、撤销；缩放工具每轴新增负向 `.gizmo-neg` 手柄（仅 scale 显示，向外拖放大），`gizmoScreen().axes[a].neg` 暴露端点/方向；tooltip/hint 更新。
- 回归：新增 `scripts/model-b5-8-ui-check.mjs`（`npm run model:b5-8-ui`）真鼠标命中/拖拽 E 外圈自由旋转与撤销、-X 负向轴柄向外拖 ×1.2 与撤销、移动/旋转隐藏负向，截图 `out/model-b5-8-rotate.png` / `out/model-b5-8-scale.png`；旧 9 个 ModelStudio 浏览器回归全过；`test:node` 48/48 通过。

## 二十五、ModelStudio B5-9（框选/套索按组选择，已落盘 `alpha.78`）

- 纯逻辑 `hierarchy.js` 新增 `groupUuidsForCubes(doc, cubeUuids, {topLevel})`：命中立方体 → 顶层祖先组（默认）或最近直属组（topLevel:false），按 outliner 顺序去重；`model-b5-test` 扩到 221 断言。
- UI `ModelStudio.jsx`：工具栏套索旁新增「框选/套索按组」切换按钮（`FolderTree`）；`SESSION.marqueeTarget` 状态；框选/套索 pointerdown 记录 target，组模式 startSel 取组选择，拖拽中框/套索 dataset.target=group（CSS 虚线）、松手用 `groupUuidsForCubes` + `combineSelection` + `applySelection(groups)` 提交；未改文档/撤销栈；`__modelHost.marqueeTarget()/setMarqueeTarget`。
- 回归：新增 `scripts/model-b5-9-ui-check.mjs`（`npm run model:b5-9-ui`）真鼠标验证按组框选替换（嵌套 inner base → 顶层 g1）、加选 g2、减选 g2、按组套索替换/加选、切回按立方体恢复 cube 选择、不修改文档，截图 `out/model-b5-9.png`；旧 10 个 ModelStudio 浏览器回归全过；`test:node` 48/48 通过。
- 限制：按组映射默认顶层祖先；无组+立方体混合选择；命中基于立方体屏幕 AABB。

## 二十六、ModelStudio B5-10（组 + 立方体混合选择，已落盘 `alpha.79`）

- 纯逻辑 `transformEdit.js` 新增 `topSelection`（剔除选中祖先组内后代，防双重变换），平移/旋转/枢轴移动/世界轴旋转同时作用于组与立方体；缩放仅作用于未落在选中组内的立方体；纯测试 237 断言。
- UI `ModelStudio.jsx`：`applySelection` 允许组与立方体共存；Ctrl/Shift 切换互相保留另一类；`currentSelSpec` 同时带 `groupUuids`+`cubeUuids`，轮廓线框并集；框选/套索 add/subtract 保留另一类选择、replace 清空；右侧「多选 N 组 + M 立方体」面板；混合复制/克隆/删除与一次撤销；含组选择缩放手柄隐藏。
- 回归：新增 `scripts/model-b5-10-ui-check.mjs`（`npm run model:b5-10-ui`）真鼠标验证混合选择创建/双向切换、Ctrl+Shift 框选混合、混合平移/旋转不双重变换与撤销、混合复制/克隆/删除与撤销、缩放隐藏，截图 `out/model-b5-10.png`；旧 11 个 ModelStudio 浏览器回归全过；`test:node` 48/48 通过。

## 二十七、ModelStudio B6（Display 预设与场景参考，已落盘 `alpha.80`）

- 纯逻辑：`displayPresets.js` 五套 Blockbench v5.2.4 原版预设（item/block/handheld/rod/armor_stand，当前槽/全部槽应用、缺槽拒绝、枢轴重置、保留 mirror/fit）；`display.js` 补 `fit_to_frame`（内部保留、Java/bbmodel 导出按 Blockbench 口径不写）、`resetDisplayChannel`、`on_shelf` 顶对齐、`displayAreaPoint`、负 scale→mirror；`displayScene.js` 十槽 Blockbench 相机/display_area/焦距 45 与第一人称最优焦距 FOV、GUI 正交 span=8 与 ±3.2001 裁切、fitMeshToFrame、玩家/盔甲架/监视器/地面块/展示框/花盆/货架参考物与玩家第三槽抬臂 22.5°；`mesh.js` 支持可选 `displayArea`（不破坏旧 0..16 预览与缓存）；`render.js` 增加参考图层与世界坐标 GUI clip。
- UI `ModelStudio.jsx` + `styles.css`：展示区预设下拉 + 当前槽/全部槽、场景参考下拉、rotation_pivot/scale_pivot 输入与 ↺ 通道重置、GUI fit_to_frame 开关；切槽自动套用场景相机并恢复编辑相机，GUI/第一人称相机锁定拖拽与滚轮；`.model-guicrop` 16×16 裁切框、物品栏九格/完整物品栏/HUD/准星 overlay；`__modelHost` 新增 displayScene/applyPreset/overlayRect/refLayers 等调试入口。
- 回归：新增 `scripts/model-b6-test.mjs` 479 断言；`scripts/model-b6-ui-check.mjs`（`npm run model:b6-ui`）真下拉/按钮/鼠标/输入框/画布像素验证预设、GUI 裁切（越界像素=0）、相机锁定、fit_to_frame 导出、参考贴图加载、十槽场景参考与编辑相机恢复，截图 `out/model-b6-{gui,gui-fit,third-player,third,first}.png`；`test:node` 49/49 组通过；旧 12 个 ModelStudio 浏览器回归全过。
- 限制：fit_to_frame 仅预览（无 Bedrock 导出）；参考物未含 zombie/fox/armor_stand_small；GUI 2D 参考为 DOM 简化；货架两侧克隆槽与 front_gui_light 未做。

## 二十八、B6 参考物 UV 修复（`alpha.81`）

- 根因：B6 初版把 `presetToDoc()` 的实体 ModelDoc（y 向下）直接喂给 `buildModelMesh()`（y 向上）；`facePositions` 把贴图 v=0 映射到局部 `to.y`，随后参考构建又把顶点 `y=24-y`，导致所有不跨 y=0 的盒子（躯干、双臂、双腿）UV 上下颠倒，头因跨 y=0 巧合正常；同时旧版并非 Blockbench 真实参考定义（只抬单臂、无外层、monitor/展示框/花盆/货架为自造色盒）。
- 修复：新增 `src/model/displayReferenceDefs.js`（从 Blockbench v5.2.4 `js/display_mode/display_references.ts` 原样提取 player steve / armor_stand / monitor / block / frame_block / frame / flower_pot / shelf）与 `src/model/displayReferences.js`（按 PreviewModel/refModel：`pos` 为盒中心、`origin` 枢轴、面 UV 端点直接取角并支持反转端点、face.rotation 同 updateUV、场景坐标 y 向上、`texture.vert.glsl` 光照公式、monitor unlit #101013）；参考物不套 display_area（对齐 `refModel.load`）；玩家/盔甲架沿用 `public/entity/player_steve.png`、`public/entity/armorstand.png`，frame 使用 missing+item_frame 双纹理、frame_invisible 保留 missing 占位，花盆/货架用 `public/entity/ref/*`；`render.js` 参考层开启 alpha 混合；`ModelStudio.jsx` 支持参考物多贴图加载；`displayScene.js` 删除 y 翻转/实体 preset 参考路径。
- 回归：`model-b6-test` 扩到 684 断言（新增玩家右/左臂、躯干、头部 UV 上下方向断言、头顶反转端点 `[16,8,8,0]` 顶点坐标、盔甲架立柱 UV 方向、Blockbench 元素 bounds、双纹理 frame、frame_invisible 占位）；`model-b6-ui` 全部通过并新增 `out/model-b6-fixed.png`、`out/model-b6-pot.png`、`out/model-b6-shelf.png`；`test:node` 49/49 组通过；旧 12 个 ModelStudio 浏览器回归全过。


## 二十九、橡木门样本修复与背面剔除（`alpha.82`）

- 问题：内置 `oak_door` 样本是自造 5 盒门框/把手 + 16×32 手绘贴图，UV 只采样上半；且渲染器关闭背面剔除，透明窗格后能看到对侧内面导致窗格被填满。
- 修复：从 26.4 `blocks.min.json` + `atlas.png` 解码原版 `minecraft:oak_door`（上下两块 3px 厚板，窗格/门框在 `oak_door_top` 的 alpha 镂空），样本改为 2 盒 `door_lower`/`door_upper` + 五面逐面 UV + 原版 top/bottom 合并 16×32 贴图 + `gui`（`fit_to_frame:true`）/`ground` display。
- 渲染：`render.js` 开启 `CULL_FACE/BACK/CCW`；新增 `draw({flipWinding})`，UI 在 display 槽负 scale（奇数轴 mirror）时切 `CW` 保持正面。
- 回归：`model-b4-test` 335 断言；`model-b4-ui-check` 适配 2 盒门/armor_stand 镜像配对/南面 tint；`model-b6-ui-check` 适配门 fit 初值；`test:node` 49/49 与 13 个 ModelStudio 浏览器回归全部通过；构建后 version `26.2.0-alpha.82`。


## 三十、B7 UV 面板 / 贴图工具 / 帧时间条（`alpha.83`）

- 纯逻辑：`src/model/textureTools.js` 像素笔触（Bresenham）、橡皮、4 邻接油漆桶/擦除桶、吸管、UV 矩形拖拽/缩放（反转端点 + clamp + snap）；`texAnim.js` 的 `frameStepAtTime` / `animTimeForRatio` 供时间条。
- UI：右栏面面板 UV 面板（等比贴图 + UV 矩形覆盖 + 8 个边角手柄，拖矩形移动/拖手柄缩放，单次拖拽一步撤销）；左轨绘制面板四工具（铅笔/橡皮/油漆桶/吸管 + 任意 hex），左轨帧时间条（按 ticks 权重缩略图格 + 播放头，点击/拖动 seek 并暂停）。
- 回归：`model-b7-test` 55 断言；新 `scripts/model-b7-ui-check.mjs`（`npm run model:b7-ui`）覆盖 UV 门面板 16×32 比例/8 手柄/平移/反转端点/角缩放/夹紧/撤销重做、铅笔连续补点/橡皮/油漆桶连通/吸管、四帧时间条缩略图/拖动 seek/自动暂停/播放恢复，截图 `out/model-b7-{uv,paint,frames}.png`；`test:node` 50/50、14 个 ModelStudio 浏览器回归全过；version `26.2.0-alpha.83`。


## 三十一、B8 块状态变体与多模型引用（`alpha.84`）

- 纯逻辑：新增 `src/model/packConfig.js`：blockstate `variants` 显式配置（一 key 多条目 weighted 数组、model 引用解析、weight/x/y/uvlock、清洗与告警、default/facing4/random 预设）、`parent` 解析与 16 个原版预设、26.4 item definition `minecraft:model` ↔ `minecraft:range_dispatch`（10 种 property 与专属字段、threshold 排序、scale/fallback、告警）、`packConfigWarnings` 同包引用与 parent 自指检查。
- 数据/UI：`doc.js` normalizeModel 增加 `parent` / `blockstate` / `item_definition`；`bbmodel.js` 读写顶层 `mccs` 扩展；`exportPack.js` 接入 pack 导出/告警/README 并保持旧导出兼容；`ModelStudio.jsx` 右栏新增父模型、方块状态与物品模型配置区（预设、增删、NumberField、下拉、uvlock、告警）及样式。
- 回归：`model-b8-test` 119 断言；新增 `scripts/model-b8-ui-check.mjs`（`npm run model:b8-ui`）真实 DOM 输入/点击/下拉 + zip/bbmodel 校验全部通过，截图 `out/model-b8-blockstate.png` / `out/model-b8-item.png`；`test:node` 51/51 组通过，旧 14 个 ModelStudio 浏览器回归全过。
- 限制：不生成/编辑附加模型文件，parent 不继承几何，item 模型只做 `range_dispatch`（未做 condition/select/composite/special）；同包未被本包导出的引用只给告警不阻断导出。


## 三十二、B9 动画补齐：时间线编辑 / 特效关键帧 / 控制器透传（`alpha.85`）

- 纯逻辑：`doc.js` 扩展特效关键帧通道（sound/particle/timeline）与动画控制器/状态 schema、动画 Molang 字段；`bbmodel.js` 实现解析/导出往返（`animation_controllers`、effects 帧、Molang 字段，默认不写扩展键）；`exportMcse.js` 动画表追加 effects、Molang 字段与 controllers；`docEdit.js` 新增特效帧/控制器编辑函数；新增 `src/entity/animTimeline.js` 实现跨骨骼复制/粘贴/批量删除/批量插值。
- UI：`Entity.jsx` 时间线新增特效/曲线/控制器开关、复制粘贴、拖拽框选多选、多选批量条、三轴 SVG 曲线视图（播放头与关键帧标记可点选）、sound/particle/timeline 轨道字段编辑、控制器结构化字段 + 状态 JSON 透传、动画 Molang 字段输入；新增样式并保持旧回归选择器兼容。
- 回归：`scripts/entity-animation-b9-test.mjs` 125 断言；新增 `scripts/entity-animation-b9-ui-check.mjs`（`npm run entity:b9-ui`）真实 DOM 交互与 bbmodel 导出校验全部通过，截图 `out/entity-b9-curve.png` / `out/entity-b9-controllers.png`；`test:node` 52/52 组通过，旧 `entity:model-ui` 回归通过。
- 限制：特效帧多 data_points UI 未做，关键帧/曲线手柄不可直接拖拽，无 Molang 求值、洋葱皮、多动画混合层；MCSE 动画表含 effects/controllers，运行时消费在 MCSE 侧。
