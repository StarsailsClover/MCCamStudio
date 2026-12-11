# 光影包支持：代价评估

范围：浏览器标签页里能不能**直接加载 Java 版光影包**（OptiFine / Iris 的目录结构，就是
`shaders/gbuffers_terrain.vsh`、`composite1.fsh`、`shadow.vsh` 那一套），并用它渲染 MCCamStudio 的世界。
这份文档是可行性判断 + 建议，不是实现。

结论先说：**现在的向前渲染器装不下。** 光影包不是「一段能塞进 `terrain.fsh` 的更好光照模型」，
它是一整条**管线**，会替换掉我们这条。真要加载，得先做一个带阴影 pass 的延迟渲染
（GBuffer）渲染器、一个由包自己的文件驱动的 pass 图，再加一层 GLSL 兼容层——工作量和我们现有
世界渲染器一个量级。只支持**子集**是可行的，也是唯一值得起步的版本。

---

## 一、光影包到底是什么

一个包就是一堆 GLSL 程序加 `shaders.properties`。Iris/OptiFine 依次跑的阶段：

| 阶段 | 文件 | 干什么 |
|---|---|---|
| shadow | `shadow.vsh/fsh`、`shadowcomp*` | 从太阳方向把世界渲进 `shadowtex0/1`（+ `shadowcolor0/1`） |
| prepare | `prepare*.vsh/fsh` | 填 `colortex`/`depthtex`，给后面的阶段当输入 |
| gbuffers | `gbuffers_basic/terrain/textured_lit/water/entities/hand/skytextured/block/beacon/…` | 「带 MRT 的向前 pass」：每类几何把 albedo/normal/lightmap/… 写进 `colortex0..15`，靠 `/* DRAWBUFFERS:0123 */` 指定 |
| deferred | `deferred*.vsh/fsh` | 全屏 pass，通常做光照和体积雾，仍是全分辨率 |
| composite | `composite*.vsh/fsh`、`composite*l*.vsh/fsh` | 全屏 pass，`l` = 半分辨率 |
| final | `final.vsh/fsh` | 色调映射、bloom、景深，唯一允许写屏幕的阶段 |

包和引擎之间的契约是一大堆我们现在没有的状态：

- **帧缓冲**：`colortex0..15`、`depthtex0/1/2`、`shadowtex0/1`、`shadowcolor0/1`、`noisetex`，
  每张的 `format`/`type`/`clear`/`mipmap` 在 `shaders.properties` 里声明。常见配置是
  `RGBA16F` + `RGBA16` 法线 + `R32F` 深度类平面：1080p 下 8–10 张浮点目标。
- **着色器指令**：`/* DRAWBUFFERS:0123 */`、`const int shadowMapResolution`、`shadowMapFov`、
  `sunPathRotation`、`wetness`、`moonPhase`、`frameCounter`、`screen`/`depthtex` 采样器、
  `shaders/uniforms.glsl` 里的自定义 uniform，以及 `#define`/`#include` 预处理。
- **顶点属性**：`mc_Entity`（每个方块的 id + metadata）、`mc_midTexCoord`（连接纹理用）、
  `at_tangent`、`at_midBlock`、`mc_chunkFade`。我们的网格只写 `pos/uv/shade/light`；
  光 `mc_Entity` 一条，就意味着每个区块要按方块 id 重烘一遍。
- **固定管线 uniform**：现存大部分包的 `gbuffers_*` 是照 `#version 120/330 compatibility` 写的：
  `gl_ModelViewMatrix`、`gl_ProjectionMatrix`、`ftransform()`、`gl_MultiTexCoord0`、
  `gl_FragData[n]`、`texture2D()`。这不是 WebGL2 / WGSL 能编译的 GLSL，要一层预处理器把这些符号
  映射到我们的 uniform。
- **相机空间约定**：`shadowModelView` / `shadowProjection` 由引擎给，包再从它们推自己的矩阵
  （`gbufferProjectionInverse`、`gbufferModelViewInverse` …）。这里差一点，包能跑、但**样子是错的**，
  这是最糟的结果。

## 二、浏览器这边有什么

| 需求 | WebGL2 | WebGPU |
|---|---|---|
| 写多张浮点目标（MRT） | `drawBuffers` + `EXT_color_buffer_float`（一般 4–8 张） | 原生，一个 pass 最多 8 张颜色附件 |
| 把深度当纹理采样 | 只有 `WEBGL_depth_texture`，GLSL ES 3.0 没有 `sampler2DShadow` 比较采样 | `texture_depth_2d` + `textureSampleCompare` |
| 计算着色器 | 没有 | 有 compute pipeline、storage texture |
| 半分辨率 pass | 渲到小 FBO，可以 | 可以 |
| 多张纹理绑定 | 16+ 单元，够 | bind group，管够 |
| 着色语言 | GLSL ES 3.00 —— **不是** GLSL 1.20/3.30；没有 `gl_ModelViewMatrix`、没有 `ftransform()` | WGSL —— 包只能翻译，不能编译 |
| 编译开销 | 每个程序同步编译；一个包 30–60 个程序 | pipeline 创建异步但很重，靠 PSO 缓存缓解 |

硬阻塞在语言和管线形状，不在带宽：**WebGL2 能承载延迟渲染器**（GL 3.3 硬件上很多包就是跑在那上面），
但它装不下包的 GLSL 原文，也没有 Iris 那种 compute 阶段要的计算着色器。WebGPU 除了 GLSL 方言以外
什么都能承载，还多了 compute，但每个 WGSL 程序都得生成。

## 三、三种可能的范围

**A. 认得包，但用自己的着色器。** 保留向前渲染，只读 `shaders.properties` 里的几个标量
（阴影分辨率、太阳路径、wetness）和几张贴图（`noisetex`、自定义 `colortex` 初值），然后套一个
固定近似。便宜，但这不是「加载光影包」。否决：那会变成一个会说谎的包选择器。

**B. 延迟宿主 + 包的子集。** 真的搭 pass 图（shadow → gbuffers → deferred → composite → final）、
MRT 浮点目标、把 `mc_Entity` 做成顶点属性，再写一层 GLSL →（GLSL ES 3.0 | WGSL）的兼容预处理器，
处理常见的 OptiFine 写法。然后只支持宣布过的子集内的包（无 compute 阶段、无 `shadowcolor`、
无自定义 uniform 数组、只接 `#version 330 compatibility`）。这是唯一能诚实说「能加载 Java 光影包」的范围。

**C. 完全对齐 Iris。** compute 阶段、`shadowcomp`、自定义图像、`iris.features`、缓冲格式协商、
按维度切包。对一个做镜头的工具来说过头了。

## 四、B 具体要花什么

1. **渲染图**（`src/world/graph.js`）：pass 声明输入/输出，目标按格式表分配，画布尺寸变化时重建，
   每个目标都能单独看。约 600 行。
2. **延迟几何 pass**：网格加 `mc_Entity` 属性（每面一个 float，用 `blocks.min.json` 的下标就够），
   两个后端加 MRT。动 `mesher.js`、两个后端的顶点布局和全部顶点着色器。约改 500 行。
3. **阴影 pass**：按原版那套无级联方案（`shadowMapFov` 70°、`sunPathRotation`）做正交太阳相机，
   地形/实体只写深度；WebGL2 走手写深度比较。约 300 行。
4. **GLSL 兼容层**：一个逐行保留的预处理器（这样编译错误还能指到包自己的行号），把
   `gl_ModelViewMatrix` 之类映射到 uniform，处理 `ftransform()`、`gl_MultiTexCoord0`、`gl_FragData`、
   `texture2D`、`#include`、`shaders.properties` 里的 `#define` 块，以及把 `/* DRAWBUFFERS */`
   变成 `layout(location=N) out`。然后再来一条 WebGPU 路径，把**同一份**预处理后的 GLSL 翻成 WGSL
   ——现实点说这是第二个更窄的翻译器，或者干脆只支持手挑的几张包的 WGSL 版本。约 1200 行，
   而且是最吃工期的一块。
5. **uniform 供给**：`cameraPosition`、`sunPosition`、`moonPosition`、`shadowLightPosition`、
   `frameTimeCounter`、`worldTime`、`rainStrength`、`wetness`、`eyeBrightnessSmooth`、`fogColor`、
   `skyColor`、`screen`、`depthtex*`、`shadowtex*`，全都要在包假设的那个空间里。约 200 行，
   外加一条纪律：每个值都从反编译客户端推，不靠猜。
6. **内容规则**：包自带 `shaders/lang`，有时还带和方块图集冲突的贴图。要一层「按包覆盖资产」，
   以及一个明确的「这个包会改贴图」开关。

总计：大致等于天气 + 云 + 光照贴图三项之和，而验收故事差得多：标准是「和真实游戏里这个包长得一样」，
而我们在云端没有可比对的游戏内画面。

## 五、建议

- **现在不要改光照系统。** 现在的向前渲染器忠于 26.4 自己的管线（`SkyRenderer`、`LightTexture`、
  天气变体），那是产品的基线。改成延迟渲染会把 `docs/AUDIT-WORLD.md` 里每一个数字重新变成待验证。
- **如果光影包变成硬需求，就按 B 起步，并且先把子集写成白纸黑字**再动翻译器：
  `#version 330 compatibility`、无 compute、无 `shadowcolor`、只有 `colortex0..7`、
  只有 `RGBA16F`/`RGBA8`。挑两张真包（一张「原版加强」如 Complementary Lite，一张重的如 BSL）
  当验收集。
- **便宜的中间态，而且诚实**：一个「包资产」模式，只读 `noisetex`、自定义天空和
  `shaders.properties` 的标量，并在 UI 里写明它不跑包的程序。解痒，但不假装。
- **最值得先做的那一件**：阴影。单个阴影 pass + 采样 `shadowtex` 大概是 B 的 10% 工作量，而且每帧都看得见。
  如果目标是「截图看起来像光影包的截图」，就按 26.4 忠实特性去做阴影（原版没有阴影，这是刻意的偏离，
  必须标注），而不是包装成「支持光影包」。

## 六、需要拍板的问题

- 目标是「跑某张特定的包」，还是「截图看起来像光影截图」？后者便宜得多（自己写阴影 + bloom + 色调映射），
  也不需要那层 GLSL。
- 只做 WebGPU，还是也要 WebGL2？WebGL2 排掉 compute 阶段，还得手写深度比较，但没有 `navigator.gpu`
  的机器要靠它兜底。
- 允许包替换方块贴图吗？那会和烘好的图集、`blocks.min.json` 的 UV 直接冲突。
