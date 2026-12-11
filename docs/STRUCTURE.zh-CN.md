# StructureStudio · 原版结构预览

和世界场景、ItemStudio 并列的第三个页面（`struct.html`）：把原版 `client.jar` 里的结构 NBT
读进浏览器，按方块网格渲出来。S0 只做「读 + 渲」，编辑（刷子、选区、树生成器）在 S1。

```
npm run build && npm run preview     # 打开 /struct.html
node scripts/struct-shot.mjs plains_house out/house.png --ui=1
node scripts/struct-test.mjs         # 纯 node 验收，不需要浏览器
```

## 为什么结构能直接吃原版

结构不是代码，是数据：`data/minecraft/structure/**/*.nbt`，26.4 里 **1,511 个 `.nbt`**
（village 483 / abandoned_camp 297 / trial_chambers 191 / bastion 167 …）。格式就是三样东西：

```json
{ "size": [x, y, z],
  "palette": [ { "id": "minecraft:oak_log", "properties": { "axis": "y" } } ],
  "blocks":  [ { "pos": [x, y, z], "state": 0 } ] }
```

`state` 是调色板下标，空气也占一条。26.4 用的是 `id` / `properties`，1.20 之前是 `Name` / `Properties`，
两种都认。仓库自己的 `src/world/nbt.js` 已经能解，浏览器里只多一步 `DecompressionStream('gzip')`。

## 链路

1. `nbtStruct.js`：gzip → NBT → `{size, palette, blocks: Uint16Array}`（0 = 空气，i+1 = palette[i]）；
2. `mesh.js`：方块网格 → 顶点（元素自带旋转的模型——火把、拉杆、按钮、铁链——在烘焙时把角点绕 origin 转过去，不再跳过）。顶点 10 float：`pos3 uv2 shade alpha tint3`，和世界那套一致；
   六面剔除、逐角 AO、十字植被两张对角面、水/岩浆走纯色流体分支；
3. `variant.js`：属性 → 旋转。`facing` 按 blockstate 的 y 规则（east 0 / south 1 / west 2 / north 3），
   原木 `axis` 绕 Z/X 转 90°；
4. `render.js`：WebGL2，图集采样 + 线框包围盒 + 轨道相机。

## 树生成器（`src/struct/tree.js`）

原版的树是 worldgen feature，不是结构文件。`minecraft:oak` 的定义就是：

```
straight_trunk_placer(base_height 4, height_rand_a 2, height_rand_b 0)
blob_foliage_placer(height 3, radius 2, offset 0) + oak_log / oak_leaves
```

我们把参数照搬，输出和 NBT 读出来的**同构**，所以同一套 mesher/renderer 直接吃：

```js
growTree({ species: 'oak', seed: 20261211 })
// → { size:[5,8,5], palette:[{name:'minecraft:oak_log',props:{axis:'y'}}, {name:'minecraft:oak_leaves',props:null}],
//     blocks:Uint16Array, meta:{ height:7, trunk:4, leaves:54 } }
```

- 三种：`oak` / `birch`（blob 冠，半径 2）、`spruce`（锥形冠，半径 3）；
- 种子决定高度与削角，**同种子字节级一致**（`mulberry32`）；
- 两处刻意的取舍：树干止于冠底、冠心填叶（否则白桦亮树干会从叶子的镂空里透出来）；冠形用欧氏半径收角（原版也是随机缺角的）。

UI 上在结构工具条选树种 + 种子 →「长一棵」，截图脚本 `node scripts/struct-shot.mjs gen:oak out/x.png --seed=7`。

![oak](./assets/tree-oak.png)

## 资产从哪来（可复现）

`public/world/{blocks.json,atlas.png}` 由 `scripts/bake-assets.mjs` 从原版资源包烘出来：

```bash
MC_ASSETS=/path/to/assets/minecraft npm run bake:assets         # 输出到 public/world
MC_ASSETS=… node scripts/bake-assets.mjs /tmp/bake              # 或指定输出目录
```

资源包就是 `client.jar` 里的 `assets/minecraft`（解包即可，不用启动游戏）。1,268 个方块（其中 51 个是合成几何）/ 1,039 张图集贴图（atlas 512×528）。

## 覆盖率（`npm run struct:test`）

- 5 个样本尺寸与 NBT 条目全部对上；
- 全量 1,511 个结构，调色板对 `public/world/blocks.json` 的覆盖率 **99.0%（18,987 / 19,173）**；
- 未覆盖 top：`wall_torch 359` / `chest 310` / `water 123` / `lava 55` / `oxidized_copper_chest 49` / `banner 34`。
  水和岩浆在渲染时单独处理，不依赖 blocks.json；其余是「实体渲染器方块」（箱子、旗帜、床）。

没烘出来的方块**不静默丢**：画成洋红占位方块，顶栏统计里点名。

## 楼梯的形状变体（S1）

`blocks.json` 每个方块多了一层可选的 `shapes`：同一份材质带多份面表，运行时按 blockstate 属性选。
楼梯就是典型：`inner/outer × bottom/top` 五个形状各烘一份（统一按 `facing=east` 烘，运行时只补 facing 的 90° 整数倍）。

```json
"minecraft:oak_stairs": {
  "faces": [...],                       // straight:bottom，兼容旧逻辑
  "shapes": { "straight:bottom": [...], "inner_left:bottom": [...], "outer_right:top": [...] }
}
```

顺手修掉一个**老 bug**：烘焙端的 `rotY` 方向写反了（east→north，而 blockstate 是 east→south），
所有带 y 旋转的方块其实整体镜像了 180°。楼梯拐角一多就藏不住：屋顶四角这次才对上。

## 连接件（栅栏 / 墙）

栅栏和墙在 blockstates 里是 multipart：一根柱子 + 四向连接件，连接关系直接写在方块属性里
（`north=true`、`north=low`、`north=tall`、`up=true`）。所以不需要猜邻居，**按 props 选件**就够：

```json
"minecraft:oak_fence": {
  "faces": [ /* 柱子 6 面 */ ],
  "parts": [ { "when": { "north": "true" }, "faces": [ /* 横杆 10 面 */ ] }, … ]
}
```

烘焙端只认方向类条件（north/south/east/west/up），遇到 `flower_amount` 这类非连接条件就退回单模型，
免得把花瓣一次画四朵。

## 实体方块（`synth: 1`）

箱子、旗帜、铜傀儡雕像在原版走 `builtin/entity`，资源包里根本没有 elements。这一层用**盒子近似**补：

| 方块 | 近似 |
| --- | --- |
| `*_chest` | 箱体 `(1,0,1)–(15,10,15)` + 盖 `(1,10,1)–(15,14,15)`，贴图按材质取 `oak_planks` / `oxidized_copper` |
| `*_wall_banner` / `*_banner` | 贴墙的窄板 `(7,2,0)–(15,14,1)`，贴图取对应颜色的 `*_wool` |
| `*_golem_statue` | 一个小盒子 `(3,0,3)–(13,12,13)`，贴 `copper_block` |

这类方块在 `blocks.json` 里带 `synth: 1`，渲染时正常参与深度但**不做邻接剔除**。剩余未覆盖主要是水/岩浆（走流体分支）和花盆/陶罐等装饰性方块实体；头颅与龙首已改走真实方块实体模型。

## S0 限制

- 栅栏/墙：连接件按属性还原，但 `wall` 的矮/高两档只按 `low/tall` 字面对应，没有做自动连接推断；
- 世界视图（`src/world/mesher.js`）还没接 `shapes`，那边的楼梯仍是 straight；
- 门的上半 / 铰链、活板门开合未处理；
- 箱子、旗帜、床：洋红占位（原版走 BlockEntityRenderer）。
