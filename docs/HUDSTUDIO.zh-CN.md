# HUDStudio 锚点

状态：**H1 资产真值、H2 快捷栏 + 玩家物品栏、H3 状态条/准星、H3.6 全部标准容器 + 熔炉进度、H3.7 马/鹦鹉螺坐骑容器、H3.8 创造模式物品栏、H4.0 基础控件、H4.1 Boss/效果/Toast/定位条、H4.2 工具提示/玩家列表/旁观者/跳跃条、H4.3 页签/滚动条、H4.4 玩家列表心形显示状态、H4.5 收纳袋工具提示、H4.6 活跃玩家工具提示、H4.7 附魔/药水文本样式完成、H5 资源包/组合定义导出完成**。写于 2026-12-12，基线 `26.2.0-alpha.64`。

当前已落地：`public/hud/gui/**`（572 PNG / 55 mcmeta / 48 个九宫格）+ `public/hud/mob_effect/**`（41 个 18×18 状态图标，单独 manifest 表，不计入 GUI 572）、`public/hud/assets.json`、`src/hud/catalog.js`（29 条人工命名）、`public/hud/curated.json`、`src/ui/HudStudio.jsx`（UI 线第八工作区），以及 H2 的 `src/hud/layout.js` / `assets.js` / `draw.js` 与独立验收页 `hud.html`（自 `alpha.59` 起仅 `build:legacy` 产出）。H3 已落生命/护甲/饥饿/氧气/经验条与准星；H3.6 已补齐 26 个标准容器 id 的布局与背景绘制（含熔炉燃烧/烧炼进度），H3.7 补马/鹦鹉螺坐骑容器，合计 28 个 id。UI 工作区的槽位蒙版已改为消费上游 `inventoryLayout()` / `containerLayout()`，不再保留第二套坐标。H5 已落地 `src/hud/compose.js` / `src/hud/pack.js`：所选资产或当前分类可导出原版路径资源包（PNG + .mcmeta），九宫格/槽位/动画元数据可导出定义 JSON，9 格快捷栏与状态条可导出组合 JSON；动画资产已从只显示首帧改为按帧表循环播放。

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

## 5. 结构

```
src/ui/HudStudio.jsx        # 外壳内第八工作区「界面」
src/hud/catalog.js          # 29 条人工命名（中文名 / 备注 / 默认倍率）
public/hud/assets.json      # 全量清单：572 PNG / 55 mcmeta / 48 nine-slice
public/hud/gui/**           # 26.4 原版 PNG 与 .mcmeta，未重编码
public/hud/curated.json     # catalog → 精选清单，供文档/测试消费
scripts/bake-hud.mjs        # jar → gui/** + assets.json
scripts/hud-manifest.mjs    # catalog.js → curated.json
src/hud/layout.js           # 快捷栏 / 物品栏原版坐标
src/hud/assets.js           # manifest + 懒加载
src/hud/draw.js             # drawHotbar / drawInventory / drawStatus / drawHud
src/hud/compose.js          # 9 格快捷栏 + 状态条 + 槽位定义 JSON
src/hud/pack.js             # PNG + .mcmeta → 原版路径资源包 zip
hud.html                    # LEGACY：H2 资产/坐标冻结夹具，仅 build:legacy 产出
```

统一外壳的第八工作区由 `src/ui/HudStudio.jsx` 承担；`hud.html` 自 `alpha.59` 起不再进入默认生产构建，只随 `npm run build:legacy` 产出，作为 H2 布局层的冻结夹具。

全量清单片段：

```json
{
  "schema": 1,
  "client": "26.4",
  "guiRoot": "hud/gui",
  "count": 572,
  "assets": [
    {
      "id": "minecraft:hud/hotbar",
      "kind": "sprite",
      "path": "hud/gui/sprites/hud/hotbar.png",
      "source": "assets/minecraft/textures/gui/sprites/hud/hotbar.png",
      "size": [182, 22],
      "sha256": "57aad603aafc75cea079d8db04b3029c1b1b5501eb0799971ccaf858876f52a7",
      "meta": null
    }
  ]
}
```

`meta.gui.scaling` 是九宫格，`meta.animation` 是帧表；`kind` 为 `sprite / screen / title / misc`。
组合层只暴露纯函数：

```js
drawHotbar(ctx, { assets, guiWidth, guiHeight, selectedSlot, hotbar, offhand })
drawInventory(ctx, { assets, guiWidth, guiHeight, items, playerPreview })
drawStatus(ctx, { assets, guiWidth, guiHeight, health, absorption, armor, food, airSupply, xpProgress, xpLevel, ... })
drawContainer(ctx, { assets, screenId, guiWidth, guiHeight, items, labels, litProgress, burnProgress })
drawHud(ctx, state)        // 快捷栏 + 状态条组合
```

## 6. 里程碑

### H0 锚点（已完成）

- 本文档；在 `docs/STATUS.zh-CN.md` 留入口。
- 没有提前建 `hud.html`，也没有复制贴图。

### H1 资产真值（已完成，alpha.50）

- `npm run hud:assets` = `scripts/bake-hud.mjs`：从 client.jar 原样抽 `textures/gui/**`，
  PNG 不解码重编码；`.mcmeta` 一并落盘。
- 落盘：`public/hud/gui/**`（627 个文件），`public/hud/assets.json`。
- 当前 **572 PNG / 55 mcmeta / 6 个动画 / 48 个九宫格**；每条 manifest 带 id、kind、路径、尺寸、
  SHA-256、九宫格和动画元数据。
- `npm run hud:test` 逐张校验 PNG 签名、尺寸、SHA-256、mcmeta 一致性；不通过就报具体路径。
- 已知 id 约定：`textures/gui/sprites/**` 用原版 sprite id（如 `minecraft:hud/hotbar`），
  容器/标题用项目 id（如 `mccs:gui/container/inventory`）。
- 不画替代图；缺图就是缺图。

### H2 快捷栏与玩家物品栏（布局层完成，alpha.51）

- UI 切片：快捷栏 + 选中框 + 心/饥饿/经验条组合预览已在统一外壳右栏渲染；这是样例状态，不是可拖拽物品栏。
- 全量资产浏览器已接 `assets.json`：HUD 84 / 容器 155 / 控件 135 / 其他 198，支持搜索和整数倍预览。
- UI 工作区消费同一套布局：物品栏 46 槽；H3.6/H3.7 的 28 个容器 id 全部可出槽位蒙版（箱子 1–6 行、熔炉家族、漏斗、信标、村民交易等）；槽位按 `all` 画 18×18 底框，物品区仍是 16×16。
- 容器裁切按可见高度：工作台/熔炉 176×166、generic_54 176×222、潜影盒 176×167；九宫格在 Canvas 上按 2× 最近邻拉伸预览。
- 槽位坐标仍只来自 `layout.js`，UI 不复制常量；拖拽物品、读写 NBT 仍未做；资源包导出见 H5。

用法：

```js
const assets = await loadHudAssets(); // 默认解析 ./hud/assets.json
await assets.preload(H2_ASSETS);
ctx.scale(scale, scale);
drawHotbar(ctx, { assets, guiWidth: 320, guiHeight: 240, selectedSlot: 2 });
```


### H3 状态条 / 准星（已完成，alpha.52）

- `src/hud/layout.js` 新增 `statusLayout`：心/护甲/饥饿/氧气 stride 8、9×9；生命基准 `guiHeight-39`，
  护甲与氧气 `guiHeight-49`（多行生命再上移），经验条 `(guiWidth-182)/2, guiHeight-29`。
- `drawStatus` 画 10 心/10 饥饿/10 护甲/10 气泡、XP 背景与进度、准星与 crosshair 攻击指示器；
  支持普通/中毒/凋零/冰冻/硬核/载具心形、伤害吸收、饥饿效果、闪烁变体。
- `hud.html` 新增「状态 HUD」预览和生命/吸收/护甲/饥饿/氧气/经验/等级滑杆；`out/hud-status.png` 是样例截图。
- XP 等级数字按 26.4 `ContextualBar.extractExperienceLevel` 居中；MC Bitmap 当前数字 advance 异常，
  这里用 MC Unifont 画等级数字，避免数字挤成问号。
### H3.6 全部标准容器 + 熔炉进度（已完成，alpha.55）

- `containerLayout(screenId, guiWidth, guiHeight)` 覆盖 **26 个标准容器 id**，全部来自 26.4 的 Menu/Screen：
  - 工作台 `crafting_table`：176×166，result `(124,35)`，3×3 craft `(30,17)`，标题 x=29。
  - 熔炉家族 `furnace` / `blast_furnace` / `smoker`：176×166，input `(56,17)`，fuel `(56,53)`，result `(116,35)`；标题居中。
  - 箱子 `chest_1..chest_6` / `generic_54`：176×(114+18×行数)，chest `(8,18)`，player y=`18+rows*18+13`。
  - 潜影盒 `shulker_box`：176×167，3×9 `(8,18)`。
  - 漏斗 `hopper`：176×133，5 槽 `(44,20)`，player `(8,51)`。
  - 发射器/投掷器 `dispenser` / `dropper`：176×166，3×3 `(62,17)`，标题居中。
  - 酿造台 `brewing_stand`：176×166，药水 `(56,51)`、`(79,58)`、`(102,51)`，材料 `(79,17)`，燃料 `(17,17)`，标题居中。
  - 铁砧 `anvil`：176×166，input `(27,47)`、`(76,47)`，result `(134,47)`，标题 `(60,6)`。
  - 附魔台 `enchanting_table`：176×166，item `(15,47)`，lapis `(35,47)`。
  - 信标 `beacon`：230×219，payment `(136,110)`，player `(36,137)`；`BeaconScreen` 自己画效果标签，本层不画 title/inventory。
  - 切石机 `stonecutter` `(20,33)/(143,33)`、织布机 `loom` `(13,26)/(33,26)/(23,45)/(143,57)`、
    制图台 `cartography_table` `(15,15)/(15,52)/(145,39)`、砂轮 `grindstone` `(49,19)/(49,40)/(129,34)`、
    锻造台 `smithing` `(8,48)/(26,48)/(44,48)/(98,48)`、合成器 `crafter` 3×3 `(26,17)` + result `(134,35)`。
  - 村民交易 `merchant`：276×166，buy `(136,37)/(162,37)`，result `(220,37)`，player `(108,84)`。
- `drawContainer` 新增 `litProgress` / `burnProgress`：
  - 火焰：14×14，`pixels=ceil(lit*13)+1`，自下而上裁剪；dest `(x+56, y+36+14-pixels)`。
  - 进度：24×16，`pixels=ceil(burn*24)`，自左向右裁剪；dest `(x+79, y+34)`。
  - 三个炉子分别使用 `minecraft:container/{furnace,blast_furnace,smoker}/...` sprite。
- `hud.html` 的「容器」模式扩成 28 项选择，并带燃烧/烧炼滑杆；截图覆盖熔炉、漏斗、信标、商人、锻造台、酿造台等。
- 仍未做：信标效果标签与按钮、商人交易列表、容器内文字输入框；坐骑的实体预览与马/鹦鹉螺自定义名称见 H3.7。

### H3.7 马 / 鹦鹉螺坐骑容器（已完成，alpha.55）

- 源码依据 `AbstractMountInventoryScreen` / `HorseInventoryMenu` / `NautilusInventoryMenu`：
  - 两者背景均 176×166，标题 `(8,6)`，玩家背包标题 `(8,72)`，玩家槽 `(8,84)`。
  - 马：鞍 `(8,18)`、护甲 `(8,36)`、储物 `(80,18)`；储物列数由 `storageColumns` 控制，0–5 列、每列 3 行。
  - 鹦鹉螺：鞍 `(8,18)`、护甲 `(8,36)`，无储物；玩家区同马。
- 槽位装饰按 `extractSlot`：马/鹦鹉螺的鞍与护甲槽各叠一张 18×18 `minecraft:container/slot`，马有储物时再叠
  `minecraft:container/horse/chest_slots`（宽 `storageColumns*18`、高 54）。
- 空槽图标：鞍 `minecraft:container/slot/saddle`；马护甲 `…/horse_armor`；鹦鹉螺护甲 `…/nautilus_armor_inventory`。
- `containerLayout(screenId, guiWidth, guiHeight, { storageColumns = 5 })` 与
  `drawContainer(ctx, { …, storageColumns })` 均支持动态列数；`storageColumns:0` 时不生成储物槽和 chest_slots overlay。
- `hud.html` 容器模式新增 `horse` / `nautilus`，马额外有 0–5 列滑杆；截图 `out/hud-container-horse.png` / `out/hud-container-nautilus.png`。
- 左侧黑色区域是原版实体预览区；HUDStudio 只画容器资产，不画实体/假马，实体渲染留给实体线。
- 未做：坐骑自定义显示名（当前用 `Horse` / `Nautilus` 占位）、真实 `inventoryColumns` 由玩法状态驱动、坐骑属性面板。

### H3.8 创造模式物品栏（已完成，alpha.56）

- 源码依据 26.4 `CreativeModeInventoryScreen` / `ItemPickerMenu` / `CreativeModeTabs`：
  - 背景 195×136；物品格 5×9，从 `(9,18)` 起、步进 18；玩家快捷栏 `(9,112)`。
  - 顶栏 `y=-28`、底栏 `y=132`；tab 26×32、间距 1，左组从 `leftPos` 排、右组从 `leftPos+195-rightWidth` 排。
  - 14 个 tab：顶部 Building Blocks/Colored Blocks/Natural Blocks/Functional Blocks/Redstone Blocks，右侧 Hotbar/Search；
    底部 Tools & Utilities/Combat/Food & Drinks/Ingredients/Spawn Eggs，右侧 Operator Utilities/Inventory。
  - 滚动条 `(175,18)` 12×15，轨道高 112，thumb y = `18 + (112-15)*scroll`。
  - 搜索框 `(82,6)` 80×9，仅 search tab 可见；背景图 `tab_item_search` 已烘焙输入框。
  - Inventory tab 的 41 个槽：四护甲 `(54,6)/(54,33)/(81,6)/(81,33)`、副手 `(35,20)`、主背包 3×9 `(9,54)`、快捷栏 `(9,112)`。
- `creativeLayout(guiWidth, guiHeight, { selectedTab = 0, scroll = 0 })`：
  返回 `tabs`、`selectedTab`、`texture`、`title`、`searchBox`、`scrollbar`、`grid`、`hotbar`、`all`。
- `drawCreativeInventory(ctx, { assets, selectedTab, scroll, items, tabIcons, searchText })`：
  - 先画未选中 tab，再画选中 tab 的背景，最后画选中 tab；背景会盖住 tab 与屏幕重叠的 4 px。
  - 背景按 tab 切换 `tab_items` / `tab_item_search` / `tab_inventory`。
  - `tabIcons` 是调用方传入的 16×16 图标（ItemStudio/UI 线），HUD 层不伪造物品图标。
  - 不实现搜索过滤、物品内容、拖拽；这些归玩法/UI 线。
- `hud.html` 容器模式新增 `creative`，带 14 tab 下拉与滚动滑杆；截图 `out/hud-creative*.png`。


### H4 控件与叠加层

- H4.0 已落 `src/hud/widgets.js`：
  - `drawNineSlice` 直接读 manifest 的 `meta.gui.scaling.border`（数字或 left/top/right/bottom 对象）。
  - Button 200×20，`widget/button{,_highlighted,_disabled}`，border=3；文字居中。
  - EditBox 200×20，`widget/text_field{,_highlighted}`，border=1；文本起点 `x+4`、垂直居中，提示色 `0x707070`、正文色 `0xE0E0E0`。
  - Slider 200×20，`widget/slider{,_highlighted}`；handle 8×20，x=`x + floor(value*(w-8))`。
  - Checkbox 20×20 四态；`widgetShowcaseLayout` / `drawWidgetShowcase` 给独立验收页用。
- H4.3 补页签与滚动条（`src/hud/widgets.js`）：
  - `tabLayout` / `drawTab`：`widget/tab{,_selected,_highlighted,_selected_highlighted}`，130×24，
    九宫格 border 左/上/右 2、下 0；选中态先铺 `mccs:gui/menu_background`，未选中文字下移 3px。
  - `scrollAreaLayout` / `drawScrollArea`：`widget/scroller` / `widget/scroller_background`，宽 6、最小高 32；
    `scrollerH = clamp(floor(h*h/contentHeight), max(32,h-8), h)`，`y` 按 `scrollAmount/maxScroll` 落在轨道内；
    内容不足时不画轨道和 scroller。只计算/绘制，不接管滚动输入。
- `hud.html` 新增「控件」模式，宽度 80–280 与聚焦开关；H4.3 验收页加入三枚页签和右侧滚动条；
  截图 `out/hud-widgets.png`。
- H4.4 玩家列表心形显示状态（`createHealthState` / `updateHealthState` / `isHealthStateBlinking`）：
  - 掉血闪烁 20 tick、回血闪烁 10 tick；显示值在最后一次变化后超过 20 tick 才追平真实值；
  - `isBlinking` 在 `blinkUntil - guiTicks` 的 6 tick 周期内取后半段；
  - `drawPlayerList` 接收 `guiTicks` / `healthStates`，按显示值画满/半心与 `*_blinking` 容器；
    没有状态对象时退回静态 `health` / `displayedHealth`。
- H4.5 收纳袋工具提示（`bundleTooltipLayout` / `drawBundleTooltip`）：
  - 固定宽 96；非空时 `gridRows=ceil(min(12,count)/4)`，格子 24×24，从右下往左上排；
  - 进度条 96×13，填充宽 `floor(fraction*94)`，满时切 `bundle_progressbar_full`；
  - 空格/选中/前置高亮使用 `container/bundle/slot_*`；物品图标由调用方注入，HUD 不渲染物品模型；
  - 空收纳袋接受已折行的说明文本，高度为 `lines*9+13+8`。
- H4.6 活跃玩家工具提示（`activePlayersTooltipLayout` / `drawActivePlayersTooltip`）：
  - 行高 12、头像 10×10 位于 `x+2`，名字在头像右侧 `x+14`、`y+2`；
  - 宽 `maxNameWidth+16`，高 `players.length*12+2`；头像仍从调用方的 64×64 皮肤裁正面/帽子层；
    无玩家时只剩 2px 高空提示，不生成占位行。
- H4.7 附魔/药水文本样式（`src/hud/text.js`）：
  - 16 色使用 26.4 `TextColor` 的真实 RGB；`Rarity` 为 common white / uncommon yellow /
    rare aqua / epic light_purple，`ItemStack#getStyledHoverName` 有 `CUSTOM_NAME` 时再 italic；
  - `Enchantment#getFullname` 普通附魔 gray、cursed red；等级不是 1 或 maxLevel 不是 1 时
    追加 `enchantment.level.N`（1..10 为 I..X）；
  - `PotionContents#addPotionTooltip` 效果行按 `MobEffectCategory`（beneficial/neutral blue、
    harmful red），`potion.whenDrank` dark_purple，正面属性 blue、负面属性 red；
  - `Font$PreparedTextBuilder#getShadowColor`：阴影为文字 RGB*0.25；粗体每个非空白字形推进 +1px；
    `drawTooltip` 的 `title` / `lines` 接受字符串或 span 数组，按 170px 折行并保留空行；
  - 新增 `tooltipenchanted` / `tooltippotion` 场景；截图 `out/hud-overlay-tooltip-enchanted.png`、
    `out/hud-overlay-tooltip-potion.png`。
- H4.1 已落 `layout.js` / `draw.js` 的 Boss 条、背包侧效果列、Toast 栈、定位条：
  - Boss 条：`bossBarLayout` / `drawBossBars`。182×5、x=`guiWidth/2-91`、y=12、每条 +19；
    只画到 `guiHeight/3`；7 色背景/进度 + 4 组 notched overlay；标题居中、`y-9`；进度 `floor(progress*182)`。
  - 效果列：`effectsLayout` / `drawEffectsPanel`。贴容器右侧 2px；可用宽 <32 不画；
    `space<120` 只留 32 宽图标列，否则 `space-7`；行距 33，超过 5 个时 `132/(n-1)`；
    背景 `effect_background{,_ambient}` 九宫格，图标 18×18 在 `+7,+7`，名字/时长在 `+32,+7/+16`。
  - Toast：`toastLayout` / `drawToasts`。默认 160×32；x=`guiWidth-width*visiblePortion`，
    y=`slot*height`；System 宽 `max(160,最长行)+30`、高 `20+(titleLines-1)*12+max(1,messageLines)*12`，
    文字 x=18；Advancement/Recipe 160×32；Now Playing 固定右上，宽 `30+text+7`、高 30。
  - 定位条：`locatorBarLayout` / `drawLocatorBar`。背景 182×5，居中、`y=guiHeight-29`；
    点 9×9，`x=ceil((guiWidth-9)/2)+floor(yaw*173/2/60)`，`y=top-2`；
    箭头 7×5，`x=dotX+1`，上 `top-6`、下 `top+6`；±60° 外不画。
- `hud.html` 新增「叠加」模式，480×320 预览、场景下拉、Boss 进度/Toast 滑入/定位 yaw 滑杆；
  截图 `out/hud-overlay-{boss,effects,toasts,locator}.png`。
- `drawNineSlice` 按 26.4 `blitNineSlicedSprite` 把每条边夹到目标宽/高的一半；SystemToast 32 高时 top 30→16。
- H4.2 已落 `layout.js` / `draw.js` 的其余叠加层：
  - 工具提示：`tooltipLayout` / `drawTooltip`。内容原点 `(mouseX+12,mouseY-12)`；右/下溢出回退
    `max(mouseX-24-w,4)` / `guiHeight-h-3`；背景与边框 `tooltip/background`、`tooltip/frame` 九宫格，
    背景向外扩 12px；最大文本宽 170，行高 10，标题后额外 2px。
  - 玩家列表：`playerListLayout` / `drawPlayerList`。行高 9、最多 20 行；列宽
    `(online?9:0)+maxNameWidth+scoreSpace+13`，列间距 5；表头/表尾黑底居中；
    整数计分右对齐；`objectiveType:'hearts'` 时分数列 90px，画 9×9 心形容器 + 满/半心；
    头像只从调用方给的 64×64 皮肤裁 `(8,8)` 正面与 `(40,8)` 帽子层，不重绘皮肤。
  - 旁观者菜单：`spectatorLayout` / `drawSpectatorMenu`。快捷栏 182×22 位于底部
    `floor(guiHeight-22*alpha)`；9 个槽从 `guiWidth/2-90+2` 起、步进 20；选中框 24×23
    在 `-1,-1`；动作名 `y=guiHeight-35`；关闭/左右翻页/传送图标原样用 `spectator/*`。
  - 坐骑跳跃条：`jumpBarLayout` / `drawJumpBar`。182×5，和经验条/定位条同一 ContextualBar 位置；
    冷却优先画 `jump_bar_cooldown`，否则按 `floor(progress*182)` 缩放 `jump_bar_progress`。
- `hud.html` 叠加模式新增工具提示/玩家列表/旁观者/跳跃条场景；截图
  `out/hud-overlay-{tooltip,playerlist,spectator,jumpbar}.png`。
- 仍未做：效果/物品 tooltip 的物品图标、附魔图标、药水效果图标；文本输入/焦点/点击。

### H5 导出与交接（已完成，alpha.58）

- `src/hud/pack.js` 把当前选中资产或当前分类按 jar 内 `assets/minecraft/textures/gui/**` 路径写回 zip；`pack.mcmeta` / `README.txt` 齐全，九宫格 `gui.scaling` 与动画 `animation` 写进同名 `.mcmeta`。
- `src/hud/compose.js` 输出 `mccs:hud-compose@1`（9 格快捷栏、心/饥饿 full|half|empty、经验、选中槽、容器槽位）和 `mccs:hud-definition@1`（九宫格 border、预览尺寸、动画、槽位）。
- UI 右栏「导出」提供所选 zip / 当前分类 zip / 组合 JSON / 定义 JSON 四个入口；组合滑杆可改心、饥饿、经验、选中槽。
- `scripts/hud-compose-test.mjs` 在 node 里校验组合规则、容器槽位、九宫格定义与 zip 条目/CRC；`ui:assert` 会真实 fetch 选中的 hotbar 并打一次 zip；全屏叠层另有 4 开关 / sprite 宽度 / 开关生效断言。
- `npm run hud:assets` 生成资产清单；`npm run hud:shot` 出固定样例截图。
- 资源包导出只在资产层做，不把 HUDStudio 的预览状态写进包。

## 7. 验收

- 每张 PNG 的字节来自 26.4 客户端资源，不做重绘、不换色、不锐化。
- 所有预览在整数缩放下像素对齐；1× 截图没有半像素模糊。
- 快捷栏 182×22、选中框 24×23、心/饥饿/护甲 9×9、经验条 182×5 与 jar 尺寸一致。
- 容器可见区按界面：工作台/熔炉 176×166，箱子 176×(114+18×行数)，潜影盒 176×167；槽位 18 px 步进，与原版截图叠加时边线对齐。
- `.mcmeta` 动画按帧播放；缺帧/缺图必须报错，不用占位图静默通过。
- HUD 状态样例可复现：同一份 state + scale 得到同一张图。

## 8. 风险与边界

- **坐标已落盘**：`public/hud/`、`assets.json` 与 `src/hud/layout.js` 已可用；H2 覆盖快捷栏与玩家物品栏，H3.6 覆盖 26 个标准容器与三个炉子的进度，H3.7 覆盖马/鹦鹉螺坐骑容器，H3.8 覆盖创造模式物品栏，H4.0 覆盖基础控件。
- **GUI 缩放**：窗口尺寸、GUI scale、设备像素比三者混用会得到「看起来差不多但差 1 px」的结果；
  统一在 GUI 像素层算，最后只做整数放大。
- **容器不只是贴图**：槽位、标题、玩家背包区、按钮都有原版坐标；只抽 PNG 不做布局等于没做。
- **文本**：HUD 文本有阴影偏移和字体宽度，必须走现有 MC 字体；不能用系统字体量宽度。
- **玩法状态**：HUDStudio 只提供样例状态，不实现生命/饥饿/经验规则。
- **UI 线边界**：外壳、工作区、焦点、快捷键归 UI 线；HUDStudio 不抢外壳，只交付资产和绘制函数。

## 9. 已落地的 UI 切片

- 第八工作区「界面」：`src/ui/HudStudio.jsx`，左栏 572 项 GUI 资产（HUD 84 / 容器 155 / 控件 135 / 其他 198）+ 41 个状态效果图标（独立「效果」分类），带搜索；中间像素预览（棋盘/深/浅底、1–8×）；容器 `screen` 资产可切「裁可见区 / 全景」，裁切只取左上 blit 区，尺寸按布局自适应（176×166、176×222、176×167、230×219、276×166 等）。
- 槽位蒙版直接消费 `inventoryLayout()` / `containerLayout()`：物品栏 46、工作台 46、熔炉 39、箱子 54 90、潜影盒 63、漏斗 41、信标 37、村民交易 39；`18×18` 底框 + `16×16` 物品区，不再维护第二套坐标。布局层 28 个 id 全有坐标；UI 已补「布局」选择器：generic_54 可切 `chest_1..chest_6`，dispenser 可切 `dropper`，villager 映射 `merchant`。箱子少于 6 行时按 Screen 两段 blit（顶段 `rows*18+17` + 玩家区），不再直接裁整张 generic_54。
- 右栏属性、容器状态、九宫格/动画元数据、快捷栏组合、全屏叠层、导出与使用约定；快捷栏组合改为真实状态（心/饥饿/经验/选中槽滑杆），动画资产用 Canvas 按 `.mcmeta` 帧表循环；`__hudStudio.select(id)` 可跨分类选资产，`selectLayout(id)` 可切箱子行数/投掷器，`layout()` 返回当前容器的 `w/h/slots`，`exportSelected()` 可无下载地产出一个 zip 供验收。
- H4.0b 控件预览：右栏「控件预览」把旧 `hud.html?mode=widgets` 的 320×240 组合搬进统一外壳，复用 `drawWidgetShowcase()` 和 `H4_ASSETS`：三态按钮、普通/聚焦输入框、25%/75% 滑杆、选中复选框，以及 H4.3 的三枚页签和右侧滚动条；宽度 80–280、聚焦开关实时重绘，2× 背板只做预览。`ui:assert` 检查画布 640×480 与有效像素。截图 `docs/assets/hud-widgets.png`。
- H3.6b 容器状态：右栏在熔炉/高炉/烟熏炉选中时出现「燃烧 / 烧炼」两条 0–1 滑杆，预览按原版裁切方式叠 `lit_progress` 14×14（自下而上）与 `burn_progress` 24×16（自左向右）；马/羊驼选中时出现 0–5「储物列」，0 列隐藏 `chest_slots` 覆盖层并把槽位从 53 降到 38。`__hudStudio.containerState()` 暴露当前进度和列数；`ui:assert` 检查火焰/烧炼原图宽度、53→38 槽位变化。截图 `docs/assets/hud-furnace.png` / `hud-horse.png`。
- H5.4 H4.2/H4.5/H4.6/H4.7 叠加层：同一「全屏叠层」区追加工具提示（`tooltip/background` + `tooltip/frame` 双九宫格）、玩家列表（3 行 + 8×8 皮肤脸 + `icon/ping_*` + 每行 10 颗 9×9 心形）、H4.5 收纳袋工具提示（120×117 canvas，12 格 24×24、物品图标由 `itemIcon()` 注入、96×13 进度条）、H4.6 活跃玩家工具提示（10×10 头像、12px 行高、名字右侧 2px）、H4.7 附魔/药水文本（rarity 颜色、cursed 红色、药水效果行分类色、`whenDrank`/属性色、阴影 0.25×）以及坐骑跳跃条和旁观者快捷栏。工具提示不再用 DOM 近似，而是把 `drawTooltip()` / `drawActivePlayersTooltip()` 画到 480×320 逻辑画布，再按返回的背景框裁切放大；右栏「工具提示文本」下拉可切普通 / 附魔 / 药水三套真实样例。共 10 个独立开关，默认保留 H4.1 四项，H4.2 四项、H4.5 收纳袋、H4.6 活跃玩家与 H4.7 文本默认关。`ui:assert` 检查 10 开关、工具提示样式钩子与下拉同步、附魔裁切尺寸、活跃玩家画布、3 行玩家与 30 颗心、跳跃条与旁观者原图宽度 182、收纳袋画布 120×117；截图 `docs/assets/hud-overlay-h42.png` / `hud-overlay-bundle.png` / `hud-overlay-text.png` / `hud-overlay-tooltip-potion.png` / `hud-overlay-activeplayers.png`。
- H5.3 创造模式物品栏：`src/ui/CreativeInventory.jsx` 从 HUDStudio 右栏「打开 320×240 预览」进入，14 个 tab、195×136 背景（256×256 图集只裁左上可见区）、5×9 物品格、9 格快捷栏、滚动条、搜索框全部由 `creativeLayout()` 给坐标；Inventory tab 额外接 `decodeSkin` + `skinDoll` 的 50×72 正面预览。物品图标复用 `paintIcon`，拖物品格到快捷栏、快捷栏互换是预览层真交互；不写玩法物品栏/NBT。`ui:assert` 检查 14 tab、54 槽（45+9）、拖动改变快捷栏、Inventory tab 41 槽与皮肤画布；截图 `docs/assets/hud-creative.png` / `hud-creative-inventory.png`。
- H5.2 全屏叠层：右栏新增「全屏叠层」区，Boss 条 182×5、效果背景 24×24 / 图标 18×18、Toast 160×32、定位条 12×5 平铺全部消费 26.4 sprite；四个开关只切预览，不改资产；4:3 HUD 画布按原版习惯排位（Boss 居中偏上、效果右上、Toast 右上、定位条底部居中）。`ui:assert` 检查 4 个开关、Boss/Toast/效果的原始宽度与 Toast 关闭立即消失；截图 `docs/assets/hud-overlay.png`。
- 统一右栏的快捷栏组合已改为 `drawHud()` 的 182×52 裁切画布：护甲、伤害吸收、氧气、经验等级与 `poison`/`wither`/`frozen`/`hardcore` 心形变体直接消费 H3 绘制层；滑杆有心/吸收/护甲/氧气/饥饿/经验/选中槽，外加「心形」下拉。`vehicle` 仍只在 `drawStatus` / 旧 `hud.html` 夹具，等坐骑 HUD 一起接。截图 `docs/assets/hud-status-variants.png`。
- 29 条人工命名在 `src/hud/catalog.js`，按 jar 内 `source` 对齐全量 manifest；其余资产回退到文件名。
- 入口接线：`src/state/layout.js`（`界面` → `hud`）、`TopBar`、`AreaTree`、`App.jsx`。
- H4.1 叠加层截图：`out/hud-overlay-boss.png`、`out/hud-overlay-effects.png`、`out/hud-overlay-toasts.png`、`out/hud-overlay-locator.png`（480×320 画布，2×）。
- H4.2 叠加层截图：`out/hud-overlay-tooltip.png`、`out/hud-overlay-playerlist.png`、`out/hud-overlay-spectator.png`、`out/hud-overlay-jumpbar.png`（480×320 画布，2×）。
- H4.5 收纳袋截图：`docs/assets/hud-overlay-bundle.png`（统一外壳右栏 120×117，2× 预览）；独立验收截图 `out/hud-overlay-bundle.png`（480×320 画布，2×）。
- H4.6 活跃玩家截图：`docs/assets/hud-overlay-activeplayers.png`（统一外壳右栏，裁切放大）。
- H4.7 附魔/药水截图：`docs/assets/hud-overlay-text.png`、`docs/assets/hud-overlay-tooltip-potion.png`（统一外壳右栏，裁切放大）。
- 回归：`scripts/ui-assert.mjs` 的「界面」用例覆盖 4 分类、≥80 行、236/286 双栏、364px 预览、画布高、4 个导出按钮、4 个组合滑杆、10 颗心、动画 canvas 28×20，并真实 fetch 选中 hotbar 打一次 zip。
- 截图：`docs/assets/hud-widgets.png`（控件组合）、`docs/assets/hud-furnace.png`（熔炉进度与容器状态滑杆）、`docs/assets/hud-horse.png`（马 5 列储物）、`docs/assets/hud-creative.png`（创造物品栏，Search tab）、`docs/assets/hud-creative-inventory.png`（Inventory tab，41 槽 + 皮肤预览）、`docs/assets/hud.png`（HUD 资产浏览器）、`docs/assets/hud-container.png`（箱子 54，176×222 + 90 槽位）、`docs/assets/hud-villager.png`（村民交易，276×166 + 39 槽位）、`docs/assets/hud-chest3.png`（箱子 3 行，176×168 + 63 槽位，两段 blit）、`docs/assets/hud-export.png`（导出区 + 组合滑杆）、`docs/assets/hud-anim.png`（2 帧定位箭头）、`docs/assets/hud-effects.png`（41 个状态效果图标）、`docs/assets/hud-overlay.png`（Boss/效果/Toast/定位条叠层）、`docs/assets/hud-overlay-h42.png`（H4.2 四项全开 + 玩家心形）、`docs/assets/hud-overlay-bundle.png`（H4.5 收纳袋单独开启）、`docs/assets/hud-overlay-text.png`（H4.7 附魔文本）、`docs/assets/hud-overlay-tooltip-potion.png`（H4.7 药水文本）、`docs/assets/hud-overlay-activeplayers.png`（H4.6 活跃玩家）、`docs/assets/hud-status-variants.png`（护甲/吸收/氧气/中毒心形），均 1440×900；HUD 主图批次为 alpha.59–alpha.64（`hud-overlay-text` / `hud-overlay-tooltip-potion` / `hud-overlay-activeplayers` 为 alpha.64），alpha.55 旧图归档在 `docs/assets/archive/alpha.55/`。
- 资产清单：`public/hud/assets.json`（`npm run hud:assets`）；精选清单 `public/hud/curated.json`（`npm run hud:curated`）。

## 10. 交接给 UI 线

UI 线需要 HUD 时，按这个顺序接：

1. 直接读 `public/hud/assets.json` 确认 sprite id、尺寸、nine-slice 与动画；`npm run hud:assets` 可重建。
2. H2 已可接 `drawHotbar` / `drawInventory`；state 由玩法线或样例提供，玩家预览与物品图标由实体/玩法线注入。
3. H3 状态条已接 `drawStatus`；H3.6 容器接 `drawContainer(ctx, { screenId, litProgress, burnProgress })`；物品图标走 ItemStudio 已有输出。
4. 需要新界面时先加 manifest 条目，不在 UI 组件里手画原版贴图。
5. UI 线自己的外壳样式继续走 `docs/UI.zh-CN.md` 的 token，不把 HUDStudio 的预览样式带进外壳。

这份锚点只定义「资产从哪里来、坐标以谁为准、UI 线怎么拿」，不定义 HUDStudio 的具体 React 布局。
