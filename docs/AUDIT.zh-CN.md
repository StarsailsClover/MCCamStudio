# 项目完成度审计 · `26.2.0-alpha.58`

审计时间：2026-12-12 · 分支 `v26.1`（新外壳已合并）· 基线 `dad4e46`（alpha.25） · 版本 `26.2.0-alpha.58`

## 结论

统一外壳的 **八个工作区已经能一起跑**：布局 / 动画 / 渲染 / 物品 / 结构 / 实体 / 世界 / 界面。世界页已经换成原生 `WorldNative` 舞台，直接持有 `WorldScene`；曲线/轨道编辑在 `WorldTrack`，视频追踪、语音驱动、BVH 导入、结构粘贴与 30/60fps MP4 导出都在原生右栏；`/world.html` 与 `/item.html` 已停止支持，只留作冻结夹具。
按 `docs/MERGE-PLAN.zh-CN.md` 的 A→E 主线，**A–E 已全部完成**；新外壳已并入 `v26.1`，
当前整体完成度约 **97%**，剩余工作是主线新能力逐步搬进外壳与真机验收。

| 模块 | 完成度 | 状态 |
| --- | --- | --- |
| 统一外壳 / 布局 / 操作表 | 100% | 七工作区、区域拆分、F3、尺寸规范全绿 |
| 世界引擎（A + B） | 100% | 压缩资产、摄影棚、天空、云、光照、道具、水面 |
| 实体工作区（C） | 97% | 11 种实体卡 / 真骨架 / 片段 / AI / 8 材质盔甲 / 18 图案纹饰 / 皮革染色已原生；盔甲架、苦力怕、细臂玩家已补 |
| 物品工作区 | 98% | 预览 / 图标 / 资源包 + 完整 ItemStudio / CubeStudio 宿主；待原版实机验收 |
| 结构工作区 | 95% | 6 样本、缩略图、分组、批量图；无编辑能力（按设计） |
| 动画工作区 | 90% | 曲线 / 时间线 / 小地图 / 导出闭环 |
| 验收链 | 97% | 15 区断言（含动作轨道、盔甲纹饰、HUD 导出/动画、原生世界操控）+ 尺寸审计；动画居中 / 导出 RMSE 仍是 alpha.17 基线 |
| 发布 / 分支收口 | 94% | 已并入 `v26.1`（26.2.0-alpha.49），BVH / 60fps 已原生化，旧页已停止支持 |

## alpha.56 增量（本轮）

- **HUD 效果图标进外壳**：上游 41 个 `public/hud/mob_effect/**` 18×18 状态图标进入「界面」第五分类「效果」，与 572 个 GUI 资产同一搜索/预览/导出路径。
- **HUD 资源包 / 组合导出**：`src/hud/pack.js` 把选中资产或当前分类按 jar 内 `assets/minecraft/textures/gui/**` 路径写回 zip，九宫格/动画 `.mcmeta` 一并带上；`src/hud/compose.js` 输出 `mccs:hud-compose@1` 与 `mccs:hud-definition@1`。UI 右栏新增 4 个导出入口、4 个真实状态滑杆，动画资产从首帧改为按帧表循环。
- **原生世界操控**：`WorldNative` 在「进入操控」后挂 `attachPlayerController` / `Inventory` / `Hotbar`，舞台内可直接 WASD、鼠标锁定、挖掘/放置/攻击、1–9/滚轮换格；退出或切后端时 dispose，避免旧 scene 监听残留。`ui:assert` 验证 pad 挂载、W 键位移、9 格快捷栏与退出清理。
- **回归**：`npm run check` 15 区全绿；`hud:test` 新增 `hud-compose-test`（组合规则 / 槽位 / 九宫格定义 / zip 条目与 CRC）。
- **版本/截图**：`alpha.58`，HUD 7 张 + `world-play.png` 刷新；`alpha.55` 四张 HUD 图归档。

## 本轮 UI 跟进：其他线新增界面

- 盘点其他线的独立 UI：`src/item/ItemStudio.jsx`（1,243 行，含 CubeStudio / 方块状态 / 陶罐花纹 / 画笔 / 层片 / 作品库）、`src/struct/StructStudio.jsx`（209 行）、`src/entity/EntityStudio.js`（496 行）、`src/WorldApp.jsx`（2,153 行）。
- **物品工作区接完整编辑器**：顶栏“物品编辑 / 方块编辑”原样挂载 `ItemStudio` / `CubeStudio`，不再只有图标预览；样式用 `item-embed.css` 的 `@scope (.mccs-studio)` 隔离，独立页继续用 `item.css`。
- **首屏自动选中**：Cube 模式选石头，物品模式选钻石剑；目录、状态行、视口立即有内容，避免打开就是黑屏。
- **命令表接入**：`物品` 菜单 / F3 可搜“完整 ItemStudio”“CubeStudio”“返回物品预览”；`帮助 → 打开旧世界页` 已移除，旧页停止支持。
- **陶罐花纹**：`decorated_pot` 是 `special` 但有方块面，方块目录筛选补上 `catalog.blocks[id].faces` 条件；花纹下拉补深色控件样式，断言里真的切到 `blade`。
- **alpha.17 UI 组件**：F3 搜索加 Lucide 类别图标、键盘提示栏和 token 选中色；大纲漏斗改为真相机/物体过滤并加行内清除；`ui:assert` 由 12 区扩到 13 区。
- **alpha.17 增量**：`c02aac5` 悬挂牌文字随 16 档 22.5° 旋转；`29da302` 完整编辑器加附魔光效脉冲（UI 右栏开关，断言检查）；`4662eb0` 世界页改画原版太阳与八相月盘（iframe 内自动生效）；`ea32829` 骨架回到六根骨，动画 UI 的通道表仍是 Camera/Character，不受影响。
- **动作预览 / 动作轨道**：`4d12cc2` 给统一外壳加“动作预览”，`7384625` 让内置动作可复制成可编辑轨道。UI 用 `BoneTree` 取代浏览器原生 `<details>/<input type=range>`：6 组骨骼、每轴 20px、`NumberField` 拖动改选中帧；`ui:assert` 新增“动作轨道”，验证复制 `wave` 后 9 帧、6 组、曲线视图和状态行；时间线撤销/重做按钮按历史栈置灰；角色拖动按 gid 合并成一步；Shift 多选整组同 Δ 平移、多选计数、Delete 批量删帧与撤销恢复都进断言；曲线视图覆盖滚轮缩放/Shift 平移/全览和多选框选。截图 `docs/assets/anim-track.png`。
- **面部通道树**：`ccb7cac` 把闭眼、视线、嘴形、眉毛等 8 个面部通道并入可编辑轨道，UI 以 `FaceTree` 接在骨骼树下方，字段沿用 `NumberField`；`ui:assert` 动作轨道区检查 `.anim-face` 与 8 行；截图 `docs/assets/face-channels.png`。
- **曲线通道列表**：`Graph.jsx` 左侧新增 112px 通道区，4 行通道带颜色条、关键帧计数和 Eye/EyeOff 显隐；点行切换当前通道，隐藏当前通道会自动切到下一条可见通道。`ui:assert` 动画区新增列表宽度/行数/显隐按钮检查，截图 `docs/assets/anim.png`。
- **实体装备进统一外壳**：`EntityView` 移植 `ARMOR_PIECES` / `armorFaces` / `tintMask` / 皮革 overlay / `setGear`，新增 `uTint`；右栏装备区接 8 材质、18 图案、皮革染色，支持 `?armor=diamond&trim=gold&pattern=coast` 深链。僵尸/骷髅/玩家/尸壳/溺尸/流浪者/凋灵骷髅/盔甲架可穿，村民隐藏；盔甲架贴图已入库并进统一下拉。
- **世界原生化**：`WorldNative.jsx` 直接挂 `WorldScene`，舞台支持指针轨道、滚轮缩放、后端选择、半径载入、时刻/日夜、XYZ 传送、皮肤应用/上传、当前帧 PNG、结构粘贴、MP4 导出，以及视频追踪/语音驱动/说话点头；WebGPU 设备丢失自动回退 WebGL2。`WorldHost` 不再有 iframe，完整 WorldApp 只留右上角入口。`ui:assert` 世界区改为检查原生 scene、252px 右栏、舞台宽度、视频/语音入口和 8 个工具区；语音测试用合成 WAV 真解码出 5 个音节。
- **上游时间线 / 拼接跟进**：`c449b60` 的角色通道（角色动作 + 相机分组、点击行动态切曲线通道）和 `ba6dc20` 的“接 / 过渡 / 拼到末尾”与 `5f5e002` 的“取段 / 预览接缝”已随 rebase 进入外壳；`anim.png`、`anim-track.png`、`face-channels.png` 已重拍 alpha.24。
- **曲线视图**：`b0d613c` 给动作预览下方加按通道曲线，`28ea677` 支持双击空白插帧、选中后 Delete 删帧。UI 把 canvas 的硬编码蓝灰换成 `--c-*/--line/--sel-hi/--warn` token，`curve-wrap/curve-head` 采用 20px 行高；`ui:assert` 同时检查 `.curve` 与 `window.__curve().keys`。
- **上游 L4/L5 跟进**：`b64f8fe` 加入贴图帧动画与自发光，目前是渲染层能力、没有新增面板/控件；UI 侧只把版本对齐到 `alpha.22`，并把世界嵌入态变量显式对齐外壳 token，避免 iframe 里出现另一套灰阶。`ui-shot` 新增 `--load-world`，世界工作区截图会先在 iframe 里点「载入/重载」再拍真实场景。
- **曲线头部规范化**：补 `Spline` Lucide 图标、通道计数和图标化操作提示；`Graph` 的网格/零线/播放头/框选、`Timeline` 自动关键帧红点收进 `--graph-* / --red / --tx-3` token，避免同一套深色界面里再出现散落色值。
- **盔甲纹饰（物品）**：`ce1cf76` 的纹饰控件随完整 ItemStudio 自动进入外壳；`b485651` 把材料色收到 `shared/trim.js`，同材质走 darker 色板。断言选 `diamond_chestplate`，确认“盔甲纹饰”两个下拉与 `gold/coast`；截图 `docs/assets/armor-trim.png`。
- **旗帜图案回归**：`ce1cf76` 给 `Sampler.compose()` 插入了未定义的 `pal / LEVELS`，任何图案合成都会 `ReferenceError`，表现是状态行不再更新、布面仍白/灰。已恢复 `compose()` 只做 tint；8 段调色板只走 `overlay()`。这是 UI 跟进里必须修的引擎回归，否则纹饰提交会连带打坏旗帜/陶罐。
- **实体盔甲统一 UI**：已完成 `setGear` / `armorFaces` / `tintMask` / 皮革 overlay 移植；统一实体右栏可直接换材质、纹饰和染皮。
- **旗帜图案**：`bf61e05` 给 ItemStudio 加了 44 张旗帜花纹和 20×40 布面；`456eca0` 又把旗帜切到全分辨率 quad，布面不再被 16³ 裁切；断言会切到 `red + creeper` 并检查「全分辨率」；告示牌还会写入 4 行文字并确认文字层；全分辨率时体素工具置灰，厚度滑杆禁用。**已修**：全分辨率旗帜的「图案颜色」现在会对图案蒙版乘 RGB（之前只改状态、布面仍是白/灰）；告示牌文字改色/改字会让 `sign__text_front/back` 的 Sampler 缓存失效并重传。alpha.13 把 CJK 字距改到 11px（对齐位图拉丁 8px 视觉高度），并补齐正面/背面、普通/悬挂告示牌文字；UI 现在是两个 textarea + 两套颜色/发光。alpha.15 烘了悬挂牌全部 22.5° 旋转姿态；alpha.17 的 `c02aac5` 让文字层随板面旋转，UI 已撤掉 `rotation>0` 的说明和输入框门控，正/背文字在任意档位都可编辑。洋葱皮预设改为 1/3/6/12 帧、默认 3 帧并记在 localStorage（旧世界页 iframe 内自动生效）。
- **世界工作区（原生）**：顶栏第七页签“世界”挂 `WorldNative`，舞台直接持 `WorldScene`；BVH 导入、视频追踪、语音驱动、60fps 导出都在原生右栏，旧 WorldApp 已停止支持，只作冻结夹具，不再用 iframe，也不再提供入口。
- **原生 BVH 导入**：右栏“动作”区接 `parseBVH()` + `retarget()`，上传 `.bvh` 后直接生成六骨轨道并打开 `WorldTrack`；`ui:assert` 真实上传 `wave.bvh` 并检查轨道打开、帧数 ≥2；截图 `docs/assets/world-bvh.png`。
- **世界载入回归**：`a4c2948` 的月相取样在 `WorldScene.load()` 里引用了构造器作用域的 `q`，整页抛 `q is not defined`，表现是 65 区块一个都不载入。改成就地 `new URLSearchParams(location.search)`，世界恢复 65 区块 / 182,171 面；`world-workspace.png`、`world-track.png` 重拍。
- **HUDStudio 资产工作区**：第八工作区「界面」落地 `HudStudio`，直接消费上游 H1 的 `public/hud/assets.json`：572 PNG / 55 mcmeta / 48 九宫格，按 HUD 84 / 容器 155 / 控件 135 / 其他 198 分类；29 条人工命名按 jar source 对齐，其余回退文件名。中间为像素级棋盘/深/浅底整数倍预览，右侧展示九宫格/动画元数据、属性检查器和快捷栏组合。`ui:assert` 覆盖 4 分类、≥80 行、236/286 双栏、364px 预览、inventory 46 槽与 generic_54 90 槽/444px 裁切高度，以及 hopper/beacon/villager/blast_furnace/shulker_box 的槽位数与可见尺寸；截图 `docs/assets/hud.png` / `hud-container.png` / `hud-villager.png`（alpha.54）。
- **TNPmeme 面部图集选择器（未接外壳）**：上游 `AtlasPicker` 只挂在旧 `WorldApp` 的 `.atlas-block`；统一实体工作区还没有面部眼层 rig，暂不硬接，已在 `docs/UI-INVENTORY.zh-CN.md` 标为待办。
- **alpha.49 截图批次**：24 张界面截图重拍到 `26.2.0-alpha.49`，覆盖上游眼层/面部面板、头颅方块实体、世界雾与伪造存档、马铠与操控角色；`archive/alpha.48/` 保存上一批。`hud.png` / `hud-container.png` / `hud-villager.png` 已随容器族合并刷新到 `alpha.54`，其余 24 张尚未全量重拍。
- **验收**：`ui:assert` 新增“内嵌编辑器”（宿主、目录行、标题、自动选中、画布像素、右栏宽、返回预览卸载、陶罐花纹、旗帜全分辨率）和“世界”（原生 scene / 252px 右栏 / 6 个工具区 / BVH 上传），现 **14 区全绿**（新增大纲过滤、动作轨道、盔甲纹饰、头颅状态）。
- **截图归档**：旧的 UI 截图存到 `docs/assets/archive/pre-alpha22/`（`39c89c8^`）、`docs/assets/archive/alpha.22/`、`alpha.23/`、`alpha.24/`、`alpha.25/`、`alpha.26/`、`alpha.28/`、`alpha.29/`、`alpha.31/`、`alpha.32/`、`alpha.33/`、`alpha.34/`、`alpha.36/` 和 `alpha.38/`，根目录只保留当前 `alpha.40` 截图；`docs/UI.zh-CN.md` 记录了“先归档再覆盖”的流程。`ui-shot` 新增 `--kind` 分类参数与 `--face` 面部树展开，旗帜等方块类 ItemStudio 截图可直接打开对应目录。
- 详细矩阵见 `docs/UI-INVENTORY.zh-CN.md`。

## 本轮已补齐（D）

- 移植 `src/item/{grid,voxelize,mesh,pick,catalog}.js` 与 `voxelRenderer.js`，新增 `VoxelItemView` 适配层。
- `ItemStudio` 变双引擎：12 个 `kind:model` 方块走 16³ 体素，其余 35 个 sprite 保留旧四边形；切换不丢选择器与批量拼图。
- `?block=minecraft:stone` / `?block=chest` 深链；体素方块悬停显示 `x,y,z` 与进入面；图标统计显示 4096 格 / 1536 面。
- `npm run item:voxel` 新增 12 方块体素/旧图 128px 对照 + RMSE；`npm run check` 纳入该项。
- 文档图 `docs/assets/item-sheet.png` 与 `itemstudio.png` 换成体素版本；`ITEMSTUDIO` / `README` / `MERGE-PLAN` 同步 alpha.43。
- **alpha.44**：`pack.js` 接进顶栏盒子图标，体素方块可导出 `mccs` 资源包；`npm run item:pack` 校验 zip 结构 / CRC，并纳入 `npm run check`。

## 前一轮已补齐（C）

- `src/entity/*` 从远端移植，`EntityStudio.js` 的 `#cv` 单页脚本抽成 `EntityView` 类。
- 第六工作区接进 `layout` / `AREA_KINDS` / `App` / `TopBar`，右栏：模型 / 片段 / 时间 / 贴图 / 骨骼。
- 实体贴图从 26.4 `client.jar` 逐张解出：`zombie/husk/drowned/skeleton/stray/wither_skeleton/creeper/villager/armorstand.png`；骷髅 64×32，其余 64×64；流浪者/溺尸/村民另有 `stray_overlay`、`drowned_outer_layer`、`villager_type_plains` 层；玩家仍用 `public/skins/character.png`。
- 深链 `?mob=skeleton&clip=shoot&yaw=3.6`；AI 状态与距离显示；贴图缺失回退提示。
- `ui:assert` 新增实体区（面数 42、贴图就绪、画布像素）；`ui:audit` 新增 `.entity-row` 20px。
- 文档图 `docs/assets/entity.png`；`README` / `UI` / `DEV` / `MERGE-PLAN` 同步 alpha.42。

## 本轮验证

- `npm run ui:assert`（`out/ui-assert-alpha25.log`）：**14 区全绿**，新增实体盔甲控件和原生世界 scene / 右栏检查；`npm run ui:audit`（`out/ui-audit-alpha25.log`）全部合规。
- `npm run check` 的旧 alpha.17 记录仍在 `out/ui-alpha17-check.log` + `out/ui-alpha17-export.log`：资源包 CRC、动画最大偏离 3.2px、H.264 60 帧 / 2.0s / 2.12 MB、RMSE 12.7 / 13.4 / 15.1；这些数字尚未在 alpha.21 重跑，不能当作当前 HEAD 的完整验收。
- 新增断言：动作轨道复制 `wave` 后 9 帧、6 组骨骼、曲线视图、`NumberField` 可改选中帧；`diamond_chestplate` 的“盔甲纹饰”两个下拉与 `gold/coast` 选项；全分辨率旗帜 `red + creeper` 必须真的有红像素上屏；告示牌文字改 `red` 必须真的有红像素；告示牌必须有正面/背面两个文字框；悬挂牌旋转姿态必须保留正/背文字框，且不再显示 pose 0 说明；附魔光效开关必须存在。

## 未完成项

### P0 · 阻断“单一产品”收口

1. **D · 物品引擎升级（已完成）**
   - ✅ `catalog / grid / voxelize / mesh / pick / render` 已移植，`VoxelItemView` 适配层接进 ItemStudio。
   - ✅ 方块 16³ 体素、`?block=` 深链、特殊物品按方块打开、体素拾取坐标。
   - ✅ `pack.js` 资源包烘焙已接 UI（alpha.44）；`item:pack` 通过 zip 结构 / CRC 验收。
   - ⏳ 仍有：特殊物品（`player_head`）仍不支持、只在原版资产里是 synth 立方体；待原版实机验收。
2. **E · 分支收口（已完成，26.2.0-alpha.17）**
   - 以 `origin/v26.1` 为第二父提交合并，`index.html` 默认进入统一外壳；旧世界页已停止支持，仅作冻结夹具；产品入口只保留统一外壳的“世界”工作区。
   - 引擎侧取主线 alpha.84/85/86（体素、结构、实体、方块状态、水面、陶罐 UV）；外壳侧保留 `src/ui` / `src/state` / `src/app`。
   - 合并提交：`0571fc0`（首次合入）、`534d4db`（alpha.85 同步）、`46e2fb4`（alpha.86 同步）、`61b22e5`（alpha.12 同步）。

### P1 · 影响完成度与可信度

3. ✅ **实体盔甲/纹饰/染皮已进统一外壳（P1）**：`EntityView` 已移植 `setGear` / `armorFaces` / `tintMask` / 皮革 overlay；右栏 8 材质、18 图案、染皮可用。盔甲架贴图已补，统一下拉已列。
4. ✅ **盔甲架贴图已补（P1）**：`80632c7` 真正入库 `public/entity/armorstand.png`；统一实体下拉已列“盔甲架”，可穿盔甲。
5. **实体贴图不是 jar 原图**：已改为从 26.4 `client.jar` 提取；骷髅 64×32，苦力怕已有 `CREEPER` 真骨架。
6. **实体 AI 成本**：`simulate(mob, t)` 每帧从 0 重算到 `aiT`（最长 24s × 30Hz），属于演示级实现；应换 `advance()` 增量推进。
7. **实体状态同步**：右栏 180ms 轮询 `setState`；AI 切片段已同步，但没有逐帧性能钩子 / URL 状态回写。
8. ✅ **WebGPU 真机已复验**：`e4498c6` 记录了 Iris Xe 的第一次真机通过（21/21）；云端 SwiftShader 的回归仍保留。
9. ✅ `package.json` / `package-lock.json` 已同步到 `26.2.0-alpha.49`；`src/app/version.js` 直接从 `package.json` 派生版本，避免其他线 bump 后标题滞后（含 `lucide-react` 与 `pngjs`）。
10. **`public/entity/atlas.json` 不在仓库**：远端说明从 client.jar 解出、不入库；本分支的 `EntityView` 不依赖它，但文档仍提到。

### P2 · 体验/整洁

11. `EntityView` 的 `setInterval` 会持续触发 React 重渲染；可改为 `requestAnimationFrame` + 节流，或只在 AI/时间变化时推。
12. `player` 在 AI 演示里回退 `MOBS.zombie`；语义上应单独给玩家一条行为或禁用 AI。
13. 实体深链只读一次 URL，切换模型不会写回地址栏；分享视角可以再加。
14. 中文 README 的正文仍停在 alpha.14，增量和版本号已更新，但历史章节没有逐节重写。
15. ✅ 本轮已顺手修：`MERGE-PLAN` 的 B 段标题与水面说明不再写“B2 待做”。

## 合并后的遗留与规划

1. **主线能力回迁外壳**（P0）：旧 `/world.html` 已停止支持，仅作冻结夹具；世界工作区已原生化到舞台/传送/时刻/皮肤/相机/PNG/结构粘贴/MP4 导出，并接入视频追踪/语音驱动/说话点头和曲线/轨道编辑。视频追踪的重模型推理仍需本地真机验证。
2. **两套 ItemStudio 收口**（P0，界面已通）：`src/item/ItemStudio.jsx` 的完整编辑器已通过“物品编辑 / 方块编辑”接进外壳，状态选择、花纹、画笔、层片、作品库都可直接用；剩下的是组件层去重（保留预览版还是让独立页只做宿主），不是 UI 缺口。
3. **真机 WebGPU 复验**（P1）：云端只有 SwiftShader；在本地 Windows（ZC / STRIKE6）跑 WebGPU 首帧、光照、水面、云层与 60fps 导出。
4. **提交信息语言**（P1）：`.githooks/commit-msg` 已拒中文主题；历史 `ui/workbench` 线仍有非英文提交，重写需要 force-push，未执行。新提交一律英文，合并提交已按此执行；`npm run commit:lint` 最近 60 条仍有 29 条中文，均来自已推送的 UI 历史线，未改写。
5. **实体/结构收尾**（P1）：实体 AI 增量推进、真实皮肤替换；结构组 id 兜底已加，后续把分组写回样本元数据。
6. 每步单独提交、单独跑 `npm run check`；不 force push，不覆盖其他 agent 的在线提交。

## 本轮 UI 跟进：世界动作轨道

- 新增 `src/ui/WorldTrack.jsx`：复用 `Curve`，左侧 `channelsOf()` 通道表，右侧曲线 + 舞台播放头 + scrub；拖动关键帧、切线、双击插帧、Delete、框选和滚轮缩放都走动画线同一套回调。
- `WorldNative` 增加 `trackData / trackOpen / playing / stageTime`，视频追踪完成自动打开轨道并播放，`Space` 播放暂停，世界区域头“轨道”按钮可重复开合；`__worldNative()` 暴露 `setTrack()`。
- 抽屉 190px，通道行 18px，8 个演示通道正好落在状态栏上方；`ui:assert` 覆盖通道数、曲线尺寸、scrub、播放和 `bottom <= statusbar.top`。
- 截图与版本：`alpha.40` 的 18 张截图归档到 `docs/assets/archive/alpha.40/`，`alpha.42` 的 20 张归档到 `docs/assets/archive/alpha.42/`；当前 26 张中 `hud.png` / `hud-container.png` 刷新到 `alpha.50`，其余 24 张为 `alpha.49`；新增 `world-track.png`、`world-bvh.png`、`world-output.png`、`entity-villager-baby.png`、`skull-editor.png`、`entity-horse.png` 与 `hud.png`，上一批归档到 `docs/assets/archive/alpha.48/`。
- 头颅状态 UI：上游 `54bdacd` 的地面 16 档 / 墙挂四朝向控件已随宿主进入外壳；预览从正交改为透视，`ui:assert` 覆盖墙挂 east。

## 本轮验收记录

- `npm run ui:assert` + `npm run ui:audit`：14 区断言全绿、尺寸全合规；`npm run check` 的动画居中 / 导出仍是 alpha.17 基线，未在本轮重跑。
- `npm run ui:audit`：七个工作区全部合规；原生世界舞台的右栏与控件走 `.wn-*` 外壳 token。
- 实体：11 种实体可加载，`texOk=true`；村民 66 面、苦力怕 36 面、骷髅 36 面，画布均有像素。
