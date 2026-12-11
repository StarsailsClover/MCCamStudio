# 端云开发流程

MCCamStudio 在两台机器上开发，用 GitHub 的 `v26.1` 分支同步；命令一样，只有浏览器不同。

| | 本地 | 云端 |
|---|---|---|
| 系统 | Windows 11（`ZC的STRIKE6`） | Linux |
| 工程 | `D:\Workspace\01-Active\MCCamStudio` | `/home/user/Doubao/chats/38459484614393602/mcskin-studio` |
| GPU | Intel Iris Xe（Gen-12LP） | 无 GPU，Chromium + SwiftShader |
| 取片浏览器 | Edge / Chrome（`capture.mjs` 自动找） | `/usr/local/bin/chromium` |
| 实际跑的渲染后端 | **WebGPU**（WebGL2 也通，走 ANGLE/D3D11） | **WebGL2**（没有 `navigator.gpu`，自动回退） |

## 后端选择

- URL 上 `?gpu=auto|webgpu|webgl2`，写进 `localStorage['mccam.backend']`。
- `auto` 先试 WebGPU，再退 WebGL2。WebGPU 初始化失败没法在同一张 canvas 上换后端（一张 canvas 只能绑一种上下文），
  所以应用会换一张新的 `<canvas>` 重挂再退。
- 侧栏显示当前后端、adapter 字符串和能力探测（WebGPU 的 features/limits，WebGL2 的 unmasked renderer/limits/extensions）。
- 无头检查用 `window.__backend()`，返回 `{ name, info, caps, prefer }`。
- 有的环境能拿到 adapter 和 device，但 device 一提交就丢（无 GPU 的 Linux + SwiftShader 就是这样）。所以
  `WebGpuBackend.init()` 在 `configure` 之后做一次空提交冒烟测试（`submit(empty)` + `onSubmittedWorkDone()`，4 s 超时），
  失败即抛错走 `auto` 的换 canvas 回退；运行中 `scene.render` 抛错也会被 RAF 循环接住，切 WebGL2 重挂。

## 命令

```bash
npm run dev                 # vite 开发服务器
npm run build               # dist/
npm run capture             # 无头取片：MP4 + 截图，自动选后端
npm run capture:gpu         # 强制 WebGPU → out/world-webgpu.{mp4,png}
npm run capture:gl          # 强制 WebGL2 → out/world-gl2.{mp4,png}
node scripts/capture.mjs out/x.mp4 6 out/x.png --gpu=webgpu
SWIFTSHADER=1 node scripts/capture.mjs out/x.mp4 6   # 软件渲染（云端）
```

`capture.mjs` 起一个指向 `dist/` 的静态服务，等 `window.__world().stats`，打印后端与 adapter，
再用页内编码器导出 MP4。

面板不再在挂载时拉 region，所以无头取片要靠 `window.__load()` 替它按下「载入」。但这一步必须等：
钩子挂上的那一刻 scene 还没建好（WebGPU 还在等 adapter/device），`load()` 会对着 null 的
`sceneRef` 静默 return —— 脚本于是卡在 `stats === false` 一直等到超时，还看不出原因。现在 `__load`
会轮询 `sceneRef` 最多 30 s，等不到就抛 `scene 未就绪`；`capture.mjs` 也会先等
`window.__mccam.scene` 再调用，并在等待之后复检一次 `stats`。

## mdl（MCDebugLauncher）

Windows 上 `mdl` 26.6.0-alpha.3 在 PATH 里。它的用途是「参考帧」：起一个真机实例，截游戏窗口，跟我们的渲染比对。

```bash
mdl help                                  # 命令面
mdl list                                  # 这台机器上 98 个实例
mdl launch <实例> --detach --agent --wait-ready
mdl game status <实例> --format json      # 通过 Despotes 读游戏内状态
mdl game screenshot <实例> -o ref/x.png
npm run mc:ref -- <实例> ref/x.png        # 同上，一条命令
npm run mc:doctor                         # 环境体检
```

第一次跑 `openlumin-fabric-26.1.2` 会先补 4750 个原版资源（几分钟，一次性），之后 `--detach` 起得来。
实测坑：这个实例的 GUI 贴图是彩色方块（资源包没齐），而且出生点落在岩浆里、一进去就死；截图链路本身是通的
（`wgc`，856×519），但那帧当不了原版参考帧。要比对光照得换一个干净的纯原版实例。

## 两端同步

`scripts/sync.mjs` 以 GitHub 为准，不打印也不保存任何密钥（Windows 走凭据管理器，云端的 remote 自带 token）。

```bash
node scripts/sync.mjs push "feat(world): ..."   # 提交 + rebase 拉 + 推
node scripts/sync.mjs pull                      # reset --hard origin/v26.1，lockfile 变了才 npm install
node scripts/sync.mjs status                    # 两边差多少
```

需要在手机上看的产物（截图、短片段）放 `docs/assets/`（跟着仓库走），作为报告的一部分时再额外传 CDN。

## 这台机器的实测（Intel Iris Xe，1280×960）

| 后端 | 预览 | 2 秒导出（60 帧） | 备注 |
|---|---|---|---|
| WebGPU（D3D12） | 约 174 fps | 4.8–5.4 s | 4× MSAA，`bgra8unorm` 交换链 |
| WebGL2（ANGLE D3D11） | 无头下约 7 fps* | 2.9 s | `preserveDrawingBuffer` 有代价；无头合成器会压 rAF |
| WebGPU，6 秒日夜循环（180 帧） | 约 175 fps | 12.4 s | 单一钉住机位，`?day=2&time=6` |
| WebGL2 + SwiftShader，同一镜（云端） | — | 236.7 s | 240 帧、约 1 fps：软件光栅 |

\* 无头窗口里没有东西逼帧时 `requestAnimationFrame` 会被节流，fps 读数没有意义，要看真实帧率得开有头窗口。

## 光照：一张网格，不动着色器

`src/world/light.js` 在载入范围内烘两张 `Uint8Array`（天光 + 方块光，0..15），网格化时把结果乘进顶点
的 `shade` 里——两个后端都不用加属性、不用光照贴图，探针/导出工具读到的网格也自带光照。

- **天光**：每列最高不透明方块以上的格子直接给 15，从贴地那一格起六向 BFS，每步 `-1`（水/冰/树叶 `-2`）。
  洞穴、屋檐自然变暗，露天保持 15。
- **方块光**：按自发光表播种（火把 14，灯笼/荧石/岩浆/营火 15…），同一套 BFS。
- **采样**：每个面取「面朝的那格」亮度 × 逐角 AO × 面明暗；角色按脚下 +1 格取一次，通过 `u.charl`
  （UBO 第 76 个 float，320 字节正好剩 4 个）传进去，所以进洞不会再自发光。
- **曲线**：`0.16 + 0.84 * (l/15)^1.8`。原版 0 级约 0.05，出片就是纯黑；抬了底噪让洞穴还看得见。
- **代价**：65 区块 220ms（260 万格），渲染期零开销；`?light=off` 可关掉做对照。

### 太阳方向的明暗

顶点里烘死的 `shade` 只分轴向（顶面 1.0、两个侧面 0.8 / 0.6），所以 6:00 和 12:00 的成片只差整体天光，
不差「哪一面墙被照亮」。现在 `scene.render` 会把 `sunShade = sunShade * atm.sunUp` 交给后端，
地形与角色的片元着色器各乘一项：

```
k = 1 + 0.30 * (n.x * sun.x + n.z * sun.z)    // 角色 0.18
```

- 法线用插值后的世界坐标求屏幕导数：`cross(dFdx(w), dFdy(w))`，再按「朝眼睛」定向——地形只画正面，
  这样就是外法线，既不用加顶点属性，也不用动两端任何顶点布局。
- 只取**水平**分量。顶面 `n.xz = 0` 完全不受影响，所以换时刻不会整体漂曝光，只是东南西北四面互相
  让亮度；正午太阳在头顶（`sun.xz ≈ 0`）这一项自然消失，清晨傍晚最强。
- `atm.sunUp` 在日落后把整项平滑归零，免得月亮的位置还在给墙面打方向光。
- `?sunshade=off` 可以把它钉成 0 做 A/B 对照。WebGPU 从 `u.skyc.w`（720 字节 UBO 里最后一个空槽）
  读这个量，WebGL2 用 `uSunShade` / `uSunDir` 两个 uniform。
- 本地 Iris Xe、草甸机位实测：中位 **184 fps**（原先约 175），在噪声范围内。

## 流体不是方块

`minecraft:water` 压根不在 `blocks.json` 里：烘焙脚本走的是方块 *模型*，而流体没有模型。
于是 `palette.of('minecraft:water')` 返回 `-1`，所有水方块被静默跳过——湖面成了空洞，海草悬在半空。
现在由 `mesher.js` 自己生成水，单独一份顶点：

- 顶面高度 **14/16**（原版水面），上方还有水就不画顶面；
- 面剔除同时判断「水」与「不透明实体」，所以湖内部只有一层水面，不是一堆方块；
- alpha 0.78，色 `[0.25, 0.46, 0.89]`，每面明暗 顶 1.00 / 南北 0.82 / 东西 0.70；
- UV 用哨兵 **(-1, -1)**：两个片元着色器都判 `uv.x < 0.0`，走纯色 + tint、跳过图集采样，
  不用在图集里塞白点，也不用多加一条管线；
- 作为**第二遍**画在不透明地形之后、关掉深度写入（WebGL2 `depthMask(false)`），排序简单，
  角色站在水里也不会闪；
- 水面的雾用 **0.55 倍**而不是 0.9 倍，否则 30 格外的湖会糊成雪白，看着像雪地。

自带存档半径 4：29 个区块带水，5,343 个面，多占 1.2 MB 顶点数据。

## 一路两个光通道

烘焙本来就产出了两张表（`sky`、`blk`），渲染时却只取 `max()` 丢掉了区别。现在每个顶点多带**一个 float**：
`p = sky * 16 + block`（0…255，float32 精确）。顶点步长 40 → 44 字节（`aLight` 在偏移 40），两个后端都这样解：

```glsl
float s15 = floor(p / 16.0);       // 不是 floor(p / 16.0 + 0.5)！
float b15 = p - s15 * 16.0;
```

`+ 0.5` 看着无害，其实是个坑：`sky = 15, block = 8` 打包成 `248`，`248/16 + 0.5 = 16.0` 会**进到 16**，
于是 `b15 = -8`、`pow(-0.53, 1.8)` → `NaN` → 角色整片死黑。直接整除才对，因为 `block < 16` 保证
`p/16 ∈ [sky, sky+1)`。

两条通道各走同一条曲线（`0.16 + 0.84·(l/15)^1.8`），亮度取 `max(sky, block)`，再按
`clamp((b - s) / 0.6, 0, 1) * 0.85` 混入暖色 `(1.0, 0.86, 0.67)`：露天草地仍是中性白，火把照到的洞底发金，
树冠下的草坪保持偏冷的天光。

## 道具：烘焙前写进世界的方块

`src/world/props.js` 直接改体素数据（`section.pal` + `section.ids`），必须跑在 `buildLight` **之前**，
否则 flood fill 看不见新方块。一棵矮橡树（5 格树干 + 两层冠、掐角）加四支火把；`?props=off|tree|torches`
开关。注意 `pal`/`ids` 是解码器自己的布局（`Uint16Array` 的 ids，`(y*16+z)*16+x`），要用 `setBlock` 写，
别手算索引。

## 云是一张平面，不是几何

云层固定在 **y = 192**，画在天空之后、地形之前，单独一趟全屏 pass，不写深度、深度比较恒通过：

- 每个片元用和天空同一套基向量（`right/up/fwd` + `tan`、`aspect`）还原视线，再与平面求交：
  `t = (192 - eye.y) / d.y`；`d.y < 0.02` 的射线直接丢弃，云的地平线就是这么来的，不靠雾遮；
- 交点换算到云的纹理空间：`wxz / 1536 + (t * 0.0016, 0)`——一次重复等于 1536 格，128 px 里一个纹素
  就是 **12 格**，和原版云块的量级一致；纹理 NEAREST + REPEAT，边保持原版那种台阶；
- alpha 为 `fade * 0.9`，`fade = 1 - smoothstep(620, 1500, dist)`，颜色 `(0.97, 0.975, 1.0)`：远处的云
  化进天空，不会留一圈硬边；
- 贴图由 `src/world/clouds.js` 现场生成：128×128 上叠三层可平铺 value noise（6/12/24 格），超过 0.52
  阈值给 `255`，否则 `0`。不依赖任何原版素材，授权干净。

为什么不做成方块：真做 4 格厚的云需要铺几万个盒子到雾的尽头，而相机在云下 120 格，换来的视差肉眼看不出，
代价却是实打实的。SwiftShader 实测：草甸镜头 1280×960 从 ~5 fps 掉到 ~4 fps。

## v2 的方块要带上「整块默认贴图」

`blocks.min.json` v2 把每个面压成 `[geomId, texId]`，楼梯、门的重复四边因此从四千多条掉到 1705 条。
十字形植被根本没有面表——一丛草就是用这个方块唯一的默认贴图搭出的两片对角面——所以它的贴图不经过
面表那一步。漏登记的话 `o.x` 是 undefined，`palette.uv(undefined)` 退回整张图集，草地上的每一丛草都会
把 512×544 的整张图集糊在自己身上。现在十字贴图在打包前单独登记；以后哪株植物看着像彩虹，先查 `b.x`。

## 时刻是一张表，不是一条拟合曲线

一个数——小时（0…24）——驱动原先写死在着色器里的所有东西。`src/world/sky.js` 是唯一知道
「某个时刻长什么样」的地方：

- **太阳弧线。** `θ = (hour - 6) / 12 · π`，方向 `(cosθ·cos AZ, sinθ, cosθ·sin AZ)`，`AZ = 0.83`
  （47.6°）。这个平面是挑出来的：原先固定的 `SUN` 向量 `(0.42, 0.78, 0.46)` 正好落在 09:25 上，
  所以白天的镜头和加这个功能之前一模一样。
- **颜色。** 12 条 `[小时, 地平线, 天顶]` 关键帧线性插值，两个后端拿同一份（`skyh.xyz` / `skyz.xyz`）。
  雾色**就是**地平线色，GL 的清屏色也是，接缝处不会露出别的颜色。
- **`dayL`。** `smoothstep(-0.10, 0.30, sin θ)`：夜里 0、正午 1，两段晨昏平滑过渡。它只压**天光那一路**
  （`skyK = 0.22 + 0.78·dayL`，写在 `lightMix` 里），所以半夜的洞穴和火把光池对比度还在，不会被同比例压暗；
  烘焙的光照数据一点都不动，拖滑杆不用重载世界。
- **晚霞。** `sunset = 1 - |sinθ| / 0.22` 会把云的受光色拉向 `(0.98, 0.70, 0.55)`，太阳光晕从
  `(1.0, 0.92, 0.72)` 变成 `(1.0, 0.45, 0.18)`；日面本身乘 `smoothstep(-0.05, 0.04, sun.y)`，落下去就消失。
- **夜里是蓝，不只是暗。** `lightMix` 现在返回 `vec3`：暖色项不变，再按 `(1 - dayL) · (1 - w)`
  混进冷色 `(0.74, 0.84, 1.15)`（`w` 是方块光占比）——月光落在空旷草地上，火把照样是金的。

代价：UBO 多三个 `vec4`（640 → 688 字节），每趟 pass 多设一次 uniform；CPU 侧除了一次查表没有额外开销。

**日夜循环。** `?day=<每秒几小时>` 从 `hourBase` 沿**镜头时钟**推进：
`hour = hourBase + t · rate`，每帧用相机、姿态同一个 `t` 现算。预览循环和 `encodeCanvas` 的时钟都从 0 起，
所以成片从 `hourBase` 开始扫；钉在 `performance.now()` 上的话同一条命令每次日出时刻都不同。
速率是场景状态，**小时不是**：早期版本把扫出来的小时写回 `this.hour`，而预览和导出是两根时钟，
互相覆盖，成片直接卡在某一刻。要用算的，不要存。勾选框把速率设成 1.5 小时/秒（一天 16 秒）。

## 移植时踩到的坑

- **uniform 位置缓存必须按 program 分开。** 只按名字缓存会让所有 program 共用第一个 program 的位置：
  地形和角色直接不画，只剩天空和阴影。
- **UBO 偏移必须与 WGSL 结构逐字节对齐。** 把 `fog.x` 写进 `eye.w`（204 而不是 208）会得到
  `smoothstep(56, 0, d)`，整帧蒙上 90% 的雾。
- **WebGPU 画布 + `VideoFrame`。** 呈现不一定在同一个任务里完成，编码前先 blit 到 2D canvas
  （`encodeCanvas(..., { blit: true })`）。
- **一张 canvas 只能绑一种上下文。** `getContext('webgpu')` 失败后这张图就不能再要 WebGL2 了。
- **`desynchronized: true` 会让 `VideoFrame(canvas)` 上下颠倒。** 低延迟 WebGL2 画布被 `VideoFrame` 按
  自下而上的行序读回：导出的 MP4 是倒的，码率还只有正常的三分之一。现在不再要 `desynchronized`。

## 生物走的是角色那条管线

原版僵尸不是另一套渲染器，只是一份别的网格。`src/world/mobs.js` 先从 `client.jar` 里取
`textures/entity/{zombie,skeleton,zombie/husk,zombie/drowned}.png`，`scripts/bake-entity.mjs` 把它们
烘成一张 128×128 的图集（四个 64 像素格子、2×2），再吐**和角色一样的 8 float 顶点**
（`pos3, uv2, shade, bone, overlay`）。两个后端都因此用 `progC`、同样的 32 字节跨距画生物——
不新增程序，也不新增属性。

- **坐标系。** `buildRig(rigFor(kind))` 给的是原版 `ModelPart` 角点：y 向下、1/16 格、脚在 y = 24。
  骨矩阵里带着翻转、0.9375 缩放和 1.5 格抬高，几何与骨矩阵对「模型根在哪」的理解始终一致。
- **静止姿态烘进几何**。僵尸的手臂就是「绕肩枢轴转 −90°」；在 `buildMobGeometry` 里做掉，
  顶点本身就已经朝前，`mobBones` 从 0 起算。于是 `__mob(..., pose)` 传进去的角度是**相对静止姿态的增量**。
- **必须把 bend 清零。** `uBend` 是角色那趟留下的 uniform：生物的手臂整段都在 `BEND_POINT.arm` 以下，
  继承一个弯折角就会绕一个「不在生物身上的关节」把整条手臂折一次。GL2 的 mob 循环在画之前写
  `uBend = 0`；WebGPU 每只生物一个独立的 720 B UBO 槽，天然不会串。
- **老皮肤是 64×32。** 骷髅贴图早于 64×64 布局：原样贴进格子左上角，UV 仍按 64 归一，
  格子下半部分就是空的。
- **朝向。** `yaw = 0` 时模型正面朝 −z，也就是背对位于 +z 的相机；要让它看镜头得用 `yaw = π`。
  `__mob(kind, x, y, z, yaw, pose)` 返回当前数量。

## 一块影子跟一个身体，一套骨架一套步态

脚下的 blob 影子原来只有固定 30 个 float、开机上传一次。现在改成一个小池子：`shadowData()` 把角色
写在 0 偏移，后面的每只生物依次往后排，三只僵尸就是四块影子共用一个缓冲。两个后端都按需扩容
（GL2 超出 `shCap` 就 `bufferData`，WebGPU `destroy` 后重建），绘制时用 `shadow.length / 5`，
所以只有角色的时候一点都不多花。

`mobAnimPose(kind, anim, t)` 在调用方给的姿态上叠一套走路循环。`anim` 是
`{ walk: 每秒格数, phase }`，返回的是**增量**角度（度）：手臂静止角早就烘进几何了，
僵尸只需要那点残余摆动。僵尸和骷髅腿 ±34°、臂 ±18°，尸壳和溺尸复用僵尸分支。

苦力怕是第一套非人形骨架，而且正好塞得进现有的六骨 UBO：`head`、`body` 加四条腿分别挂到
`rarm / larm / rleg / lleg`。骨索引本来就没有语义，**真正要对上的是枢轴**，所以
`MOB_KINDS.creeper.pivot` 覆盖人形那张表，每条腿绑到「枢轴就在这条腿上」的那根骨。
对角腿同相，和原版一致：前左跟后右一起走。UBO 仍是 720 B，一个 offset 都不用挪。

`scene.mobGeomOf(kind)` 只重算骨架、不碰 GPU，四条腿的枢轴就是靠它跟模型逐一对过之后才去信截图的。

## 沿折线走

`__walk(kind, [[x,z], …], speed, { loop, snap, y, pose })` 给一只生物一条折线。位置是场景时钟的
纯函数——`d = speed · (t − start)`，再按折线累积长度取模——所以同一个 `?time=` 拍出来永远是同一帧，
导出不会漂。`start` 默认取「创建的那一刻」；少了这一步，一个已经开了 40 秒的页面会把生物直接丢到
最后一个顶点上。

朝向靠「往前 0.35 格」采样得到（`loop: false` 走到终点被 clamp 时改看身后 0.35 格），
转角就不用另外存状态。`snap: true`（默认）会把生物贴到该列最高实心方块上，所以一条爬楼梯的路径
真的能爬上去。腿和位移是同一条线：循环由 `walk = speed` 驱动，每格 4.2 弧度，一步 1.5 格。

## 三个一次性片段：攻击、受伤、死亡

走路是循环的，动作片段不是。`WORLD_CLIPS` 里一条轨道是 `[[t, 角度], …]`（骨骼名直接用
`head/body/rarm/larm/rleg/lleg`，角度是相对静止姿态的增量），`sampleHold` 在末尾夹住最后一帧，
不会像走路那样取模回卷——死亡不会自己爬起来。

`attack` 0.55 s 是「整个人往前一顶」：`body` 0 → −9° → 回 4° → 0，头跟着低下去，手臂只补 6°。
第一版做的是抬臂 −55°，出图是「举手投降」——僵尸的手本来就烘成前伸，再抬就废了。

`hurt` 0.4 s 反过来：`body` +14°、`head` +18°、双臂 −22°，一记后仰回弹。

`death` 0.9 s 多一条 `tip` 轨道（`[[0,0],[0.12,−6],[0.35,12],[0.9,88]]`，单位弧度），
它不进 UBO，而是乘在模型矩阵上：`model = trs(pos, yaw) · pivotRot([0,0,0], tip)`。
枢轴就放在脚底原点，所以真的是**绕脚下躺倒**，不是整个人原地倾斜。

`scene.setClip(i, name, at, phase)` —— `at` 是场景时钟上的起点（`t − at` 当局部时间），
`phase`（0..1）则直接钉死在某个进度上，拍定帧验收就靠它：同一个 `phase` 拍一百次都是同一张图。
`__clip(i, name, at, phase)` 是它的调试入口。

受伤还有两条**不进骨骼**的轨道：`push`（格）和 `flash`（0..1）。`push` 沿「身后」推 0.24 格，
写回这一帧解出来的坐标——影子读的是同一份 `mobFrame`，所以人退影子也退，不用第二套逻辑。
写回坐标有个坑：`MOBS_SAMPLE` 对没有路径的生物原本是 `return m`，同一个对象每帧被推一次，
静止的生物会一路飘走；改成返回浅拷贝就好了。

`flash` 不改着色器。上采样阶段顺手烘一张**偏红**的图集（`r*0.8+92`，绿蓝压到 0.55），
闪的时候 GL2 只换 `bindTexture`、WebGPU 换一个 `bgRed`（同槽位、同 UBO，只换贴图视图）。
两套后端都零 uniform 改动，UBO 还是 720 B。

影子从 0.52 提到 0.66，边缘从 `smoothstep(0.05, 0.98, r)` 收紧到 `(0.28, 1.0)`：
草地上的对比终于够看，又不至于变成一块黑饼。

下面这张三连是 `phase` 钉死之后拍的：攻击前顶 / 受伤后仰（红闪 + 后退）/ 死亡躺平。

## 世界里的行为机：巡游 → 发现 → 追 → 出手

`src/world/brain.js` 里一套很小的状态机，只做四件事：远走巡游、进了视野就直冲、贴脸出手、
苦力怕贴脸点火。它和 `entity/ai.js` 那套的区别是**位移是真的在世界里走**：要接地、要能被定帧。

定帧靠的是「固定步长从出生那一刻推到 t」：`BRAIN_SAMPLE` 每步 1/30 秒，状态全存在
`mob.brainState` 里，同一个 t 一定推到同一个结果。`b.t0` 记出生时的场景时钟——少了这一条，
一个跑了十几秒的页面里新放的生物会一出现就冲到你脸上（第一次拍出来就是这样）。

- 巡游方向用 `hash01(seed + t)` 取，不能用 `Math.random`，否则同一帧拍两次方向都不一样。
- 贴脸以后普通生物按 `cooldown` 循环出手，苦力怕改成 `fuse = 1.4` 点引信，烧完 `gone = true`，
  场景顺手把它从 `mobFrame` 里滤掉，影子也跟着没。
- 步态不另起一套：`anim = { walk: 1, phase: 累计相位 − t·4.2 }`，`mobAnimPose` 算出来正好是
  走过的距离对应的相位。

调试口子：`__agent(kind, x, z, {sight, speed, hp, cooldown})`、`__hit(i, dmg)`、`__brain(i)`。

## 走路 × 片段：hold 窗口

走路的位移和片段是两套东西，叠在一起要解决「脚在原地打滑」：`attack` 前倾时如果人还在匀速前进，
看起来像在冰上滑。所以片段可以带 `hold: true`，`setClip` 会在 `motion.holds` 里记一条 `{at, len}`，
`MOBS_SAMPLE` 把**已经过去的那段 hold** 从路径时钟里扣掉——时钟还是 `t` 的纯函数，只是中间被暂停过。

攻击同时带一条向前的 `push`（−0.1 格）：胸口往前顶一点，脚下站住，读起来才像「出手」而不是「滑步」。
受伤的 `push` 是正的（向后退 0.24 格），两者共用同一套位移轨道，只是符号和曲线不同。

## 死掉的不再往前走，苦力怕会胀

走路的位移和片段是两条独立的时间线，所以「死了还在走」是必然的。`MOBS_SAMPLE` 现在认一个
`mt.freeze`：距离按 `min(t, freeze)` 算。场景在解帧之前，把所有 `clip.name === 'death'` 且没有
`phase` 的生物的 `freeze` 设成 `clip.at`——尸体停在被杀死的那一格，而且仍然是 `t` 的纯函数，
同一个 `?time=` 拍出来不会漂。

`swell` 是苦力怕点火的胀大：`scale` 轨道 `1 → 1.3`，不进骨骼，直接乘进模型矩阵的缩放
（`trs(pos, yaw, s)`），所以是**绕脚底原地长大**，脚不会跟着往上飘。同理 tip 也是乘在模型矩阵上，
两者可以叠加。

## 面的 UV 是投影出来的，不是按角点顺序套的

`buildRig` 给每个面四个角，角点顺序是「右上 → 右下 → 左下 → 左上」，不是「左上 → 右上 → 右下 → 左下」。
早先 `buildMobGeometry` 按后者硬套 `[u0v0, u1v0, u1v1, u0v1]`，等于把每张面转了 90°：僵尸脸上两只眼
变成上下排，苦力怕的脸整个认不出来。材质本身一直是对的（就是 client.jar 里那张），错的是贴图坐标。

现在统一走 `boxUV.faceUV(dir, corners, rect)`：正面 u 向左、背面 u 向右、东面 u 向 +z、西面向 −z、
上表面 v 向 +z、下表面 v 向 −z，v 一律顺着模型 y 向下。世界里的生物和 `entity.html` 的 EntityStudio
用的是同一张表。

## 照着 26.4 改了一轮参数

反编译了 `client.jar`（26.4，类名未混淆）逐项比对，结论写在 `docs/AUDIT-26.4.md`。这一轮只动「数值」，
没有改结构：

- **体型**：26.4 里只有玩家有 `AvatarRenderer.scale()` 的 `0.9375`，僵尸/骷髅/苦力怕一律 1/16。
  现在 `mobs.js` 是 `S = 1/16`，角色在 `scene.js` 里单独乘 `0.9375/16`。顺带修掉一个隐藏问题：
  `LIFT` 的 `1.5` 正好是脚底 `24/16`，之前乘 0.9375 时怪物其实浮空 0.094 格。
- **影子**：原版玩家和这三只全是 `super(..., 0.5F)`，统一成 0.5（原来 0.85 / 0.55 / 0.42）。
- **步态**：`targetSpeed = min(4d, 1)`、`position += speed`、腿 `cos(pos·0.6662)·1.4·speed` —— 相位
  2.665 rad/格，幅度随速度线性涨、0.25 格/tick 才饱和。慢走时腿只摆 ±21°，不是固定 ±34°。
  原版没有 body/head 的左右摆，那两条也删了。
- **僵尸手臂**：`-π/2.25` = −80°（原来烘成 −90°）；骷髅垂手 0°。
- **死亡**：`fall = sqrt((deathTime-1)/20*1.6)` clamp 1，绕 **Z** 轴（侧轴）转 90°，0.675 秒躺平。
  之前是绕 X 后仰 88°，还带骨骼动作——原版死亡期间骨骼是静止的。
- **红闪**：原版 `entity.fsh` 的 `mix(overlayColor.rgb, color.rgb, 0.7)` = 0.7 本色 + 0.3 纯红，
  细节全留。烘红图集时按这个公式算，不再「压绿压蓝抬红」。死亡全程也红（`hasRedOverlay`）。

一个坑：`__mob(kind,x,y,z,yaw,pose,anim)` 是 7 个参数，`__mob('zombie',0,1,0,0,{}, {walk:...})` 才对；
多写一个 `0` 会把 `pose` 顶到 `anim` 的位置，表现是「腿完全不动」，很容易误判成动画没接上。
