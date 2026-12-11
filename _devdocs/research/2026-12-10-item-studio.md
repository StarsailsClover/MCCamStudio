# ItemStudio：以 Texel Cube 为单位的道具 / 方块工作室

日期：2026-12-10　对象：MCCamStudio `v26.1` 新模块　状态：研究稿（未开工）

<!--  GitHub@StarsailsClover -->

## 0. 结论先说

- **Texel cube 不是比喻，是原版几何。** 26.4 的 `ItemModelGenerator` 把一张 16×16 贴图烘成 `z=7.5→8.5` 的一像素厚板 + 只在「邻居透明」处长出来的侧条。也就是说：平板道具本来就是 16×16×1 个 texel 立方体组成的壳。
- **规模完全可控。** 1,686 个道具里 1,537 个（91%）能用同一套体素模型表达；实测一个道具 37–140 个 texel、126–332 个面，整个 VBO 不超过 80 KB。
- **数据模型选「逐体素颜色 + 稀疏逐面覆盖」**（下文路线 C）。纯 UV 贴图路线改不了颜色，纯色路线表达不了草方块这种「顶面草、侧面土」的壳。
- **只需要 WebGL2，不需要 WebGPU。** 单模型面数比一个区块少两个数量级，`gl2.js` 的经验（uniform 按 program 缓存、图集半像素内缩、NEAREST 采样）可以直接搬。
- **真难点不在渲染，在三件事**：① 1,686 条道具定义的分类与父链解析；② `display` 变换跟游戏内像素对齐；③ 导出回原版资源包时的元素合并。

## 1. 先把 Texel Cube 钉死

### 1.1 反编译证据（client.jar 26.4，无混淆）

`net.minecraft.client.resources.model.cuboid.ItemModelGenerator`：

| 项 | 值 / 行为 |
|---|---|
| `MIN_Z` / `MAX_Z` | **7.5f / 8.5f** —— 板厚正好 1 texel |
| `LAYERS` | `layer0…layer4`，最多 5 层 |
| `bake()` | `bakeExtrudedSprite()`（正反两整面）+ `bakeSideFaces()`（侧条） |
| `getSideFaces()` | 返回 `SideFace{facing, startX, startY, endX, endY}` —— **合并成 run**，不是逐像素 |
| `SideDirection` | 只有 `UP / DOWN / LEFT / RIGHT` 四个横向方向 |
| `isNeighborTransparent()` | 侧面只长在邻居 texel 透明（或越界）的边上 |
| 内缩常量 | `0.01f` 用于面内缩（防 z-fight），`0.001f` 用于层间偏移 |

### 1.2 三条硬规则

1. **平板道具 = 16×16×1 的体素壳**，厚度 1 texel，正反面各一整片，侧面按邻居透明度生长。
2. **合并 run 只是优化**。逐 texel 建面 + 邻居剔除，画出来和原版像素级一致，只是面数多。想 1:1 复刻资源包时再合并。
3. **透明按「所有帧都 alpha=0」判定**（动画贴图取全帧并集），所以亚麻/水桶这类多帧贴图对体素化是稳定的。

结论：**「道具 = texel 立方体集合」成立**，而且原版只是把这个集合压缩了。ItemStudio 把这个集合还原成可编辑的格子，是顺着格式走，不是二次创作。

## 2. 资产盘点：手上到底有多少「基础」

`assets/minecraft/items/*.json` 共 **1,686** 条（`models/item` 1,315、`textures/item` 837、`blockstates` 1,314）：

| 类型 | 数量 | 例子 | ItemStudio v1 |
|---|---|---|---|
| `block`（指向 `block/xxx`） | 837 | stone、stairs、fence | ✅ 体素化 |
| `generated`（平板） | 656 | apple、paper、boat | ✅ 原生 |
| `handheld`（平板 + 手持变换） | 44 | sword、pickaxe、bone | ✅ 原生 |
| `select`（按属性选模型） | 71 | bundle、beehive | ✖ v2 |
| `special`（实体渲染器） | 51 | banner、shulker_box、bed、chest | ✖ 不支持 |
| `composite`（叠多个模型） | 17 | bed | ✖ v2 |
| `condition`（按状态切） | 7 | bow、compass、elytra、fishing_rod | ✖ v2 |
| `range_dispatch` | 2 | brush、recovery_compass | ✖ v2 |
| `air` | 1 | air | ✖ |

**贴图规格**：模型直接引用的 1,281 张里，**1,246 张是 16×16**；15 张 32×32；12 张 16×64；其余 16×48 / 16×80 / 16×160 / 16×256 各 1–3 张。→ 网格不能写死 16，`w/h` 由贴图决定（32×32 的道具就是 32×32×1）。

**层数**：0 层 838（全是方块道具）、1 层 693、2 层 7。→ 多层是长尾，v1 按「一层一个板、z 方向叠 1 texel」处理即可。

**实测体素数 / 面数**（一层壳、邻居剔除、正反两面 + 四侧）：

| 道具 | texel | quad | 顶点 | VBO |
|---|---|---|---|---|
| stick | 37 | 126 | 756 | 29.5 KB |
| potion | 42 | 182 | 1,092 | 42.7 KB |
| iron_sword | 84 | 248 | 1,488 | 58.1 KB |
| paper | 98 | 250 | 1,500 | 58.6 KB |
| apple | 114 | 282 | 1,692 | 66.1 KB |
| diamond | 120 | 290 | 1,740 | 68.0 KB |
| elytra | 122 | 316 | 1,896 | 74.1 KB |
| compass_00 | 140 | 332 | 1,992 | 77.8 KB |

对照：16³ 全实心方块只算外表面也是 **1,536 quad**；一个区块是 18 万面。所以「编辑即全量重建」在这个量级完全成立。

## 3. 数据模型：TexelGrid

### 3.1 三条路线

| | A 纯色体素 | B 贴图体素 | C 混合（选它） |
|---|---|---|---|
| 单元 | RGBA | (layer,u,v)+tint | RGBA + 可选来源 |
| 改颜色 | 直接改，零成本 | 改 tint，受限于「一 texel 一 tint」 | 直接改 |
| 保留原贴图细节 | 初始化时采样进来 | 完整保留 | 完整保留 |
| 草方块（顶草侧土） | 需要逐面颜色 | 天然支持（每面 UV 不同） | 逐面覆盖 |
| 导出回资源包 | 需生成调色板贴图 | 直接复用原贴图 | 两路都行 |

**选 C**：体素存颜色（渲染直接用顶点色，不走采样），另存 `src:{layer,u,v}` 作为溯源（「还原成原贴图」「换贴图」都靠它），逐面差异走稀疏覆盖。

### 3.2 结构

```js
// src/item/grid.js
class TexelGrid {
  w, h, d                 // 单位：texel；16×16×1 是平板，16×16×16 是方块空间
  color: Uint8Array       // w*h*d*4，a=0 视为空
  over:  Map<idx, Uint8Array(24)>   // 稀疏逐面覆盖（6×RGBA），草方块这类才用
  src:   Uint16Array?     // 可选：来源 texel 下标（溯源/还原）
  index(i) { return (i.z*w*h) + i.y*w + i.x }   // z 主序，便于按层遍历
}
```

- 占用 = `color.a > 0`。v1 不支持「透明但占位」（玻璃道具会变成全透明空洞），记为已知限制。
- 逐面覆盖只在 `over` 里有记录时才查表，常态零开销。
- 网格坐标就是原版模型坐标：`0…16` 对应 1 格，**不需要额外缩放**，导出时直接写 `from/to`。

### 3.3 为什么必须有「逐面颜色」

`grass_block` 的壳：顶面 texel 是草绿、侧面 texel 是土色，而它们是**同一批体素**。一个体素一个颜色，侧面就会变绿——`blocks.js` 里 `TOP_TINT` / `ALL_TINT` 那两条规则就是被同一个问题逼出来的。所以：

- 平板道具：一个体素一个颜色就够（侧面颜色本来就取自该 texel）→ 不产生 `over`。
- 方块基础：体素化时把每个面的贴图颜色写进 `over[face]`，基色取「出现最多的那个面」。

### 3.4 尺寸与序列化

| | 数值 |
|---|---|
| 典型道具 | 256 cell / ~100 个非空 |
| 16³ 全实心 | 4,096 cell / 16 KB 基色 |
| 序列化 | 调色板 + 每 cell 1 字节索引，按 z 主序 RLE + base64 |
| 典型文件 | < 1 KB；16³ 复杂件 < 8 KB |

## 4. 网格生成

```
体素 → 六面剔除 → 每面 shade（1.0/0.5/0.8/0.62，与 mesher.js 同一张表）
     → 可选体素 AO（复用 mesher.aoOf 的三邻居形状，只是邻居换成体素）
     → 交错顶点 Float32Array
```

- **顶点布局建议 `pos3 uv2 shade alpha tint3`（stride 40）**，跟 `mesher.js` 的地形布局完全一致：编辑期用 `uv` 指 1×1 白点、颜色走 `tint`，将来要混贴图不用改布局，`gl2.js` 的 VAO 绑定代码也能照抄。
- **两种合并，别混用**：
  - 渲染合并（2D）：同一平面上同色相邻面合并成矩形。纯色平板正反面会从 256 quad 掉到 1–2 quad。M2 再做，先保证正确。
  - 导出合并（3D）：同色体素贪心合并成长方体，产出 `elements`。只给资源包导出用。
- 重建成本：apple 282 quad ≈ 1.7k 顶点，`bufferSubData` 一次 < 0.2 ms；拖动绘制每秒 60 次重建也在预算内。先全量重建，实测不够再上 dirty region。

## 5. 编辑：TC 的增删改

**TC = Texel Cube = 1 texel 立方体（1/16 格）。** 所有操作锁在 1/16 网格上，不做半格。

| 操作 | 语义 | 实现要点 |
|---|---|---|
| 上色 `paint` | 改选中体素的基色 | 画笔 1/2/3 texel；颜色取自原贴图去重后的调色板 + HSV 拾色 |
| 替换 `replace` | 全模型 / 全层换某个颜色 | 调色板级别的批量映射，等价于「换色卡」 |
| 放置 `place` | 在空 cell 新增一个 TC | 以拾取到的面为锚点，沿法线放到相邻 cell |
| 删除 `erase` | 删一个或框选一片 TC | 删除后邻居面自动长出来（重建即可） |
| 加厚 `extrude` | 选中面沿法线整体外推 1 层 | 7.5/8.5 → 7.0/9.0，一次改一层，等于原版「把刀加厚」 |
| 削薄 `shave` | 反向，厚度不能小于 1 | 厚度 1 时禁用 |
| 填实 `solidify` | 壳 → 实心 | 洪水填充内部空腔 |
| 挖空 `hollow` | 实心 → 壳 | 内部体素删除 |
| 镜像 / 旋转 90° | 沿 X/Y/Z | 整数格变换，无插值 |
| 层操作 | 加层、删层、层间复制 | `d` 增长；超过 16 层给出提示 |

**双视图是产品关键判断**：道具编辑 90% 的工作是「画一张 16×16 的图」，只有 10% 是厚度和凸起。所以 ItemStudio 不应该做成纯 3D 体素编辑器，而是：

- **左/中：3D 视口**（轨道、选择、挤出、实时预览）；
- **右：2D 层片编辑器**（当前 z 层，16×16 像素画布，和贴图编辑同构）+ z 滑块；
- 两个视图共享同一份 `TexelGrid`，2D 画一笔 → 3D 立即长出来。

**撤销**：命令栈，每条命令记录 `{cells, before, after}`（稀疏），上限 100 步。体素总量小，快照式也能接受，先做稀疏 diff。

## 6. 渲染与交互

### 6.1 为什么是 WebGL2

- 单模型 ≤ 2k quad，WebGPU 的 adapter/device/UBO 对齐成本换不来任何东西；
- 云端只有 SwiftShader，WebGL2 是唯一确定能跑的路径（`DEV.zh-CN.md` 的实测）；
- 一张 canvas 只能绑一种上下文，独立页面单开 GL2 最省事；
- `gl2.js` 的三条经验直接复用：uniform 按 program 缓存、图集半像素内缩、`NEAREST` + `CLAMP_TO_EDGE`。

### 6.2 一个 program 够用

- 顶点：`pos3 uv2 shade alpha tint3`；uniform：`uVP`、`uModel`、`uTex`、可选的 `uHi`（悬停/选中描边色）。
- 描边不做后处理：选中体素用 `polygonOffset` 放大 0.002 再画一遍线框（或直接画 12 条边的 `LINES`）。
- 背景：渐变（复用 `palette.js` 的天空色，暗色主题下压暗）+ 可切换的棋盘格透明背景。

### 6.3 拾取：CPU DDA

射线 → 模型 AABB → Amanatides–Woo 体素步进。比 GPU picking 省一整个 pass，而且直接拿到 `(voxel, faceNormal)`，放置/挤出都用得上。16³ 最坏 48 步。

### 6.4 相机与预设

| 预设 | 投影 | 用途 |
|---|---|---|
| `icon` | 正交，16/32/64/128 px | 目录缩略图、导出图标 |
| `slot` | 正交 + 槽位底板 | 模拟背包格子 |
| `ground` / `fixed` | 透视 + `display.ground/fixed` | 掉落物 / 展示框 |
| `hand` | 透视 + `first/thirdperson` | 手持预览（可选方块手占位） |
| `studio` | 透视 + 三点光 + AO + 接地阴影 | 宣传图、转盘 MP4 |

### 6.5 显示变换

`display` 要从父链合并（子覆盖父），三件事必须做对：

1. **原点**：模型空间 `0…16` 映射到以块中心为原点的 1×1×1 立方体；
2. **顺序**：平移（单位 1/16 格）→ 旋转（度，XYZ）→ 缩放；具体乘法顺序**必须和游戏对拍**，不能凭记忆；
3. **`gui_light`**：`item/generated` 是 `front`（平板道具在 GUI 里正面平铺、几乎无侧光），`block/block` 是 `side`（方块道具在 GUI 里是 30°/225° 等轴视角、`scale 0.625`）。两个预设的光照不能共用一张 shade 表。

**对拍流程已经有了**：`npm run mc:ref -- <实例> ref/x.png` 走 `mdl` 截真机帧。做法是：背包里放目标道具 → 截 856×519 → 用同一 `display` 变换渲一张 → 叠图 diff。这部分建议单独一个 spike，先把「GUI 里的一张苹果」对齐到像素，再谈别的。

## 7. `.mccsitem` 格式

```json
{
  "format": "mccs-item/1",
  "id": "mccs:dissociate_blade",
  "name": { "zh-CN": "离解之刃", "en": "Dissociate Blade" },
  "created": "2026-12-10T23:40:00+08:00",
  "base": { "kind": "vanilla_item", "id": "minecraft:iron_sword" },
  "grid": { "w": 16, "h": 16, "d": 3 },
  "pixels": "b64:…",                 // 调色板索引，z 主序 RLE
  "palette": ["#8a8f98ff", "…#00"],
  "over": [{ "i": 37, "faces": ["#5c8a3cff", null, null, null, null, null] }],
  "display": { "gui": { "rotation": [0,0,0], "translation": [0,0,0], "scale": [1,1,1] } },
  "guiLight": "front",
  "tags": ["mccs-only", "weapon"],
  "stats": { "texels": 214, "quads": 402 }
}
```

- `base.kind` 三态：`vanilla_item` / `vanilla_block` / `blank`（空白新建，网格默认 16×16×16）；也可以是 `file`（以另一个 `.mccsitem` 为基础）。
- `pixels` 与 `over` 支持「只存差分」：以原版为基础且没动过的区域记 `null`，运行时从 `items.json` 还原。第一版先存全量，简单可靠。
- 文件名规范跟随仓库：`mccs-<slug>.mccsitem.json`，MCCS Only 道具的 id 统一 `mccs:` 命名空间。

## 8. 资产烘焙：`build-items.mjs`

放**本仓** `scripts/`，不塞回 `mcworld`（那个脚本已经在做世界资产，再塞会变成两件事）。输入 `MC_JAR`（默认 `../mcworld/dl/client.jar`），输出 `public/item/`。

| 步骤 | 内容 | 坑 |
|---|---|---|
| 遍历 `items/*.json` | 记录 `model.type`，非 `minecraft:model` 直接打标签跳过 | `select` 的 `cases` 有嵌套，别递归展开 |
| 解析模型父链 | 合并 `textures` / `display` / `gui_light`，子覆盖父 | 父链可能 4–5 层；`builtin/generated` 没有 JSON，是代码生成的，遇到就停 |
| 分类 | `block` / `generated` / `handheld` / `other` | `handheld` 靠父链里出现 `item/handheld*` 判定，不靠文件名 |
| 方块道具 | 复用 `world/blocks.json` 的同名方块面表 | `block/xxx_inventory` 是手工盒子，不等于 `block/xxx`，要按 `items.json` 指的模型取 |
| 贴图 | 打包 `public/item/atlas.png`（16 px tile），1,281 张 → 32 列 ≈ 512×656 | 32×32 的贴图不能塞 16 px tile，单独列一张「大贴图」表 |
| 元数据 | `items.json`：`{id, kind, model, layers, display, guiLight, blockRef?}` | 预计 200–300 KB，gzip 后 ~40 KB，可接受 |

编号：这是第三条资产线（world 的 `blocks.json`+`atlas.png`、皮肤的 `character.png`、道具的 `items.json`+`atlas.png`），README 的「模块」表要同步加一行。

## 9. 导出四路

| 出口 | 产物 | 版本 | 备注 |
|---|---|---|---|
| 图标 PNG | 16/32/64/128 px 透明底 | M3 | 直接 `toBlob`，顺便当目录缩略图缓存 |
| **MCCS prop** | `.mccsitem.json` | M2 | MCCamStudio 场景里当道具摆（后续 `scene.js` 加 prop 通道） |
| **原版资源包** | `assets/mccs/items/*.json` + `models/item/*.json` + `textures/item/*.png` | M3 | 见下 |
| 转盘 MP4 | 复用 `lib/encode.js` | M4 | 30 fps / 360° / 透明底或渐变底 |

### 9.1 资源包两条路线（按模型形态自动选）

1. **还是平板**（没加厚、没凸起）→ 只出 `textures/item/xxx.png` + `{"parent":"item/generated","textures":{"layer0":"mccs:item/xxx"}}`。体积最小，和原版完全同构。
2. **有厚度 / 有凸起** → 出带 `elements` 的模型。坐标就是 `from/to`（0…16，允许 −16…32），每个元素只写实际暴露的面。**必须做 3D 贪心合并**，否则一个 16³ 造型能写出上万元素、几 MB JSON。

挂载方式（26.4 仍然有效，`DataComponents.ITEM_MODEL` 在 jar 里实测存在）：

```mcfunction
give @s minecraft:paper[minecraft:item_model="mccs:dissociate_blade",minecraft:custom_data={mccs:1}] 1
```

配合 `assets/mccs/items/dissociate_blade.json`：

```json
{ "model": { "type": "minecraft:model", "model": "mccs:item/dissociate_blade" } }
```

也就是说：**MCCS Only 道具可以不装 mod、纯资源包进原版**。这条是 ItemStudio 最有商业价值的一步，但排在 M3，先把 MCCS 内部这条链跑顺。

## 10. 风险

| 风险 | 说明 | 处理 |
|---|---|---|
| 资产版权 | 道具贴图是 Mojang 美术，跟世界资产同性质 | 沿用 README 现有口径：随仓库只为开发，二次分发自备资源包 |
| 显示变换对不齐 | 旋转顺序/原点错一点，GUI 里就是歪的 | 单独立 spike，用 `mdl` 截参考帧叠图 |
| `special` 类道具 | banner/bed/chest/shulker 走实体渲染器，没有几何可体素化 | v1 明确不支持，目录里灰掉并注明 |
| 高分辨率贴图 | 32×32 → 32³ = 32,768 cell，编辑手感会钝 | 网格按贴图定尺寸，UI 标「1 texel = 0.5 格」；体素上限 128³ |
| 元素数量 | 凸起造型导回资源包可能爆 JSON | 3D 合并 + 上限提示（> 500 元素警告） |
| 多层道具 | 7 个双层道具，层间只有 0.001 偏移 | 每层一个板，`d` 方向叠 1 texel，视觉上等价 |
| 十字/45° 模型 | 花草、火把贴图是旋转面片，没法体素化 | 归到 `extras` 只读面片层，可显示不可编辑 |

## 11. 分期与验收

| 阶段 | 内容 | 验收 |
|---|---|---|
| M0 半天 | `build-items.mjs`：1,686 条分类 + atlas + `items.json` | 随机抽 20 个道具，父链/分类 100% 正确；方块道具能回指 `blocks.json` |
| M1 1–2 天 | `grid.js` + `voxelize.js` + `mesh.js` + `render.js` + 轨道相机 + DDA | 苹果正面渲染与 `item/apple.png` 叠图像素一致（透明边缘允许 1 px 差） |
| M2 2 天 | 2D 层片 + 3D 双视图、paint/place/erase/extrude/shave、撤销、`.mccsitem` 存取 | 编辑 100 次不崩；单次重建 < 2 ms（SwiftShader 上 < 8 ms） |
| M3 2 天 | 图标导出 + 资源包导出（两条路线）+ `mdl` 对拍 | 导出的包在 26.4 里 `/give` 能拿到、背包里和 ItemStudio 预览同像素 |
| M4 | 空白新建、图层、模板、批量导出、转盘 MP4 | — |

**第一个 spike 只需要回答一个问题**：把苹果的 16×16 贴图体素化、正交正面渲染，能不能和原贴图叠上。能叠上，剩下的都是工程量。

## 12. 要拍板的四件事

1. **导出目标**：只做 MCCS 内部资产，还是也要能进原版（资源包 + `item_model` 组件）？我建议两条都要，但资源包放 M3。
2. **网格粒度**：锁 1/16 格（1 TC = 1 texel 立方体），不做半格。建议锁死，和原版同构，导出不用换算。
3. **方块基础的范围**：轴对齐方块（楼梯/台阶/栅栏/按钮）体素化，十字与 45° 模型只读保留。建议按这个切。
4. **「换贴图」要不要做**：v1 只改颜色，v2 再加「从另一张贴图取 texel 贴上去」的混搭。建议 v1 不做，否则要引入第二套图集与 UV 溯源。
