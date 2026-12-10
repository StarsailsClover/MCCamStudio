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
