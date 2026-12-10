# World 场景 + 真实存档渲染：可行性拆解

日期：2026-12-10　针对「WebGL 渲染世界 + 读真实存档」这条主线

## 0. 先纠正两个前提

**前提一：26.x 起不再混淆 —— 成立。** 26.1（2026-03-24）是第一个完全不混淆的正式版，版本号也改成年份.序号，要求 Java 25 <RichMediaReference>["https://www.minecraft.net/zh-hans/article/minecraft-java-edition-26-1"]</RichMediaReference>；Fabric 也确认「26.1 是第一个不混淆的版本」并用 Mojang 官方 mappings 取代 Yarn <RichMediaReference>["https://www.fabricmc.net/2026/03/14/261.html"]</RichMediaReference>。旧混淆映射表随之移除 <RichMediaReference>["https://zh.minecraft.wiki/w/%E6%B7%B7%E6%B7%86%E6%98%A0%E5%B0%84%E8%A1%A8"]</RichMediaReference>。

**前提二：存档压缩包是难点 —— 只对一半。** 26.1 确实大改了世界目录（`dimensions/minecraft/overworld`、`DIM-1`→`the_nether`、玩家数据挪到 `players/`），但**区域文件本身仍是 Anvil `.mca`** <RichMediaReference>["https://nbteditor.org/blog/minecraft-java-world-files"]</RichMediaReference>。Anvil 结构和 NBT 都是公开规范，不需要逆向。真正难的不是「解开压缩包」，是下面第 2 节那三件事。

顺带一个容易忽略的点：26.1 同时改了「chunk 几何数据在 GPU 里怎么存、怎么渲染」的内部实现 <RichMediaReference>["https://www.minecraft.net/zh-hans/article/minecraft-java-edition-26-1"]</RichMediaReference>。这部分**不值得抄**——它正从 OpenGL 迁往 Vulkan 抽象，而我们在 WebGL2 上，自研更划算。

## 1. 拆开看，哪些要逆、哪些不用逆

| 内容 | 要不要逆向 | 说明 |
| --- | --- | --- |
| `.mca` 区域文件结构 | 不用 | 4KB 扇区分配、8KB 头（两张 4KB 表：位置表 + 时间戳表）、chunk 数据 zlib 流 |
| chunk NBT 结构 | 不用 | `sections[]` → `block_states{palette, data}`、`biomes`、`Light` |
| 方块状态 → 模型 → 四边形 | 不用 | 资源包里 `blockstates/*.json` + `models/*.json` + `textures/block/*.png` 全是明文 |
| **AO / 平滑光照 / 明暗** | **要** | 四角遮挡值、四边形对角线翻转、skylight×blocklight 的合成曲线——这些在代码里 |
| **渲染层规则** | **要** | solid / cutout / cutout_mipped / translucent 各自怎么处理、水与冰的排序 |
| 实体与方块实体 | 要 | 实体模型不在 JSON 里（代码里的 `EntityModel`）；箱子/告示牌的几何也是代码拼的 |
| chunk GPU 布局（26.1 新） | 不要 | 目标后端不同，且刚重构，参考价值低于成本 |

**去混淆带来的真实收益**：读 `BlockModelRenderer` / `SectionRenderDispatcher` / `LightTexture` 这些类的实际算法，把「观感」对上，而不用猜。格式那部分该查 wiki 还是查 wiki。

## 2. 真正的三个难点

1. **方块到几何的烘焙**：一个方块状态可能对应多模型（`multipart`）、随机模型（草、花）、朝向旋转、UV 锁定（`uvlock`）、面剔除（`cullface`）。这套规则要完整实现，不是「画个立方体」。
2. **观感**：AO、平滑光照、雾、水下、天空色、日照方向。MC 看起来像 MC，八成靠这几项，尤其 AO + 四边形翻转。
3. **流式与内存**：视距内的 chunk 要按远近加载、卸载、重建；顶点数据放哪、什么时候丢。见下面的实测。

## 3. 实测（V8 / Node 22，与本机浏览器同引擎）

`node scripts/bench-world.mjs`：

| 指标 | 数值 |
| --- | --- |
| 面剔除 mesher（16³ section，高度图地形） | **0.30 ms/section** |
| 顶点数 | **≈1.85k faces / section** |
| 顶点内存（13 B/vert：pos 6 + normal 3 + uv 4） | **141 KB/section** |
| zlib 解压（`DecompressionStream('deflate')`） | **0.41 ms / 64KB** |

按 8 个有效 section/chunk 摊到不同视距：

| 视距 | chunk 数 | 活跃 section | meshing（单线程） | 顶点内存 |
| --- | --- | --- | --- | --- |
| 8 | 289 | ~2312 | 0.69 s | **318 MB** |
| 12 | 625 | ~5000 | 1.49 s | **689 MB** |
| 16 | 1089 | ~8712 | 2.60 s | **1.20 GB** |

**结论很明确：CPU 完全不是瓶颈（几十毫秒级），内存和 draw call 才是。** 视距 8 就 300MB 顶点数据，浏览器标签页撑不住。

## 4. 因此必须做的四件事

1. **greedy meshing**：同材质共面合并，平坦地形通常省 3–6 倍顶点。这是必做项，不是优化项。
2. **顶点压缩**：section 局部坐标用 16bit（0..16 只需 5bit），法线/uv/光照打包进 4 字节 → 目标 **8–10 B/vert**，再省 1/3。
3. **视锥 + 遮挡剔除**：不画看不见的 chunk；背面/地下 section 不重建。
4. **预算化流式**：顶点总预算封顶（如 150–200MB），按距离优先级加载/卸载，不够就降 LOD（远处 2×2×2 合并采样）。

## 5. 数据流（可行架构）

```
主线程（WebGL）
  ├─ 只做：上传 VBO、draw、相机、输入
  └─ 收 transferable ArrayBuffer，不解析

worker × N（navigator.hardwareConcurrency-1）
  ├─ RegionFile 读取（LRU 缓存 .mca 的 4KB 扇区表）
  ├─ DecompressionStream('deflate') 解 zlib
  ├─ NBT 解析 → sections[].block_states → palette 展开
  └─ mesher → 顶点 + 索引 → postMessage(transfer)
```

关键点：
- `.mca` 一次读 4KB 扇区，别整文件读进内存（一个 region 文件可能几十 MB）。
- zlib 用原生 `DecompressionStream`，不用 pako，省 200KB 并快一个量级。
- NBT 只需要 5 种 tag：Compound / List / Int / LongArray / ByteArray，其余跳过即可。
- 1.16+ 的 `data` 是「不跨界」的紧凑 long 数组（每 long entry 不跨 64bit 边界），解包公式与老版不同，这是最容易写错的地方。

## 6. 第一个 spike（两天量级）

1. 在本机开一个 26.1 世界，跑几步，把 `saves/<world>/dimensions/minecraft/overworld/region/` 拷出来（只要 1–2 个 `.mca`）。
2. `src/lib/anvil.js`：扇区表 → zlib → NBT（只读上面 5 种 tag）。
3. `src/lib/palette.js`：`block_states` 解包 + `bits = max(4, ceil(log2(palette.length)))`。
4. `src/lib/mesher.js`：先只做面剔除（不上 greedy），把 chunk 画成灰模，验证坐标系与 Y 轴方向。
5. **对拍**：游戏内 `/tp` 到固定坐标、固定朝向截一张图；用同一坐标/朝向渲一张，叠图比。差在哪，就去读对应的 vanilla 类。

灰模能对上，再上贴图与 AO；这两步过了，剩下的都是工程量。

## 7. 风险

| 风险 | 说明 |
| --- | --- |
| 资源包版权 | 不能把原版贴图/模型打进仓库，只能「用户自备资源包 + 运行时读取」 |
| 透明排序 | 水、玻璃、冰需要单独的 translucent pass + 由远及近排序，块状世界排序粒度粗，会露馅 |
| 光照数据 | 1.18+ 的光照在 section 的 `Light` 里，且 `isLightOn` 可能为假（未点亮区域需自己算） |
| 方块实体 | 箱子、告示牌、旗帜不在方块几何里，要单独一层 |
| 存档版本 | 26.1 之后 `DataVersion` 会继续涨，读旧存档需要版本适配层 |
