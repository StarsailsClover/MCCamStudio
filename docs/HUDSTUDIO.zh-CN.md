# HUDStudio 锚点

状态：**H1 资产真值 + H2 快捷栏组合的切片已开工**。写于 2026-12-12，基线 `26.2.0-alpha.49`。

当前已落地：`public/hud/` 33 张 PNG（29 条索引 + 4 张裁切容器面板）、`src/hud/catalog.js`、`public/hud/assets.json`（`npm run hud:assets`）、`src/ui/HudStudio.jsx`。未落地：`layout.js`、`compose.js`、`pack.js`、九宫格拉伸编辑器、容器槽位与导出。

HUDStudio 是第四条资产线：把 26.4 的 HUD、物品栏/容器界面、原版控件从客户端资源里取出，
做成可预览、可组合、可导出的 2D GUI 资产。**不是玩法线**，也不接管 UI 线的外壳与交互。

## 1. 为什么单独开

现在的物品、方块、实体都是「资产 + 预览器」：资产有唯一出处，预览器只负责看和调。
HUD 还没有这条线，结果是：

- 物品栏、快捷栏、血量/饥饿/护甲/氧气/经验条这些贴图没有统一入口，容易出现手画的替代品；
- 176×166 的容器背景如果直接按截图临摹，槽位会差 1–2 px；
- 26.4 的 HUD 已经拆成 `gui/sprites/**` 小图，不再是一张旧版 `widgets.png`，需要按 sprite 路径索引；
- UI 线要用这些资产时，不应该再复制一份贴图和一套坐标。

HUDStudio 的目标是把「原版资产 + 原版坐标 + 可复现的预览」做成一份可被 UI 线直接消费的输出。

## 2. 范围

### 2.1 游戏内 HUD

- 快捷栏：`hotbar.png`（182×22）、`hotbar_selection.png`（24×23）、副手左右槽。
- 状态：心（普通/中毒/凋零/冰冻/吸收/硬核/载具，满/半/空/闪烁）、饥饿、护甲、氧气、经验条、跳跃条。
- 准星、攻击指示器（背景/进度/满）、效果图标（普通/环境）。
- 定位条、旁观者菜单、Boss 条（22 张 sprite，含 `notched_*` 变体）。
- Toast、提示/工具提示底、玩家列表等叠加层。

### 2.2 物品栏与容器

- 玩家物品栏：`container/inventory.png`（256×256 图集，实际 blit 176×166）、2×2 合成、盔甲槽、副手槽。
- 工作台、熔炉、高炉、烟熏炉、箱子（`generic_54`）、潜行者盒、漏斗、发射器、酿造台、铁砧、附魔台、
  砂轮、织布机、制图台、切石机、村民交易、信标、锻造台、创造模式物品栏标签页。
- 槽位/按钮/滚动条等 `gui/sprites/container/**`，共 129 张 sprite。

### 2.3 原版控件

- `gui/sprites/widget/**`（37 张）：按钮、文本输入框、滑块、页签、滚动条等。
- `gui/sprites/icon/**`（23 张）、`gui/sprites/toast/**`（11 张）、`recipe_book/**`（31 张）。
- 标题/菜单背景只做资产索引，不优先做成品界面。

### 2.4 不在范围内

- 生命值、饥饿值、经验值、背包内容等**玩法状态**；HUDStudio 只接受一份样例状态并画出来。
- 玩家与容器的交互逻辑、拖拽物品、交易、合成判定；这些归玩法线。
- 外壳顶栏、工作区、区域树、焦点与快捷键；这些归 UI 线。
- 字体：继续用现有 `public/font` 的 MC Bitmap / Unifont，不重做字体。

## 3. 资产事实

客户端 jar：`/home/user/Doubao/chats/38459484614393602/mcworld/dl/client.jar`
（资源根 `assets/minecraft/`）。

26.4 的 `textures/gui/**` 共 **572** 张 PNG，按目录：

| 目录 | 数量 | 用途 |
| --- | ---: | --- |
| `textures/gui/sprites/hud/**` | 84 | 快捷栏、心、饥饿、护甲、氧气、经验、准星、定位条 |
| `textures/gui/sprites/boss_bar/**` | 22 | Boss 条背景/进度，含分节变体 |
| `textures/gui/sprites/container/**` | 129 | 槽位、按钮、滚动条等容器 sprite |
| `textures/gui/container/**` | 26 | 26 张容器背景图集（含创造模式 3 张） |
| `textures/gui/sprites/widget/**` | 37 | 原版控件 |
| `textures/gui/sprites/icon/**` | 23 | UI 图标 |
| `textures/gui/sprites/toast/**` | 11 | Toast |
| `textures/gui/sprites/recipe_book/**` | 31 | 配方书 |
| `textures/gui/sprites/advancements/**` | 33 | 进度界面 |
| 其余（title/realms/social/...） | 176 | 暂不优先 |

几个已核对的尺寸（不是记忆值）：

- `sprites/hud/hotbar.png` = 182×22
- `sprites/hud/hotbar_selection.png` = 24×23
- `sprites/hud/heart/full.png`、`food_full.png`、`armor_full.png` = 9×9
- `sprites/hud/experience_bar_background.png` = 182×5
- `sprites/hud/crosshair.png` = 15×15
- `container/inventory.png`、`generic_54.png`、`crafting_table.png`、`furnace.png` = 256×256
- `sprites/widget/button.png`、`text_field.png` = 200×20

容器图集是 256×256，但原版只 blit 左上角的 176×166；不能把整张图当背景拉伸。
`.mcmeta` 动画（如果存在）必须按帧表读取，不能只取第一帧。

## 4. 坐标与缩放

HUDStudio 内部只认 **GUI 像素**，不认 CSS 像素：

- 所有布局常量来自 26.4 的 `Gui` / `AbstractContainerScreen` / `GuiGraphics.blit`，不按截图量。
- 预览画布用整数倍缩放（1×/2×/3×/4×），关闭 `imageSmoothing`；半像素会直接变成错位。
- HUD 锚点以「快捷栏底边距屏幕底边」为基准；不同 GUI 宽度下只在水平方向居中，不按比例拉伸。
- 容器界面以 176×166 的可见区域居中；槽位步进按原版 `Slot` 的 18 px，不从贴图反推。
- 1× 只用于像素审查；正常预览从 2× 起，避免把 1 px 边线看成 2 px。

具体常量在 H1 从反编译源码抄进 `src/hud/layout.js`，本文不提前写死未核对的值。

## 5. 计划中的结构

```
src/ui/HudStudio.jsx        # 外壳内第八工作区「界面」
src/hud/catalog.js          # 人工核对过的资产表（唯一真源）
public/hud/                 # 33 张原版 PNG + assets.json
scripts/hud-manifest.mjs    # catalog.js → assets.json
```

未建 `hud.html`：HUDStudio 作为统一外壳的第八工作区运行，不另起独立页。

输出契约（给 UI 线）：

```json
{
  "id": "minecraft:hud/hotbar",
  "tex": "hud/sprites/hud/hotbar.png",
  "size": [182, 22],
  "frames": 1,
  "nineSlice": null,
  "tint": null
}
```

组合层只暴露纯函数：

```js
drawHud(ctx, state, { scale })
drawContainer(ctx, screenId, state, { scale })
```

`ctx` 是普通 Canvas 2D 上下文；不依赖 React、不依赖外壳、不创建 DOM。UI 线可以把它嵌进
Canvas，也可以只消费 `assets.json` + `layout.js`，自己画壳。

## 6. 里程碑

### H0 锚点（已完成）

- 本文档；锚点先于实现。
- 在 `docs/STATUS.zh-CN.md` 留一条指向本文的入口，避免下一位代理重新发现。

### H1 资产真值（部分完成）

- 已从 `client.jar` 抽出 29 条索引资产 + 4 张裁切容器面板；容器面板为 176×166 可见区。
- 已生成 `public/hud/assets.json`：id、category、path、size、defaultScale、source、note；`npm run hud:assets` 可重建。
- 尚未接 `.mcmeta` 帧和九宫格候选；`layout.js` 未落地。

### H2 快捷栏与玩家物品栏（快捷栏组合已做雏形）

- 快捷栏 + 选中框 + 心/饥饿/经验条组合预览已在右栏渲染；仍是样例状态，不是可拖拽物品栏。
- 玩家物品栏：176×166 可见区、2×2 合成、盔甲槽、副手槽、背包区。
- 槽位坐标、标题位置、玩家背包区从原版类抄，不从截图量；物品图标复用 ItemStudio 的图标输出。
- 用 2×/3× 截图与 26.4 原版对照；先做静态，不接玩法。

### H3 完整 HUD 与容器族

- 心/饥饿/护甲/氧气/经验条；准星与攻击指示器；效果图标。
- 工作台、熔炉、箱子（`generic_54`）、潜行者盒等容器背景与空槽。
- 样例状态滑杆（生命 0–20、饥饿、护甲、氧气、经验、选中槽）。

### H4 控件与叠加层

- 按钮/输入框/滑块/页签；Boss 条、效果图标、Toast、定位条、旁观者。
- 九宫格与 tint 在这层统一，不在每个界面里重复写。

### H5 导出与交接

- `npm run hud:assets` 生成资产清单；`npm run hud:shot` 出固定样例截图。
- UI 线消费 `public/hud/assets.json` + `src/hud/layout.js`；不复制贴图、不另写坐标。
- 资源包导出只在资产层做，不把 HUDStudio 的预览状态写进包。

## 7. 验收

- 每张 PNG 的字节来自 26.4 客户端资源，不做重绘、不换色、不锐化。
- 所有预览在整数缩放下像素对齐；1× 截图没有半像素模糊。
- 快捷栏 182×22、选中框 24×23、心/饥饿/护甲 9×9、经验条 182×5 与 jar 尺寸一致。
- 容器可见区 176×166，槽位 18 px 步进；与原版截图叠加时边线对齐。
- `.mcmeta` 动画按帧播放；缺帧/缺图必须报错，不用占位图静默通过。
- HUD 状态样例可复现：同一份 state + scale 得到同一张图。

## 8. 风险与边界

- **资产已落盘但坐标未落盘**：`public/hud/` 与 `assets.json` 已可用；`layout.js` 未完成前只能按 sprite 原尺寸预览，不能按容器槽位布局。
- **GUI 缩放**：窗口尺寸、GUI scale、设备像素比三者混用会得到「看起来差不多但差 1 px」的结果；
  统一在 GUI 像素层算，最后只做整数放大。
- **容器不只是贴图**：槽位、标题、玩家背包区、按钮都有原版坐标；只抽 PNG 不做布局等于没做。
- **文本**：HUD 文本有阴影偏移和字体宽度，必须走现有 MC 字体；不能用系统字体量宽度。
- **玩法状态**：HUDStudio 只提供样例状态，不实现生命/饥饿/经验规则。
- **UI 线边界**：外壳、工作区、焦点、快捷键归 UI 线；HUDStudio 不抢外壳，只交付资产和绘制函数。

## 9. 已落地的 UI 切片

- 第八工作区「界面」：`src/ui/HudStudio.jsx`，左栏 20 个 HUD、5 个容器、4 个控件，带搜索；中间像素预览（棋盘/深/浅底、1–8×）；右栏属性、快捷栏组合与使用约定。
- 入口接线：`src/state/layout.js`（`界面` → `hud`）、`TopBar`、`AreaTree`、`App.jsx`。
- 回归：`scripts/ui-assert.mjs` 新增「界面」用例（3 分类、≥20 行、236/286 双栏、364px 预览、画布高）。
- 截图：`docs/assets/hud.png`（1440×900，alpha.49）。
- 资产清单：`public/hud/assets.json`，由 `npm run hud:assets` 从 `catalog.js` 生成。

## 10. 交接给 UI 线

UI 线需要 HUD 时，按这个顺序接：

1. 直接读 `public/hud/assets.json` 确认 sprite id 与尺寸；`npm run hud:assets` 可重建。
2. H2 完成后接 `drawHud(ctx, state, { scale })`；state 由玩法线或样例提供。
3. H3 完成后接 `drawContainer(ctx, screenId, state, { scale })`；物品图标走 ItemStudio 已有输出。
4. 需要新界面时先加 manifest 条目，不在 UI 组件里手画原版贴图。
5. UI 线自己的外壳样式继续走 `docs/UI.zh-CN.md` 的 token，不把 HUDStudio 的预览样式带进外壳。

这份锚点只定义「资产从哪里来、坐标以谁为准、UI 线怎么拿」，不定义 HUDStudio 的具体 React 布局。
