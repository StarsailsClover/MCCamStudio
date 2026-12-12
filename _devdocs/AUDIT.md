# 审计：人物动画这一块还差什么

> 2026-12-11 · 分支 `v26.1` · 范围：**人物动画 / 骨骼 / 面部 / 时间轴 / 动作导入与追踪**
> （世界、实体 rig、ItemStudio 由其他线负责，只在最后一节标出边界）

## 一句话结论

**「能做动作」已经完成，「能当工作台」还差三件事**：真机验证（WebGPU 那两条新路径
从未在真实适配器上跑过）、动作的可保存性（自定义动作只在内存里，刷新即丢）、
以及导出的可控性（30 fps / 固定分辨率 / 不能取消）。

现在这套东西的可信度是「在 SwiftShader 上 505 条断言全绿」，
而不是「在用户的 Intel Iris Xe 上跑过一遍」。

---

## 一、未验证（风险最高，不是功能缺失而是证据缺失）

| 项 | 现状 | 证据 | 成本 |
|---|---|---|---|
| 洋葱皮的 WebGPU 路径 | 只有静态布局断言 | `pipeGhost`、两个 ghost 槽、UBO 736 的 `ghost` 字段只经过 `wgsl-layout-test`（8 条）与代码审查；云主机无 WebGPU adapter | 设备在线 20 分钟 |
| 曲线视图 / 时间轴缩放的 WebGPU 渲染 | 只在 SwiftShader + WebGL2 下验证 | `curve-ui`、`timeline-drag` 全部走 `--use-angle=swiftshader` | 同上 |
| 新功能的真机帧率 | 未知 | 101–107 fps 是缩放版（`718327a`）在 Intel Iris Xe 上的数据，之后加了洋葱皮逐帧二次绘制、曲线重绘（10 Hz） | 同上 |
| 换皮肤时 ghost 槽重建是否泄漏 | 代码层面处理过，未实测 | `setSkin` 里 `for (const s of this.ghostSlots||[]) s.ubo.destroy()` 后重建 | 同上 |

> 这一栏是唯一「不做就等于没做完」的：其余项都是可用性，这一栏是**正确性未知**。

## 二、动画能力缺口（按「做动作的人会不会疼」排序）

1. **动作存不下来**（最疼）。`cloneTrack` 出来的自定义轨道只在 React state 里，
   刷新即丢，唯一出口是「导出动作文件」下载 JSON、下次再手动导入。
   缺：本地动作库（localStorage + 命名 + 删除 + 覆盖）、上次编辑自动恢复。
   *证据*：`src/App.jsx` 的 `setTrack` 只写 ref/state；`localStorage` 只在 `src/item/ItemStudio.jsx` 里出现。
2. **循环开关没有 UI**。`loop` 是轨道数据的一部分（`mccam-track/1` 里有），
   `activeTrack()?.loop` 只用来显示「· 循环」标签；导出时长还得手动对齐一个循环。
   缺：编辑器里一个「循环 / 单次」勾选（`setMeta` 已经能改，只差按钮）。
3. **曲线视图只做到「单通道 + 单帧手柄」**：无框选、多选手柄不同时显示、
   无右键菜单、无「单侧手柄」（现在是 C1，做硬拐要给 `tan` 加 in/out 两支）。
4. **没有「剪切」**。只有复制/粘贴，想「挪走一段」得复制 + 删 + 贴。
   也没有「区间删除」「插入帧并保持总时长」。
5. **撤销不恢复选择与播放头**。`history` 只回滚轨道数据；撤销一步之后选中帧
   还停在原位，用户得自己找回来。
6. **没有全通道总览**。曲线一次只看一个通道，做「全身协调」时得来回切 11 次。
7. **洋葱皮只叠整身**（设计取舍，已写在 `2026-12-11-onion-skin.md`），
   不能只看某根骨；播放时隐藏（同样是有意为之）。

## 三、面部与眼动

- 只有四个通道：`blinkL / blinkR / gazeX / gazeY`（`FACE_CHANNELS`）。
  没有眉毛、嘴、表情预设——贴图是逐帧重烘的，加通道在数据层不难，
  难的是给每个通道画出「好看的表情」。
- 没有「表情预设库」（微笑 / 惊讶 / 愤怒 / 眨眼两次……），
  每条动作都得从零摆。
- 虹膜剥离 + 3D 眼屏（`eyePair.js`）已做，眼动/眨眼联动也已做。

## 四、视频动作追踪

- 已做：双路抽帧（seek 超时 2.5 s → 实时播放）、`requestVideoFrameCallback`、
  中止（`AbortSignal` 一路到底 + 取消按钮）、镜像开关、无上下起伏的说明。
- 缺：中止后已抽到的帧直接丢（没有「保留前 N 帧」）；没有暂停/继续；
  精度只有 `pose_landmarker_lite`（`pose_landmarker_full` 的 CDN 在大陆不可达，
  没做本地化）；MediaPipe WASM（约 18.7 MB）仍走 unpkg + jsdelivr 双源，
  大陆网络下第一次用可能很慢甚至失败。

## 五、导出

- 固定 **30 fps / 9 Mbps / 画布尺寸（1280×960）**（`src/App.jsx` → `encodeCanvas`）。
  没有 60 fps、没有分辨率档、没有透明背景、没有单帧 PNG、没有序列帧导出。
- **导出不能取消**：`exportMp4` 只有 `disabled={busy}`，中途想停只能刷新页面
  （视频追踪已经有了 `AbortSignal` 的现成写法，抄过去即可）。
- 导出进度有，但没有「预计剩余时间」。

## 六、工程质量

- **没有 `npm test`**。`package.json` 里有 30+ 个脚本，但没有一个聚合入口；
  505 条断言散在 17 个文件里，靠人记着跑哪些。
- 真机验证链路是手工的：build → zip → 上传 → PowerShell 下载 → 解压 → 跑脚本。
  没有 CI，也没有「设备离线时自动跳过」的标注（现在靠人记）。
- 没有类型检查。动作文件是手写 JSON，`fromFile` 只校验 `format` / `keys` / `duration`，
  `pose` 里塞了字符串也能过（会在求值时空值化，但不会报错）。
- 测试里大量「选路逻辑用假 video 对象打」的写法（正确，为了不依赖真解码），
  但这些假对象与真 `HTMLVideoElement` 的漂移没有守卫。

## 七、边界（不属于这一条线，不计入上面的完成度）

- 实体 rig / mobs 行走循环 / 阴影：最近的 `ac663d3`、`3745051` 是他人提交。
- 世界加载、方块光照、地形：`src/world/*` 的其余部分。
- ItemStudio（`src/item/ItemStudio.jsx`）：独立的物品工作台，自带 localStorage 库。
- `bc-developmentndebugging` 那套（MDL / Despotes / Aprism）针对 Minecraft mod，
  与本 Web 渲染器无关，只借用了它的提交规范与 `_devdocs/` 结构。

---

## 建议的下一批（按投入产出比）

**第一批（补正确性，约半天）**
1. 真机跑一遍洋葱皮 + 曲线（设备在线时，20 分钟）。
2. `npm test` 一键聚合，带「哪些需要真 GPU / 哪些纯 node」的分组。
3. 导出加取消（复用视频追踪那套 `AbortSignal`）。

**第二批（补可用性，约一天）**
4. 本地动作库：localStorage 存自定义轨道 + 命名 + 删除，启动时恢复上次编辑。
5. 循环开关 + 导出时长「对齐到一个循环」按钮。
6. 剪切 + 区间删除。

**第三批（补表达力，按需）**
7. 表情预设库（先做 4～6 个：微笑、惊讶、愤怒、眨眼两次）。
8. 曲线框选 + 全通道总览。
9. 导出 60 fps / 单帧 PNG。
10. `pose_landmarker_full`（需先解决模型分发）。

---

## 附：当前基线

- 测试：`curve` 34、`ease` 71、`editor` 69、`wgsl-layout` 8、`clip` 49、`history` 23、
  `bend` 16、`bvh` 26、`pose-track` 22、`studio` 11、`studio-floor` 7、`firstpaint` 3、
  `video-track` 32、`pose-video` 10、`onion` 32、`timeline-drag` 67、`curve-ui` 25 —— 共 505。
- 远端 HEAD：`280c33b`（`v26.1`）。
- 最新包：`main-DaJH7eab.js`，9.3 MB。

---

## 2026-12-11 补记：审计第一批的三件事已落地

审计当时列了「真机验证 / 动作存不下来 / 导出不可控」三项最疼的缺口，其中两项半已经做完：

- **`npm test` 聚合**（`78353f9`）—— 18 组，node 11 组 1.3 s、gpu 7 组 162 s；Chromium 起不来自动重试两次，
  失败时打印该测试最后 40 行。以前每加一个脚本都要记一遍名字，实际结果就是「改了不该改的没跑那个脚本」。
- **导出可取消**（`d05bdbd`）—— `AbortSignal` 每帧一判，中止时先 `enc.close()` 再抛；面板里忙时出现「取消」。
  同一提交还修了一个真 bug：导出按钮挂在 `stats` 上，而 `stats` 只有载入世界才填 ——
  「站在摄影棚地面上导出角色」这个唯一不需要世界的用法被静默禁掉了。
- **不支持编码时秒报错** —— `configure()` 失败时 Chrome 不让 `encode()` 报错、只让 `flush()` 永不 resolve，
  表现是进度条停在 0、按钮永远灰着。现在先问 `isConfigSupported()`，一句人话代替卡死。

- **本地动作库**（`library.js`）—— 编好的轨道存进 `localStorage`（存 `mccam-track/1` 原件，
  读回来过 `fromFile()`），刷新之后还在；同名覆盖、脏数据静默丢弃、配额满只报错不崩。
  验收 `library-test` 33 条 + `library-ui` 18 条（真浏览器里走「存 → 刷新 → 载入」，这一步纯 node 测不到）。

- **循环开关**（`loop-ui` 11 条）—— 勾掉不止改求值（那个早就夹住了），还要让时钟到末尾停住，
  否则播放头看着还在跑、「暂停」按钮像坏的。自定义动作把 `loop` 写回轨道（导出/存档跟着走）。

- **区间编辑**（`cutRange` / `insertTime` + `cut-ui` 13 条）—— 掐掉一段把后面整体前移、时长变短；
  插入空档把后面整体后移。边界：两侧都会空就拒绝（那是「删帧」），跨切口的帧丢掉 `tan`（左邻居换了人）。
- **单帧 PNG**（`studio-floor` +4 条）—— 同步 `toDataURL`，中间不能有 await；无头环境里真下载一个文件、
  验 PNG 魔数和 1280×960 尺寸。这台机器没有 H.264，所以它是唯一能端到端验的「导出」。

- **表情预设**（`expression-test` 22 条 + `expr-ui` 12 条）—— 嘴形/张嘴两个连续通道，
  不是预烘的贴图（贴图只能硬切，切的时候整张脸闪）；嘴线色取自皮肤最暗像素。
  嘴在 13/14 行（15 行是脖子，衣领会盖掉）；两条渲染路径都画（2D 重烘 + 眼屏模式的 blank）。
  踩到的坑：`applyTrack` 的 face 合并只列了 blinkL/blinkR，新通道不进去就「数据改了、脸不变」。

- **说话 = 上下点头**（`speak.js` + `speak-test` 22 条 + `speak-ui` 15 条）—— 嘴形只是可选项；
  Blockbuster 那一代工具靠的是每个音节点一下头、幅度错落、逗号停一拍。做成**叠加层**（勾上就盖在
  任何动作上，不必改关键帧），再加「烘说话点头」把它按 20 fps 采样进轨道（之后就是普通关键帧，
  能导出/进库/手改）。内置动作多了 `talk`（6 s，121 帧）。
  两个坑：跨音节幅度平滑会把停顿抹平（停顿音节拿到邻居半幅）；半波的均值必然偏下（≈0.35·amount），
  不该按「均值为零」写断言 —— 那是说话时头微微低着，是对的。

- **曲线总览 + 框选**（`curve.js` 的 `channelsOfBone` / `normalizeSeries` + `curve-test` 40 条
  + `curve-ui` 39 条）—— 总览把同一根骨骼的活通道一起画、各按自己值域归一（弧度与方块位移
  不能共用一个数值轴，所以比的是**形状与关键帧密度**，不是数值）；每条轴固定颜色、图例可点切轴。
  框选在空白处拉矩形选一批帧，抓住任一点整批位移，`抬/压` 优先作用在框选上。
  两个坑：① 框的起点算到画布外（key0 的 x 只有 padL≈6），指针事件根本没进 canvas；
  ② `__curveSel` 钩子闭包在第一渲染的空数组上 —— 功能是好的，测试却读到 `[]`；
  选框另存一份 ref，因为 `pointerup` 会赶在最后一次 `setCurveBox` 之前。

- **分部位洋葱皮**（`ONION_PARTS` / `partsOf` + `onion-test` 32 → 43 条）—— 只叠头/双臂/双腿/躯干。
  实现是把没点名的骨矩阵清零（全零 + m33=1 → 顶点塌缩成一个点；这套骨骼是每骨刚性、没有混权，
  所以不会漏残影）。一个反直觉的地方：叠影画在本体**后面**，被本体挡住的部分本来就看不见，
  所以「整身」和「只叠双臂」在跳跃那一帧只差 345 / 3000 像素 —— 别拿「像素明显变少」当验收，
  要挑真正甩出去的那条肢体看。

- **60 fps 导出 + codec 级别选择**（`pickCodec` / `LEVELS` + `encode-test` 18 条 + `fps-ui` 8 条
  + `mp4-test` 11 条）—— 级别按**宏块率**算而不是按分辨率拍脑袋：1280×960@30 是 144000 MB/s，
  4.0（245760）够；同一画面 @60 是 288000，必须 4.2。关键帧改成「每秒一个」而不是每 60 帧，
  否则 60 fps 的 GOP 是两秒，拖进度条能看出糊。60 fps 码率抬到 14 Mbps。
  **同时修正一条旧结论**：这台云端 Chromium 146 自带软件 H.264，2 s / 30 fps 真导出成功
  （2.0 MB / 66 s），以前写的「MP4 只能真机验」是旧版 headless 的事。`mp4-test` 现在每次回归都
  解析导出文件（ftyp/moov/mdat、hdlr=vide、mvhd 时长 0.4 s），draw 空转以免把 SwiftShader
  的渲染时间算进测试。

- **语音驱动说话**（`voice.js` + `voice-test` 22 条 + `speak-ui` 15 → 28 条）—— 10ms RMS 包络 →
  随底噪和峰值走的阈值 → 段（<70ms 的沟合并、<35ms 的段丢掉）→ 音节；点头跟着音节起点走，
  深度跟响度。阈值必须相对（`max(floor+8dB, peak−20dB)`）：固定阈值会让小声录音全是静音、
  大声录音连呼吸都算字。语音驱动烘焙用 30 fps（音节 100~200ms，20 fps 采不到顶点）。
  没有音频时回落到节拍合成，所以「先让它像在说话」和「对上这句台词」是两条都能走的路。
  踩到的坑：验收时直接量 `__poseNow().head.rx` 的绝对值，把轨道/待机的头部姿态一起算进去了
  （误判成 0.05）；改成「关掉说话再量同一时刻」的差量。

- **「右臂材质损坏」= base 层漏画**（`bleedBaseLayer` + `hole-test` 17 条）—— 几何先被排除干净：
  `rarm` 包围盒 x -8..-4 / y 12..24、正面 UV u44..48 / v20..32、`UNPACK_FLIP_Y_WEBGL=false`、
  overlay 覆盖率 0、皮肤像素确实是淡蓝纯色。问题是**皮肤第一层漏画**：右臂背面 `x52..55` 只画了
  `x52..53` 两列，全皮 base 层共 64 个 alpha=0（rarm 24 / larm 24 / 躯干与腿 16）；第一层本该不透明，
  洞就是洞 —— 从背面直接看进空腔。修法是从最近已画格子泛滥补色（`decodeSkin` 里自动跑，overlay 不动），
  默认皮肤 64 → 0。`__holes()` 读屏幕上那份贴图（页面实测 `{"holes":0}`），回归是指标不是截图。
  顺手记两个**看着像 bug 其实不是**的：① 手臂在皮肤上本来就是纯淡蓝渐变（没有手掌/袖口细节）；
  ② 后脑的蓝色是 `head ov back` 的兜帽 overlay。

- **工作台合并后的落点**（2026-12-12 同步 `46e2fb4`）—— 统一外壳（`index.html` + `ui/*`）接管了 `/`，
  动画这一条线的旧页保留在 **`world.html`**（`src/world-main.jsx` → `WorldApp.jsx`，「路径 /world.html」）。
  所以 14 个动画 GPU 组全部改成打开 `/world.html`；顺带修了两处被别的线改红的断言：
  `timeline-drag` 原来按 `select[1]` 找动作下拉（结构/旋转/块状态插进来后序号漂了）→ 改成按选项文本找；
  `wgsl-layout-test` 原来要求 `ghost` 是末字段（实体线在尾部加了 `ovl`，UBO 736 → 752）→ 改成
  「bendv→bendy→ghost 相邻」+「末字段正好收在 UBO_BYTES」。
  另外这台机器 `npm install` 补齐了 `lucide-react`（合并后的工作台依赖，声明在 `package.json` 里但没装）。

还留在原地的：真机跑洋葱皮 + 曲线（要本地机在线）；`pose_landmarker_full`；动画面板搬进统一外壳。

## 2026-12-12 第二批（清单往下推了三项）

- **导出时长对齐整循环**（原清单第 2 项，已做）—— `alignToLoops(seconds, duration, max=60)` 在
  `timeline.js`；两个坑都钉住了：浮点（4 s × 3 落在 11.999999999，直接 ceil 会变成四个循环，
  所以先减 1e-6）和上限（撞 60 s 应收在能放下的最大整循环并标 `capped`）。导出滑杆从 2..12 s
  放宽到 2..60 s / 0.5 步，旁边一行 `4.00s × 2 = 8.00s` 实时读数 + 「对齐整循环」按钮；
  `__alignLoops()` 给无头测试。`loop-align-test` 12 条 + `loop-ui` 3 条。
- **单侧手柄**（原清单第 3 项，已做）—— 一帧原来只有一个 `tan`，进和出共用斜率，「加速后急停」
  只能靠多插一帧糊。现在 `tanIn` / `tanOut` 各自钉一只臂，`tan` 保留为「两侧同值」的旧语义
  （所以所有缓存轨道/旧导出形状不变）。曲线视图：两只臂按各自斜率画、分叉时方块加白边、
  拖左圈只改「进来那一段」、数值框旁边有 `←in | out→` 读数和「两侧同值」按钮。
  `tangent-split-test` 23 条 + `curve-ui` 新增 5 条（含「拖右臂不顺手写两侧」）。
- **`pose_landmarker_full` 精度档**（原清单第 4 项，已做）—— 9.4 MB 那份已本地化进
  `public/models`（和 lite 并排，因为 storage.googleapis.com 在国内不可达；CDN 只在本地文件缺失时兜底）。
  追踪面板一排「精度：轻量 / Full」，选择记在 `localStorage`，换档会 `close()` 旧引擎重建。
  本轮在无头里真跑过两档：lite 5–8 s、full 3 s 建好，`detect()` 都能跑（空白画布返回 no pose）。
  `track-tier-test` 13 条（含「文件真在磁盘上、头是 tflite 包不是 HTML 错误页」）+ `pose-video` 6 条。

清单剩下的：① 真机 WebGPU（等本地机）⑤ 手臂 hand 骨（要动 UBO，跨线冲突风险高）
⑥ 眉毛/更细表情 ⑦ 动画面板搬进统一外壳。

## 2026-12-12 第三批（眉毛 / 更细表情）

- 加了两个面部通道 `brow`（-1 生气 · +1 担心）与 `browH`（0..1 抬眉），画在眼睛上面那一行：
  生气的内端压低外端抬高、担心反过来、抬眉整条上移一行。眉色按「这一行肤色 45% + 描边色 55%」
  算，不硬编码（合成皮肤和 Dissolve 皮肤的描边不是一个颜色）。默认 0/0 一格不动 ——
  原版皮肤上已经有眉毛的人不该被重画。预设从 5 个变 7 个（+生气、+惊讶），点预设现在会把
  mouth/open/brow/browH 四个通道一起写（以前只写两个，从「大笑」切「自然」会留下半张嘴）。
- 眼屏模式（paintMouthInto 那条路）也画眉毛，缓存键 `skinKey` 从 `b|嘴|张` 扩成
  `b|嘴|张|眉|抬`；`expr-ui` 那条按旧格式钉的正则跟着改了。
- `brow-test` 21 条（默认不动、平眉不许出斜边、生气/担心斜坡相反、永远不踩眼睛行、夹值、
  NaN 兜底、paintFace 新参数生效且旧调用不变）；`expr-ui` 加了 5 条（生气写进眉毛、渲染数据里有、
  贴图上真有眉色像素、skinKey 里眉毛栏是 -1、撤销链回到大笑）。
- 踩到的坑：`expr-ui` 里我一度加了两次撤销，断言拿到的是「微笑」而不是「大笑」——
  用 `window.__mccam.hist.len()` 打点才看清栈深，别靠猜。

清单剩下的：① 真机 WebGPU（等本地机）⑤ 手臂 hand 骨（要动 UBO）⑦ 动画面板搬进统一外壳。

## 2026-12-12 真机 WebGPU 验收（第一次，21/21）

- **机器/方法**：`ZC的STRIKE6`（Windows，Edge 158.0.4370.61，Intel Iris Xe `gen-12lp`），
  headless + `--enable-unsafe-webgpu --enable-features=Vulkan`。dist 由 `6118cd5` 打包、从 CDN 拉回本机解压，
  起本地静态服务跑 —— 之前所有结论都只有 SwiftShader+WebGL2 一份。
- **结果**：后端 `webgpu`（不是回落 webgl2）；启动到就绪 5.3–9.7 s（含管线编译）；
  渲染 179–236 fps（同机 SwiftShader 是 4–6 fps）；`__holes()` = 0；
  `eyeSocket/eyeIris/eyeShutter/bgEye0` 四个缓冲都在；洋葱皮两条 ghost（蓝/橙），
  开/关同一帧逐像素差 **1942 px**、包围盒 147×181；弯折可见；
  60fps 导出 **2,957,909 B / 1280×960 / 120 samples / timescale 60 / 2.000 s**（编码 3.58 s、墙钟 10.0 s）。
- **两条方法论**：
  ① headless 里用 `<video>` 回放数帧不可信 —— 软解 960p 会丢帧（`totalVideoFrames` 只有 26、丢 17），
  帧数要读 MP4 的 `stts`（timescale + 每个 sample 的 delta），这是「真 60fps」唯一的硬证据。
  ② 导出容器是 **MP4**（`ftyp isom`），不是 WebM —— 第一次按 WebM 断言头就错了。
- **容易踩的 UI 前置**：洋葱皮只在**自定义轨道**上出现（复制一条内置动作之后才有开关），
  第一次跑找不到控件不是坏了。
- 验收脚本留在本机 `…\new-chat-12\webgpu-verify\`（`verify3` / `oniondiff` / `exportcheck` / `mp4info`），
  vm 上不重复存放：它们依赖 Windows + Edge 的 WebGPU，跑不到云端。


## 2026-12-12 第五批：撤掉右手掌，留扩展点

- 做出来之后按使用面判断：MC 动画圈里没人用「独立手」，手臂末端就是手；
  多一根骨意味着每个动作多三条通道要维护、曲线图例多一行、洋葱皮多一块。
  **默认骨架回到 6 根**，`rhand` 的代码撤销（`2ae204e` 之后又提交了这次回退，不复写历史）。
- 保留下来的是这次的副产品：`UBO_BYTES = 128 + BONE_COUNT×64 + 15×vec4`、
  uniform 尾部 `u[t + n]` 寻址、`wgsl-layout-test` 从 BONE_COUNT 重算。
  将来加骨（挂点、道具骨、尾巴）时后端一行都不用改。
- `expr-ui` 的「有表情和原版皮肤不一样」保留改好的逐像素比较（原来比 PNG 字节数，
  压缩率一变就误报）。
- **以后真要加骨，顺序是**：① `charGeom.PARTS` 加一节（box + 六个面的 UV，六面必须齐）；
  ② `pose.PIVOT/PARENT/EVAL_ORDER` 各加一条（EVAL_ORDER 必须拓扑序）；
  ③ 若父骨是**四肢**（下半段在顶点着色器里折），新骨要把 `Rx(bend)` 乘进自己的矩阵，
  否则一弯肘就断开——这次的 `arm · Rx(bend) · local` 就是为它写的；
  ④ `editor.EDIT_BONES` / `curve.CURVE_BONES` / `onion.ONION_PARTS` 跟上；
  ⑤ `hand-test` 那种对拍测试必须有（独立实现折点旋转，别读自己算的中间量）。


## 2026-12-12 第六批：外壳里的动作预览（动画面板进外壳 · 第一块）

- 以前 `/` 只会让头做两条正弦摆动，整套姿态管线只活在 `world.html`。这次把「待机 + 动作轨道」
  抽成纯函数 `lib/preview.js:previewAt(id, t)`（自动眨眼/视线一直在，动作自己的眨眼更深时取动作的），
  外壳每帧喂它 —— 不再有第二份实现。
- 选动作时**时间锁在帧上**（`frame/FPS`），所以拖时间轴是确定的、同一帧两次求值逐位相同；
  只有 idle 用真实时钟，呼吸不会因为暂停而停住。
- 视口和导出必须同源：`poseAt(f)` 也走 `previewAt`，否则「视口里挥手、成片里站着」比没有动作更糟。
  新增钩子 `__poseAt(f)` 专门用来钉这条。
- 顺手保住一个旧语义：以前头部摆动是 `poseFromHead` 合成的，现在 pose 一定存在（走 pose 分支），
  所以 idle 分支里手动叠回 `sin(t*0.9)/sin(t*0.5)`，否则「头部动作」滑杆会变成死的。
- 一条容易误判的现象：外壳打开时**只有阴影没有角色**——皮肤是手动「取皮肤」才穿上的，
  测试里必须先点这一下，否则截图里空无一人（不是渲染坏了）。
- 新 gpu 组 `shell-anim`（12 条）：属性栏「物体」页有动作下拉、右臂真的抬起来、同帧可复现、
  换帧角度变、切回待机放下、导出姿态与视口一致、头部滑杆仍生效。全量 **39 组 / 413s 全绿**。


## 2026-12-12 第七批：外壳里能改轨道，不只是放

- `state/anim.js`：`{action, track, sel}`。轨道形状和世界页一模一样
  （`{duration, loop, keys:[{t,pose,face}]}`），所以 `editor.js` 的 `cloneTrack/insertKey/setChannel`
  和 `timeline.js` 的 `applyTrack` 直接复用 —— 外壳里没有第二套轨道实现，只有第二套 **UI**。
- 面板（属性 → 物体 → 动作预览）：复制为可编辑 / 打关键帧 / 删轨道，加 7 根骨 × 三轴（四肢多一个 bend）
  的滑杆，写进「最近的那一帧关键帧」。
- **两个坑**：
  ① 选动作必须同时改 `ui.animAction`（下拉显示）和 `anim.action`（姿态求值）。只改前者，
  画面上什么都不会变——第一次就这样，`__anim().action` 一直是 idle，而下拉显示着「挥手」。
  ② 复制完要把 `sel` 落到当前时间最近的一帧，否则默认指向第 1 帧（t=0），拖滑杆改的是片头，
  而你在看第 20 帧——表现为「改了但画面不动」。
- 待机呼吸仍然叠在轨道上（轨道只写「和静止姿态的差」），所以关键帧写 0.9、读回来约 0.88；
  测试容差按这个定，不要当成 bug。
- `shell-anim` 扩到 21 条（复制出轨道、拖滑杆改画面、写进第 N 帧、该帧读回、导出同帧同值、打新帧）。
  node 24 组 + firstpaint / studio-floor 冒烟全绿。


## 2026-12-12 第八批：外壳里能看见并拖过渡形状

- `lib/curveView.js`（纯函数，20 条单测）+ `ui/Curve.jsx`（画与收指针，不持状态）：
  `layoutChannel` 出 `{dur, lo, hi, pts, keys}`，每个 key 带 `hIn/hOut/pinnedIn/pinnedOut/split`；
  `hitTest` / `dragKeyValue` / `dragTangent` 负责像素 ↔ 值 / 斜率。
- 面板里只列「轨道里真正动过的通道」（`channelsOf`），一个通道一屏，避免 21 条通道叠成毛线。
- **坑：命中顺序**。手柄臂长最短 `HANDLE_MIN=0.04s`，画出来只有几像素；命中半径 7 又比方块大，
  先判手柄会把「点方块」全吃掉——拖值毫无反应，画面上只看到切线在动。
  改成**方块 5.5px 内优先**，再判手柄。
- 另一个坑：`split` 的语义是「两侧都钉住且不相等」，只钉一侧 `split === false`。单测按这个写。
- gpu：`shell-anim` 26 条，新增「曲线挂出来了 / 画布有尺寸 / 拖方块改了这一帧 / 拖完落点变了 /
  拖手柄钉住切线」；阈值按 `hi-lo` 的比例（0.08）而不是绝对值——不同通道值域差几十倍。
- 曲线自己也能打点：**双击空白**在那一刻插一帧（值 = 点的高度），**选中后 Delete** 删帧。
  `insertKey` 本来就会把其它通道按当时的值采样补齐，所以新帧不会把别的骨头拽回零。
- gpu 断言里两条一开始是假绿（`sel === n-1 || n > 0`、`typeof t === 'number'` 恒真），
  已换成「新帧时间落在空档中间」「删掉的正是那个 t」。
- 全量 **40 组 / 385s 全绿**（node 25 + gpu 15）；shell-anim 32 条。


## 2026-12-12 第九批：面部通道也进曲线

- `curve.js` 里面部通道统一编成 `bone='face'` + `axis='blinkL'|'gazeX'|'mouth'|…`，
  `sampleChannel / keyValue / handleAt` 三处都按这个分支读；`gazeX/gazeY` 藏在 `face.gaze.x/y`，
  其余是平铺字段，读写口径收在 `faceValue()` 一处。
- 写入侧：`state/anim.js` 的 `setValueAt / insertAt` 遇到 `face` 走 `editor.setFace`，
  和骨骼的 `setChannel` 分开——两者结构不同，混用会把 `gaze` 写成一个叫 gazeX 的平铺字段。
- 面板加「面部」折叠段（8 条：闭眼 L/R、视线 X/Y、嘴形、张嘴、眉毛、眉高），写在当前帧。
  赶上远端把骨骼列表重构成 `BoneTree`（NumberField 折叠树），面部按同一套标记写成 `FaceTree`，
  冲突解决时以 `BoneTree` 为准，没有退回旧的 details/range。
- **坑**：`NumberField` 是「按下-抬起进入输入态」的 div，用坐标点会被属性栏滚动和底部时间轴挡住；
  测试改成合成 `PointerEvent`（并把 `setPointerCapture` 打空）进入输入态，再走真实键盘输入。
  另外打开子级 `<details>` 不够，根 details 关着时 input 拿不到焦点，必须先开根。
- **坑**：这个仓库的浏览器库是 puppeteer-core 的老接口，没有 `page.selectOption`，
  下拉要用 `page.select(selector, value)`；`page.mouse` 也没有 `dblclick`，双击用 `click(..., {clickCount:2})`。
- 单测 curve-view 30 条（面部通道列出、gaze 读取、零值不占位、面部切线可钉）；
  shell-anim 37 条（滑杆写帧、下拉出现「面部 嘴形」、拖面部关键帧改嘴形）。


## 2026-12-12 第十批：角色通道上时间轴

- 时间轴左侧多出「角色动作」组：一行一个**非零通道**（`channelsOf(anim.track)`），
  菱形落在 `t × FPS`。点行 → 曲线视图切到该通道（`anim.ch` 提升到状态，不再由 Curve 组件私藏）；
  点菱形 → 跳帧 + 选中该帧 + 切通道。
- 布局改了：原先 `.tl-lanes` 是 `absolute; overflow: hidden`，角色通道一多就被裁掉。
  现在 `.tl` 整体纵向滚动，`.tl-names/.tl-ruler` 用 `position: sticky` 贴住，
  两列才能一起滚、行高永远对齐。角色组放在相机组**上面**：默认视口里先看到动作。
- **坑**：`document.querySelector('.xxxx')?.click()` 找不到元素时静默什么都不做，
  断言会以「状态没变」的形式失败，看起来像功能坏了。测试先收集 `data-ch` 列表再挑存在的点。
- shell-anim 41 条（+4：列出角色通道、点行切曲线、点菱形跳帧选中、回切），全绿。


## 2026-12-12 第十一批：动作拼接，接缝就是过渡曲线

- `lib/stitch.js`：`joinTracks(a, b, {blend})` 把 b 接在 a 的**最后一帧**后面（不是 a.duration，
  尾部可能故意留白），b 的第一帧对齐到「接缝 + 过渡秒数」；接缝左端强制 `ease:'smooth'`，
  于是那段过渡和别的段一模一样 —— 曲线视图能拖它的切线，「过渡曲线」没有第二种实现。
- 姿势几乎一样时（`poseGap < 0.004`）只留 0.1s，否则角色会停住半秒再走；成片 `loop:false`。
- 面板：动作预览下加「接 [动作] / 过渡 0.35s / 拼到末尾」，`state/anim.js` 的 `appendAction`
  把选中态落到接缝那一帧（拼完第一件事就是看跨过去顺不顺）。
- **坑**：不能拿「动作预览」下拉当选段用 —— `animPick` 会 `dropTrack`（换预览动作 = 丢掉编辑），
  拼之前先选动作会把轨道清空，按钮走成「复制第一段」，表现为 121 帧的说话盖掉整条轨道。
  所以拼接用独立的下拉 `data-act="segment"`，与预览互不影响。这个行为本身也值得以后加确认。
- 测试：`stitch-test` 18 条（接缝时长/对齐/末值保留/同姿势只留 0.1s/首帧不在 0 也对齐）；
  shell-anim 49 条（+8：帧数、时长、选中接缝、smooth、不循环、新面部通道、接缝跨度 0.35s、拼接后继续动）。


## 2026-12-12 第十二批：接缝预演 + 逐段裁剪

- `joinTracks` 把每一处接缝记进 `track.seams`（时间点数组，多次拼接累积）。
  时间轴据此多出「接缝预演」一行：过渡段是一条可点的带子，点击进入**只循环这一段**的播放，
  再点一次退出并暂停。循环范围放在 App 的 `seamRef`，不改 `shot.range` —— 接缝预演不该污染成片范围。
- `lib/stitch.js` 加 `sliceTrack`：裁到 [from,to] 并重定到 0。边界上没有关键帧就用 `evaluateTrack`
  补一帧，否则截断处会直接跳到下一帧，看起来像「裁剪把动作剪坏」。`trimTrack` 给面板三档：整段/前半/后半。
- 面板多一行「取段」；`appendAction(anim,id,blend,trim)` 先取段再拼。
- **坑**：接缝带点下之后播放立刻开始推进，断言「frame === 接缝帧」会偶发差 6 帧（250ms 的等待里已经走了）。
  改成断言 `loop.from === 接缝帧` 且当前帧在区间内。
- **已知边界**：`seams` 不会跟着关键帧重定时（在时间轴上拖菱形后带子会偏）。目前只影响高亮位置，
  不影响数据；以后要么在 moveKeyTo 里同步 seams，要么按「接缝下一帧」重新推导跨度。
- 测试：`stitch-test` 29 条（取段边界/重定/接缝累积）；shell-anim 55 条（+6：带子存在、点带子播放、
  区间内循环、再点退出、前半段只接 3 秒、第二条接缝）。


## 2026-12-12 第十三批：接缝跟着帧走，拖动改过渡长度

- 接缝不再是独立的时间数组，而是**标在关键帧上**（`key.seam = true`）：帧被移动、增删，
  标记跟着走，带子不会飘。`seamTimes(track)` 扫一遍就是全部接缝。
  （上一批记的「seams 不会跟着重定时」这条边界就此消掉；`track.seams` 字段已移除。）
- `retimeSeam(track, t, gap)`：把接缝之后的帧整体平移，过渡变长/变短但后续每段节奏不变。
  下限 0.05s、上限 2s；只挪下一帧会把下一段拉长，所以必须整体平移。
- 时间轴带子：点击循环预演，左右拖动改过渡长度。**以「按下点对应的帧」为基准**，
  不是以带子起点 —— 从带子中间抓起来时，第一下移动会把过渡瞬间缩短（实测 0.35 → 0.20）。
- 测试：stitch-test 35 条（+6 接缝标记/重定时平移/下限）；shell-anim 58 条
  （+3 拖动拉长、接缝仍在原帧、时长变长）。


## 2026-12-12 第十四批：角色关键帧在时间轴上能拖

- `editor.moveKeyTime(track,i,t)`：夹在左右邻居之间（各留 0.01s），
  越过邻居会让排序和「第 i 帧」这个引用一起失效。值、ease、`seam` 标记全部原样跟着走。
- 时间轴的菱形从「只能点」变成「点选 + 左右拖改时间」，拖动时播放头跟着这一帧走，
  和相机关键帧的手感一致。`animMoveKey` 只写时间，不动值。
- 没有新建第二条拖动实现：相机键的拖动逻辑和它并排，但状态各归各的（`shot.keys` vs `anim.track`）。
- **坑**：`App.jsx` 里已经有 `moveKey`（相机用），同名导入直接构建失败；
  状态层的叫 `moveAnimKey`，命名上把两者分开。
- 测试：stitch-test 41 条（+6：挪后、标记跟随、值不变、左右邻居夹紧、没动返回原对象）；
  shell-anim 61 条（+3：拖改时间、接缝标记跟随、拖完选中）。


## 2026-12-12 第十五批：动画编辑的撤销 / 重做

- 复用 `lib/history.js`（world 页在用）：每次「轨道被换掉」存一份 before 快照。
  动画这边存的是**整份 anim 状态**（action/track/sel/ch 一起回退），所以撤销一次，
  选中的帧和通道也跟着回到当时，不会出现「值回去了、选中的还是新帧」。
- `App` 加 `animHist`；所有编辑入口统一走 `applyAnim(fn, key)`：在 `setAnimState` 的 updater 里
  `record(prev, key)`。选帧、选通道不入栈 —— 只是看，不是改。
- 合并按 key：同一手势连续写只保留最早的 before。数值字段靠 `NumberField.onEnd`（抬起/提交）
  断组；曲线拖动改成**每次按下生成一个 gid**（`curve-value:<gid>`），不再依赖 pointerup，
  一次拖动 = 一个 key = 一步撤销。
- 快捷键 `Ctrl/Cmd+Z` 撤销、`+Shift` 重做；时间轴头部两个按钮同一套函数。
- **坑 1**：`Shift+Z` 的 `e.key` 是 `'Z'`（大写），只判 `k === 'z'` 时重做永远不触发。
  统一把单字符 key 归一成小写再比。
- **坑 2**：曲线拖动时 canvas 上会收到多余的 `pointerup`（合成事件/重渲染都有），
  如果拿它当手势结束，会把一次拖动拆成两、三步撤销（实测撤销后停在中间值 0.591）。
  改为 gid 分组、曲线不再走 `endGesture`；`pointerup` 只清 `drag.current`。
- **坑 3**：窄面板上相邻关键帧只差不到 1px（121 帧塞进 227px），
  点「第 96 帧」的像素实际命中的是第 91 帧。测试改为按下后读 `__anim().sel` 拿到真正抓住的帧，
  再围绕它断言，而不是假设点击的 i 就是命中的 i。
- 测试：shell-anim 68 条（+7：有可撤销步骤、撤销栈减一、Ctrl+Z 撤第二次拼接、
  Ctrl+Shift+Z 重做、拖动改值、拖动一次=一步撤销、拖动只消耗一步），全绿；
  node 27 组、gpu 15 组全绿。


## 2026-12-12 第十六批：曲线视图缩放 / 平移

- `layoutChannel(track,bone,axis,w,h,view)` 多一个视窗参数 `[t0,t1]`：`toX/xToT` 都按视窗换算，
  不传就是整条轨道（旧调用与单测不受影响）。**值域仍按整条轨道算** —— 否则放大时曲线会上下跳，
  用户会以为值变了。
- 放大后按比例加密采样（120 → 最多 720 点），否则 0.5 秒窗口里只剩 6 个点，曲线变折线。
- 交互：滚轮缩放（锚在光标下的时间）、Shift+滚轮平移、中键/Alt+左键拖平移；
  放大后提示条右侧出现「全览」。换通道自动回到全览。
- 只画视窗内的关键帧（视窗外的手柄会被夹到边缘，几十个圈叠成两列竖线）；
  手柄只画选中帧的 —— 一屏几十帧全画切线，曲线会被橙色圈淹没，而且点不中方块。
- 测试：curve-view-test 40 条（+9 视窗映射/值域稳定/缩放锚点/越界夹紧）；
  shell-anim 71 条（+3 滚轮放大、Shift 滚轮平移、全览复位），全绿。


## 2026-12-12 第十七批：多选关键帧（Shift 点选 / 框选 / 批量拖值 / 批量删）

- 状态里加 `multi: number[]`：`sel` 还是「主帧」（属性栏读它），`multi` 是整组。
  选择本身不进撤销栈，但快照带着它 —— 撤销一次，选中的那一组也一起回来。
- `pickKey(i, additive)`：Shift 点选切换去留；`pickKeys(idxs, additive)`：框选并集。
  时间轴菱形也吃 Shift 点选，被选中的帧描一圈高亮（所有通道行同步，因为索引是同一帧）。
- 曲线空白处按下 = 框选（以前这里什么都不做）；拖动时画虚线矩形，抬起时把矩形内的帧交给
  `onPickMany`。Shift 框选是追加。
- 拖动整组：按在任意一个已选帧上，纵向拖动把 `Δ` 加到组里每一帧，
  `setValueMany` 逐帧夹在通道值域内 —— 不是把第一帧的值复制给所有人。
  一次拖动仍然只有一个 gid，撤销一步回整组。
- Delete：选中多帧时一次 `deleteKeys(anim, [...])`，**先算集合再删**，
  不能在循环里逐帧删（删第一帧后后面的索引全错位）。只剩一帧时仍然拒绝删空。
- **坑 1**：`if (!hit) return;` 是上一版「点空白不做事」的早退，加了框选后它把整条空白路径
  全部吃掉 —— 表现为按住空白拖半天没有任何反应，且不报错。空分支要放在早退之前。
- **坑 2**：给时间轴相机通道也套了 `anim.multi.includes(i)`，那层循环变量是 `k.f` 不是 `i`，
  整个外壳白屏（页面错误 `i is not defined`）。角色通道和相机通道是两套循环，别一把替换。
- 测试：`anim-multi-test` 17 条（选择/并集/批量删/批量改值/夹紧/复制重置）；
  shell-anim 77 条（+6：Shift 点选两帧、拖一帧带动整组、框选、一次删整组、批量删撤销、无页面异常）。


## 2026-12-12 第十八批：多选整组在时间轴上平移

- `moveAnimKeys(anim, idxs, dt)`：整组同加一个 `Δt`，**间距不变**。
  夹的是整组的位移，不是每一帧各自夹：左不过 0 和左侧未选中的邻居，
  右不过时长和右侧未选中的邻居；不连续的多选（0、2、4 帧）也按同一 `Δt` 走。
- 时间轴：按在已选中的菱形上拖 = 整组移动；按在未选中的菱形上先清空选择再拖单帧。
  `Shift` 点菱形只改选择，不开始拖动 —— 否则想加选会顺手把那一帧挪走。
- 拖动位移按像素折算成帧（`Δx / 行宽 × 可视帧数`），不再把指针位置绝对映射成时间：
  鼠标按在菱形边缘时，旧写法第一下会跳到指针处。
- 拖动中整组菱形一起亮 `dragging`；播放头跟主帧；一次拖动一个 gid，撤销一步回整组。
- 测试：anim-multi-test 24 条（+7 整组 Δ/间距/左右夹紧/不连续/Δ=0）；
  shell-anim 79 条（+2：拖一帧带动整组时间、整组平移一步撤销），全绿。


## 2026-12-12 第十九批：整组关键帧复制 / 粘贴

- `editor.copyKeys(track, idxs)`：复制**整帧**（pose、face、ease、切线），
  相对时间以组内第一帧为 0；`pasteKeys(track, clip, at)` 按 `at + dt` 落点。
  粘到已有帧（±0.006s）整帧覆盖但保留它的 `t` 与 `seam` 标记，空位就插进去并调整索引。
- 整组超出轨道时把**整组前移**贴上末尾（`base = min(at, duration - span)`），
  不是逐帧夹到 `duration` —— 后者会把后面的帧全叠在最后一帧上。
- 状态层 `copyAnimKeys/pasteAnimKeys`：没多选就复制主帧；粘完选中新落的一组。
  剪贴板放在 `App` 的 `animClip` ref（不写系统剪贴板：整帧 JSON 粘到别处没有意义）。
- 入口：`Ctrl+C / Ctrl+V`，动画面板「复制帧 / 粘贴帧」两个按钮。
- 顺手补了一个交互：在曲线空白处**点一下**（没有拖出矩形）现在会清空多选。
  以前没有清空选择的手势，框选一大片后只能靠点某一帧重来。
- **坑**：测试里点「已选中的帧」不会改选择（那会开始整组拖动），
  想精确选两帧必须先点空白清空；这也是上面那个交互补丁的由来。
- 测试：anim-multi-test 34 条（+10 复制整帧/相对时间/空位插入/末尾前移/覆盖保留接缝）；
  shell-anim 82 条（+3：Ctrl+C、Ctrl+V 粘到播放头、粘贴一步撤销），全绿。


## 2026-12-12 第二十批：时间轴框选关键帧

- 帧尺上拖仍然是擦洗播放头；轨道空白里拖才是框选 —— 这是两条不同的路径，
  以前整块 `.tl-track` 共用一个 `dataset.drag`，加框选会把擦洗吃掉。
- 框选矩形覆盖多行时按**索引并集**选中（同一个 `i` 在多条通道行上重复出现），
  抬起后 `animPickKeys(ids, shift)`；Shift 框选是追加。点一下空白（没拖出矩形）清空多选。
- 关键帧/接缝自己 `stopPropagation`，所以在菱形上拖还是改时间，不会变成框选。
- 覆盖层 `.tl-marq` 是绝对定位的虚线框，`pointer-events: none`；轨道区光标改回默认，
  帧尺保留 `ew-resize`。
- 坑：框选按 DOM 里菱形的 `getBoundingClientRect()` 取中心点，而不是用帧号反算 x ——
  菱形首尾被 `clamp` 到 5px，反算会在边界上差一格。
- 测试：shell-anim 84 条（+2：空白拖框选到一组、点空白清空），全绿。


## 2026-12-12 第二十一批：多选整组数值偏移输入

- 动画面板在 `multi.length > 1` 时多一行「整组 N · 通道名 · Δ」：
  字段拖多少，就把增量实时加到**每一帧**上（`setValueMany`），不是只改主帧。
- 字段的值是「本次手势累计 Δ」：`onChange(v)` 用 `v - applied` 得到增量，
  `onEnd` 把显示清零并重置基准。这样拖动时能实时预览，松手后又回到 0 等下一次。
  所有增量同一个 key（`multi-field`），`NumberField.onEnd` 断组，撤销一步回整组。
- 通道跟着曲线视图当前看的那条走（`anim.ch`），换通道自动清零；
  没多选时整行不出现，不会占面板空间。
- **坑**：`NumberField.onEnd` 不带值，闭包里读 `value` 在「输入框回车提交」那一下还是旧值。
  所以增量必须在 `onChange` 里算，`onEnd` 只负责重置基准，不能反过来。
- 测试：shell-anim 86 条（+2：Δ 字段拖动加到每一帧、一次撤销回整组），全绿。


## 2026-12-11 第二十二批：Dissociate 眼位修复（睫毛行不是虹膜）

- 现象：切到编辑器布局后角色脸上出现两条黑横条 + 白方块，像「眉毛被换成了手画的眼睛」。
  录屏核对：18–19 秒点「布局」只是把镜头从世界背/侧后转到正面，问题不是布局改皮肤，
  而是编辑器每帧传 `face` 后，原本就错的眼屏被正面暴露出来。
- 根因：`findEyeRow` 按「脸区暗像素最多的行」找眼睛，命中的是 Dissociate 的
  `v=12` 睫毛/眼线（138,93,112），不是虹膜。`eraseIris` 把睫毛擦掉，3D 虹膜又按
  睫毛色采样，最后只剩黑条；眼屏中心还在 v12，把睫毛整行盖住。
- 修复：`face.js` 改为先找「有眼白的眼带」，再找虹膜列；Dissociate 命中
  `eye=(8,13,8,2)`、`iris=(10,13,1,2)`，睫毛行 v12 原样保留；Steve 单行眼仍走旧路径。
  `eyePair.js` 按 `eyeRect/irisRect` 动态摆位，眼窝中心 u9.5/u13.5、虹膜静止位 u10/u13、
  `eyeY=26`；socket 改为空数组，不再在脸上铺纯色眼白；快门只盖 2×2 眼带。
- WebGPU：`setEyeGeometry` 允许空 socket（`size=max(36,0)`，不写 0 字节 buffer，
  n=0 时 draw 0 顶点），避免 `createBuffer({size:0})` 把整个眼屏建失败。
- 回归：新增 `scripts/eye-rig-test.mjs` 14 条（睫毛行不动、虹膜列擦成眼白、眼屏/虹膜中心、
  socket 为空、Steve 单行眼）；`brow-test` 眉位改 `row-1`。全量 `test-all --node` 33/33。
- 视觉：WebGL2 近景 `scripts/_face-close4.mjs` 复核，睫毛/眼线保留，v13..14 为淡粉虹膜 +
  深色竖瞳 + 高光，无白框；gaze 侧移、blink 闭合都正常。
- 待办：本地 WebGPU 实机复核（云端 headless 报 device lost）；WebGPU 空 socket 路径
  需要在真实设备上确认 `bgEye0` 正常创建。


## 2026-12-11 第二十三批：主脸改回 TNPmeme 的贴图眼睛

- 第二十二批把 TNPmeme 的 `buildEyePair()` 当成了主脸方案，实际它只是独立小场景的
  演示网格（8.6×12.6 的大眼白 + 黑瞳孔）。搬到 8×8 脸上就是两颗放大的黑眼珠，
  用户再次指出「眼睛还是自画」。
- 复核 TNPmeme `out_face.png` 与 `App.jsx`：主脸走的是 `eraseIris` + `paintFace` /
  `irisQuads`，虹膜是**皮肤原始像素**，睫毛行保留。`buildEyePair` 不在主脸路径。
- 修复：`scene.setSkin()` 不再建 `eyePair`，只建 `createFaceRig()`；`render()` 删除
  3D 眼屏绘制与 `eyes` 字段，脸部始终走 `paintFace`。`eyePair.js` 降级为可选实验，
  不再进主路径。
- 顺手修了一个真 bug：`paintFace` 的眨眼 `sweep()` 只盖 `row` 一行，Dissociate
  两行眼带会留下 y14 的虹膜；现在盖满 `row..row+eye.h-1`。
- 回归：`eye-rig-test` 16 条（+静帧逐像素一致、+闭眼无虹膜残留）；
  `test-all --node` 33/33。WebGL2 近景确认：无黑条、无白方块、睫毛行保留，
  闭眼整段眼带变眼皮色。
- 另修：虹膜横向夹在每只眼自己的 2 texel 眼窝（u9..10 / u13..14），纵向夹在眼带内；
  否则右眼往左看会画到鼻梁 u12，像第三只眼。
- 取舍：贴图路线只有整 texel 位移，gaze 会一格一格跳；亚像素要等后续把
  `irisQuads` 的纹理面板接进双后端，不能再拿 `buildEyePair` 顶。

## 2026-12-12 第二十四批：TNPmeme 式 decal 眼层 + 真机 WebGPU

- 主脸不再走整张 64×64 重绘：`faceLayers.js` 把虹膜、眼皮、睫毛拆成独立 quad，底图只烘嘴/眉。
- 虹膜从原皮肤 `u10/u13` 取 1×2 真像素；`gaze` 做 ±0.5 texel 横向、±0.275 纵向亚像素位移；闭眼时眼皮压满眼带，睫毛条只在闭眼出现。
- 眼层 z=4.530/4.531/4.532，位于头发外壳 4.52 外 0.01；GL2 绘制时加 polygon offset，避免体素侧壁插进眼窝。
- 面板：8×8 预览改为底图 + 真实虹膜 sprite 合成，青框标 2×2 眼窝；新增虹膜来源（原皮肤 / 镜像左眼）和虹膜加深。Dissociate 右眼原虹膜太接近眼白，默认改为镜像左眼 + 0.35 加深，避免“单眼坏掉”。
- 测试：`eye-rig-test` 25/25（含镜像 UV、加深 shade）；`test-all --node` 33/33。
- 真机 WebGPU（本地 Edge / Intel gen-12lp，2026-12-12）：`navigator.gpu` 可用，`faceDecalCount=12`，默认脸、镜像脸、闭眼三张截图均正常；控制台仅一个 404（无关资源）。
  截图：`D:/Workspace/01-Active/_mccam-eyecheck/out-webgpu-face.png`、`out-webgpu-mirror.png`、`out-webgpu-blink.png`，结果 `out-webgpu.json`。
- 仍需：WebGPU 面板预览滚动截图（当前视口只截到面板顶部）；右臂材质损坏要在同一组真机截图里复核。

## 2026-12-12 第二十五批：眼皮层级/默认虹膜/面板返工

- 用户反馈三条：默认镜像会让两眼方向看起来相反；睁眼时眼皮压在刘海/眉毛上；面板没有照 TNPmeme 排，不好用。
- 根因：`home = mode === 'merged' ? eyeY : lashY`，brow 模式从 `lashY=12` 起算，睁眼也生成 12→14 的 1 texel 眼皮，正好盖住眼窝上方；皮肤图里看起来就是一块米色方块压住刘海。
- 第一次修复把 `home` 改成 `eyeY=13`，解决了睁眼米色块，但破坏了 TNPmeme 的“眉毛下滑”：滑动时原睫毛行 12 没被盖住，出现双眉。
- 最终按 TNPmeme `lidQuads` 恢复 `home = mode === 'brow' ? lashY : eyeY`；`coverTop=home`，眼皮条从 `home` 实心压到 `lashTop`，正好盖掉让出的原睫毛/眉毛行。`merged` 模式才从眼窝顶起算，原眉不动。
- 默认改回 `irisMode:'skin'`、`irisDark:0`；镜像仍保留为手动选项，但右眼 UV 改成 `u11→u10` 水平翻转，避免镜像后高光反向。新增两条回归：左右眼同向、镜像不改变眼动方向。
- 面板从 `<details>` 改成 TNPmeme 式 section：① 视线、② 闭眼、③ 睫毛/眼皮、④ 虹膜；分段按钮替代 select，滑杆带 output；预览 168×168，仍用真实皮肤 sprite 合成。
- 测试：`eye-rig-test` 28 pass / 0 fail；`test-all --node` 33/33。
- 真机 WebGPU（本地 Edge / Intel gen-12lp，`a50137f`）：`backendName=webgpu`；强制睁眼 `faceDecalCount=12`（2 个虹膜 quad）；自动眨眼时 24；默认、镜像+0.8、闭眼三张截图正常，控制台仅一个无关 404。
  截图：`D:/Workspace/01-Active/_mccam-eyecheck/out-webgpu-default.png`、`out-webgpu-panel.png`、`out-webgpu-mirror.png`、`out-webgpu-blink.png`。
- 仍需：严格物理层级（虹膜也压到刘海下）会牺牲可读性，暂不做；右臂材质损坏另案。


## 2026-12-12 第二十六批：旧眉覆盖与面板预览同步

- 用户指出“眉毛下滑了，为什么还会有眉毛”。根因是重启 `brow` 起点后，半闭眼皮用半透明填充，旧睫毛行会透出来；且面板预览只画眼皮、不画下滑后的睫毛，预览与 3D 不一致。
- 修复：`faceLayers.js` 已按 `home=lashY` 生成实心眼皮条；`WorldApp.jsx` 面板预览同步改为实心眼皮从原睫毛行盖到 `lashTop`，再把原皮肤睫毛 sprite 画到 `lashTop`。
- 回归：`eye-rig-test` 29 pass；`test-all --node` 34/34。真机 WebGPU 半闭截图 `out-webgpu-half.png` 确认旧眉被浅色眼皮条盖住，深色睫毛下移，不再双眉。
- 提交：`db673f7 fix(face): cover the old brow row when lash slides`、`856b923 fix(face): cover old brow in the panel preview too`。
- 仍需：严格物理层级（虹膜也压到刘海下）会牺牲可读性，暂不做；面板 AtlasPicker（64×64 可拖拽选区/虹膜间距锁定）未做；右臂材质损坏另案。

## 2026-12-12 第二十七批：三层脸（脸皮孔 / 眼白 / 虹膜 / 眼皮）

- 用户指出“眼皮会在刘海上吗”“TNPmeme 的脸是眼白→虹膜→脸皮挖孔三层”。根因是眼层放在头发外壳 4.52 之外（4.53），层级反了：眼皮/虹膜永远压刘海。
- 改为 TNPmeme 顺序：脸皮在 `paintFaceBase(...,{holeEyes:true})` 把 2×2 眼窝 alpha 清 0；眼白 `4.010`、虹膜 `4.020`、眼皮 `4.030`、睫毛 `4.040`，全部在脸皮 4.0 和头发壳 4.52 之间。
- 眼白从原皮肤眼窝左侧真像素采样（Dissociate 取 u9.5），虹膜仍取 u10/u13 的 1×2；新增 `irisAlign`（±0.5 texel）把虹膜静止位放到眼窝中心，视线仍独立。
- GL2 去掉 decal 的临时 `DEPTH_TEST` 关闭和 polygon offset，恢复正常深度；WebGPU 沿用 `pipeChar` + decal bind group，`faceDecalCount` 睁眼 24 顶点（2 眼白 + 2 虹膜）。
- 面板 ④ 新增“对齐”滑杆；② 新增“写入当前关键帧”，把 gazeX/gazeY/blinkL/blinkR 写进选中关键帧（`setFace` ×4），不偷改整条轨。
- 回归：`eye-rig-test` 29 pass / 0 fail（索引按新增眼白 quad 更新）；真机 WebGPU 睁眼/闭眼截图 `three-open.png`、`three-blink.png`，闭眼时眼皮/睫毛被刘海正确遮挡。
- 仍需：TNPmeme 的 64×64 AtlasPicker（可拖拽眼睛/虹膜选区、间距锁定）未搬；右臂材质损坏另案。

## 2026-12-12 第二十八批：TNPmeme AtlasPicker / 虹膜间距 / 手臂箱体

- 面板搬入 `src/components/AtlasPicker.jsx`：64×64 原皮肤图集、8px 网格、蓝框眼睛区域 / 红框虹膜区域，拖拽后直接改 `faceRig.eye` / `faceRig.iris`，3D 眼层和预览下一帧热更新；不重铺底图，不重建角色。
- `faceLayers` 按 TNPmeme `eyesOf` 泛化：眼窝宽 = max(虹膜宽+1, 2)，右眼窝按 `23-(x+w-1)` 镜像；虹膜 base 改到真实虹膜中心（左 10.5 / 右 13.5），不再用眼窝中心，避免两眼各向外偏半格。
- 新增虹膜间距锁定：默认锁定原皮肤间距；解锁后 `irisGap` 0..2 texel，两眼虹膜各向外让 gap/2，眼窝/脸皮孔不动。
- `paintFaceBase` 的眼窝孔按虹膜宽度泛化，2×2 默认不变；AtlasPicker 把虹膜拖成 2 宽时孔自动变 3 宽。
- 右臂/左臂箱体从 `[-7,-3]/[3,7]` 修正为 TNPmeme/原版 `[-8,-4]/[4,8]`，腿 `[-4,0]/[0,4]`；之前臂盒向躯干内缩 1 格，和 body 共面重叠，右臂看起来像材质损坏。
- 回归：`eye-rig-test` 33 pass / 0 fail（新增间距锁定、2 texel 虹膜）；`test-all --node` 34/35，唯一 `hole-test` 失败是本地缺 `ffmpeg`，不是代码失败。`npm run build` 通过。
- 本地 WebGPU 截图：`atlas-panel.png`（面板 + 图集 + 实时眼层）、`atlas-only.png`（蓝/红框）、`atlas-drag.png`（拖成 2×2 后孔变 12 格）、`atlas-gap.png`（解锁间距）、`char-full.png`（手臂箱体修正后）。

## 2026-12-12 第二十九批：真正接入 TNPmeme 的 lidQuads / irisQuads

- 前二十八批里的 `faceLayers.js` 是“按 TNPmeme 结构重写”，不是代码复用；用户追问后审计确认：`AtlasPicker` 是逐行搬的，但 `lid.js` 只有公式同源，`eyeModel.js/eyepair.js/eyeTrack.js` 没进主路径。
- 新增 `src/lib/tnpLid.js`：直接从 `TNPmeme/src/lib/lid.js` 搬 `eyesOf / autoLid / autoLash / lashStrip / lidQuads / irisOffsets / irisQuads`。唯一改动是顶点第 7 分量：TNPmeme 的固定 `1`（头）换成 MCCS 的 `BONE_INDEX.head`。
- `src/lib/faceLayers.js` 改成适配器：眼白仍由 MCCS 补（TNPmeme 没有单独 sclera quad）；虹膜几何来自 `irisQuads`，眼皮/睫毛几何来自 `lidQuads`；只重映射 decal UV、z 层级和单眼偏移，不再自己写眼皮/虹膜公式。
- 适配细节：虹膜/睫毛在 TNPmeme 里是独立小贴图，UV 0..0.5/0.5..1；MCCS 统一用 64×64 decal，所以 `remapIris/remapLash` 把 UV 换到原皮肤 atlas。睁眼那只眼不重复画 `lidQuads` 的 lash（底图已有原睫毛），闭眼才出现。
- 回归：`eye-rig-test` 33 pass / 0 fail；`test-all --node` 37/38，唯一 `hole-test` 失败仍是本地缺 `ffmpeg`；`npm run build` 通过。
- 仍需：真机/本地 WebGPU 的睁眼/闭眼近景需按新实现重截并让用户验收；`eyeModel.js` 的 3D 眼珠/肌肉仍未接主路径。

## 2026-12-12 第三十批：删除高光瞳孔，TNPmeme 真实虹膜回到主路径

- 删除上一版遗留的 `holeEyes` 挖孔、独立眼白 quad、瞳孔/高光 quad 与 4 像素 decal 写入；这些是用户反复否决的“手画眼/黑瞳孔”。
- `createFaceRig` 的 `eraseIris` 负责把虹膜列填成 `sampleSclera`；虹膜改由 decal `x=4` 起的真实皮肤像素块提供，`remapIris` 采这块，不再采已被擦掉的底图。
- `buildFaceLayers` 睁眼 12 顶点（2 个 `irisQuads`），半闭 36 顶点（虹膜 + lid + lash），全部来自 `tnpLid.js`；MCCS 只重映射 UV/z/骨索引。
- z 层级：`Z_IRIS=4.440`、`Z_LID=4.450`、`Z_LASH=4.460`，位于脸面后、头发壳 4.52 前；`4.6` 会让眼层压住刘海，已废弃。
- `updateDecalIris` 改为整张 64×64 上传（避免小块 `bytesPerRow` 对齐丢像素），并用 `irisKey` 缓存，换皮肤/改选区才重传；`updateDecalLid` 仍在 `(0,0)` 写 1×1 眼皮色。
- 回归：`eye-rig-test` 35 pass / 0 fail；`test-all --node` 38/39（`hole-test` 本地缺 `ffmpeg`）。
- 视觉：`face-zoom.png` 能看到皮肤自带的 1×2 虹膜（左 u10 / 右 u13），闭眼 `three-blink.png` 眼皮在刘海下；不再有高光/黑瞳孔。

## 2026-12-12 第三十一批：弯折肢体细分与朝向复核

- 用户反馈“角色前后是反的”“四肢弯折像断掉，不是圆弧”。朝向：`controller` 已用 `π + az` 把模型正面对齐镜头前向；`mat.trs` 的 `+z` 与相机 `az` 公式复核一致，编辑器 `yaw=0` 正对 `az=0` 的相机。
- 弯折根因：四肢是一整个盒子，基础层每条竖直边只有上/下两个顶点。着色器即使做 `smoothstep`，下半段也没有中间顶点，侧壁只能保持直边形成 L 形硬拐。
- 修复：`charGeom` 对四肢的 front/back/left/right 面按 y 分带，折点以下逐格、折点以上每 3 格铺顶点；UV 按行线性插值，删除折点 `by±0.02` 的补面 quad。
- 着色器过渡半径从 2 格扩到整段下半肢（臂 4 格、腿 6 格），让掌/脚处到达全角；两端 `WGSL_CHAR` 和 GL2 `VS_CHAR` 同步。
- 回归：`npm run test:node` 39/39 通过。本地 WebGL2 单臂 1.55 rad 弯折截图确认肘部为连续弧面、无空腔；本机 Intel 核显未启 WebGPU，走 WebGL2 验证。
- 仍需：真机 WebGPU 截图复验；面层眼睛仍被原皮肤刘海遮住大部分，按用户“不要自画眼”原则保持皮肤像素，不改图层顺序。
- 云端 WebGL2/SwiftShader 复验（`out/gl2-front.png`、`out/gl2-bend-arm.png`、`out/gl2-bend-leg.png`）：单臂 1.55 rad 与单腿 0.9 rad 的折点都是连续弧面，无空腔/断面；正面双臂材质完整，3/4 视角的粉色列来自头侧长发与躯干侧面遮挡，不是右臂 UV 采样。

## 2026-12-12 第三十二批：WebGPU 真机恢复（重复 uniform 修复）

- 真机 `?gpu=webgpu` 之前一直静默回落 WebGL2。根因是 `WGSL_BREAK` 在 `${U_STRUCT}` 之后又手写了一次 `@group(0) @binding(0) var<uniform> u: U;`，而 `U_STRUCT` 已自带这条声明，设备报 `WGSL 32: redeclaration of 'u'`，整个后端创建失败。
- 修复：删掉 `WGSL_BREAK` 里的重复声明；`wgsl-layout-test` 新增静态断言“全文件只允许一条 `var<uniform> u: U;`”，避免以后复制 shader 时再犯。
- 真机复验（本地 Edge 159 / Intel Iris Xe gen-12lp，`--enable-unsafe-webgpu`）：`__backend().name === 'webgpu'`，MSAA 4×，角色场景稳定 238–240 fps，控制台无 WGSL/设备错误。
- 视觉：`wgpu-bend-arm.png`、`wgpu-bend-leg.png` 的折点与 WebGL2 一致，为连续弧面；`wgpu-face-open.png` / `wgpu-face-blink.png` 验证 WebGPU 下 decal 虹膜、眼皮与眨眼路径正常，没有底板回退或眼层丢失。
- 同日发现本地 Vite dev 下世界载入报 `Offset is outside the bounds of the DataView`：`entities/r.x.z.mca` 不存在时 dev server 回落 `index.html` 200，`loadEntityRegion` 把它当 region 解析。按 `content-type: text/html` 识别假响应并返回 null；修复后两个后端都载入 65 区块 / 182,171 面。
- 完整世界 WebGPU 截图 `wgpu-world2.png`：WebGPU 191 fps、地形/花草/光照/角色/云全部正常，控制台无错。`vram 47.2MB`。
- 仍需：WebGPU 下全量动作/导出回归；面层仍严格使用皮肤原像素（刘海遮挡属于皮肤本身，不改成自绘眼）。


## 2026-12-12 第三十三批：WebGPU 动作与导出回归（画布捕获全黑修复）

- 动作回归：本地 WebGPU 下逐个跑 `wave / jump / point / clap / tilt / strut`，`__poseNow()` 的 head/body/arm 通道均有预期变化（挥手走 `rz=-2.42`，点头/环视走 `head.ry`，跳/走有 `rarm/larm.rx` 与 `bend`），浏览器控制台无错误；`wgpu-act-wave-1_4.png`、`wgpu-act-jump-0_8.png` 为抽帧。
- 导出回归发现真问题：`__encodeShort(0.5,30)` 只产出 1690 B 的 MP4，能解码但全黑。探针确认 WebGPU 画布的 `drawImage / createImageBitmap / VideoFrame` 都取到 0 亮度，而同一画布的 `toDataURL / toBlob` 正常（PNG 288 KB、平均亮度 98.55）。这是 Chromium 的 WebGPU 画布捕获路径差异，不是编码器或 muxer 坏。
- 修复：`encodeCanvas` 在 `blit` 时先做一次 32×24 探针；直接 `drawImage` 全黑、而 `toDataURL` 有内容时，逐帧走 `toBlob('image/png') → createImageBitmap → 2D canvas`，再进 `VideoFrame`。正常浏览器仍走零拷贝 `drawImage`，不付额外代价。
- 修复后同一 `__encodeShort(0.5,30)`：198,105 B / 15 帧 / 1.43 s；浏览器解码校验 1280×960、0.5 s、首帧平均亮度 137，不再是空片。
- 完整成片：`__exportB64()` 在 `wave` 轨上导出 4.0 s、4,447,411 B、14.3 s；抽 0.2/1.5/3.0/4.5 s 四帧平均亮度 123.5/121.1/115.1/117.1，画面为世界 + 挥手角色，无 UI、无黑帧。
- 新增 `scripts/webgpu-export-check.mjs` 与 `npm run test:webgpu-export`：检查后端确为 webgpu、文件 >50 KB、解码分辨率/时长/亮度，防止“静默导出空片”回归。
- `npm run test:node` 仍为 38/40；失败项是本机缺 `ffmpeg` 的 `hole-test` 与缺 `unzip` 的 `hud-compose`，非代码失败。
- 仍需：WebGPU 下洋葱皮/关键帧/面部眨眼与视线组合的逐项截图验收；弯折半径参数化。

## 2026-12-12 第三十四批：换动作交叉淡化 + 拼接接缝相位重叠

- 用户给出 BBS Next（`LingFengCW/Blockbuster-Studio-Next`）作为动作/过渡参考。读完 `EVAL_SYSTEM.md`、`TRACKS_AND_FX.md`、`ActionGroup.java`、`GroupTransitionRuntime.java`、`Envelope.java` 后确认：BBS 没有现成的单轨混合器，可借的是「片段权重 + 重叠 + 过渡曲线」语义，不是照搬 Rhino 状态机。本批只补预览换动作与单轨拼接，不引入脚本状态机。
- 换动作：新增 `src/lib/transition.js`（`evalAction/blendPose/blendFace/transitionWeight`），`anim.pickAction` 保留旧 `{action,track}` 与切换时刻，`poseFor` 在新旧动作之间按 smoothstep 权重混合。播放中切换走 0.35s 淡化，暂停时强制硬切（权重按帧推进，钉在同一帧会停在旧动作）；`App.poseRef` 在 `act==='idle'` 且有 `transition` 时也锁帧计时，否则切回待机会被真实时钟直接推到终点。
- 过渡结束自动清理：`App.pruneTransition` 在 `setFrame` 与播放 tick 里摘掉已完成的 transition，不写撤销历史；`pickAction` 已切到新动作，旧动作不再每帧求值。
- 拼接：`joinTracks` 从「A 定格 → B 第一帧在 base+gap」改为「B 的相位从 base 开始走，接缝末帧取 B 在 gap 秒处的姿势」。B 在过渡段内的零散关键帧不单独落轨，避免接缝带被中间帧压窄；`fadeEnd` 合成帧保证 B 不会停着等过渡。接缝跨度仍是面板的过渡秒数，`retimeSeam`/接缝预演/多选关键帧路径不变。
- 回归：新增 `scripts/transition-test.mjs`（25 条，权重端点/姿势与面部混合/暂停硬切/轨道切内置动作）与 `scripts/transition-gpu.mjs`（15 条，真实渲染循环里验证播放中换动作、切回待机、过渡自动清理、导出同帧也走过渡；`out/reg-t6/transition-mid.png` 为中间帧截图）。`stitch-test` 42 pass，新增「过渡末帧 = B 在 0.35s 的求值」「接缝末帧不是 B 第一帧」「时长按重叠计」；`shell-anim` 86 pass（含接缝带/拖动/裁剪/复制粘贴）。`npm run test:node` 41/41。
- 修正测试环境：`shell-anim` 的 Ctrl+C/V 只在「动画」工作区生效，补了切工作区；`test-all` 登记 `transition-test` 与 `transition-gpu`。
- 世界页也接了同一套短过渡：播放中换动作从切换瞬间快照淡入 0.3s，暂停/拖动/换自定义轨道仍硬切，`__action()` 保持硬切不污染既有夹具；新增 `scripts/transition-world.mjs`（7 条）。
- 补丁二：连续换动作时，新过渡以切换瞬间的混合姿势为起点（`fromPose/fromFace`），不会从上一个新动作的第一帧重新跳一次；`transition-test` 25 pass。
- 补丁：接缝帧上存一份去元数据的 B 源关键帧（`seamB`），`retimeSeam` 在拖长/缩短过渡时按新 gap 重采样接缝末帧，B 的相位不会停在旧采样；`stitch-test` 45 pass。
- 仍需：云端 `navigator.gpu` 不可用，WebGPU 真机复验仍需本地 Edge；BBS 式状态机/脚本过渡未接。
