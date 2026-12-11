# 实现笔记

README 的配套文档。下面所有数字都是实测的，不是估的：云端那列是 SwiftShader（无 GPU），本地那列是 Intel Iris Xe 上的 WebGPU。
<!--  GitHub@StarsailsClover -->

## 模块

| 文件 | 职责 |
|---|---|
| `src/world/nbt.js` | 大端 NBT 读取：TAG_End…TAG_Long_Array，compound/list 递归，不解压 |
| `src/world/region.js` | `.mca` 4 KiB 头表 → 区块解压 → NBT → 每个 section 的 `palette` + 打包 `ids` |
| `src/world/blocks.js` | `atlas.png` + 解码后的 `blocks.min.json` → 材质表；`TRANSPARENT`、`CROSS`、`TOP_TINT`、`ALL_TINT` 规则 |
| `src/world/mesher.js` | 区块 → 交错 `Float32Array`；六面剔除、逐角 AO、十字面、逐面着色 |
| `src/world/world.js` | 区块表、`blockNameAtWorld`、带缓存的 `topSolid`、`findSpawn` 打分 |
| `src/world/scene.js` | 与后端无关的场景：相机、矩阵、天空基向量、视锥剔除、接地阴影顶点 |
| `src/world/backends/webgpu.js` | WGSL 管线（地形/角色/天空/阴影）、4× MSAA、640 字节 UBO、动态阴影缓冲 |
| `src/world/backends/gl2.js` | GLSL ES 3.0 管线、按 program 缓存的 uniform、`polygonOffset` 阴影 |
| `src/world/backends/index.js` | 能力探测、`?gpu=` 偏好、失败时换 canvas 重挂再退 WebGL2 |
| `src/world/palette.js` | 两套着色语言共用的天空/天顶/太阳常量 |
| `src/lib/charGeom.js` | 皮肤像素 → 角色网格（pos3, uv2, shade, bone, overlay），每部件带骨索引 |
| `src/lib/pose.js` | 6 个刚体关节：枢轴、父子关系、逐骨矩阵、idle 微动 |
| `src/lib/blink.js` | 眨眼排期：smoothstep 闭-持-开，含双眼错开 |
| `src/lib/gaze.js` | 眼动：慢扫 + 单眼阶跃 + 微颤 |
| `src/lib/face.js` | 表情贴图：底图剥掉虹膜（眼珠格换眼白色存为 `blank`），每帧从 `blank` 起手按 gaze 重画虹膜，再按闭合量混眼皮色 |
| `src/lib/eyePair.js` | 眼屏几何：socket（眼白 + 上下睑）/ iris（虹膜 + 瞳孔 + 高光）/ shutter（眼睑快门），顶点 `pos3 nor3 col3`；颜色全部从当前皮肤采样 |
| `src/lib/skin.js` | 皮肤解码/补边 |
| `src/lib/encode.js` | `canvas` → `VideoFrame` → `VideoEncoder` → `mp4-muxer` |
| `src/App.jsx` | 面板状态、预览循环、导出、调试钩子 |

## 实测

半径 4，仓库自带存档（`public/world/region/*.mca`，4 个文件共 7.9 MB）：

| 指标 | SwiftShader（云端，WebGL2） | Intel Iris Xe（本地，WebGPU） |
|---|---|---|
| 区块数 | 65 | 65 |
| 面数 | 180,621 | 180,621 |
| 顶点显存 | 41.3 MB | 41.3 MB |
| region 解析 + NBT | 1.3–2.0 s | 0.9–1.1 s |
| 建网格 + 上传 | 4.0–4.9 s | 3.3–3.6 s |
| 预览帧率 | 55–60 fps（小画布） | 1280×960 无头约 174 fps |
| 导出 10 s @ 1280×960 / 30 fps | 11.1 MB，约 190 s（≈17 fps） | — |
| 导出 2 s @ 1280×960 / 30 fps | 约 38 s（由 10 s 那次折算） | 4.8–5.4 s |

顶点布局：地形 10 float（`pos3 uv2 shade alpha tint3`，stride 40），角色 8 float（`pos3 uv2 shade bone overlay`，stride 32）——第五个 float 是骨索引，直接查 `uBones[6]`。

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

**7. uniform 位置跨 program 缓存。** 重构时把 `getUniformLocation` 只按名字缓存，结果所有 program 都拿到第一个
program 的位置：`uVP`/`uModel` 落空，地形和角色整块不画，只剩天空和阴影还在。现在缓存是
`WeakMap<program, Map<name, loc>>`。

**8. WebGPU 的 UBO 偏移错了。** `fog.x` 写在 float 下标 51（`eye.w`，字节 204）而不是 52（字节 208），
着色器读到的 `fog = (56.3, 0)`，`smoothstep` 在反向边界下对十格外的物体返回约 0.92，整帧糊上一层雾色。
现在偏移直接标注在 WGSL 结构旁边，写入是 `u[52] = fog[0]; u[53] = fog[1]`。

**9. WebGPU 画布喂 `VideoFrame` 可能编到旧帧。** 呈现不属于渲染任务，所以编码前先 blit 到一张 2D canvas
（`encodeCanvas(..., { blit: true })`）。

**10. 一张 canvas 只能绑一种上下文。** `getContext('webgpu')` 失败无法撤销，`App` 用 React `key` 换一张新
canvas 再试 WebGL2。`StrictMode` 也一起去掉了：开发期它会把 effect 跑两遍，两个场景会抢同一个上下文。

**11. `desynchronized: true` 导出了倒着的 MP4。** 低延迟 WebGL2 画布被 `VideoFrame(canvas)` 按自下而上的
行序读回，`world-gl2.mp4` 解出来是上下颠倒的，而且 6 秒只有 1.3 MB（正常 5.2 MB）。去掉这个上下文选项后
方向和码率都恢复正常。WebGPU 不受影响，因为它先 blit 到 2D canvas。

## 后端层

`WorldScene` 只负责与绘制无关的部分（相机、`vp`、天空基向量、视锥剔除、阴影顶点、模型矩阵、骨矩阵），
每帧打包成一个状态对象交给后端：

```
{ W, H, vp, eye, fog, sky:{right,up,fwd,tan,aspect}, chunks, shadow, model, bones, t }
```

`bones` 是 6×16 的列主序 `Float32Array`，已按父骨累乘好；两个后端都只是把它原样上传，
再从顶点里的骨索引取值——WebGPU 走 `u.bones[i]`，WebGL2 走 `uBones[i]`。

- WebGPU：4× MSAA 颜色 + `depth24plus`，解析到 `bgra8unorm`；天空管线 `depthCompare: 'always'`、
  `depthWriteEnabled: false`；接地阴影 `depthBias: -2`、`depthBiasSlopeScale: -4`；顶点布局与 GL 的 stride
  完全一致（40 / 32 / 20 字节），两个后端读同一份 `Float32Array`。
- WebGL2：几何路径不变，阴影用 `polygonOffset(-2, -4)`。

能力探测（`src/world/backends/index.js`）会报告 WebGPU adapter 的 vendor/architecture/features 和 WebGL2 的
unmasked renderer、limits、扩展数；面板里以 JSON 折叠展示。

## 出生点挑选

`findSpawn` 扫 ±56 格，对每个候选打分：草方块 `+60`，开阔度（8 方向 × 半径 3/6/9，统计同高度草地列）每点 `+2.2`，
离中心距离 `−0.5`。没有开阔度这一项时，角色会被放在台地边缘对着虚空；现在会落到开阔草地。
`topSolid` 做了记忆化——这次搜索本身要查约 3 万列。

## 已知限制

- 26.x 存档没有 `Light` 段 → 没有天光/方块光衰减，只有面朝向 × AO。
- 没有 shadow map：地形不投影，角色只有自己的接地圆斑。
- 台阶、楼梯、栅栏、门仍按整方块画（模型非轴对齐或 multipart），自带世界里基本没用到。
- 生物群系着色是写死的一种草绿，没有读存档里的 biome 调色板。
