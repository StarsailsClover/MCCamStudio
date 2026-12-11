# UI 盘点：其他工作线新增界面与外壳覆盖

> UI 线只做界面与交互，不把引擎功能搬进外壳。这里的“接入”指界面可见、可操作、样式隔离，不改变渲染/建模实现。

## 现状矩阵

| 界面 / 组件 | 其他线位置 | 统一外壳 | 状态 |
| --- | --- | --- | --- |
| ItemStudio 完整编辑器 | `src/item/ItemStudio.jsx`（1,202 行） | 物品工作区 → “物品编辑” | ✅ 已原生挂载 |
| CubeStudio | 同一内核 `mode="cube"`；`src/cube/main.jsx` | 物品工作区 → “方块编辑” | ✅ 已原生挂载 |
| 方块状态选择 | `ItemStudio` 右栏 `variant / facing` | 随 CubeStudio 一起接入 | ✅ |
| 陶罐花纹 / cube compose | `bad7d41` 起的 `shapes` / 花纹控制 | 随 CubeStudio 一起接入 | ✅ |
| 告示牌 / 悬挂牌全分辨率 | `e739fb1` 的 `forcedBlock` + `ea65b4c` 的正面/背面/悬挂文本 + `7647f21` 的 16 档姿态 + `c02aac5` 的文字随板面旋转 | 随完整编辑器接入 | ✅ 方块几何、全分辨率、最多 4 行文字；正面/背面各一套文字、颜色、发光；普通/墙挂/悬挂三套变换；`rotation` 22.5° 档下文字与模型同向旋转，UI 保留正/背输入；改色/改字会使 `sign__text_front/back` 缓存失效并重传 |
| 附魔光效 | `29da302` 的 `glint` / `uGlint` / `uTime` 时间脉冲 | 内嵌完整编辑器右栏 | ✅ 开关“附魔光效”，透视/正交都生效；截图 `docs/assets/glint-editor.png` |
| 旗帜图案 / 图案颜色 / 20×40 布面 | `bf61e05` / `bc52582` / `456eca0` 的 `bannerPattern` / `bannerTint` / 全分辨率 quad | 随完整编辑器接入 | ✅ 全分辨率；20×40 布面不再被 16³ 裁切；全分辨率图案按染料色乘 RGB 上屏，状态行标记「全分辨率（体素编辑不可用）」 |
| 画笔 / 层片 / 取色 / 撤销 / 作品库 | `ItemStudio` 的 `tool / layer / library` | 随完整编辑器接入 | ✅ |
| 物品目录（1,686 条） | `src/item/catalog.js` + `catalog.json` | 完整编辑器左栏 | ✅ |
| MC 26.4 字体（MC Bitmap / Unifont） | `public/font/fonts.css`、`mc-ascii.ttf`、`mc-unifont.woff2` | 已挂到全部 HTML 入口，供 `.mc-text` 使用 | — 暂无调用点，不硬造界面 |
| 方块目录（837 条） | 同上，`mode=cube` 过滤 | CubeStudio 左栏 | ✅ |
| 资源包导出 | `src/item/pack.js` | 完整编辑器右栏 + 原预览顶栏 | ✅ |
| 物品编辑器主题 token | `src/item/item-embed.css` | `.mccs-studio` 的 `--bg/--panel/--line/--ink/--dim/--accent` 已映射外壳 `--c-*/--line-2/--tx*` | ✅ 深色控件/选中态/文本域已换灰阶，独立页不受影响 |
| F3 操作搜索 | `src/ui/SearchMenu.jsx` | 全局 F3 / 顶栏“搜索” | ✅ Blender 式分组、类别 Lucide 图标、↑↓/Enter/Esc、最近操作；选中行/高亮色走 token |
| 大纲漏斗与搜索 | `src/ui/Outliner.jsx` | 大纲区域头 | ✅ 相机/物体漏斗真过滤（不再只调暗）、行内清除搜索、空态图标 |
| StructStudio 独立页 | `src/struct/StructStudio.jsx`（209 行） | 结构工作区 `src/ui/Struct.jsx`（365 行） | ✅ 外壳为超集：样本轨、分组、批量图、生成器 |
| EntityStudio 独立页 | `src/entity/EntityStudio.js`（270 行，非 React） | 实体工作区 `src/ui/Entity.jsx` + 时间线 | ✅ 外壳为超集：模型/片段/骨骼/贴图/AI |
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
12. **验收**：`ui:assert` 检查内嵌编辑器（宿主、目录行数、标题、自动选中、画布宽/像素、右栏宽、返回预览卸载、陶罐花纹 `blade`、旗帜 `red + creeper`、告示牌 `oak_sign` + 文字层、全分辨率状态）、世界 iframe 面板（宽 300、旧标题隐藏、视口铺满、追踪档、整循环、文件按钮灰度、语音行换行）、大纲漏斗与 F3 搜索（类别图标/键盘提示栏）；现在 13 个区域全绿。

## 未跟进 / 下一步

- **WorldApp 原生化**：旧页 2,153 行里有贴结构、60fps 导出、语音驱动等外壳没有的工具面板。现在有“世界”过渡宿主，下一步按“面板”逐个搬成原生区域（先渲染后端 / 世界传送 / 贴结构），搬一个删一个；不要为了 UI 重写引擎。过渡期旧页的 `?embed=1` 还会请求可选的 `/entity/atlas.png`，断言已忽略这条资源 404。
- **两套 ItemStudio 去留**：现在外壳通过宿主复用独立页，代码仍有两套入口（`src/ui/ItemStudio.jsx` 预览版、`src/item/ItemStudio.jsx` 完整版）。UI 线先保证两套视觉与入口一致；是否合并组件由后续架构决定。
- **样式 token 深化**：物品/方块编辑器已把 `--bg/--panel/--line/--ink/--dim/--accent` 映射到外壳 `--c-* / --line-2 / --tx*`；世界 iframe 仍用它自己的 `world.css`，但嵌入态色值已与外壳同灰阶，文件/复选/语音/`select` 控件皮肤已对齐。下一步只清旧页残留硬编码。
- **截图**：`docs/assets/command-search.png`（F3 搜索）、`docs/assets/outliner-filter.png`（只显示相机）、`docs/assets/item-editor.png`、`docs/assets/cube-editor.png`、`docs/assets/banner-editor.png`、`docs/assets/sign-editor.png`、`docs/assets/hanging-sign.png`（`rotation=4` + 白字）、`docs/assets/glint-editor.png`（附魔光效）为当前内嵌效果；`docs/assets/world-workspace.png` 是第七工作区；独立页截图仍在 `out/page-*.png`。
