# MCCamStudio

一个跑在浏览器里的 **Minecraft 世界 / 动画工作台**：读入真实存档，把带皮肤的角色放进世界，摆好机位，
直接导出 H.264。运行时不依赖服务端、ffmpeg 或 Java。

外壳是一版 Blender 4.x 的「观感复刻」：区域可拆可合、每块区域自带菜单头、F3 操作搜索、数字字段拖着调值、
G/R 模态变换、带可拖关键帧的摄影表。

世界不是搭出来的模型，而是原版生成的真实 Anvil region 包：直接从 `.mca` 字节里解出来、在主线程上建网格，
再由同一个场景绘制，地形和角色共用一份深度缓冲——默认走 **WebGPU**，WebGL2 兜底。

![工作台](docs/assets/ui.png)

```bash
npm i
npm run dev            # http://localhost:5173
npm run build          # 静态产物在 dist/
```

无头取图用的调试钩子：`window.__cam(az, el, dist)`、`window.__char(x, y, z, yaw)`、`window.__fog(near, far)`、
`window.__world()`、`window.__sec(s)`、`window.__exportB64()`。

## 目前能跑通的部分（v26.2.0-alpha.12）

> 这个中文 README 的正文停在 alpha.14，后面十几版没有再逐节重写；alpha.15 → alpha.44 的增量列在
> 下面的「alpha.15 → alpha.44 补了什么」。英文 README 是逐版更新的。

### alpha.15 → alpha.44 补了什么

- **渲染工作区**：3D 视口 + 属性面板两栏，相机遮幅、安全框、三分线、中心点、方位球都能单独开关。
- **曲线编辑器**：四通道 F 曲线、多选/框选、贝塞尔把手、自动切线、幽灵线（预览值虚线）、F / Home 取景。
- **相机路径小地图**：俯视轨迹 + 关键帧菱形 + 当前机位；点/拖是预览，Alt / Shift 才落键。
- **播放**：状态栏「帧 P50 / P95 ms」点开是最近 240 帧的原始间隔曲线；`npm run perf:check` 校验推进率。
- **操作表**：所有新能力都注册进 `ops`，顶栏 / 视口头 / F3 共用一份数据；菜单显示 ✓，F3 按菜单分组、
  最近 5 条置顶、命中高亮。修了顶栏与区域头的 `overflow: hidden` 把弹出层裁没的真问题。
- **物品**：选择器按 最近 / 方块 / 工具 / 食物 / 材料 / 杂项 分组，↑↓ + Enter，47 个物品。
- **结构**：样本轨换 76px 真渲染缩略图，建筑 / 遗迹 / 构件分组 + 过滤；`npm run struct:sheet` 出 1152×820 拼图；物品侧 `npm run item:sheet` 出 47 个 128px 图标的 1024×996 拼图。
- **摄影棚 + 时间天空**：视图菜单勾「摄影棚（无世界）」（或 `?world=off`）跳过存档，只画 1 单位同心方环地面 + 8 段渐隐网格 + 中轴强调色，脚下保留软阴影；`?time=18` 把全天色温钉在 18 点，地平线 / 天顶 / 太阳方向都从同一张 `skyAt(hour)` 表算，默认 9.5 与旧观感一致。
- **云层**：`clouds.js` 生成 128×128 可平铺块状噪声，后端按 REPEAT 最近邻采样；片元里直接和 y=192 平面求交，不建几何，所以云永远切不到远平面。`?clouds=off` 可关，视图 → 叠加层 · 云层也能当场开关（不重载页面）。
- **光照 + 道具**：`light.js` 做天光/方块光 BFS（自发光方块表 + 半透衰减），`props.js` 在出生点侧后方种树、摆火把；顶点加到 11 float（多一个 `sky*16+blk` 光照），两个后端解包后分别走天光/暖色方块光曲线。`?light=off` / `?props=off` 可做对照。
- **水面**：水从地形里拆到单独透明 pass（`waterQuads`），半透明、最后画、不写深度；岩浆仍跳过，避免地表岩浆池盖住草地。
- **统一外壳合并**：`index.html` 现在默认是 Blender 式七工作区（布局 / 动画 / 渲染 / 物品 / 结构 / 实体 / 世界）；旧世界页作为 **世界** 工作区的同源 iframe 过渡宿主，面板再逐步搬进外壳。
- **物品资源包**：体素方块可一键导出 `.zip`（`pack.mcmeta` + `item_model` + 逐面烘焙贴图 + 模型），直接丢进 `resourcepacks/`；`npm run item:pack` 校验 zip 结构与 CRC。
- **物品体素引擎**：方块（草方块 / 石头 / 原木 / 工作台…）改走 16³ 体素壳，顶点色直接出图标；旧四边形渲染器继续服务 47 个手挑物品。`?block=minecraft:stone` 可开任意方块，悬停显示体素坐标。
- **实体工作区**：第六个工作区，真正的人形骨架（头 / 身 / 双臂 / 双腿，42 个面）走箱式 UV，七个动画片段、时间轴拖动、AI 行为演示；僵尸 / 骷髅 / 村民 / 玩家各自一张 64×64 皮肤，拖拽旋转、滚轮缩放。
- **世界工作区（过渡）**：第七个页签把旧 WorldApp 装进同源 iframe，全部世界工具仍可用，不复制它的引擎；嵌入时隐藏旧页标题，保留外壳区域头和“新窗口打开”。
- **工程**：引擎画布单例（切工作区 ~0.1s）、就绪竞态修复、`ui:assert` 12 个区域、`npm run check` 一条命令全过。


- **真存档 → 真几何**：解析 region 头表、zlib 区块、NBT 树，section 生成六面剔除网格 + 逐角 AO，一个区块一个 VAO。
  半径 4（随仓库附带的世界）：**65 区块 / 186,363 面 / 46.9 MB 显存**（含道具与水面），载入 **1.8 s**，建网格 **2.9 s**，光照 **0.16 s**（SwiftShader，无 GPU）。
- **烘焙的原版图集**：`blocks.json` + `atlas.png` 由 `mcworld/build-assets.mjs` 从 client.jar 现取
  （1,152 方块 / 882 贴图，16 px 图块，半像素内缩）。十字模型（草、花、作物）标记 `cross: true`，用两张 45° 面画，
  否则草地永远是一张绿毯。
- **角色进场景**：沿用旧梗图工程的皮肤解码，几何抽到 `src/lib/charGeom.js`，头部带枢轴，可以点头/转头。
  默认皮肤是 `public/skins/character.png`（TNPmeme 那只 *Dissociate* 角色）；`Steve` 指合成的测试皮肤，
  `debug` 是彩色格；调试想藏几何用 `?hide=minecraft:cornflower` 或 `?hide=cross`。
- **接地阴影**：每帧按脚下地形高度重建的软圆斑，遇台阶落差会压平，不会顺着悬崖垂下去。
- **天空 + 雾**：按相机基向量重建的全屏渐变（地平线 → 天顶 + 太阳辉光）；雾距跟着载入半径走，世界边缘不会露出「切面」。
  alpha.38 起太阳方向与两端颜色改由 `skyAt(hour)` 统一给出，`?time=` 可看日落；摄影棚模式共用同一支天空着色器。
- **页内 H.264**：`encodeCanvas` → WebCodecs + `mp4-muxer`。1280×960 @ 30 fps，10 秒成片 **11.1 MB**，
  SwiftShader 上编码约 **190 s**（≈17 fps）——瓶颈在编码器，不在渲染。

![草地](docs/assets/frame-meadow.png)

摄影棚模式（`?world=off`）与 18 点的时间天空（`?time=18`）：

![云层](docs/assets/clouds.png)

![摄影棚](docs/assets/studio.png)
![日落](docs/assets/studio-sunset.png)

## 编辑器外壳：借的是 Blender 的语法，不是它的代码

Blender 是 GPL，这里没有它的一行源码；借的是那套「版式语言」——让人一眼认出这是编辑器的那些约定：

- **区域是一棵二叉树**：叶子是一个编辑器，`split(dir, a, b)` 是节点，一个孩子钉死像素、另一个吃掉剩余
  （`src/state/layout.js`）。拖动 5px 分割条改比例，区域菜单里拆分 / 合并，双击区域头（或 Ctrl+Space）
  最大化。最大化只改现有 DOM 的样式，画布不会被重新挂载，世界也不会重建。
- **每块区域一条 26px 的头**：左边是编辑器类型切换，右边是区域菜单，中间放这块编辑器真正需要的东西。
- **F3 操作搜索**：菜单和搜索共用同一张操作表，输入即过滤，↑↓ 选、Enter 执行、Esc 退出。
- **数字字段拖着调值、单击输入**——Blender 用户的第一肌肉记忆。
- **G / R 是模态变换**：在屏幕平面里挪角色、转朝向，左键确认、右键 / Esc 取消，提示写在状态栏。
- **时间线 / 摄影表**：帧尺、每个通道一条泳道（方位 / 俯仰 / 距离 / 朝向）、可拖的菱形关键帧、播放头，
  空白处按住横拖即擦洗。空格播放，←→ 步帧，I 打帧，Alt+I 删帧。
- **相机遮幅（passepartout）**：视口和成片是同一台相机、同一个竖直 FOV，只是宽高比不同，
  所以成片范围就是视口居中裁一刀——不需要再投一次矩阵。遮幅外压暗、角上标 `1280 × 960`，
  安全框也跟着遮幅走，而不是贴着视口画。
- **图标统一用 Lucide**（`lucide-react`，13–15 px，1.7 描边），整套控件的笔触是一个来源。
- **配色是一条四级明度阶梯**：顶栏 `#191919` < 区域头 `#222` < 编辑器体 `#2d2d2d` < 控件 `#383838`，
  1px 硬边、几乎零圆角、选中用 `#4772b3`。具体灰阶是照着 Blender 4.x 目测的，但真正让它「像 Blender」
  的是这条阶梯，而不是某个具体色值。

## 标志

`src/brand/mark.js` 是 **NDBlockConnect** 组织头像的数学复刻，不是描摹：21 个轮廓顶点恰好是十二条直线的
两两交点——六条竖线（x = −124.5 / −90.5 / −29 / 0 / 36 / 124.5）加一族 ±5/8 等轴测斜线——所以路径是
**由参数算出来的**，任意尺寸都不失真。`node scripts/brand-check.mjs` 会把它光栅化到 460px、解码参考 PNG
逐像素比对，报 **IoU 0.9795**（面积 30,681 px² 对 30,820，−0.45 %），剩下的差异只有 1px 抗锯齿边。
标志同时用作 favicon（`public/brand/mccs-mark.svg`）、顶栏 17px 图标，参考图存在
`docs/assets/brand/ndbc-460.png`。

![NDBlockConnect 标志 · 参考与复刻](docs/assets/brand/compare.png)

## ItemStudio：从 client.jar 到能用的图标

顶栏的「物品」工作区整块是一个物品编辑器。它读的是真东西：`scripts/items-build.mjs`
打开 client.jar，沿 `parent` 链合并模型、复制贴图、把坐标归一化到 1 格 = 1.0，
烘出 47 个物品 / 58 张贴图（16 KB 的 `items.json`）。贴图原样复制，不重编码。

![ItemStudio](docs/assets/itemstudio.png)

物品区域头还带 **物品编辑 / 方块编辑**：直接挂载其他线的 928 行 `src/item/ItemStudio.jsx`
（目录、画笔、层片、方块状态、陶罐花纹、作品库、资源包）。样式收在 `.mccs-studio` 作用域里，
独立页和外壳不再争 `:root` / `body`；首次打开方块模式选石头、物品模式选钻石剑，视口不会是空白。

![内嵌 CubeStudio](docs/assets/cube-editor.png)

物品是另一套渲染器（`src/item/render.js`，约 300 行）：正交相机、透明底、逐面着色。
世界那套吃的是区块、图集、雾和透视相机，硬塞进去两边都会被污染。三个细节值得记：

- **一份 VBO 装全部四边形**，按贴图切段画。每组一个 VBO 却用全局索引，第二组起全是野索引——
  方块会塌成两片纸。
- **导出走离屏 FBO**，不借主画布：改 `canvas.width` 会重置 WebGL 上下文，批量导出时直接掉设备。
- **UV 按面的 (u,v) 轴算**，不是「顶点顺序配 UV 顺序」。后者让方块整体转 180°，草长在底边。

alpha.43 起方块走第二层体素引擎：`catalog.js` 读 1,686 条道具，`voxelize.js` 把方块栅格化成 16³ 壳，
`mesh.js` 六面剔除 + AO，`pick.js` 做 CPU 拾取；体素顶点只有位置、颜色和明暗，不再采样贴图。
平板物品仍走旧四边形渲染器，因为贴图细节和 `display.gui` 变换比体素更合适。

图标机位用模型自带的 `display.gui`（`rot 30/225 · scale 0.625`，X 外套 Y），面光按 MC 的老规矩
（顶 1.0 / 南北 0.8 / 东西 0.6 / 底 0.5）并且按物体空间算——明暗是烘在面上的，不随视角转。

![物品图标](docs/assets/item-icons.png)

```bash
npm run items:build -- --jar=/path/to/client.jar   # 重新烘资产
npm run items:icons                                # 批量出 64px 图标
npm run item:pack                                  # 草方块 → out/item-pack.zip（原版 item_model 包）
```

细节和下一步（Blockbench 模型、群系染色、原版实机验收）写在 [`docs/ITEMSTUDIO.zh-CN.md`](docs/ITEMSTUDIO.zh-CN.md)。

## 动画工作台：摄影表 + 曲线

「动画」工作区把镜头运动当成一条要剪的片子：上面是视口和右列（大纲 / 属性），
底下横着切一刀——左边**摄影表**（600 px 宽，帧尺 + 每通道一条泳道），右边**曲线编辑器**。
两块是同一个 `shot` 状态的两个视图，改哪边另一边立刻跟着变。

![动画工作台](docs/assets/anim.png)

- **四条通道各带自己的颜色**：方位 `#7fa8e8`、俯仰 `#7dc9a4`、距离 `#e0b25f`、朝向 `#cf8fd0`。
  摄影表里的菱形按通道上色，曲线里的圆点同色，眼睛不用在两块之间重新对名字。
- **曲线按通道各自归一化**：距离是 6.8–11.5 的米数，方位是 −3.3–3.3 的弧度，塞进同一个坐标系里
  必然是两条贴着地板的直线。所以每条曲线按自己的 `min/max` 拉伸到满高，当前通道不透明并标出量程，
  其余三条压到 26% 当参照线；顶部 chips 点一下切当前通道，`Alt+点`切显示/隐藏。
- **拖点改帧也改值**：一次拖动同时写 `f` 和 `v`。只改值会撞上「同帧已有键」，键就被吃掉了——
  `editKey(shot, ch, from, to, v)` 传的是旧帧号，先摘旧键再上新键。
- **双击空白补键，选中 Delete 删，`Alt+点` 直接删**。选中态画成白圈加粗，`Esc` 取消。
  这三条都在真实 DOM 上验过（当初 `Delete` 不生效，是因为十字线的 `<line>` 压在关键帧圆点上面吃掉了
  `pointerdown`——装饰元素统一 `pointer-events: none` 之后才通）。
- **三种插值**：平滑（smoothstep，默认，起停柔和）/ 线性（匀速，运镜用）/ 恒定（阶梯，做定格）。
  分段存在 `shot.easings[id]`，`evalTrack(keys, f, mode)` 按段落取；没写的段落仍走平滑。
- **多选是一等公民**：`Shift+拖空白`拉框框住整片键，`Shift+点`加减单个，拖任意一个选中的键整组跟着走；
  纵向位移按各通道量程的百分比算，所以四条曲线在屏幕上是齐着一起抬的。落点撞车时先到先得，
  整组写回走 `moveKeys`（先摘旧帧、再插新帧），单个 `editKey` 连发会把中间的键互相吃掉。
  `Ctrl+C / Ctrl+V` 粘贴到播放头，相对帧距保留。
- **贝塞尔**：切到「贝塞尔」后，选中键的两侧会露出白色控制点，拖它就是 Blender F-曲线的把手——
  横向夹在本段之内（不让把手翻到邻居背后），纵向自由。没设把手时取段长的 1/3，形态接近平滑但可偏。
  求值是把「帧 → 参数 t」用二分解出来的（没有解析解），曲线每 2px 采一个点，误差看不见。
- **自动切线（auto-clamped）**：开着的状态下，键两侧的把手由前后邻键的差商决定，局部极值处压成水平——
  不然峰谷会先冲出去再折回来。拖任意一侧把手，另一侧按同一斜率镜像，所以运镜的加速度在每个键上是连续的。
  头部的「自动切线」一按就回到硬把手，两种手感可以直接对照。手动拖过的一侧永远优先，自动值不会覆盖它。
- **F 聚焦 / Home 全览**：`F` 把横轴收到选中键上（带 15% 余量），`Home` 收回全部键——和 Blender
  的 Frame Selected / Frame All 同一个位置感。
- **帧尺会抽稀**：每格至少 34 px，间隔从 10 / 15 / 30 / 60 / 120 里挑一个，180 帧不会挤成 `170180`。
- **范围可改、循环可关**：头部两个数字框改起止帧，循环开关就是末帧回到起始帧。

```bash
SWIFTSHADER=1 node scripts/ui-shot.mjs out/anim.png 1440 900 --workspace=动画
```

## 结构编辑器：样本、生成器和真实 NBT

「结构」工作区把原版结构文件读进来看：`public/struct/*.nbt` 是真正的结构 NBT，
走 `parseStructure` → `buildStructMesh` → `StructRenderer`，和世界共用同一份 `blocks.min.json` + 图集，
所以配色、面光、AO 三处不会跑偏。

![结构编辑器](docs/assets/struct.png)

- **样本轨 + 画布**：左边列样本和尺寸，右边拖拽旋转、滚轮缩放，`F` 回默认机位。
- **生成器是同一套渲染**：树生成器（橡木/白桦/云杉）长出来的结构和读进来的 NBT 走同一条 `paint`，
  所以种子换一下就能看形态，不需要先落盘成文件。
- **缺材质不静默**：材质表里没有的方块画成洋红并在头部点名「N 类无材质」——
  洋红不是故障艺术，是「这张图里有东西没烘出来」。
- **资产跟着更新**：这一版把 `public/world/{blocks.min.json,atlas.png}` 换成了结构线那条分支烘的
  1,268 方块 / 512×528 图集，玻璃板、墙上的火把、楼梯变体才是对的。世界的方块数不变（180,621 面），
  只是原先缺的那批现在画得出来了。

## 实体工作区：真骨架、片段和 AI

「实体」是第六个工作区。它读的是原版人形模型的骨架表：头 / 帽 / 身 / 双臂 / 双腿，
每个盒子按 `boxUV` 取皮肤 UV，共 42 个面；不是把一张 2D 图贴上去。

![实体工作区](docs/assets/entity.png)

- **四个模型**：僵尸 / 骷髅 / 村民 / 玩家，各自一张 64×64 皮肤；缺图会显示「回退」而不是静默。
- **七个片段**：行走 / 奔跑 / 挥手 / 待机 / 射击 / 点燃 / 张望；右栏时间轴可拖，画布拖拽旋转、滚轮缩放。
- **AI 演示**：行为机按距离推 `idle / walk / run / attack / fuse`，片段和状态跟着走；不是随机播动画。
- **深链**：`?mob=skeleton&clip=shoot&yaw=3.6` 可直接分享一个视角。

分支现状：统一外壳在 `ui/workbench`，世界 / 独立工作室页在 `v26.1`；两边怎么合、代价多大，
见 [`docs/MERGE-PLAN.zh-CN.md`](docs/MERGE-PLAN.zh-CN.md)。

完成度与剩余项见 [`docs/AUDIT.zh-CN.md`](docs/AUDIT.zh-CN.md)。

界面本身按 [`docs/UI.zh-CN.md`](docs/UI.zh-CN.md) 的规范来：一条 26px 区域头（左标题 / 中控件 / 右读数），
身体是「轨道 + 画布」，控件全用 `.btn` / `.sel` / `NumberField` / `IconButton`。
规范不是写在文档里就完了——`npm run ui:audit` 会挨个工作区量一遍区域头控件高度、图标尺寸和圆角，
不合规退出码 1。这一轮它抓出两个真问题：大纲的睁眼图标被 flex 挤成 5px、自动关键帧的状态点用了 8px 圆角。

## 模块

```
src/App.jsx           编辑器编排：引擎 + 镜头 + UI 状态 + 操作表 + 快捷键
src/app/useEngine.js  画布、后端选择、世界载入、渲染循环（UI 每帧喂一次姿态）
src/state/layout.js   区域二叉树：拆分 / 合并 / 调比例 / 工作区
src/state/shot.js     四条关键帧通道 + 分段插值求值 + 可拖改的键
src/ui/*.jsx          区域树、视口、大纲、属性、时间线、曲线、物品、结构、顶栏、搜索…
src/assets/blocks.js  资产层：blocks.min.json（v2，解码后）+ 图集 + 几何口径（世界 / 结构共用）
src/struct/*.js       结构 NBT 解析、变体旋转、网格、WebGL2 渲染、树生成器
src/brand/mark.js     NDBlockConnect 标志（由直线求交重建）
src/world/nbt.js      NBT 读取（TAG_*，大端）
src/world/region.js   .mca 头表 + 区块解压 → NBT → 每个 section 的 palette/ids
src/world/blocks.js   图集 + blocks.json → 材质表、着色规则、透明/十字集合
src/world/mesher.js   区块 → 交错顶点缓冲（10 float：pos3 uv2 shade alpha tint3）
src/world/world.js    区块表、方块查询、高度查询、出生点挑选
src/world/scene.js    相机、矩阵、视锥剔除、接地阴影（与后端无关）
src/world/backends/webgpu.js  WGSL 管线、4× MSAA、320 字节 UBO
src/world/backends/gl2.js     GLSL ES 3.0 管线（兜底）
src/world/backends/index.js   能力探测 + 自动选择（`?gpu=`）
src/lib/charGeom.js   皮肤像素 → 8 float 角色网格（pos3 uv2 shade part overlay）
src/lib/encode.js     画布 → VideoFrame → VideoEncoder → mp4-muxer
```

## 渲染后端：WebGPU 优先，WebGL2 兜底

两个后端吃的是**同一份**交错顶点缓冲、同一份场景代码，只换绘制层（`src/world/backends/`）。侧栏显示当前后端、
adapter 字符串和能力探测；`?gpu=webgpu|webgl2|auto`（写进 `localStorage`）可以强制某一条路来排查。

| | WebGPU | WebGL2 |
|---|---|---|
| 管线 | WGSL，4× MSAA 解析到交换链 | GLSL ES 3.0，`antialias: true` |
| uniform | 一个 320 字节 UBO，偏移手工对齐 WGSL 结构 | 逐 program `uniformMatrix4fv` |
| 深度 | `depth24plus`，接地阴影 `depthBias -2 / slope -4` | `DEPTH_TEST` + `polygonOffset(-2, -4)` |
| 导出 | 画布 → 2D blit → `VideoFrame` | 画布 → `VideoFrame` |
| 兜底 | `navigator.gpu` 或 adapter 缺失时退 WebGL2 | 始终可用 |

Intel Iris Xe（D3D12）1280×960、半径 4（65 区块 / 180,621 面）实测：**预览约 174 fps，2 秒导出 4.8 s**。
云端机器没有 GPU，跑的是 SwiftShader 下的 WebGL2 路径。

## 两台机器，一条分支

开发在 Windows 桌面（`D:\Workspace\01-Active\MCCamStudio`）和无头 Linux 之间来回切，GitHub `v26.1` 是唯一事实源。

```bash
node scripts/sync.mjs push "feat(world): ..."   # 提交 + rebase 拉 + 推
node scripts/sync.mjs pull                      # 硬重置到 origin/v26.1，lockfile 变了才 npm install
node scripts/sync.mjs status

npm run capture:gpu    # out/world-webgpu.{mp4,png}
npm run capture:gl     # out/world-gl2.{mp4,png}
npm run mc:ref -- <实例> ref/x.png   # 用 mdl（MCDebugLauncher）抓真机参考帧
```

完整流程、mdl 命令面和移植踩坑见 [`docs/DEV.zh-CN.md`](docs/DEV.zh-CN.md)。

## 踩过的坑

- **26.x 存档格式**：section 只剩 `block_states` 和 `biomes`，没有 `Light` 段，所以光照只能是「面朝向 × 角点 AO」。
  根节点 `Status` 变成小写 `status`；主世界 region 在 `dimensions/minecraft/overworld/region/`，不是 `world/region/`。
- **`|grass|` 会把 `grass_block` 一起吞掉**：用子串正则判透明，草方块自己就半透明了——既不遮挡邻面，`topSolid()` 也找不到它。
  植物必须显式白名单。
- **草色只该染顶面**：整体着色会把侧面的土也染绿。拆成 `TOP_TINT`（只 up 面）和 `ALL_TINT`（树叶、水、植物）。
- **十字模型要烘焙端配合**：只烘立方体时植物全被跳过，世界像高尔夫球场。现在把绕 Y 旋转的模型记成 `cross`，渲染端出两张 45° 面。
- **网络皮肤源不可靠**：`mc-heads.net/skin/Steve` 和 `crafatar` 对同一个 UUID 都返回过灰度皮肤（RGB=0 被当成不透明黑，
  角色一片黑）。改成随仓库带一张本地 PNG。
- **世界边缘会露成切面**：雾的远端要压在载入半径上，否则最外一圈区块就是贴着天空的一堵墙。
- **uniform 位置要按 program 分开缓存**：只按名字缓存会让所有管线共用第一个 program 的位置，地形和角色直接消失，
  只剩天空和阴影。
- **UBO 偏移必须与 WGSL 结构逐字节对齐**：把 `fog.x` 写进 `eye.w`（204 而不是 208）会得到 `smoothstep(56, 0, d)`，
  整帧蒙上白雾。
- **WebGPU 画布不保证在同一任务里可读**：编码前先 blit 到 2D canvas，否则编到的是上一帧。
- **一张 canvas 只能绑一种上下文**：`getContext('webgpu')` 失败后这张图就不能再要 WebGL2，只能换一张新 canvas 重挂。
- **二维平移数组用 `[2]` 取第三维，把整台相机算成了 NaN**：`pan[2]` 是 `undefined`，眼位变 NaN，天空照画（它只要基向量），
  地形却整个消失。屏幕平面的平移现在在求姿态时、拿到 `az`/`el` 之后再落到世界轴上。
- **最大化区域不能重挂 canvas**：把子树拆掉重建会换掉 DOM 节点，等于换 GL 上下文 + 整个世界重载。改成给不在路径上的
  分栏加 `display:none`，节点和场景都不动。
- **一张画布只能有一个 3D 视口**：引擎只持有一个上下文，所以区域类型菜单会把第二个「3D 视口」置灰，而不是给你一块黑屏。
- **`desynchronized: true` 会让 `VideoFrame(canvas)` 上下颠倒**：低延迟 WebGL2 画布被按自下而上的行序读回，
  导出的 MP4 是倒的、码率还只有正常的三分之一。已去掉这个选项。

## 说明

- 随仓库的存档（`public/world/region/*.mca`，7.9 MB）是用官方 `server.jar` 原版生成的 26.4 世界，图集从对应 client.jar 烘的。
  两者都是 Mojang 资产，二次分发请换成自己的。
- 角色和地形共用一个上下文，地形能正确遮挡角色；但地形不投影（还没有 shadow map），只有角色自己有接地圆斑。
- 版本号规范：`v{YY}.{Major}-Alpha {N}`，一个 Major 一条分支。

MIT。源码里的 `GitHub@StarsailsClover` 水印用于标识出处。
