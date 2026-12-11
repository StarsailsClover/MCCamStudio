# 生物 / 实体资产与方块组合体资产 · 规划稿

本轮要开两条新资产线，和已经跑通的 ItemStudio（Texel Cube 道具）并列：

- **EntityAsset** —— 生物的骨骼、盒子、贴图、动画；
- **StructureAsset** —— 方块搭出来的组合体：原版结构 NBT、树 / 自然生成物、用户自己搭的建筑。

两条线的难点完全不同：**结构是「数据现成、渲染现成」，实体是「贴图现成、其余全得自己搭」**。
下面所有数字都从 26.4 的 `client.jar` 现场量，不是估的。

---

## 结论摘要

1. **结构可以先做，而且能直接吃原版**：jar 里有 **1,511 个 `.nbt` 结构**（village 483 / abandoned_camp 297 /
   trial_chambers 191 / bastion 167 …），仓库自己的 `src/world/nbt.js` 已经能解析（实测 7×7×7 的房子 343 个方块、
   24 条调色板）。渲染直接复用世界那套 mesher + 材质表。
2. **实体没有现成模型**：`assets/` 里 **没有任何 entity model JSON**，模型是 284 个 `net.minecraft.client.model.*`
   class。可用的只有 **872 张实体贴图**。所以实体资产只能「按贴图自己搭骨骼」，原版生物无法完整复刻。
3. **骨骼语义可以照抄 `ModelPart`**：`x/y/z + xRot/yRot/zRot + xScale/yScale/zScale + children + cubes + initialPose`
   —— 和 Blockbench 的 group / GeckoLib 的 bone 一一对应，格式设计不需要发明新概念。
4. **动画语义也有硬参照**：`AnimationDefinition{lengthInSeconds, looping, boneAnimations}`、
   `AnimationChannel{target: POSITION|ROTATION|SCALE, keyframes}`、`Keyframe{timestamp, preTarget, postTarget,
   interpolation}`，插值只有 **LINEAR / CATMULLROM**。自建动画器照这个语义做，后面要搬进 Aprism 侧也顺。
5. **树 = 参数化生成器**：`worldgen/feature/oak.json` 就是 `straight_trunk_placer(base 4, rand 2)` +
   `blob_foliage_placer(height 3, radius 2)` + `oak_log` / `oak_leaves`。263 个 feature、300 个 placed_feature 可当素材库。

---

## 1. 两条资产线怎么定位

| | ItemStudio（已有） | StructureAsset（本轮规划） | EntityAsset（本轮规划） |
|---|---|---|---|
| 单位 | 1 texel cube = 1/16 格 | 1 方块 = 1 格 | 1 盒子（可细分到 texel 贴图） |
| 网格 | 16×16×1 / 16³ | 16³ / 32³ / 任意 NBT 尺寸 | 骨骼树，每骨若干盒 |
| 素材来源 | 原版道具贴图 + 图集 | 原版 NBT / 树生成器 / 用户选区 / 空白 | 原版实体贴图，骨骼自己搭 |
| 能否进原版 | 能（纯资源包） | 能（结构 NBT + `/place structure`） | **不能**（模型在代码里，要 Aprism/Mod） |
| 复用 | grid.js / mesh.js / pack.js | mesher.js / blocks.js / nbt.js / grid.js | mesh 的骨骼版 / 新增 skin+anim |

三条线最后要在同一个场景里混：一棵树当 prop、一个角色站在旁边、手里拿着一把 MCCS Only 剑。

---

## 2. 取证（26.4 client.jar）

### 2.1 实体

| 项 | 数字 | 来源 |
|---|---|---|
| 实体贴图 | **872 张**（player 21 / wolf 60 / villager 48 / zombie_villager 46 / horse 31 / cat 27 …） | `unzip -l \| grep textures/entity/` |
| 模型代码 | **284 个 class**，`net/minecraft/client/model/**` | 同上 |
| 模型 JSON | **0**（`assets/minecraft/entity|models/entity` 均无） | 同上 |
| 骨骼 API | `ModelPart`：pos3 / rot3 / scale3 / children / cubes / initialPose | `javap` |
| 盒 | `ModelPart$Cube`：`minX..maxZ` + **烘焙好的 `Polygon[]`**（构造时就按盒 UV 摊平），另有 mirror / inflate / 面集合 | `javap` |
| 动画 | `AnimationDefinition` + `AnimationChannel` + `Keyframe`；LINEAR / CATMULLROM | `javap` |

结论：**贴图能拿，模型和动画拿不到**。要做「原版僵尸」，只能照着它的贴图在编辑器里把盒子摆出来；
这是 Blockbench 的路子，不是导入的路子。

### 2.2 结构

| 项 | 数字 | 来源 |
|---|---|---|
| 结构 NBT | **1,511 个 `.nbt`**（zip 条目 1,710，含 199 个目录） | `data/minecraft/structure/**` |
| 分布 | village 483 / abandoned_camp 297 / trial_chambers 191 / bastion 167 / trail_ruins 84 / mansion 73 / ancient_city 58 … | 同上 |
| feature / placed_feature / template_pool | 263 / 300 / 306 | `data/minecraft/worldgen/` |
| 实测解析 | `plains_small_house_1.nbt` → 7×7×7、343 方块、24 调色板；`campsite_bamboo_jungle_1` → 10×10×10、123 方块、15 调色板 | 本仓 `src/world/nbt.js` |

结构 NBT 的格式：`{size:[x,y,z], palette:[{Name, Properties}], blocks:[{pos:[x,y,z], state:int, nbt?}]}`，
`state` 是调色板下标。**方块实体（箱子里的东西、告示牌文字）在 `nbt` 字段里**——v1 可以先丢，v2 再留。

### 2.3 树

```json
{ "type": "minecraft:tree",
  "trunk_provider": { "id": "minecraft:oak_log", "properties": { "axis": "y" } },
  "trunk_placer": { "type": "straight_trunk_placer", "base_height": 4, "height_rand_a": 2, "height_rand_b": 0 },
  "foliage_provider": { "id": "minecraft:oak_leaves", … },
  "foliage_placer": { "type": "blob_foliage_placer", "height": 3, "offset": 0, "radius": 2 } }
```

树不是结构文件，是**生成规则**。要「用橡木原木和橡木树叶做一棵树」，就是把这几个 placer 实现出来。
原版 placer 家族很大（straight / forkl / giant / upwards_branching / dark_oak / fancy / mangrove …，
foliage 有 blob / spruce / pine / acacia / jungle / dark_oak / random_spread / cherry …），v1 先做
**straight + blob / spruce**，覆盖橡木、白桦、云杉三种最常用的。

---

## 3. 数据模型

### 3.1 StructureAsset

```js
{
  format: 'mccs-structure/1',
  version: '26.4',
  size: [x, y, z],
  palette: ['minecraft:oak_log[axis=y]', 'minecraft:oak_leaves', 'minecraft:air', ...],
  blocks: '<RLE base64>',            // size.x*size.y*size.z 个 Uint16 调色板下标
  meta: { source: 'nbt|tree|selection|blank', generator?: {...}, name, ts }
}
```

- `blocks` 用和 `grid.js` 同一套 RLE + base64（一个字节存不下上千种方块，所以是 **Uint16**，RLE 按 u16 走）。
- 方块状态用字符串（`minecraft:oak_log[axis=y]`）而不是数字 id，跨版本可读；渲染时再映射到材质表。
- `blocks.json` 里没有的方块（1,187 里没有的）→ 画成洋红占位，并在编辑器里列出来，不静默丢。

### 3.2 EntityAsset

```js
{
  format: 'mccs-entity/1',
  texture: 'textures/entity/zombie/zombie.png',   // 或内嵌 dataURL
  textureSize: [64, 64],
  bones: [
    { name: 'body', parent: null, pivot: [0, 24, 0], rotation: [0, 0, 0],
      cubes: [{ origin: [-4, 12, -2], size: [8, 12, 4], uv: [16, 16], inflate: 0 }] },
    { name: 'head', parent: 'body', pivot: [0, 24, 0], … },
  ],
  animations: {
    idle: { length: 2.0, loop: true,
            channels: { head: { rotation: [[0, [0,0,0], 'LINEAR'], [2, [0,0.1,0], 'LINEAR']] } } }
  }
}
```

- 单位：MC 模型单位（1 = 1/16 格），角度 0..360 度；`pivot` 相对父骨。
- 盒的 `uv` 是**盒 UV 起点**（MC 的 box UV 规则，见 §5.1），不是逐面 UV。
- 动画按骨名索引，通道三选一（pos / rot / scale），和原版 `AnimationChannel` 对齐。

### 3.3 统一清单

```js
{ format: 'mccs-pack/1', items: [...], structures: [...], entities: [...] }
```

一个 zip，`assets/mccs/…` 放能进原版的部分，`mccs/…` 放只有 MCCS 认的（实体、动画）。

---

## 4. 渲染

### 4.1 结构

直接复用世界那套：调色板 → `blocks.js` 的材质表 → 每个方块 6 面 + 邻接剔除 → 10 float 顶点。
和 `world/mesher.js` 的差别只有两点：

- 不需要区块分割（结构最大也就 100³ 量级），但超过 32³ 时按 16³ 分块，方便视锥剔除；
- 需要「透明方块逐个画」——玻璃、树叶在结构里很常见，复用已有的 `TRANSPARENT` 规则。

### 4.2 实体

骨骼 = `mat4` 链：`M = M_parent · T(pivot) · R(rot) · S(scale) · T(-pivot)`，盒子的 8 个顶点在骨空间里算。
每个盒 6 个面、每面 1 个 quad，顶点带 `uv`（从盒 UV 展开得到）+ `shade`（固定六面明暗，和道具一致）。

和 `charGeom.js` 的关系：charGeom 是「皮肤像素挤出成 8 float 网格」，只适合人形皮肤；
实体是「盒子 + 骨骼」。两套先并存，等实体管线稳定后再把角色也搬过去（角色本质是 6 个盒子）。

### 4.3 面的剔除

盒子的内部面（相邻盒贴在一起的面）不画——但 MC 的模型本来也不剔除，盒子之间有穿插是常态
（手臂插进身体）。v1 **不剔除**，保证和原版观感一致；性能靠盒子数量本来就少（一只僵尸 6 个盒）。

---

## 5. 动画

### 5.1 盒 UV（第一块硬骨头）

MC 的 box UV 不是「六个面各贴一张图」，而是把 `2*(w+d) × (d+h)` 的一块矩形按固定规则切成 6 个面。
原版是在 `ModelPart$Cube` 构造时就把 6 个 `Polygon` 烘好（`javap` 能看到 `polygons` 字段），
所以我们也要在 `boxUV(w,h,d,u,v)` 里一次算完，别在渲染时逐面推。规则写错的典型症状是「脸错位一格」。
所以先做 **黄金对照**：

1. 拿 `zombie.png`（64×64）+ 原版僵尸的盒尺寸（头 8×8×8、身体 8×12×4、四肢 4×12×4）；
2. 用自己实现的 `boxUV(w,h,d,u,v)` 展开，渲一张 2D 图；
3. 和原版贴图逐面比对，误差 0 才算过。

这条不过，实体编辑器就是歪的。

### 5.2 求值

- 每个通道按 `timestamp` 找前后两个 keyframe，`LINEAR` 线性插值、`CATMULLROM` 用四点样条；
- `preTarget / postTarget` 用来做「瞬时跳变」（原版用它处理不连续的关键帧）；
- 通道缺省 = 骨头的 `initialPose`；
- `loop` 为真时对 `length` 取模。

### 5.3 播放器

时间轴 UI + `requestAnimationFrame` 驱动；预览用 `time` 参数，导出视频时和世界场景共用 `encodeCanvas`。

---

## 6. 编辑器

### 6.1 结构编辑器（`struct.html`）

- **来源**：空白（16³ / 32³）、NBT 导入、树生成器、从世界存档框选；
- **工具**：放置（选方块 → 点/拖）、替换、擦除、吸管、框选复制；
- **面板**：调色板列表（按使用频率排序）、尺寸、层片视图（复用 ItemStudio 的 2D 层片）；
- **树生成器**：树种下拉（oak / birch / spruce）→ 参数（高度、冠幅、随机种子）→ 生成 → 结果直接进网格，可继续手改；
- **预览**：和 ItemStudio 同一套相机（正交看立面、透视看体量）。

### 6.2 实体编辑器（`entity.html`）

- **骨骼树**：左侧树状列表，点选高亮；
- **视口**：骨骼用线框 + pivot 小方块表示，盒用半透明盒子；拖动 pivot / 旋转骨；
- **盒面板**：origin / size / uv / inflate，实时改；
- **贴图**：右侧显示贴图，盒 UV 区域高亮（这样才对得上）；
- **时间轴**：底部，按骨展开三条通道（pos/rot/scale），打关键帧、拖时间、切插值。

---

## 7. 导出

| 目标 | 结构 | 实体 |
|---|---|---|
| MCCS 内部 | `.mccsstruct`（RLE + 调色板） | `.mccsentity`（骨骼 + 动画） |
| 世界场景 | 当 prop 摆进 `world/scene.js` | 同左（角色管线的升级版） |
| 原版 | **结构 NBT** → `data/<ns>/structure/*.nbt`，`/place structure` 直接用 | **不行**：模型在代码里，资源包改不了 |
| Mod 侧 | — | Aprism 注册实体渲染器 + 资源包（v2） |
| 第三方 | litematica / .schem（v2） | glTF / GeckoLib 格式（v2） |

结构的原版导出是最划算的一条：**不用 mod 就能进游戏**，和 ItemStudio 的资源包是同一个思路。

---

## 8. 里程碑

| 阶段 | 内容 | 验收 |
|---|---|---|
| **S0** | NBT → BlockGrid → 场景渲染 | `plains_small_house_1` 渲出来和游戏内截图逐方块一致 |
| **S1** | 结构编辑器（放置/擦除/框选）+ `.mccsstruct` 往返 | 存→读→字节全等；改一个方块后导出 NBT 能被原版结构方块读 |
| **S2** | 树生成器（straight + blob / spruce） | `oak.json` 参数生成的树与原版同种子结果一致（对比 3 个种子） |
| **S3** | 结构 NBT 导出 + 世界场景 prop | 导出的 nbt 放进存档 `/place structure` 成功 |
| **E0** | 盒 UV + 骨骼矩阵，渲一个手搭的 4 骨测试实体 | `boxUV` 黄金对照误差 0 |
| **E1** | 原版贴图导入（zombie / player） | 僵尸贴图贴出来的 6 个盒与游戏内截图观感一致 |
| **E2** | 动画时间轴 + 播放 | 做一个 idle + walk，循环播放无跳变 |
| **E3** | `.mccsentity` 导出 / 导入 | 往返字节全等；动画曲线抽样比对 |
| **E4** | Aprism 侧渲染（本地/真机） | 游戏内出现自建实体 |

S0–S1 一周内能出东西；E 线难点全在 E0（盒 UV）。

---

## 9. 风险

1. **盒 UV 规则**：错一格就全身错位。对策：先写黄金对照测试，再写编辑器。
2. **原版动画不可导入**：没有任何 JSON/数据文件，只能自己做库。不要把「复刻原版动作」写进验收。
3. **结构版本差异**：NBT 带 `DataVersion`，26.4 内部统一；跨版本要转换表，v1 明确只支持 26.4。
4. **大结构性能**：village 483 个片段、单个最大 100³ 量级；按 16³ 分块 + 视锥剔除，复用世界的做法。
5. **方块实体丢失**：箱子内容、告示牌文字在 `nbt` 字段，v1 丢，要在 UI 里明确提示。
6. **实体「能不能进原版」的预期管理**：资源包做不到，必须 Aprism/Mod；这一点要写进 README，别让人以为能像道具一样纯资源包。

---

## 10. 待拍板

1. **实体范围**：只做「MCCS Only 自建实体」，还是也要尽量复刻原版生物（僵尸/村民）当起点？
   建议：先做自建 + 僵尸/玩家两个「贴图参照」样例。
2. **结构导出优先级**：先做原版结构 NBT（能直接进游戏），还是先做 litematica（社区通用）？
   建议：NBT 优先。
3. **树生成器范围**：只做 oak/birch/spruce，还是把 263 个 feature 全支持？
   建议：先 3 种，接口留成 placer 注册表。
4. **实体渲染落地方式**：先只做 MCCS 内部预览 + 视频，还是同步开 Aprism 侧？
   建议：先内部，E4 再上 Aprism。
5. **是否把 `mcworld/build-assets.mjs` 收进本仓**（世界资产目前依赖仓库外工程，不可复现）。
   建议：这轮顺手收。

---

## 附：可复用清单

| 已有 | 用途 |
|---|---|
| `src/world/nbt.js` | 直接读结构 NBT（已实测） |
| `src/world/blocks.js` | 方块 → 材质（1,187 方块 / 917 贴图，含玻璃） |
| `src/world/mesher.js` | 方块网格化、邻接剔除、透明规则 |
| `src/item/grid.js` | RLE + base64 编码（结构扩成 u16） |
| `src/item/render.js` | 相机 / 正交透视 / 射线拾取 |
| `src/item/ItemStudio.jsx` | 三栏布局、层片面板、工具状态机，结构编辑器可以直接照搬 |
| `src/lib/encode.js` | 动画导出视频 |

---

## 11. S0 落地记录（2026-12-11）

S0「NBT → BlockGrid → 场景渲染」已经跑通，代码在 `src/struct/`：

| 文件 | 职责 |
|---|---|
| `nbtStruct.js` | gzip + NBT → `{size, palette, blocks}`；26.4 的 `{id, properties}` 与旧 `{Name, Properties}` 都认 |
| `mesh.js` | 方块网格 → 10 float 顶点（pos/uv/shade/alpha/tint）；六面剔除 + 逐角 AO + 十字植被 + 水/岩浆 + 洋红占位 |
| `variant.js` | 方块属性 → 几何旋转：`facing`（east 0 / south 1 / west 2 / north 3，按 blockstate 的 y 规则）、原木 `axis` |
| `render.js` | WebGL2：图集采样 + 线框包围盒，轨道相机 |
| `StructStudio.jsx` | 样本下拉 + 统计（方块/面/耗时/缺失方块） |

验收脚本 `scripts/struct-test.mjs`（纯 node）的实际输出：

- 5 个样本尺寸与 NBT 条目数全部对上（7³/10³/5×7×5/13×4×13/15×21×15）；
- 瞭望塔 1,155 方块 → 2,780 面（含 8 面旗帜占位、1 个箱子占位）；
- **1,511 个原版结构全量扫过**，调色板覆盖率 **94.9%（18,189 / 19,173）**；
- 未覆盖的 top：`wall_torch ×359`、`chest ×310`、`water ×123`、`lava ×55`、`oxidized_copper_chest ×49`、`brown_wall_banner ×34`
  —— 水/岩浆在渲染时走流体分支，不依赖 blocks.json；剩下的基本全是「实体渲染器方块」。

S0 明确没做的（S1 待办，按视觉影响排序）：

1. **楼梯的 inner/outer 拐角**：现在一律按 straight 画，坡屋顶四角会缺口；
2. **栅栏/墙的连接**：烘焙产物是整块，连接形状没还原；
3. **门的上半与铰链**、活板门开合；
4. **箱子/旗帜/床**：占位洋红（原版是实体渲染器，得单独做方块实体层）。

---

## 12. 资产口径：谁挡光挡面，只能由几何决定（2026-12-11 修）

**现象**：世界里在草方块顶上放花/草，草方块顶面消失、透出内部，看起来像「材质破损」。

**根因**：`TRANSPARENT` 是一串名字正则。1.21/26.x 新增的花草没有全部进名单——
`pink_petals`、`wildflowers`、`oxeye_daisy`、`lilac`、`peony`、`pitcher_plant`、`short_dry_grass`、
`leaf_litter` 等 87 个「十字/贴片」方块被当成整块：邻面被剔除（顶面没了），光照烘焙也当成实心（底下发黑）。

**修法**：判据从「名字」换成「几何」。`src/world/blocks.js` 新增：

```js
isFullCube(def)   // 六个朝向都有、每个面都铺满 0..16（允许草方块那种 10 面的 overlay）
occludes(palette, name)  // 整块 && 不是透明/半透
```

- `makePalette()` 给每个材质加 `occ`；世界 mesher、结构 mesher、光照烘焙、AO 全部改用它；
- 全量统计：1,187 个方块里 **438 个是实心整块**，其余（楼梯/台阶/栅栏/墙/门/床/花草…）不再遮挡邻面；
- 世界重烘焙后 180,621 → 181,247 面（+626，楼梯和栅栏旁边多出来的正确面）；
- 回归锁在 `scripts/asset-rules-test.mjs`：花草/栅栏/楼梯/玻璃/树叶必须不遮挡，草方块/石头/木板必须遮挡。

**架构含义（用户的意见）**：这类「资产是什么」的知识属于 **ItemStudio / 资产层**，不属于渲染器。
现在它已经收口在 `blocks.js` 的 `isFullCube / occ`，下一步是把 `src/item/catalog.js` 的 items.json 口径
和实体资产口径一起平移到 `src/assets/`，让三套渲染器只消费同一份资产描述。
