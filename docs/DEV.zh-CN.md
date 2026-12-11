# 端云开发流程

MCCamStudio 在两台机器上开发，用 GitHub 的 `v26.1` 分支同步；命令一样，只有浏览器不同。

| | 本地 | 云端 |
|---|---|---|
| 系统 | Windows 11（`ZC的STRIKE6`） | Linux |
| 工程 | `D:\Workspace\01-Active\MCCamStudio` | `/home/user/Doubao/chats/38459720109901314/MCCamStudio` |
| GPU | Intel Iris Xe（Gen-12LP） | 无 GPU，Chromium + SwiftShader |
| 取片浏览器 | Edge / Chrome（`capture.mjs` 自动找） | `/usr/local/bin/chromium` |
| 实际跑的渲染后端 | **WebGPU**（WebGL2 也通，走 ANGLE/D3D11） | **WebGL2**（有 adapter，首个 submit 必丢设备，自动回退） |

## 后端选择

- URL 上 `?gpu=auto|webgpu|webgl2`，写进 `localStorage['mccam.backend']`。
- `auto` 先试 WebGPU，再退 WebGL2。WebGPU 初始化失败没法在同一张 canvas 上换后端（一张 canvas 只能绑一种上下文），
  所以应用会换一张新的 `<canvas>` 重挂再退。
- 属性 › 渲染页签与状态栏显示当前后端、adapter 字符串和能力探测（WebGPU 的 features/limits，WebGL2 的 unmasked renderer/limits/extensions）。
- 无头检查用 `window.__backend()`，返回 `{ name, info, caps, prefer, fps }`。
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

## 截图、UI 冒烟与规范审计

```bash
npm run build
SWIFTSHADER=1 node scripts/ui-shot.mjs out/x.png 1440 900 --workspace=动画
```

```bash
npm run ui:audit                      # 量区域头控件 / 图标 / 圆角，不合规退出码 1
npm run ui:assert                     # 12 个区域冒烟：七工作区 + 性能/操作表/物品选择器/结构样本条/内嵌编辑器
npm run perf:check                    # 播放 4s，比对时间轴推进率与帧时间分位
npm run struct:sheet                  # 六个结构样本 → out/struct-sheet.png（1152×820）
npm run item:sheet                    # 47 个物品 → out/item-sheet.png（1024×996）
npm run item:voxel                    # 12 个方块体素/旧图对照 → out/item-voxel.png
npm run item:pack                     # 默认草方块 → out/item-pack.zip，校验 zip 结构 / CRC
npm run export:check                  # 真导一段 MP4，ffprobe + 抽帧 RMSE
npm run check                         # 上面四层一条命令全过（约 3 分钟，软件渲染）
SWIFTSHADER=1 node scripts/ui-audit.mjs --workspace=结构
```

`--workspace=` 接受顶栏七个名字（`布局` / `动画` / `渲染` / `物品` / `结构` / `实体` / `世界`），走页面里的 `window.__ws(w)`。`ui:audit` 只量六个原生工作区，世界页只审外壳区域头。
`--query=` 追加查询串，例如 `--query="mob=skeleton&clip=wave&yaw=3.4"` 可直接拍实体视角。
注意后端 auto → webgl2 回退时会换 URL 重载一次，脚本必须等 `__world().stats && __backend().name`
同时就绪再切工作区，否则状态会被重载冲掉。

调试钩子（只在 `import.meta.env.DEV` 或 `?debug=1` 下挂）：

| 钩子 | 作用 |
| --- | --- |
| `__shot()` | 当前 shot 全量状态（keys / easings / range） |
| `__frameNow()` | 播放头当前帧（播放中会带小数） |
| `__ws(name)` | 切工作区 |
| `__cam / __char / __freeze / __hud` | 钉机位、朝向、时间、HUD |
| `__entity()` / `__entitySet({mob,clip,time,ai})` | 实体工作区读数 / 切模型片段 |

## 曲线编辑器的验收清单

改 `src/ui/Graph.jsx` 之后至少跑一遍这四条，都是踩过的：

1. 拖第 0 帧键到 (35, 1.58) → `__shot().keys.az` 里旧帧消失、新帧出现，值跟着变。
2. 双击空白补键 → 三键按帧排序，`f` 恰好等于点击位置。
3. 点中键（半径变 4.6）→ `Delete` → 键数 −1。
4. 点中键 → `Alt+点` 同一个键 → 键数 −1。
5. `Shift+拖空白`拉框 → 选中数 = 框内键数；拖其中一个 → 整组同向平移同样的帧数。
6. 选中若干键 → `Ctrl+C` → 点空白把播放头挪到别处 → `Ctrl+V` → 新键落在播放头起算的位置，相对间距不变。
7. 切「贝塞尔」→ 选中键出现白点 → 拖白点 → 曲线中段高度变化，`__shot().keys.az[0].hr` 有 `df/dv`。
8. `F` 把 `range` 收到选中键（带余量），`Home` 收回全部键。
10. 三个键、切贝塞尔、开「自动切线」，拖中间键的右把手：左把手的 `dv/df` 应与右把手同号同斜率
    （`hl.dv ≈ (hr.dv / hr.df) * hl.df`）。
9. 切到「结构」，等 `window.__struct.ready`：`__struct.stats().missing` 应为空数组，`blocks` > 0；
   换样本 `__struct.load('watchtower')` 后 `size` 跟着变。

第 3 条一度怎么点都没反应：装饰用的十字 `<line>` 画在圆点之后，盖住了命中区把 `pointerdown` 吃掉。
现在网格线、曲线、十字线、播放头全部 `pointerEvents="none"`，只有圆点收事件。

## 摄影棚 / 时间天空的验收

```bash
npx vite build
SWIFTSHADER=1 node scripts/ui-shot.mjs out/studio-sunset.png 1440 900 --studio --time=18 --workspace=布局
```

自查三件事：`__scene().stats.studio` 为 `true`、`__scene().debug.hour` 等于 18、画面里没有区块；
默认 `?time=` 不传时 `hour` 是 9.5，天空颜色应与 alpha.37 截图一致（`skyAt(9.5)` 就是原 `palette.js` 的常量）。
改完跑 `npm run anim:center`，摄影棚只换了地面与天空，角色居中不应变化（仍应 ≤ 2.6px）。
云层单独验：`__scene().clouds` 为 `true`、`?clouds=off` 后画面上方应恢复纯渐变；`__op('view.o.clouds')` 来回切两次应回到原状态。云不建几何，面数不应变化。
光照/水面验：`__scene().stats.lightMs > 0`、`waterQuads > 0`、`props > 0`；`?light=off` 后洞穴/夜里应整体变亮；
水面的 `vao` 在 `__scene().water` 里，`quads` 不包含水面（单独 `waterQuads`）。

## 本地验证 WebGPU

云端只能跑到 WebGL2，真机 WebGPU 必须在本地这台 Windows 上验。两边跑同一份脚本，产物可以直接比：

```bash
npm run build
npm run gpu:check        # WebGPU + WebGL2 各出一帧，再逐像素比对
node scripts/gpu-check.mjs --only=webgpu
node scripts/gpu-check.mjs --pair=out/gpu-webgpu.png,out/gpu-webgl2.png
```

脚本钉死三件事，否则两次截图永远差一点点：机位（`__cam(0.72, 0.22, 6.2)`）、角色朝向（`__char(..., 0.4)`）、
时间（`__freeze(0)` —— 头部摆动是 `sin(t)`，不冻住就是两张不同的画）。出片前 `__hud(false)` 关掉 fps 和坐标轴读数，
HUD 上的数字不该算进画面差异。

产物：`out/gpu-webgpu.png`、`out/gpu-webgl2.png`、`out/gpu-diff.png`（白=一致，越黑差越多）、
`out/gpu-report.json`（adapter 字符串、fps、mean / pctOver8 / max）。
判读：`mean < 2` 且差值 >8 的像素占比 `< 4%` 就是同一张画。MSAA（WebGPU 4×）和 WebGL2 的 `antialias`
在草叶边缘天然有差，不要拿 0 当目标。云端跑同一脚本时 WebGPU 那段会记成 `available: true` 但首帧失联，
报告里写明 `reason` 并继续跑完 WebGL2，退出码仍是 0。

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

\* 无头窗口里没有东西逼帧时 `requestAnimationFrame` 会被节流，fps 读数没有意义，要看真实帧率得开有头窗口。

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
