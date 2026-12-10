# ItemStudio · Texel Cube 道具工作台

一个和世界场景并列的新页面（`item.html`）：把任意原版道具或方块体素化成 **Texel Cube**
（1 texel = 1 个 1/16 格的立方体），在浏览器里增删改，再从三路导出——图标 PNG、`.mccsitem`
工程、以及能让原版直接吃的**资源包**。

```
npm run build && npm run preview     # 打开 /item.html
node scripts/item-shot.mjs minecraft:apple out/apple.png --icon=256
node scripts/item-pack-test.mjs minecraft:apple out/apple.zip
```

## 为什么是 Texel Cube

原版的道具不是「一张贴图贴在正方形上」。`ItemModelGenerator` 在 26.x 里的做法是：

- `MIN_Z = 7.5f / MAX_Z = 8.5f` —— 板厚**正好 1 texel**；
- `bakeExtrudedSprite()` 把整张 sprite 贴到正反两面；
- `bakeSideFaces()` 沿 `SideFace{facing, startX, startY, endX, endY}` 长侧面，**邻居透明才长**，
  并且同色/同列的 run 会合并。

也就是说，一个平板道具本来就是 16×16×1 的体素壳，原版只是把面合并了。方块道具则是 16³ 的壳。
所以 ItemStudio 的编辑单位不是「像素」，而是**立方体**：换色、加厚、削薄、放置、删除都作用在一个 TC 上，
渲染时按六面明暗画出来，导回原版时再把同色面合并回去。

## 数据模型

`src/item/grid.js`

```
Grid { w, h, d, color: Uint8Array(w*h*d*4), over: Map<idx, Uint8Array(24)> }
```

- `color` 是每个 TC 的基色，alpha = 0 表示这一格不存在；
- `over` 只在「同一个 TC 不同面不同色」时才用（草方块：顶面草、侧面土），每面 4 字节；
- `faceColor(x,y,z,f)` 优先取 `over`，退回基色。

序列化成 `.mccsitem` 时 `color` 走 RLE + base64（一片纯色区域只占几个字节），`over` 逐条存。

## 体素化（原版 → 网格）

`src/item/voxelize.js`

| 来源 | 做法 | 结果 |
|---|---|---|
| `generated` / `handheld` 平板道具 | 逐层贴图，alpha ≥ 128 的 texel 立一格 | 16×16×1（多层道具按 layer 叠 z） |
| `block` 方块道具 | 把 `blocks.json` 的面表按 16³ 栅格化，逐面上色 | 16×16×16 壳，再灌实内部 |
| 十字模型（草、花） | 摊平成一块板 | 只读 |

两个坑值得记：

1. **灰度贴图要染色**。`grass_block_top`、`grass_block_side_overlay` 在原版里是灰的，靠生物群系染色。
   这里复用 `blocks.js` 导出的 `tintOf(name)` 规则：顶面与 overlay 吃 `top`，其余吃 `all`。
   不补这一步，草方块顶面会是一片灰岩。
2. **overlay 要按 alpha 合成**，不能整面覆盖。`grass_block_side_overlay` 只有顶上几行有像素，
   直接覆盖会把整面土糊成一坨草色。

方块栅格化只得到一层壳，内部是空的——渲染时看不见，但导出会凭空多出几百个内表面。
`fillInterior()` 从外面灌一遍，没灌到的空腔按邻居颜色一层层填实：草方块 1352 → 4096 个 TC，
外露面 2712 → 1536 个 quad。

## 渲染

`src/item/render.js` + `src/item/mesh.js`，纯 WebGL2（云端 SwiftShader 也能跑，不依赖 WebGPU）。

- 顶点 28 字节：`pos3 col3 shade`，六面剔除 + 可选 AO；
- 两套 program：可平移缩放的透视相机 / 定宽正交相机；
- **正交 = 看图标，平光**（`shade = 1`）；透视 = 看体素，保留六面明暗。混用会把图标整体压暗 20%。
- `uniform` 位置缓存用 `WeakMap<program, Map<name, loc>>`——按 `prog.toString()` 做 key 会让两个
  program 撞车，`uVP` 落到隔壁程序上，画面全黑（这个坑仓库里已经踩过一次）。

## 编辑

![面刷把心形刷在草方块正面](assets/item-face.png)

| 工具 | 行为 |
|---|---|
| 旋转 | 左键拖轨道，滚轮缩放 |
| 上色 | 改被点中 TC 的基色（`over` 一并清掉） |
| 面刷 | 只改被点中**那一个面**的颜色（写进 `over`），草方块那种壳靠它 | 
| 清面 | 抹掉该面的单独上色，回到基色 |
| 加 TC / 删 TC | 在命中面的法线方向放/删一个 TC |
| 取色 | 从命中面取色当画笔 |
| 加厚 / 削薄 | 在 `layer` 处插一层 / 删一层（`insertLayer` / `removeLayer`） |
| 镜像 X / Y / Z | 法线取反拷贝 |
| 复制 / 粘贴 / 清空层 | 整层 `w×h` 连 `over` 一起搬，尺寸不一致会拒绝 |

草稿自动存 `localStorage`（防抖 600 ms），刷新页面会接回上次的网格和名字——工具页从世界页
（`index.html` 侧栏顶上的「ItemStudio · Texel Cube 道具 →」）或直接开 `item.html` 进。

撤销是整网格快照（`clone()`），上限 60 步——TC 数量在万级，快照比增量补丁省事也更不容易错。
拖动连续上色只在按下时压一次快照，一次笔画 = 一步撤销。

面刷是 `over` 的第一个真实用户：以前只有方块体素化会写 `over`，现在是「同一个 TC 六个面可以各是各的颜色」，
导出时每个朝向各烘一张图，所以面刷的结果进游戏也是对的（把心形刷在草方块正面，`south` 贴图里就是心形）。

## 三路导出

### 1. 图标 PNG

正交平光渲染到离屏 canvas，256×256（或任意尺寸），透明底。
验收口径是「和原版 `textures/item/apple.png` 逐 texel 比」：`scripts/item-diff.mjs` 取每个 texel
中心像素对比，苹果 **114 个不透明 texel 全部 0 误差**。

### 2. `.mccsitem`

```json
{ "format": "mccs-item/1", "id": "mccs:xxx", "base": {"kind":"vanilla_item","id":"minecraft:apple"},
  "grid": {"w":16,"h":16,"d":1}, "w":16,"h":16,"d":1, "px":"<RLE base64>", "over":[...],
  "display": {...}, "guiLight": "front" }
```

`Grid.fromJSON` 能原样读回（往返测试：字节全等）。

### 3. 资源包（真正进原版）

`src/item/pack.js`。26.4 的 `version.json` 里 `pack_version.resource_major = 104`，所以 `pack_format: 104`。

```
pack.mcmeta
assets/mccs/items/<name>.json            {"model":{"type":"minecraft:model","model":"mccs:item/<name>"}}
assets/mccs/models/item/<name>.json      elements + textures + display + gui_light
assets/mccs/textures/item/<name>_<dir>_<plane>.png
README.txt                               安装与 /give 命令
```

生成过程：

1. 每个朝向烘一张「面内像素 = 该面颜色」的小图（north/south 是 w×h，east/west 是 d×h，up/down 是 w×d）；
2. 面内做 2D 贪心矩形合并，同色相邻合成一块；
3. 每块 = 一个 0.01 厚的单面 element（`from`/`to` 在一个轴上差 0.01，避免零厚度面和 z-fighting）；
4. 内容相同的小图按 FNV 去重，只存一份。

实测：

| 物品 | 网格 | TC | elements | 贴图 | zip |
|---|---|---|---|---|---|
| apple | 16×16×1 | 114 | 180 | 24 | 47.5 KB |
| grass_block | 16×16×16 | 4,096 | 1,158 | 6 | 441 KB（store 未压缩） |
| 空白 16×16 | 16×16×1 | 16 | 88 | 18 | 27 KB |

验收不是「看着像」：`scripts/item-pack-test.mjs` 会把导出的 `model.json` **重新栅格化回正面**，
再和原版贴图逐 texel 比——苹果 114 个不透明 texel 误差 0，说明 geometry + uv 自洽，进游戏不会错位。

进游戏：

```
/give @s minecraft:paper[minecraft:item_model="mccs:<name>"]
```

`paper` 只是载体，`item_model` 组件（`DataComponents.ITEM_MODEL`，类型 `Identifier`）指向
`assets/mccs/items/<name>.json`。所以 MCCS Only 物品是**纯资源包**，不需要 mod。

## 作品库与整包导出

![作品库](assets/item-library.png)

单件物品做完可以「存入库」：`localStorage` 里存 `{name, base, doc, thumb, ts}`，缩略图是当场渲的 64×64
图标。点缩略图换着改，× 删掉。库里攒了几件之后「整包 .zip」把它们打成一个资源包——
`pack.mcmeta` 一份、每件各自 `items/` + `models/item/` + 逐朝向贴图，`README.txt` 里列出每件的 `/give` 命令。

库上限 24 件（`localStorage` 配额），网格本体走 RLE，一件 16×16×1 大约 0.2–0.6 KB。

## 覆盖范围

| 类别 | 数量 | 状态 |
|---|---|---|
| block（方块道具） | 837 | 可编辑（十字模型只读） |
| generated（平板） | 656 | 可编辑 |
| handheld（手持） | 44 | 可编辑 |
| special（箱子/床/旗帜/潜影盒…） | 51 | 不渲染（实体渲染器） |
| select / composite / range_dispatch / condition | 97 | 不渲染（状态模型、弓、罗盘…） |

`public/item/items.json`（270 KB）是烘焙产物：1,686 条道具、687 张贴图打包成 1024×176 的图集、
`display` 去重成 34 种变体。`scripts/build-items.mjs` 自己读 zip（EOCD → 中央目录 → inflateRaw），
不引第三方 zip 库。

## 已知限制

- 0.01 厚度是**视觉厚度**，与原版 1 texel 板厚在透视下差 0.1%，肉眼无差；
- 资源包是 store 模式（不压缩），方块类物品的 model.json 会到几百 KB；
- 十字模型、`special`、`condition` 类只读或不支持；
- 还没做：把 `.mccsitem` 当 prop 摆进世界场景、资源包的「换贴图」级混搭。
