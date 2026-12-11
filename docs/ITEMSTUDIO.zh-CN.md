# ItemStudio：物品预览与图标导出

MCCS 原来只有「相机」这一件事：世界、角色、镜头、时间线。ItemStudio 是同一套编辑器外壳里的
第二个工作区（顶栏「物品」），从 client.jar 里读真实的物品模型和贴图，出的是能直接用的图标。
方块从 alpha.43 起改走体素引擎：16³ 顶点色壳，而不是一张贴图贴在六个面上。

![物品批量拼图](assets/item-sheet.png)

## 为什么另起一个渲染器

`src/world/scene.js` 是给世界准备的：区块里 16³ 的方块、一张烘焙图集、透视相机、雾。
物品要的正好相反——一到六张小贴图、正交相机、透明底、逐面着色。硬塞进 chunk 管线，
两边的假设都会被打穿，所以 `src/item/render.js` 单独一份，约 300 行，接口只有五个方法：

```js
const v = createItemView(canvas);
await v.setItem(item, '/items/tex'); // items.json 里的一项；等贴图解码完再出图
v.set({ az, el, zoom, mode, pixelated });
v.draw();
await v.exportPng(128);          // 离屏 FBO，不碰主画布
```

有两点是踩过坑才这么写的：

- **一份 VBO 装全部四边形**，按贴图切段 `drawElements(count, offset)`。早先是每组一个 VBO、
  索引却用全局偏移，第二组起全是野索引，方块会塌成两片纸。
- **导出走离屏 framebuffer**，不借主画布。改 `canvas.width` 会把 WebGL 上下文重置，
  批量导出十几个物品时尤其不稳（SwiftShader 下直接掉上下文）。

## 体素引擎（alpha.43）

`src/item/render.js` 继续服务 47 个手挑物品；方块与 `?block=` 深链走新的一层：

```js
const v = new VoxelItemView(canvas);
await v.load('minecraft:grass_block');   // catalog → voxelizeBlock → buildMesh
v.draw('preview' | 'icon');
await v.exportPng(128);
v.pickAt(x, y);                         // 屏幕 → 射线 → 体素坐标
```

- `catalog.js` 读 `public/item/{items.json,atlas.png}` 与 `public/world/{blocks.min.json,atlas.png}`，
  1,686 条道具；方块按 16³ 网格栅格化，草方块顶面吃 `tintOf()` 的草色。
- `voxelize.js` 负责平板 / 方块两种体素化，`fillInterior()` 把方块内部灌实；
  `mesh.js` 六面剔除 + 逐面明暗 + 可选 AO；`pick.js` 做 CPU Amanatides-Woo 拾取。
- 体素顶点只有 `pos3 color3 shade`，不采样贴图，所以图标的每个像素都是真实颜色，
  不再有「贴图 UV 半像素内缩」这类问题。
- 平板物品仍走旧四边形渲染器：贴图细节与 `display.gui` 变换比体素更合适。
- 深链：`?block=minecraft:stone`、`?block=chest`（特殊物品按方块打开）。

![?block=minecraft:stone](assets/item-deeplink.png)

验收：

```bash
npm run item:voxel    # 12 个方块各出体素/旧图两张 128px 图标，拼对照图 + RMSE
```

## 资源包导出（alpha.44）

顶栏的盒子图标把当前体素方块烘成原版能直接吃的 zip：

```bash
npm run item:pack     # 默认草方块 → out/item-pack.zip，检查结构 + CRC
```

- `pack.js` 按六个朝向把露面烘成小图，再做 2D 贪心矩形合并——一个同色矩形 = 一个
  0.01 厚的单面 element，所以不会给每个 texel 都塞一个 cube。
- zip 里是 `pack.mcmeta` + `assets/mccs/items/<name>.json`（`minecraft:item_model`）+
  `models/item/<name>.json` + 逐面烘焙贴图 + `README.txt`（含 `/give` 示例）。
- 草方块这种 16³ 满壳约 1,158 个 element / 249 KB；透明或单色方块会小很多。
- `npm run item:pack` 会读中央目录、断言 `pack.mcmeta` / item / model / 贴图存在，并跑 `unzip -t` 校验 CRC。

## 资产管线

```bash
node scripts/items-build.mjs --jar=/path/to/client.jar    # 烘资产
node scripts/item-icons.mjs out/icons.png 64              # 批量出图标（指定若干物品）
node scripts/item-sheet.mjs out/item-sheet.png 128        # 全部 47 个：8 列拼图，带名字
```

`items-build.mjs` 自己读 zip（中央目录 + `inflateRaw`，不引第三方包），沿 `parent` 链合并
`textures` / `elements` / `display`，然后：

- `builtin/generated` 的物品 → 一层层 16×16 的平面，层间错开 0.05 防 z-fighting；
- 其余模型 → 每个 element 的六个面各一个四边形，坐标从 0..16 归一化到「1 格 = 1.0」并居中；
- 贴图原样复制到 `public/items/tex/`，**不重编码**，像素一个都不动；
- 输出 `public/items/items.json`：47 个物品 / 58 张贴图，16 KB。

`tintindex` 的面（草方块顶、草边覆盖层）在游戏里由群系上色，这里钉成平原草色
`#91BD59`，烘进顶点色。

## UV 不是「顶点顺序配 UV 顺序」

第一版按「第 1 个顶点配第 1 个 UV」硬凑，方块整个转了 180°：草长在底边，TNT 的字母倒着。
正确做法是按每个面自己的 (u 轴, v 轴) 算归一化的 (s, t)：

| 面 | u 轴 | v 轴（向下） |
|---|---|---|
| north | −X | −Y |
| south | +X | −Y |
| east | −Z | −Y |
| west | +Z | −Y |
| up | +X | +Z |
| down | +X | −Z |

于是 `uv = (u1 + s·(u2−u1), v1 + t·(v2−v1))`，`rotation` 只是在 (s,t) 平面里转 90° 的倍数。
WebGL 里 `v=0` 是图片首行，所以最后除以 16 直接用，不再翻一次。

## 图标机位

方块模型自带 `display.gui`：`rotation [30, 225, 0]`、`scale 0.625`。矩阵顺序是 **X 外套 Y**
（先绕 Y 转到 3/4 角，再整体俯 30°）；反过来会看到方块底面。平面物品不转，正对 +Z，
正交半高 0.5 正好满格。

面光按 MC 的老规矩：顶 1.0、南北 0.8、东西 0.6、底 0.5，且**按物体空间算**——
明暗是烘在面上的，不该随视角转。平面物品的法线是 0，着色器识别后平涂。

## 已经能用的

- 顶栏「物品」工作区，整块给 ItemStudio；侧栏（N）调图标尺寸 16/32/64/128/256、背景、像素化、机位。
- 物品选择器：47 个物品，按 最近 / 方块 / 工具 / 食物 / 材料 / 杂项 分组，中英文搜索、↑↓ 选、Enter 打开。
- 左键旋转、滚轮缩放；预览（自由视角）与图标（MC 机位）两种模式；方块自动走体素，顶栏「体素」可切回旧模型。
- 体素方块悬停显示 `x,y,z` 与进入面；`?block=` 打开任意方块。
- 导出 PNG：透明底、`readPixels` 原图，不是截图。
- 调试钩子分两层：外壳预览用 `window.__itemHost`（`names() / show(name) / state() / png(size) / sheet(cell) / voxel() / block(id)`）；点“物品编辑”挂完整编辑器后，`window.__item` 提供 `load / grid / paint / pack / icon` 等编辑 API。`scripts/item-pack-test.mjs` 会自动切到物品工作区并点“物品编辑”。

## 物品选择器（47 个）

顶栏「草方块 ▾」打开。分组规则写在 UI 里而不是 `items.json` 里——那份是资源清单，不该被
归类口味污染：

| 组 | 判据 | 数量 |
| --- | --- | --- |
| 方块 | `kind === 'model'` | 12 |
| 工具 | 名字以 `_sword` / `_pickaxe` / `_axe` / `_shovel` / `_hoe` / `bow` / `arrow` 结尾 | 12 |
| 食物 | 苹果 / 金苹果 / 面包 / 小麦 | 4 |
| 材料 | 锭、宝石、木棍、珍珠、碎片等白名单 | — |
| 杂项 | 其余 sprite | — |

搜索时平铺结果（不再分组），空查询回到分组。最近打开过的 6 个物品存在
`localStorage['mccs.recentItems']`，下次打开排在「最近」组，且在其余组里不再重复出现。
键盘：↑↓ 移动光标（`.cur` 描边），Enter 打开并关面板；打开时清空上次的搜索词。

写这一步才发现**区域头也带着 `overflow: hidden`**：选择器弹出来只剩顶部 26px 一条，
下面的网格被裁得干干净净。区域头现在 `position: relative; z-index: 20; overflow: visible`，
既有弹出层（大纲的添加菜单、属性的下拉）也一起修好了。

## 下一步

1. **原版实机验收**：把导出的 zip 放进 26.4 的 `resourcepacks/`，确认 `item_model` 在物品栏 / 手上 / 掉落物三种上下文都对。
2. **自定义模型**：读 Blockbench 的 `.bbmodel` 和资源包里的 `models/item/*.json`（现在只读 jar）。
3. **材质覆盖**：给 `tintindex` 换群系色、给皮革/药水加染色层。
4. **批量导出**：拼图已做（`npm run item:sheet`，**界面里物品区头的网格按钮**同一条路径，
   47 个物品 8 列、每格 128px 带名字/ID）；还缺整套 16/32/64 多档 + `pack.mcmeta` 骨架。
5. **物品条目**：接 NBT / 战利品表，按真实物品栈（附魔光效、数量角标）出图。
6. **后端**：ItemStudio 目前只走 WebGL2；WebGPU 版等世界那边的管线稳定后再抽公共层。
