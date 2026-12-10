# MCCamStudio

一个跑在浏览器里的 **Minecraft 世界 / 动画工作台**：读入真实存档，把带皮肤的角色放进世界，摆好机位，
直接导出 H.264。运行时不依赖服务端、ffmpeg 或 Java。

世界不是搭出来的模型，而是原版生成的真实 Anvil region 包：直接从 `.mca` 字节里解出来、在主线程上建网格，
再由**同一个** WebGL2 上下文绘制，地形和角色共用一份深度缓冲。

![工作台](docs/assets/ui.png)

```bash
npm i
npm run dev            # http://localhost:5173
npm run build          # 静态产物在 dist/
```

无头取图用的调试钩子：`window.__cam(az, el, dist)`、`window.__char(x, y, z, yaw)`、`window.__fog(near, far)`、
`window.__world()`、`window.__sec(s)`、`window.__exportB64()`。

## 目前能跑通的部分（v26.1.0-alpha.1）

- **真存档 → 真几何**：解析 region 头表、zlib 区块、NBT 树，section 生成六面剔除网格 + 逐角 AO，一个区块一个 VAO。
  半径 4（随仓库附带的世界）：**65 区块 / 180,621 面 / 41.3 MB 显存**，载入 **1.9 s**，建网格 **4.3 s**（SwiftShader，无 GPU）。
- **烘焙的原版图集**：`blocks.json` + `atlas.png` 由 `mcworld/build-assets.mjs` 从 client.jar 现取
  （1,152 方块 / 882 贴图，16 px 图块，半像素内缩）。十字模型（草、花、作物）标记 `cross: true`，用两张 45° 面画，
  否则草地永远是一张绿毯。
- **角色进场景**：沿用旧梗图工程的皮肤解码，几何抽到 `src/lib/charGeom.js`，头部带枢轴，可以点头/转头。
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
src/world/scene.js    WebGL2：天空、地形、阴影、角色、雾、视锥剔除
src/lib/charGeom.js   皮肤像素 → 8 float 角色网格（pos3 uv2 shade part overlay）
src/lib/encode.js     画布 → VideoFrame → VideoEncoder → mp4-muxer
```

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

## 说明

- 随仓库的存档（`public/world/region/*.mca`，7.9 MB）是用官方 `server.jar` 原版生成的 26.4 世界，图集从对应 client.jar 烘的。
  两者都是 Mojang 资产，二次分发请换成自己的。
- 角色和地形共用一个上下文，地形能正确遮挡角色；但地形不投影（还没有 shadow map），只有角色自己有接地圆斑。
- 版本号规范：`v{YY}.{Major}-Alpha {N}`，一个 Major 一条分支。

MIT。源码里的 `GitHub@StarsailsClover` 水印用于标识出处。
