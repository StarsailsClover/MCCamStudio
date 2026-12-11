# UI 盘点：其他工作线新增界面与外壳覆盖

> UI 线只做界面与交互，不把引擎功能搬进外壳。这里的“接入”指界面可见、可操作、样式隔离，不改变渲染/建模实现。

## 现状矩阵

| 界面 / 组件 | 其他线位置 | 统一外壳 | 状态 |
| --- | --- | --- | --- |
| ItemStudio 完整编辑器 | `src/item/ItemStudio.jsx`（1,243 行） | 物品工作区 → “物品编辑” | ✅ 已原生挂载 |
| CubeStudio | 同一内核 `mode="cube"`；`src/cube/main.jsx` | 物品工作区 → “方块编辑” | ✅ 已原生挂载 |
| 方块状态选择 | `ItemStudio` 右栏 `variant / facing` | 随 CubeStudio 一起接入 | ✅ |
| 陶罐花纹 / cube compose | `bad7d41` 起的 `shapes` / 花纹控制 | 随 CubeStudio 一起接入 | ✅ |
| 告示牌 / 悬挂牌全分辨率 | `e739fb1` 的 `forcedBlock` + `ea65b4c` 的正面/背面/悬挂文本 + `7647f21` 的 16 档姿态 + `c02aac5` 的文字随板面旋转 | 随完整编辑器接入 | ✅ 方块几何、全分辨率、最多 4 行文字；正面/背面各一套文字、颜色、发光；普通/墙挂/悬挂三套变换；`rotation` 22.5° 档下文字与模型同向旋转，UI 保留正/背输入；改色/改字会使 `sign__text_front/back` 缓存失效并重传 |
| 附魔光效 | `29da302` 的 `glint` / `uGlint` / `uTime` 时间脉冲 | 内嵌完整编辑器右栏 | ✅ 开关“附魔光效”，透视/正交都生效；截图 `docs/assets/glint-editor.png` |
| 盔甲纹饰（物品图标） | `ce1cf76` / `b485651` 的 `TRIM_ARMOR` / `shared/trim.js` / `Sampler.overlay` | 内嵌完整 ItemStudio 右栏 | ✅ 胸甲等盔甲出现“盔甲纹饰”材质+图案两个下拉；同材质用 darker 色板；截图 `docs/assets/armor-trim.png` |
| 动作预览 / 动作轨道 | `4d12cc2` 的 `preview.js`、`7384625` 的 `anim.js` | 动画工作区 → 属性 → 物体 | ✅ “动作预览”可选内置动作；“复制为可编辑”后长 9 帧轨道，`BoneTree` 6 组骨骼/数字字段可拖；截图 `docs/assets/anim-track.png` |
| 曲线视图 / 帧操作 | `b0d613c` 的 `curveView.js` + `Curve.jsx`、`28ea677` 的插帧/删帧 | 动画工作区 → 属性 → 动作预览下方 | ✅ 按通道画曲线、拖方块改值、拖两端小圆改切线；双击空白插帧、选中后 Delete 删帧；`Spline` 通道图标 + 通道数 + 图标化操作提示；canvas 颜色走 `--c-*/--line/--sel-hi/--warn` token |
| 曲线通道列表 | `Graph.jsx` 左侧 `.graph-list` | 动画工作区 → 曲线区左侧 | ✅ Blender 式通道区：4 行通道、颜色条、关键帧数、Eye/EyeOff 显隐；点行切换当前通道，隐藏当前通道自动落到下一条可见通道；列表可折叠。通道行 22px、列表宽 112px |
| 面部通道树 | `ccb7cac` 的 `FaceTree` / `FACE_CHANNELS` | 动画工作区 → 属性 → 物体 → 动作预览 | ✅ 8 个面部通道（闭眼/视线/嘴形/眉毛等）与骨骼树同款折叠与 `NumberField`，随可编辑轨道出现；`ui:assert` 检查折叠树和 8 行；截图 `docs/assets/face-channels.png` |
| 旗帜图案 / 图案颜色 / 20×40 布面 | `bf61e05` / `bc52582` / `456eca0` 的 `bannerPattern` / `bannerTint` / 全分辨率 quad | 随完整编辑器接入 | ✅ 全分辨率；20×40 布面不再被 16³ 裁切；全分辨率图案按染料色乘 RGB 上屏，状态行标记「全分辨率（体素编辑不可用）」 |
| 画笔 / 层片 / 取色 / 撤销 / 作品库 | `ItemStudio` 的 `tool / layer / library` | 随完整编辑器接入 | ✅ |
| 物品目录（1,686 条） | `src/item/catalog.js` + `catalog.json` | 完整编辑器左栏 | ✅ |
| MC 26.4 字体（MC Bitmap / Unifont） | `public/font/fonts.css`、`mc-ascii.ttf`、`mc-unifont.woff2` | 已挂到全部 HTML 入口，供 `.mc-text` 使用 | — 暂无调用点，不硬造界面 |
| 方块目录（837 条） | 同上，`mode=cube` 过滤 | CubeStudio 左栏 | ✅ |
| 资源包导出 | `src/item/pack.js` | 完整编辑器右栏 + 原预览顶栏 | ✅ |
| 物品编辑器主题 token | `src/item/item-embed.css` | `.mccs-studio` 的 `--bg/--panel/--line/--ink/--dim/--accent` 已映射外壳 `--c-*/--line-2/--tx*` | ✅ 深色控件/选中态/文本域已换灰阶，独立页不受影响 |
| F3 操作搜索 | `src/ui/SearchMenu.jsx` | 全局 F3 / 顶栏“搜索” | ✅ Blender 式分组、类别 Lucide 图标、↑↓/Enter/Esc、最近操作；选中行/高亮色走 token |
| 世界嵌入皮肤 | `WorldHost.jsx` + `src/world.css` 的 `.app.embedded` | 世界工作区 | ✅ iframe 不能继承外壳变量，`.app.embedded` 显式对齐 `--c-0 / --c-1 / --line-2 / --tx-*`；旧 WorldApp 仍保留自己的变量名，避免整页重写 |
| 动画曲线 / 时间线 token | `Graph.jsx` / `Timeline.jsx` | 动画工作区 | ✅ 网格、零线、播放头、框选、自动关键帧红点改走 `--graph-*` / `--red` / `--tx-3`，不在 UI 里散落十六进制 |
| 大纲漏斗与搜索 | `src/ui/Outliner.jsx` | 大纲区域头 | ✅ 相机/物体漏斗真过滤（不再只调暗）、行内清除搜索、空态图标 |
| StructStudio 独立页 | `src/struct/StructStudio.jsx`（209 行） | 结构工作区 `src/ui/Struct.jsx`（365 行） | ✅ 外壳为超集：样本轨、分组、批量图、生成器 |
| EntityStudio 独立页（盔甲/纹饰/染皮） | `src/entity/EntityStudio.js`（496 行，非 React） | 实体工作区 `src/ui/Entity.jsx` + 时间线 | ◐ 模型/片段/骨骼/贴图/AI 已原生；盔甲、纹饰、皮革染色、盔甲架仍只在独立页，`EntityView` 没有 `setGear` |
| WorldApp 旧世界页 | `src/WorldApp.jsx`（2,153 行） | 第七工作区“世界”同源 iframe | ◐ 过渡宿主；旧页内工具全可达，未原生化 |
| gltest | `gltest.html` | 不进入产品外壳 | — 开发页 |

## 这轮做了什么

1. **完整编辑器进外壳**：物品工作区顶栏新增“物品编辑 / 方块编辑”，直接挂载其他线的 `ItemStudio`，不再只做图标预览。
2. **样式隔离**：新增 `src/item/item-embed.css`，用 `@scope (.mccs-studio)` 限定原编辑器样式；`item.css` 仍只给独立页用，避免 `:root`、`body`、全局按钮样式污染外壳。
3. **首屏不再空**：编辑器打开时自动选一个代表对象——方块模式选石头，物品模式选钻石剑；目录、状态行、视口立即有内容。
4. **草稿分键**：物品模式仍用 `mccs.item.draft`，方块模式改用 `mccs.cube.draft`；在外壳里来回切模式，不会把石头的草稿恢复进物品。
5. **陶罐花纹入口**：`decorated_pot` 在目录里是 `special`，但有方块面；方块筛选不再只认 `k==='block'`，否则新加的花纹 UI 搜不到。花纹下拉也补了深色控件样式，并在断言里真的切到 `blade`。
6. **命令表接入**：`物品` 菜单和 F3 可搜“完整 ItemStudio”“CubeStudio”“返回物品预览”，不用记按钮位置。
7. **旧世界页入口**：`帮助 → 打开旧世界页`，保留其他线的世界工具，不把功能线的工作丢掉。
8. **告示牌 / 旗帜全分辨率**：`e739fb1` 让告示牌优先走烘好的方块几何，`456eca0` 的全分辨率 quad 现在覆盖 `_sign` / `_wall_sign`；`c528bb9` 又加了 4 行文字、16 色文字色和发光文字层。嵌入版按实际几何选 `oak_sign`，断言会写入 `Hello MC / 你好，方块` 并确认文字框与全分辨率状态。
9. **旗帜图案 / 图案颜色**：`bf61e05` 增加“旗帜图案”下拉，`bc52582` 补了 16 色染料“图案颜色”，`456eca0` 把旗帜切到全分辨率 quad 通路；嵌入后两个下拉都由 `item-embed.css` 统一成深色 select，断言切到 `red + creeper` 并检查状态行「全分辨率」；全分辨率时体素工具置灰并显示「体素工具已停用」。
10. **世界工作区（过渡）**：顶栏第七页签“世界”把旧 WorldApp 装进同源 iframe；`?embed=1` 隐藏旧页标题和跨页链接，外壳保留区域头和“新窗口打开”。嵌入态把旧页面板压到 300px、圆角和控件密度对齐 Blender 皮肤，视口改为满幅；文件选择按钮、复选框、`select` 箭头和语音行换行已按外壳灰阶收紧，冻结竖排的语音提示重新变成两行；上游新增的追踪精度档、对齐整循环按钮随 iframe 自动出现，`ui:assert` 会检查它们存在，并核对文件按钮灰度 `rgb(56,56,56)` 与语音行 `white-space: normal`；alpha.15 的洋葱皮预设（1/3/6/12 帧，默认 3，localStorage 记忆）也在 iframe 内自动生效；`2c5b394` 的日出扇面/星场、`4662eb0` 的原版太阳/八相月盘都随 iframe 自动可见，无需外壳再加控件。
11. **附魔光效**：`29da302` 给完整编辑器加“附魔光效”开关，紫色脉冲按时间和位置滚动；UI 把它纳入右栏“体素 AO / 正交”同一行，断言检查开关存在。
12. **动作轨道**：`BoneTree` 取代浏览器原生 `<details><input type=range>`，6 组骨骼、每轴 20px 行高、`NumberField` 拖动改选中帧；`ui:assert` 新增“动作轨道”区域，验证复制 `wave` 后 9 帧、6 组骨骼、曲线视图、状态行“正在编辑第”。
13. **盔甲纹饰**：`ce1cf76` 的纹饰控件随完整 ItemStudio 自动进入外壳；`b485651` 把 8 段材料色收到 `shared/trim.js`，同材质走 darker 色板。断言选 `diamond_chestplate`，确认“盔甲纹饰”两个下拉和 `gold/coast` 选项。
14. **旗帜图案回归修复**：`ce1cf76` 往 `Sampler.compose()` 塞了未定义的 `pal/LEVELS`，导致任何图案合成抛 `ReferenceError`；已恢复 `compose()` 只做 tint，调色板只走 `overlay()`。
15. **验收**：`ui:assert` 检查内嵌编辑器（宿主、目录行数、标题、自动选中、画布宽/像素、右栏宽、返回预览卸载、陶罐花纹 `blade`、旗帜 `red + creeper`、告示牌 `oak_sign` + 文字层、全分辨率状态）、世界 iframe 面板（宽 300、旧标题隐藏、视口铺满、追踪档、整循环、文件按钮灰度、语音行换行）、大纲漏斗与 F3 搜索（类别图标/键盘提示栏）；现在 14 个区域全绿（新增大纲过滤、动作轨道、盔甲纹饰）。
16. **曲线通道列表**：`Graph.jsx` 左侧新增 112px 通道区，4 条通道带颜色条、关键帧计数和 Eye/EyeOff 显隐；隐藏当前通道时自动切到下一条可见通道，避免坐标轴/读数停在一个看不见的通道上。`ui:assert` 动画区新增通道列表宽度、行数、显隐按钮检查。

## 未跟进 / 下一步

- **WorldApp 原生化**：旧页 2,153 行里有贴结构、60fps 导出、语音驱动等外壳没有的工具面板。现在有“世界”过渡宿主，下一步按“面板”逐个搬成原生区域（先渲染后端 / 世界传送 / 贴结构），搬一个删一个；不要为了 UI 重写引擎。过渡期旧页的 `?embed=1` 还会请求可选的 `/entity/atlas.png`，断言已忽略这条资源 404。
- **两套 ItemStudio 去留**：现在外壳通过宿主复用独立页，代码仍有两套入口（`src/ui/ItemStudio.jsx` 预览版、`src/item/ItemStudio.jsx` 完整版）。UI 线先保证两套视觉与入口一致；是否合并组件由后续架构决定。
- **实体盔甲/纹饰未进统一外壳**：`b1ada25` / `b485651` / `cad2aa4` 的盔甲材质、8 段纹饰、皮革染色、盔甲架只在 `src/entity/EntityStudio.js` + `entity.html`；统一 `EntityView` 仍是裸人形。UI 线没有只加空控件；要接必须先把 `armorFaces` / `overlayTex` / `setGear` 搬进 `EntityView`，这属于引擎工作，不能在 UI 提交里假装完成。
- **盔甲架贴图缺失**：`cad2aa4` 期望 `public/entity/armorstand.png`，仓库里没有；因此统一实体下拉也暂不列“盔甲架”，避免回退成玩家皮肤。
- **样式 token 深化**：物品/方块编辑器已把 `--bg/--panel/--line/--ink/--dim/--accent` 映射到外壳 `--c-* / --line-2 / --tx*`；世界 iframe 仍用它自己的 `world.css`，但嵌入态色值已与外壳同灰阶，文件/复选/语音/`select` 控件皮肤已对齐。下一步只清旧页残留硬编码。
- **截图**：`docs/assets/` 根目录是当前 `alpha.23` 截图：`ui.png`、`anim.png`、`anim-track.png`、`face-channels.png`、`item-editor.png`、`cube-editor.png`、`banner-editor.png`、`sign-editor.png`、`hanging-sign.png`、`glint-editor.png`、`entity.png`、`command-search.png`、`outliner-filter.png`、`struct.png`、`armor-trim.png`、`world-workspace.png`。旧的 UI 截图归档在 `docs/assets/archive/pre-alpha22/` 和 `docs/assets/archive/alpha.22/`，只作对照，文档不引用；独立页截图仍在 `out/page-*.png`。
