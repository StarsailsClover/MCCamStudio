# 摄影棚地面：不载入世界时，人不能悬在空中

日期：2026-12-11
提交：`feat(world): studio floor when no world is loaded`

## 问题

远端的 `load()` 被拆成「点载入才拉 7.7 MB 的 .mca」之后，首屏就只剩一片天空加一个角色。
角色能编辑、动作能播，但看着像渲染只做了一半——这是**观感问题**，不是 bug，但对着一个
「角色动画工作台」来说，第一眼就该看到工作台。

## 做法

独立一条管线，顶点只有 `pos3 + col4`，两个后端各加一个 draw：

- `src/lib/studio.js` — 纯几何生成，无依赖，可以在 node 里直接单测
- `gl2.js` — `progSt` + `stVao`，插在阴影之前画，全局 blend 已经在，FS 里 `discard` 掉 alpha 0
- `webgpu.js` — `WGSL_STUDIO` + `pipeStudio`（`blend: true`）+ 缓冲按需扩容
- `scene.js` — `studioFor(charPos)` 缓存，只在角色挪位时重算

地面 240×240 格，近处 1 格细网格（±16 内），远处 8 格粗网格；`x = 0` / `z = 0` 两条中轴用强调蓝。

## 三个坑

**1. alpha 淡出必须靠顶点，不能靠 fragment。**
一开始想法是地面画满、在 FS 里按距离淡出——但 FS 拿不到世界坐标（`pos3` 已经乘进 `vp` 了），
要加相机位置 uniform，WebGPU 那条 UBO 已经 720 字节排得很紧。改成在顶点上预计算 alpha 反而
更省：`vtx()` 里按 **Chebyshev 距离**（`max(|dx|,|dz|)`）算，方形地面正好是同心方环，
环与环共享角点所以渐变连续。

**2. 全画 1 格网格，远段会走样成一片跳动的麻点。**
240 格铺满时，远处每格不到 1 px，采样是随机化的——画面上表现为地平线附近一层噪点。
所以近处 `fine = 16` 用 1 格，外面换成 8 格粗线；粗线跳过 `|x| <= 16` 避免和细线同位置重叠
（同高度同位置会 z-fighting，闪）。

**3. 地板和网格必须分层。**
同一 y 上画两个东西，远处必然 z-fighting。地板抬到 `y - 0.001`、网格抬到 `y + 0.003`，
4 mm 的差在 240 格的距离上足够，也不会让网格看起来浮起来。

## 顺带修的：接地阴影

`shadowData(charPos)` 之前是 `this.world ? shadowData() : null`，没世界就没阴影——这才是角色
看起来「贴」在画面上的真正原因。改成总是生成，`gy()` 内部对 `this.world` 判空。阴影半径
也从 0.68 提到 0.85，原来那个太小，8° 俯角下整个被角色本体挡住了。

相机俯角顺手从 `el: 0.14` 提到 `0.20`：更低的角度看不到脚下，角色像滑行而不是站着。

## 验证

- `scripts/studio-test.mjs`（11 条）— 纯几何：顶点对齐、两个高度层、alpha 范围与端点、
  中轴颜色、覆盖范围、跟着角色平移
- `scripts/studio-floor.mjs`（7 条）— 真渲染：无世界状态、几何已生成、下半屏是暗地面、
  偏冷灰、有网格纹理（标准差 > 0.8）、天空比地面亮 40+、地面占下半屏一半以上
- 回归：`bend-test` 16 / `editor-test` 26 / `bvh-test` 26 / `wgsl-layout-test` 7 /
  `firstpaint` 3 / `timeline-drag` 8 全绿

截图：`out/studio/studio.png`（SwiftShader 13 fps，地面 + 网格 + 中轴 + 角色）

## 真机复验（WebGPU, Intel Iris Xe）

- 首屏（未载入世界）：**120 fps**，地面 + 网格 + 中轴 + 角色 + 接地阴影都对
- 点「载入 / 重载」：**120 fps**，65 区块 / 180,880 面，`studio` 正确消失（`s.studio` 为 null）
- 顺手排掉一个误判：角色两条腿在 43° 视角下几乎完全重叠，看着像只有一条。查过
  `buildCharGeometry` 的逐骨顶点数，`rleg` x ∈ [-4,0]、`lleg` x ∈ [0,4] 都在，原版模型两条腿
  本来就是紧贴无间隙，不是几何缺失。
