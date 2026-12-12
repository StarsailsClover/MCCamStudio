# UI 盘点：其他工作线新增界面与外壳覆盖

> UI 线优先界面与交互；为让界面不是空壳，实体装备和世界舞台这类直接依赖渲染内核的能力按用户要求一起移植。这里的“接入”指界面可见、可操作、样式隔离。

## 现状矩阵

| 界面 / 组件 | 其他线位置 | 统一外壳 | 状态 |
| --- | --- | --- | --- |
| ItemStudio 完整编辑器 | `src/item/ItemStudio.jsx`（1,243 行） | 物品工作区 → “物品编辑” | ✅ 已原生挂载 |
| 独立 ItemStudio 页 | `item.html` | 无产品入口 | ⛔ 已停止支持；默认构建不产出，仅旧脚本夹具（`npm run build:legacy`），见 `docs/LEGACY.zh-CN.md` |
| 独立 HUDStudio 页 | `hud.html` | 无产品入口 | ⛔ 已停止支持；默认构建不产出，仅旧脚本夹具（`npm run build:legacy`），HUD 验收统一走「界面」工作区 |
| CubeStudio | 同一内核 `mode="cube"`；`src/cube/main.jsx` | 物品工作区 → “方块编辑” | ✅ 已原生挂载 |
| 方块状态选择 | `ItemStudio` 右栏 `variant / facing` | 随 CubeStudio 一起接入 | ✅ |
| 陶罐花纹 / cube compose | `bad7d41` 起的 `shapes` / 花纹控制 | 随 CubeStudio 一起接入 | ✅ |
| 告示牌 / 悬挂牌全分辨率 | `e739fb1` 的 `forcedBlock` + `ea65b4c` 的正面/背面/悬挂文本 + `7647f21` 的 16 档姿态 + `c02aac5` 的文字随板面旋转 | 随完整编辑器接入 | ✅ 方块几何、全分辨率、最多 4 行文字；正面/背面各一套文字、颜色、发光；普通/墙挂/悬挂三套变换；`rotation` 22.5° 档下文字与模型同向旋转，UI 保留正/背输入；改色/改字会使 `sign__text_front/back` 缓存失效并重传 |
| 附魔光效 | `29da302` 的 `glint` / `uGlint` / `uTime` 时间脉冲 | 内嵌完整编辑器右栏 | ✅ 开关“附魔光效”，透视/正交都生效；截图 `docs/assets/glint-editor.png` |
| 盔甲纹饰（物品图标） | `ce1cf76` / `b485651` 的 `TRIM_ARMOR` / `shared/trim.js` / `Sampler.overlay` | 内嵌完整 ItemStudio 右栏 | ✅ 胸甲等盔甲出现“盔甲纹饰”材质+图案两个下拉；同材质用 darker 色板；截图 `docs/assets/armor-trim.png` |
| 动作预览 / 动作轨道 | `4d12cc2` 的 `preview.js`、`7384625` 的 `anim.js` | 动画工作区 → 属性 → 物体 | ✅ “动作预览”可选内置动作；“复制为可编辑”后长 9 帧轨道，`BoneTree` 6 组骨骼/数字字段可拖；时间线有 Blender 式撤销/重做（Ctrl+Z / Ctrl+Shift+Z，空栈置灰）；曲线 Shift 点选/框选、时间线 Shift 多选、整组平移和多选计数；截图 `docs/assets/anim-track.png` |
| 曲线视图 / 帧操作 | `b0d613c` 的 `curveView.js` + `Curve.jsx`、`28ea677` 的插帧/删帧 | 动画工作区 → 属性 → 动作预览下方 | ✅ 按通道画曲线、拖方块改值、拖两端小圆改切线；双击空白插帧、选中后 Delete 删帧；`Spline` 通道图标 + 通道数 + 图标化操作提示；canvas 颜色走 `--c-*/--line/--sel-hi/--warn` token |
| 曲线通道列表 | `Graph.jsx` 左侧 `.graph-list` | 动画工作区 → 曲线区左侧 | ✅ Blender 式通道区：4 行通道、颜色条、关键帧数、Eye/EyeOff 显隐；点行切换当前通道，隐藏当前通道自动落到下一条可见通道；列表可折叠。通道行 22px、列表宽 112px |
| 面部通道树 | `ccb7cac` 的 `FaceTree` / `FACE_CHANNELS` | 动画工作区 → 属性 → 物体 → 动作预览 | ✅ 8 个面部通道（闭眼/视线/嘴形/眉毛等）与骨骼树同款折叠与 `NumberField`，随可编辑轨道出现；`ui:assert` 检查折叠树和 8 行；截图 `docs/assets/face-channels.png` |
| 旗帜图案 / 图案颜色 / 20×40 布面 | `bf61e05` / `bc52582` / `456eca0` 的 `bannerPattern` / `bannerTint` / 全分辨率 quad | 随完整编辑器接入 | ✅ 全分辨率；20×40 布面不再被 16³ 裁切；全分辨率图案按染料色乘 RGB 上屏，状态行标记「全分辨率（体素编辑不可用）」 |
| 画笔 / 层片 / 取色 / 撤销 / 作品库 | `ItemStudio` 的 `tool / layer / library` | 随完整编辑器接入 | ✅ |
| 物品目录（1,686 条） | `src/item/catalog.js` + `catalog.json` | 完整编辑器左栏 | ✅ |
| MC 26.4 字体（MC Bitmap / Unifont） | `public/font/fonts.css`、`mc-ascii.ttf`、`mc-unifont.woff2` | 已挂到全部 HTML 入口，供 `.mc-text` 使用 | — 暂无调用点，不硬造界面 |
| 方块目录（1,303 条） | 同上，`mode=cube` 直接读 `blocks` 表 | CubeStudio 左栏 | ✅ 含 111 个十字方块 |
| 资源包导出 | `src/item/pack.js` | 完整编辑器右栏 + 原预览顶栏 | ✅ |
| 物品编辑器主题 token | `src/item/item-embed.css` | `.mccs-studio` 的 `--bg/--panel/--line/--ink/--dim/--accent` 已映射外壳 `--c-*/--line-2/--tx*` | ✅ 深色控件/选中态/文本域已换灰阶，独立页不受影响 |
| F3 操作搜索 | `src/ui/SearchMenu.jsx` | 全局 F3 / 顶栏“搜索” | ✅ Blender 式分组、类别 Lucide 图标、↑↓/Enter/Esc、最近操作；选中行/高亮色走 token |
| HUD 资产工作区 | `src/ui/HudStudio.jsx` + `public/hud/assets.json` | 第八工作区「界面」 | ✅ 572 项 GUI 资产（HUD 84 / 容器 155 / 控件 135 / 其他 198）+ 41 个状态效果图标，29 条人工命名按 jar source 对齐；分类搜索、棋盘/深/浅底整数倍预览、容器可见区自适应裁切（176×166 / 176×222 / 176×167 / 230×219 / 276×166）、26 个标准容器 + 马/鹦鹉螺槽位蒙版、箱子行数/投掷器布局选择器与 generic_54 两段 blit、熔炉燃烧/烧炼进度与马储物列 0–5 控件、320×240 控件组合预览、九宫格/动画元数据、属性检查器与真实状态快捷栏组合、动画 canvas 播放、Boss 条/状态效果/Toast/定位条四个真实 sprite 叠层开关 + H4.2 工具提示/玩家列表/跳跃条/旁观者四项 + H4.5 收纳袋工具提示、H4.6 活跃玩家工具提示、H4.7 附魔/药水文本、护甲/吸收/氧气/心形变体、创造模式物品栏预览（14 tab / 5×9 物品格 / 9 格快捷栏 / Inventory tab 皮肤预览，物品格可拖进快捷栏）、所选/分类资源包 zip 与组合/定义 JSON 导出；`ui:assert` 覆盖 5 分类、≥80 行、236/286 双栏、364px 预览、4 导出入口、4 组合滑杆、10 颗心、动画 28×20 与真实 zip，以及 inventory / generic_54 / chest_3 / dropper / hopper / beacon / villager / blast_furnace / shulker_box / horse / nautilus 的槽位数与尺寸；截图 `docs/assets/hud.png` / `hud-container.png` / `hud-villager.png` / `hud-export.png` / `hud-anim.png` / `hud-effects.png` / `hud-overlay.png` / `hud-overlay-h42.png` / `hud-creative.png` / `hud-creative-inventory.png` / `hud-furnace.png` / `hud-horse.png` / `hud-widgets.png` / `hud-overlay-bundle.png` / `hud-overlay-text.png` / `hud-overlay-tooltip-potion.png` / `hud-overlay-activeplayers.png` / `hud-status-variants.png` |
| TNPmeme 面部图集选择器 | `src/components/AtlasPicker.jsx`；旧 `WorldApp` 的 `.atlas-block` | 尚未进统一外壳 | ⏳ 组件和交互已在仓库（64×64 原皮肤、蓝框眼带 / 红框虹膜、拖完热更新），但只挂在已停止支持的 `world.html`；统一实体工作区还没有眼层 rig，接入前先补 `EntityView` 的面部层 |
| 原生世界舞台皮肤 | `WorldNative.jsx` + `.wn-*` | 世界工作区 | ✅ 舞台/右栏直接继承外壳 token，不再加载 `world.css`；旧完整页 `world.html` 已停止支持，仅作冻结夹具 |
| 3D 视口 N 侧栏 | `Viewport.jsx` 的 `.vp-npanel` | 布局 / 动画 / 渲染工作区 | ✅ Blender 式条目 / 工具 / 视图三页；角色位置与朝向、世界对象、相机关键帧、工具模式、叠加层都接真实状态；252px，可拖 208–420 |
| 区域角分割 / 合并 | `AreaTree.jsx` 的 `.area-corner` | 所有区域 | ✅ 右下角悬停显形；拖出 18px 分割（横向 / 纵向），`Ctrl` / `⌘` 拖动合并；与区域菜单共用 `splitArea` / `joinArea` |
| 视频追踪 DOM 修复 | `src/lib/videoTrack.js` | 世界工作区 → 动作 | ✅ 离屏 `<video>` 挂进 DOM 后才派 `loadeddata`；`stand.mp4` 真机 50 帧 / 2.45s，超时和 object URL 都在 finally 清理 |
| 大纲漏斗与搜索 | `src/ui/Outliner.jsx` | 大纲区域头 | ✅ 相机/物体漏斗真过滤（不再只调暗）、行内清除搜索、空态图标 |
| StructStudio 独立页 | `src/struct/StructStudio.jsx`（209 行） | 结构工作区 `src/ui/Struct.jsx`（365 行） | ✅ 外壳为超集：样本轨、分组、批量图、生成器 |
| EntityStudio 独立页（盔甲/纹饰/染皮） | `src/entity/EntityStudio.js`（496 行，非 React） | 实体工作区 `src/ui/Entity.jsx` + 时间线 | ✅ 模型/片段/骨骼/贴图/AI 已原生；`EntityView` 已移植 `setGear` / `armorFaces` / `tintMask` / 皮革 overlay，右栏 8 材质、18 图案、染皮；盔甲架、苦力怕、细臂玩家已列 |
| 马铠 / 马染皮 | `HORSE_ARMOR_MATS` / `setHorseArmor` / `horse_armor/*.png` | 实体工作区 → 马 | ✅ 6 材质（皮革/铜/金/铁/钻石/下界合金），皮革底 + 缝线 overlay 可染色；马只显示“待机 / 马行走”；截图 `docs/assets/entity-horse.png` |
| 原生世界操控 | `src/world/controller.js` + `src/world/inventory.js` + `src/world/Hotbar.jsx` | 世界工作区 → 渲染 → 进入操控 | ✅ 舞台内直接挂控制器：20 Hz 固定 tick、WASD / Shift / Ctrl / Space、双击 W 冲刺、鼠标锁定、左键挖/打、右键放置、1–9/滚轮换格、Q 丢弃；9 格快捷栏与准星叠在舞台上，退出即 dispose；截图 `docs/assets/world-play.png` |
| 原生世界操控 | `src/world/controller.js` + `src/world/inventory.js` + `src/world/Hotbar.jsx` | 世界工作区 → 渲染 → 进入操控 | ✅ 舞台内直接挂控制器：20 Hz 固定 tick、WASD / Shift / Ctrl / Space、双击 W 冲刺、鼠标锁定、左键挖/打、右键放置、1–9/滚轮换格、Q 丢弃；9 格快捷栏与准星叠在舞台上，退出即 dispose；截图 `docs/assets/world-play.png` |
| 原生背包屏 | 上游 `src/world/InventoryScreen.jsx` + `inventoryLayout` + `skinDoll` | 世界工作区 → 进入操控 → E | ✅ 不再把 E 背包留给旧 WorldApp：统一外壳内打开 176×166 玩家背包屏，46 格槽位与真实物品栏共用，左键拿放/右键半组/Shift 快移，打开时 `pad.setPaused(true)` 并释放指针锁，E/Esc 关闭后恢复；正面小人用当前皮肤像素，不是假 Steve；`ui:assert` 检查背包屏、画布、暂停与关闭；截图 `docs/assets/world-inventory.png` |
| WorldApp 旧世界页 | `src/WorldApp.jsx`（2,153 行） | 第七工作区“世界”原生 `WorldNative` | ✅ 原生舞台已覆盖全部产品能力（含操控）；`world.html` **已停止支持**，默认构建不产出，仅旧脚本夹具 |
| gltest | `gltest.html` | 不进入产品外壳 | — 开发页 |

## 这轮做了什么

1. **完整编辑器进外壳**：物品工作区顶栏新增“物品编辑 / 方块编辑”，直接挂载其他线的 `ItemStudio`，不再只做图标预览。
2. **样式隔离**：新增 `src/item/item-embed.css`，用 `@scope (.mccs-studio)` 限定原编辑器样式；`item.css` 仍只给独立页用，避免 `:root`、`body`、全局按钮样式污染外壳。
3. **首屏不再空**：编辑器打开时自动选一个代表对象——方块模式选石头，物品模式选钻石剑；目录、状态行、视口立即有内容。
4. **草稿分键**：物品模式仍用 `mccs.item.draft`，方块模式改用 `mccs.cube.draft`；在外壳里来回切模式，不会把石头的草稿恢复进物品。
5. **陶罐花纹入口**：`decorated_pot` 在目录里是 `special`，但有方块面；方块筛选不再只认 `k==='block'`，否则新加的花纹 UI 搜不到。花纹下拉也补了深色控件样式，并在断言里真的切到 `blade`。
6. **命令表接入**：`物品` 菜单和 F3 可搜“完整 ItemStudio”“CubeStudio”“返回物品预览”，不用记按钮位置。
7. **旧世界页入口（已移除）**：`帮助 → 打开旧世界页` 和世界区“旧版对照”链接已删除；旧页只作为冻结夹具保留，产品入口统一走原生世界工作区。
8. **告示牌 / 旗帜全分辨率**：`e739fb1` 让告示牌优先走烘好的方块几何，`456eca0` 的全分辨率 quad 现在覆盖 `_sign` / `_wall_sign`；`c528bb9` 又加了 4 行文字、16 色文字色和发光文字层。嵌入版按实际几何选 `oak_sign`，断言会写入 `Hello MC / 你好，方块` 并确认文字框与全分辨率状态。
9. **旗帜图案 / 图案颜色**：`bf61e05` 增加“旗帜图案”下拉，`bc52582` 补了 16 色染料“图案颜色”，`456eca0` 把旗帜切到全分辨率 quad 通路；嵌入后两个下拉都由 `item-embed.css` 统一成深色 select，断言切到 `red + creeper` 并检查状态行「全分辨率」；全分辨率时体素工具置灰并显示「体素工具已停用」。
10. **世界工作区（原生化）**：`WorldNative` 不再用 iframe，直接在第七工作区创建 `WorldScene`；舞台、相机轨道、后端选择、半径载入、时刻/日夜、传送、皮肤、当前帧 PNG、结构粘贴和 MP4 导出都是外壳原生控件；本轮把 `attachPlayerController` / `Inventory` / `Hotbar` 接进舞台，「进入操控」后可走/挖/放/打，退出即清理监听。WebGPU 设备丢失会自动换 canvas 回退 WebGL2；旧 `world.html` 已停止支持，仅作冻结夹具。`ui:assert` 的世界区改为检查 `window.__worldNative().scene`、252px 右栏、舞台宽度、视频/语音入口和 8 个工具区；`ui-shot --load-world` 支持原生舞台点“载入世界”后截真实场景。
11. **附魔光效**：`29da302` 给完整编辑器加“附魔光效”开关，紫色脉冲按时间和位置滚动；UI 把它纳入右栏“体素 AO / 正交”同一行，断言检查开关存在。
12. **动作轨道**：`BoneTree` 取代浏览器原生 `<details><input type=range>`，6 组骨骼、每轴 20px 行高、`NumberField` 拖动改选中帧；`ui:assert` 新增“动作轨道”区域，验证复制 `wave` 后 9 帧、6 组骨骼、曲线视图、状态行“正在编辑第”。
13. **盔甲纹饰**：`ce1cf76` 的纹饰控件随完整 ItemStudio 自动进入外壳；`b485651` 把 8 段材料色收到 `shared/trim.js`，同材质走 darker 色板。断言选 `diamond_chestplate`，确认“盔甲纹饰”两个下拉和 `gold/coast` 选项。
14. **旗帜图案回归修复**：`ce1cf76` 往 `Sampler.compose()` 塞了未定义的 `pal/LEVELS`，导致任何图案合成抛 `ReferenceError`；已恢复 `compose()` 只做 tint，调色板只走 `overlay()`。
15. **验收**：`ui:assert` 检查内嵌编辑器（宿主、目录行数、标题、自动选中、画布宽/像素、右栏宽、返回预览卸载、陶罐花纹 `blade`、旗帜 `red + creeper`、告示牌 `oak_sign` + 文字层、头颅状态墙挂 east、全分辨率状态）、原生世界 scene、252px 右栏、舞台宽度、8 个工具区（含动作/结构/输出）、旧 WorldApp 入口已移除、大纲漏斗与 F3 搜索（类别图标/键盘提示栏）；现在 14 个区域全绿（新增大纲过滤、动作轨道、盔甲纹饰）。
16. **曲线通道列表**：`Graph.jsx` 左侧新增 112px 通道区，4 条通道带颜色条、关键帧计数和 Eye/EyeOff 显隐；隐藏当前通道时自动切到下一条可见通道，避免坐标轴/读数停在一个看不见的通道上。`ui:assert` 动画区新增通道列表宽度、行数、显隐按钮检查。
17. **实体盔甲/纹饰/染皮**：把独立 EntityStudio 的 `ARMOR_PIECES`、`armorFaces`、`tintMask`、皮革 `overlay` 和 8 级灰纹饰蒙版移植进 `EntityView`；`uTint` 统一处理皮革染色，纹饰层比本体外扩 0.2 texel 防共面。实体右栏新增“装备 · 盔甲”区：8 材质、18 图案、皮革染色；僵尸/骷髅/玩家可穿，村民不显示。`?armor=diamond&trim=gold&pattern=coast` 可深链；截图 `docs/assets/entity-armor.png`。
18. **撤销/重做 UI**：`80fa2c3` 的动画历史栈已接进外壳；时间线头加 Lucide `Undo2 / Redo2`，无历史时禁用；编辑菜单同步加“撤销动画编辑 / 重做动画编辑”及快捷键，`ui:assert` 真实拖动后点按钮验证时间回退/恢复，再点重做恢复。角色关键帧拖动按每次 pointerdown 的 gid 合并，pointerup 不再提前清组，一次拖动只产生一步撤销；曲线视图补“滚轮缩放 / Shift 滚轮平移 / 全览”断言；时间线 Shift 多选、整组同 Δ 平移、Delete 批量删帧和撤销恢复都有真实 DOM 断言。
19. **时间线框选 / 复制粘贴**：`de435ee` 的空白拖框选走 `.tl-lanes`，`Shift` 并集、空点清空，帧尺擦洗与轨道框选分开；`e34fa41` 的 Ctrl+C/V 与右栏“复制帧/粘贴帧”接进 `animClip`，时间线头新增 Lucide Copy/ClipboardPaste。`ui:assert` 增补复制/粘贴按钮和初始剪贴板检查；上游 `shell-anim` 覆盖框选、批量删和粘贴计数。
- **上游 UI 跟进**：`c449b60` 的时间线角色通道（角色动作/相机分组、点击行切曲线通道）、`ba6dc20` 的“接”动作 + “过渡” + “拼到末尾”已随 rebase 进入外壳；`anim-track.png`、`anim.png`、`face-channels.png` 已按 alpha.24 重拍。

20. **N 侧栏**：3D 视口补上 Blender 的 N 侧栏，三个页签都接 `ctx`：条目页可切角色 / 世界、改位置与朝向（朝向落当前帧），工具页与左侧工具栏共享 `ui.tool`、方向、吸附，视图页有焦距 / 视距 / 相机视图 / 全部叠加层开关。宽度默认 252px，拖动左边缘 208–420px，`N` 或区域头按钮关闭。`ui:assert` 检查三页、4 个工具格、移动工具生效、统计叠加层可关、拖宽把手和侧栏关闭。
21. **区域角**：每块区域右下角新增悬停角标；横向拖出左右分割、纵向拖出上下分割，`Ctrl` / `⌘` 拖动合并。它和区域菜单共用同一套区域树操作，`ui:assert` 真实拖拽后断言区域数量增加，再用 `Ctrl` 拖回验证合并。
22. **视频追踪真机闭环**：`stand.mp4` 在 Edge / WebGPU 下生成 50 帧 / 2.45 秒轨道；根因不是模型，而是脱离文档的 `<video>` 在 Edge 里不派 `loadeddata`，现在隐藏挂进 DOM 并在 `finally` 移除，加载超时也会清定时器和 object URL。
23. **上游 alpha.39 合流 / alpha.40 截图**：rebase 吸收 TNPmeme 眼层替代 3D 眼片、虹膜夹进 2 texel 眼窝、盔甲面数 HUD、全 rig 旋转 UV 测试和 MSAA 索引色诊断；保留视频追踪 DOM 修复。版本统一到 `26.2.0-alpha.40`，17 张截图全部重拍，`alpha.36` / `alpha.38` 归档。
24. **村民变体层**：`b15c6fb` 的群系 / 职业 / 等级三层进入实体右栏，仅 `mob=villager` 显示；`setVillager` 按 base → type → profession → level 四层重烘，等级在无职业 / 傻子职业时禁用。新增 `entity-villager.png`（沙漠 / 图书管理员 / 4 级）与 `entity-villager-baby.png`（幼年，职业 / 等级按原版跳过）。
25. **世界原生动作轨道**：`WorldTrack` 复用一个外壳 `Curve`，在世界舞台底部开 190px 抽屉；左侧 8 个 `channelsOf()` 通道，右侧曲线带舞台播放头，支持拖值 / 切线 / 双击插帧 / Delete / 框选 / 滚轮缩放，`Space` 播放暂停，`--track-demo` 可在没有视频时复现一条 41 帧轨道。`ui:assert` 检查通道数、曲线尺寸、scrub、播放和状态栏不重叠；截图 `docs/assets/world-track.png`。
26. **头颅方块状态**：上游 `54bdacd` 给 ItemStudio 加地面 16 档旋转、墙挂四朝向和 wither / zombie / creeper 头变体；外壳宿主自动带出控件。同步修掉头颅预览的正交平视（只剩一张正面贴图），改为透视；`ui:assert` 覆盖“头颅状态”控件与墙挂 east，截图 `docs/assets/skull-editor.png`。
27. **世界原生 BVH**：右栏“动作”区新增“导入 BVH”，复用 `parseBVH()` + `retarget()`（15fps / 8 秒上限）生成六骨轨道并打开 `WorldTrack`；状态行回报帧数与缺失关节。`ui:assert` 世界里真实上传 `scripts/fixtures/wave.bvh`，检查轨道打开与 ≥2 帧；截图 `docs/assets/world-bvh.png`。
28. **世界输出区**：原生右栏“输出”区保留时长、30 / 60fps、当前帧 PNG 与 MP4；60fps 已原生可用，不再需要去 `world.html`。截图 `docs/assets/world-output.png`。
29. **世界载入回归**：上游 `a4c2948` 的月相取样把 `q` 写进了 `WorldScene.load()` 的构造器外作用域，导致 `scene.load()` 抛 `q is not defined`、世界页永远停在“未载入”。改为就地新建 `URLSearchParams`，世界恢复 65 区块 / 182,171 面。

## 未跟进 / 下一步

- **WorldApp 深度工具**：原生舞台已覆盖渲染后端 / 世界传送 / 时刻 / 皮肤 / 相机 / 当前帧 / 结构粘贴 / 60fps MP4 / 视频追踪 / 语音驱动 / BVH / 曲线与轨道编辑；`world.html`、`item.html` 与 `hud.html` 已停止支持，只作冻结夹具。
- **两套 ItemStudio 去留**：现在外壳通过宿主复用独立页，代码仍有两套入口（`src/ui/ItemStudio.jsx` 预览版、`src/item/ItemStudio.jsx` 完整版）。UI 线先保证两套视觉与入口一致；是否合并组件由后续架构决定。
- **实体盔甲架**：`80632c7` 已入库 `public/entity/armorstand.png`；统一实体下拉已列，可穿盔甲。
- **实体扩充**：新增苦力怕、流浪者、凋灵骷髅、尸壳、溺尸、细臂玩家；苦力怕有真骨架，盔甲架走 `HumanoidArmorModel` 枢轴。
- **样式 token 深化**：物品/方块编辑器已把 `--bg/--panel/--line/--ink/--dim/--accent` 映射到外壳 `--c-* / --line-2 / --tx*`；原生世界舞台全部走 `.wn-*` + 外壳 token，不再加载 `world.css`。下一步只清完整页残留硬编码。
- **截图**：`docs/assets/` 当前 43 张主界面截图：19 张 HUD（`hud.png` / `hud-container.png` / `hud-villager.png` / `hud-chest3.png` / `hud-export.png` / `hud-anim.png` / `hud-effects.png` / `hud-overlay.png` / `hud-overlay-h42.png` / `hud-creative.png` / `hud-creative-inventory.png` / `hud-furnace.png` / `hud-horse.png` / `hud-widgets.png` / `hud-overlay-bundle.png` / `hud-overlay-text.png` / `hud-overlay-tooltip-potion.png` / `hud-overlay-activeplayers.png` / `hud-status-variants.png`）与 `world-play.png` / `world-inventory.png` 已刷新到 `alpha.59`，其余 24 张仍为 `alpha.49`（本轮未全量重拍）。13 张主图：`ui.png`、`anim.png`、`anim-track.png`、`face-channels.png`、`item-editor.png`、`cube-editor.png`、`entity.png`、`entity-armor.png`、`struct.png`、`world-workspace.png`、`world-track.png`、`world-bvh.png`、`hud.png`（HUD 资产工作区）；状态图另含 `entity-horse.png`、`entity-villager.png`、`entity-villager-baby.png`、`banner-editor.png`、`sign-editor.png`、`hanging-sign.png`、`glint-editor.png`、`armor-trim.png`、`command-search.png`、`outliner-filter.png`、`skull-editor.png`、`world-output.png`、`world-play.png`（原生操控）、`world-inventory.png`（E 背包）、`hud-container.png`、`hud-villager.png`、`hud-chest3.png`、`hud-export.png`、`hud-anim.png`、`hud-effects.png`、`hud-overlay.png`、`hud-overlay-h42.png`、`hud-overlay-bundle.png`、`hud-overlay-text.png`、`hud-overlay-tooltip-potion.png`、`hud-overlay-activeplayers.png`、`hud-status-variants.png`、`hud-creative.png`、`hud-creative-inventory.png`、`hud-furnace.png`、`hud-horse.png`、`hud-widgets.png`。HUD 批次为 alpha.59–alpha.64；旧的 UI 截图归档在 `docs/assets/archive/pre-alpha22/`、`alpha.22`、`alpha.23`、`alpha.24`、`alpha.25`、`alpha.26`、`alpha.28`、`alpha.29`、`alpha.31`、`alpha.32`、`alpha.33`、`alpha.34`、`alpha.36`、`alpha.38`、`alpha.40`、`alpha.42`、`alpha.45`、`alpha.46`、`alpha.48`、`alpha.49`、`alpha.50`、`alpha.55`，只作对照，文档不引用；独立页截图仍在 `out/page-*.png`。
