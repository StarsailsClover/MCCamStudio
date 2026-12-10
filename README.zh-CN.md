# MCCamStudio

一个跑在浏览器里的 **Minecraft 世界 / 动画工作台**：读入真实存档，把带皮肤的角色放进世界，摆好机位，
直接导出 H.264。运行时不依赖服务端、ffmpeg 或 Java。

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

## 目前能跑通的部分（v26.1.0-alpha.5）

- **真存档 → 真几何**：解析 region 头表、zlib 区块、NBT 树，section 生成六面剔除网格 + 逐角 AO，一个区块一个 VAO。
  半径 4（随仓库附带的世界）：**65 区块 / 180,621 面 / 41.3 MB 显存**，载入 **1.9 s**，建网格 **4.3 s**（SwiftShader，无 GPU）。
- **烘焙的原版图集**：`blocks.json` + `atlas.png` 由 `mcworld/build-assets.mjs` 从 client.jar 现取
  （1,187 方块 / 917 贴图，16 px 图块，半像素内缩）。十字模型（草、花、作物）标记 `cross: true`，用两张 45° 面画，
  否则草地永远是一张绿毯。
- **角色进场景**：沿用旧梗图工程的皮肤解码，几何抽到 `src/lib/charGeom.js`，骨架在 `src/lib/pose.js`。
  6 个刚体关节（头 / 躯干 / 双臂 / 双腿）各绕自己的枢轴转，躯干带一级继承（头与双臂跟着浮沉），
  顶点里的骨索引直接查后端上传的骨矩阵数组——和 Bedrock 的刚体骨骼是同一套模型。
  `idlePose(t)` 叠呼吸式微动（臂 ±1.8° 错相 0.4π / 4.2s、躯干 ±0.12 单位 / 2.8s、头 ±0.6° / 5.5s）。
  默认皮肤是 `public/skins/character.png`（TNPmeme 那只 *Dissociate* 角色）；`Steve` 指合成的测试皮肤，
  `debug` 是彩色格；调试想藏几何用 `?hide=minecraft:cornflower` 或 `?hide=cross`。
- **玻璃家族补回来了**：26.x 把 `textures` 的层写成对象 `{sprite, force_translucent}`，旧的烘焙器只认字符串，
  于是 `glass` / `glass_pane` / 17 种染色玻璃整批从 `blocks.json` 消失（世界里直接不画）。改成解包对象、
  并标出 `force_translucent` 后重新烘焙：**1,152 → 1,187 方块 / 882 → 917 贴图 / 图集 512×448 → 512×464**，
  原有 1,152 个方块的面结构逐个比对无变化。
- **面部：眨眼 + 眼动**：不建 3D 眼球——参考片里那套本来就是皮肤纹理的裁切放大，瞳孔是在裁切窗口里平移纹理。
  所以每帧重烘一张 64×64 表情贴图再上传（16 KB，可忽略）：`blink.js` 排 12 秒一轮的眨眼（smoothstep 闭-持-开，
  含「先左后右」的错开眨），`gaze.js` 给 6 秒慢扫 + 每轮两次单眼阶跃 + 高频微颤，视线还会带一点头部跟随
  （MC 角色没有眼球骨骼，头动是唯一看得见的视线信号）。
  `face.js` 的结构是**底图剥掉虹膜**：`createFaceRig` 把眼珠那几格换成眼白色存成 `blank`，
  之后每帧都从 `blank` 起手、按 gaze 把虹膜当独立图层重画一遍。这样眼珠移走的位置天然是眼白，
  不需要「先补白再画」的补丁；静止帧与原皮肤逐字节一致。左右眼按各自的眼珠像素范围独立闭合，
  不会误盖眉间的鼻梁。
  **眼屏**：为了让纵向也能动，照 TNPmeme 的路子把虹膜从皮肤上剥掉，改挂一对独立的 3D 眼屏
  （`src/lib/eyePair.js`）——眼白 / 眼皮 / 虹膜三种颜色仍然从当前皮肤采样，但虹膜是一块独立几何，
  每帧只换一个矩阵就能前后左右平移，不受 1 texel 的网格限制。眼屏挂在 `head` 骨上，跟着点头转头走；
  眼屏开着时脸部贴图切成「只有眼白」的底图，关掉才回落到逐帧重烘的 2D 表情贴图。
  **代价**：眼睛从 1 texel 的小暗点变成 2.05×1.62 的独立面，观感比原版皮肤更卡通（TNPmeme 同样如此）。
- **接地阴影**：每帧按脚下地形高度重建的软圆斑，遇台阶落差会压平，不会顺着悬崖垂下去。
- **天空 + 雾**：按相机基向量重建的全屏渐变（地平线 → 天顶 + 太阳辉光）；雾距跟着载入半径走，世界边缘不会露出「切面」。
- **页内 H.264**：`encodeCanvas` → WebCodecs + `mp4-muxer`。1280×960 @ 30 fps，10 秒成片 **11.1 MB**，
  SwiftShader 上编码约 **190 s**（≈17 fps）——瓶颈在编码器，不在渲染。

![草地](docs/assets/frame-meadow.png)

## 模块

```
src/world/nbt.js      NBT 读取（TAG_*，大端）
src/world/region.js   .mca 头表 + 区块解压 → NBT → 每个 section 的 palette/ids
src/world/blocks.js   图集 + blocks.json → 材质表、着色规则、透明/十字集合
src/world/mesher.js   区块 → 交错顶点缓冲（10 float：pos3 uv2 shade alpha tint3）
src/world/world.js    区块表、方块查询、高度查询、出生点挑选
src/world/scene.js    相机、矩阵、视锥剔除、接地阴影（与后端无关）
src/world/backends/webgpu.js  WGSL 管线、4× MSAA、640 字节 UBO（含 6 个骨矩阵）
src/world/backends/gl2.js     GLSL ES 3.0 管线（兜底）
src/world/backends/index.js   能力探测 + 自动选择（`?gpu=`）
src/lib/charGeom.js   皮肤像素 → 8 float 角色网格（pos3 uv2 shade bone overlay）
src/lib/pose.js       6 骨刚体关节：枢轴、一级继承、idle 微动
src/lib/mat4.js       4×4 矩阵（透视 / 视 / 绕枢轴刚体变换）
src/lib/encode.js     画布 → VideoFrame → VideoEncoder → mp4-muxer

src/item/grid.js      TexelCube 网格（基色 + 逐面 over）、RLE + base64
src/item/voxelize.js  原版贴图 / 方块面表 → 体素；灰度染色、overlay 合成、内部填充
src/item/mesh.js      TC 网格 → pos3 col3 shade 顶点（六面剔除 + 可选 AO）
src/item/render.js    WebGL2 双 program（透视 / 正交）、图标平光、屏幕射线
src/item/pick.js      AABB + Amanatides-Woo 体素拾取
src/item/pack.js      资源包导出：面内贪心矩形合并 + zip（store）
```

## ItemStudio：Texel Cube 道具工作台

`item.html` 是一个和世界并列的页面：把任意原版道具 / 方块体素化成 **Texel Cube**（1 texel = 1 个
1/16 格的立方体），在浏览器里换色、加厚、削薄、放置、删除，再从三路导出。

原版本来就是这么建模的：`ItemModelGenerator` 的板厚 `MIN_Z 7.5 / MAX_Z 8.5` 正好 1 texel，正反两面贴
sprite，侧面按 run 合并、邻居透明才长。所以苹果是 16×16×1 的体素壳（114 个 TC / 282 面），
草方块是 16³ 的壳（4,096 个 TC / 1,536 面）。

![ItemStudio](docs/assets/item-studio.png)

- **逐 texel 保真**：256×256 图标和原版 `textures/item/apple.png` 逐 texel 比，114 个不透明 texel 全部 0 误差。
- **MCCS Only 物品**：以任意原版道具为底，或从空白 16×16 / 16³ 新建；导出 `.mccsitem` 工程、
  图标 PNG，或**纯资源包**——`pack_format 104` + `items/<name>.json` + `model.json` + 逐朝向烘焙图，
  进原版只需要 `/give @s minecraft:paper[minecraft:item_model="mccs:<name>"]`，不装 mod。
- **作品库**：单件存进 `localStorage`（带 64×64 缩略图），攒几件一键打成整包，README 里直接给 `/give` 命令。
- 导出的 `model.json` 会被脚本重新栅格化回正面再和原版贴图对拍，苹果同样是 0 误差——几何和 UV 自洽。

细节、数据模型、覆盖范围与已知限制见 [docs/ITEMSTUDIO.zh-CN.md](docs/ITEMSTUDIO.zh-CN.md)。

## StructureStudio：原版结构，直接从 jar 里读

`struct.html` 把 `client.jar` 里的结构 NBT 直接读进浏览器——26.4 里 **1,511 个 `.nbt` 模板**
（village 483 / abandoned_camp 297 / trial_chambers 191 / bastion 167 …），不用任何转换步骤：
`src/world/nbt.js` 解 NBT，`src/struct/mesh.js` 用世界那套 10 float 顶点做网格。

![StructureStudio](docs/assets/struct-watchtower.png)

- **调色板覆盖率 96.8%**（1,511 个结构、18,568 / 19,173 条），对不上烘焙表的方块画成洋红占位并在顶栏点名，
  不静默丢。
- **属性驱动几何**：`facing` 按 blockstate 的 y 规则（east 0 / south 1 / west 2 / north 3），原木 `axis` 转 90°，
  水和岩浆走纯色流体分支。
- **S0 限制**：楼梯只画 straight（坡屋顶四角会缺口），栅栏按整块画，箱子/旗帜是占位；
  S1 补 `inner`/`outer` 阶梯模型、刷子与树生成器。

验收数字与细节见 [docs/STRUCTURE.zh-CN.md](docs/STRUCTURE.zh-CN.md)。

## 渲染后端：WebGPU 优先，WebGL2 兜底

两个后端吃的是**同一份**交错顶点缓冲、同一份场景代码，只换绘制层（`src/world/backends/`）。侧栏显示当前后端、
adapter 字符串和能力探测；`?gpu=webgpu|webgl2|auto`（写进 `localStorage`）可以强制某一条路来排查。

| | WebGPU | WebGL2 |
|---|---|---|
| 管线 | WGSL，4× MSAA 解析到交换链 | GLSL ES 3.0，`antialias: true` |
| uniform | 一个 640 字节 UBO，偏移手工对齐 WGSL 结构 | 逐 program `uniformMatrix4fv`（骨矩阵一次传 6 个） |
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
- **`desynchronized: true` 会让 `VideoFrame(canvas)` 上下颠倒**：低延迟 WebGL2 画布被按自下而上的行序读回，
  导出的 MP4 是倒的、码率还只有正常的三分之一。已去掉这个选项。

## 说明

- 随仓库的存档（`public/world/region/*.mca`，7.9 MB）是用官方 `server.jar` 原版生成的 26.4 世界，图集从对应 client.jar 烘的。
  两者都是 Mojang 资产，二次分发请换成自己的。
- 角色和地形共用一个上下文，地形能正确遮挡角色；但地形不投影（还没有 shadow map），只有角色自己有接地圆斑。
- 版本号规范：`v{YY}.{Major}-Alpha {N}`，一个 Major 一条分支。

MIT。源码里的 `GitHub@StarsailsClover` 水印用于标识出处。
