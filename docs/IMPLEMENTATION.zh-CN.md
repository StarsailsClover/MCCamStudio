# 实现笔记

README 的配套文档。下面所有数字都是在这份构建上实测的（SwiftShader，无 GPU），不是估的。
<!--  GitHub@StarsailsClover -->

## 模块

| 文件 | 职责 |
|---|---|
| `src/world/nbt.js` | 大端 NBT 读取：TAG_End…TAG_Long_Array，compound/list 递归，不解压 |
| `src/world/region.js` | `.mca` 4 KiB 头表 → 区块解压 → NBT → 每个 section 的 `palette` + 打包 `ids` |
| `src/world/blocks.js` | `atlas.png` + `blocks.json` → 材质表；`TRANSPARENT`、`CROSS`、`TOP_TINT`、`ALL_TINT` 规则 |
| `src/world/mesher.js` | 区块 → 交错 `Float32Array`；六面剔除、逐角 AO、十字面、逐面着色 |
| `src/world/world.js` | 区块表、`blockNameAtWorld`、带缓存的 `topSolid`、`findSpawn` 打分 |
| `src/world/scene.js` | WebGL2：天空渐变、地形程序、阴影程序、角色程序、雾、视锥剔除 |
| `src/lib/charGeom.js` | 皮肤像素 → 角色网格（pos3, uv2, shade, part, overlay），头部枢轴 |
| `src/lib/skin.js` | 皮肤解码/补边 |
| `src/lib/encode.js` | `canvas` → `VideoFrame` → `VideoEncoder` → `mp4-muxer` |
| `src/App.jsx` | 面板状态、预览循环、导出、调试钩子 |

## 实测

半径 4，仓库自带存档（`public/world/region/*.mca`，4 个文件共 7.9 MB）：

| 指标 | 数值 |
|---|---|
| 区块数 | 65 |
| 面数 | 180,621 |
| 顶点显存 | 41.3 MB |
| region 解析 + NBT | 1.3–2.0 s |
| 建网格 + 上传 | 4.0–4.9 s |
| 导出 10 s @ 1280×960 / 30 fps | 11.1 MB，约 190 s（≈17 fps） |
| 预览帧率 | 55–60 fps |

顶点布局：地形 10 float（`pos3 uv2 shade alpha tint3`，stride 40），角色 8 float（`pos3 uv2 shade part overlay`，stride 32）。

## 真正卡住过的 bug

**1. 透明正则把草方块吞了。** `TRANSPARENT = /grass|.../` 会命中 `minecraft:grass_block`，于是每块草都按 0.85 混合、
不遮挡邻面；而 `topSolid()` 又跳过透明方块，于是完全找不到草——出生点搜索报 `grass 0 / dirt 2135`。
改法：植物必须显式列名单（`short_grass|tall_grass|fern|...`），不能留裸 `grass`。

**2. 草色染到侧面。** 一个材质一个 tint 会把侧面的土也染绿。现在 `mat.tint.top` 只作用于 `up` 面，
`mat.tint.all` 给树叶/水/植物整体着色。

**3. 十字模型压根没烘。** `build-assets.mjs` 会跳过带 rotation 的 element，而 `block/cross` 恰好就靠这个，
227 个植物方块因此没有材质、被直接丢掉。现在检测 `rotation.axis === 'y'` 并记成 `{ cross: true, tex }`，
渲染端出两张对角面、不做剔除。

**4. 角色背面是黑的。** 基础层 `a = 0` 的像素被写成不透明黑（`mix(1.0, c.a, overlay)`），背面镂空的皮肤就成了黑板。
现在两层都按 `a < 0.05` 丢弃。

**5. 阴影会挂在悬崖上。** 平铺在脚下高度的四边形在落差处会悬空。现在六个顶点各自采样 `topSolid`，
落差超过 0.55 格就压回中心高度。

**6. 世界边缘是一堵墙。** 雾原为 `[0.55·far, far]`、`far = radius·16·0.92`，最外一圈区块还看得见。
现在 `[0.30·far, 0.88·far]`、`far = radius·16`。

## 出生点挑选

`findSpawn` 扫 ±56 格，对每个候选打分：草方块 `+60`，开阔度（8 方向 × 半径 3/6/9，统计同高度草地列）每点 `+2.2`，
离中心距离 `−0.5`。没有开阔度这一项时，角色会被放在台地边缘对着虚空；现在会落到开阔草地。
`topSolid` 做了记忆化——这次搜索本身要查约 3 万列。

## 已知限制

- 26.x 存档没有 `Light` 段 → 没有天光/方块光衰减，只有面朝向 × AO。
- 没有 shadow map：地形不投影，角色只有自己的接地圆斑。
- 台阶、楼梯、栅栏、门仍按整方块画（模型非轴对齐或 multipart），自带世界里基本没用到。
- 生物群系着色是写死的一种草绿，没有读存档里的 biome 调色板。
