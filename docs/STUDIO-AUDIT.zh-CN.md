# Studio 完成度审计 · `26.2.0-alpha.56`

审计时间：2026-12-12 · 分支 `v26.1` · 审计对象：**ItemStudio / CubeStudio / EntityStudio**（HUDStudio 的 alpha.56 导出/动画见 `docs/HUDSTUDIO.zh-CN.md`）

这份文档只回答一件事：三个 Studio 现在**能打开什么、不能打开什么、哪些是已知缺口**。
数字由 `npm run studio:coverage` 从 `public/item/items.json`、`public/world/blocks.min.json`
和 `src/entity/EntityView.js` 直接算出，不靠截图记忆。

> **范围边界**：本审计只统计资产、模型、骨骼、UV、贴图、原版动画、方块状态与方块模型。
> 交易、等级经验、繁殖、AI 目标、生成规则属于玩法线，不计入三个 Studio 的完成度。

## 总表

| Studio | 入口 | 目录/实体覆盖 | 本轮补的东西 | 剩余缺口 |
|---|---|---|---|---|
| ItemStudio | 物品工作区「物品编辑」（旧 `item.html` 已停止支持） | 1,686 个道具；1,565 个 generated/handheld/block 可编辑；51 个 special 中 51 个有方块几何 | 重做栈；「以此为基础新建」；纸片资源禁用体素工具；头颅方块实体（`skeleton_skull` 6 面 / `dragon_head` 42 面）走独立实体贴图 | 7 个 condition（弓/盾/鞘翅/钓竿/山羊角/狼铠）、2 个 range_dispatch、42 个 select 中的非方块项仍不能编辑；无 NBT |
| CubeStudio | `cube.html` / 方块编辑 | **1,303 / 1,303** 个 blocks 表方块；其中 **111** 个十字模型 | 目录从 1,192 扩到 1,303；十字不再退化成 generated 平板；十字按两片全分辨率对角面画 | 动画方块（岩浆/火/传送门）只取静态帧；熔炉/营火类动态亮度未做；箱子/潜影盒开合、床的两段组合未做 |
| EntityStudio | `entity.html` / 实体工作区 | **11** 种实体卡；贴图缺失 0 | 盔甲架进统一外壳；苦力怕真骨架 + AI；流浪者/凋灵骷髅/尸壳/溺尸/细臂玩家；村民真 VillagerModel + type/profession/level 三层变体 + BabyVillagerModel；流浪者/溺尸外层；盔甲架可穿盔甲；玩家披风/鞘翅独立装备层（4 官方披风 + 鞘翅，body 子节点跟随）；HUD 面数含背部 | 无皮革马铠；`player_head` / `piglin_head` 仍为 synth；无自定义皮肤上传（交易/等级经验归玩法线） |

## EntityStudio

`src/entity/parts.js` 新增 `CREEPER`（6 个盒子，头 8³、身 8×12×4、四条 4×6×4 腿）和
`mapPose()`：苦力怕没有手臂，把原版 `rleg/lleg/rarm/larm` 四个通道按对角相位接到四条腿上。
`EntityView` 与独立 `EntityStudio.js` 共用这套映射，所以两边不再是「人形骨架套苦力怕皮」。

实体卡现在：

```
僵尸 / 尸壳 / 溺尸 / 骷髅 / 流浪者 / 凋灵骷髅 / 苦力怕 /
村民 / 玩家（粗臂）/ 玩家（细臂）/ 盔甲架
```

- 苦力怕：36 面；AI 走 `MOBS.creeper`，引信片段仍由 `CLIPS.ignite` 推。
- 盔甲架：60 面；`_armorFaces()` 改用 `HumanoidArmorModel` 的盒子，头枢轴 y=1、腿枢轴 y=11，
  和独立页的 `armorFaces()` 对齐；`ARMOR_MOBS` 已包含 `armor_stand`。
- 细臂玩家：`rigFor('player_slim')` 返回 3 texel 手臂，贴图仍是 `character.png`。
- `AI_MOBS` 只给有行为机的实体亮 AI 按钮；盔甲架/玩家切换过去会自动关 AI。
- 贴图从 jar 补了 `creeper.png`、`husk.png`、`drowned.png`；`.gitignore` 不再大范围忽略实体单图。

验收图：`out/entity-armorstand-new.png`、`out/entity-creeper-new.png`、
`out/entity-armorstand-gear.png`、`out/entity-slim.png`。

背部装备是 alpha.46 新接的独立资产：`src/entity/back.js` 的 `PlayerCapeModel` 6 面、
`ElytraModel` 12 面，挂在玩家 `body` 子节点；`buildRig` 新增 `parentRot` 让披风/鞘翅跟随
身体摆动。披风 4 个官方样式（Migrator / One Vanilla / Mojang Office / Birthday），鞘翅
静止/滑翔两种姿态；贴图路径与 SHA 在 `entity-back-test.mjs`。深链：
`?mob=player&back=cape&cape=migrator&yaw=0`、`?mob=player&back=elytra&backopen=1`。

## CubeStudio

之前 `list` 只遍历 `items` 且只认 `catalog.blocks[id].faces`，所以：

- 111 个十字方块（蜘蛛网、花、草、树苗）没有 `faces`，整类不在左栏；
- 只有 `blocks` 表、没有物品形态的墙挂牌/方块变体不在左栏；
- 蜘蛛网在 `items` 里是 `generated` 平板，即使深链打开也走 `voxelizeItem`，画成一块厚板。

现在 `cubeRows()` 以 `blocks` 表为准，`list` 对 CubeStudio 不再套物品 `kind` 过滤：

- 1,303 个方块全部可搜；
- 111 个十字方块走独立分支：两片 `0.8–15.2` 的全分辨率对角面，透明像素保留，只读；
- 十字不再体素化成 105 texel 的厚板，HUD 显示 `全分辨率 · 2 quad`；
- 左栏标签区分「方块 / 十字」，总数固定 1,303，不随搜索词变。

**还没做的**：动画方块仍取 `atlas.png` 静态首帧；`blocks.min.json` 有 12 条 `anim`
（岩浆、火、营火、传送门等），要逐帧改图集再重体素化才能动。熔炉 `lit=true` 只是形状变量，
没有动态亮度。箱子/潜影盒的开合、床的两段组合属于 block entity 动画，不在本轮。

## ItemStudio

目录与可编辑数没变，但编辑链路补了两块：

- **重做栈**：`undo` 前把当前 grid 推进 `redo`；`pushUndo` 清空 redo；载入/新建/导入重置两栈。
  按钮按栈长禁用，`__item.redo()` 可脚本验收。
- **以此为基础新建**：复制当前 grid，item id 改为 `mccs:<name>_copy`，保留 `base` 不变；
  原版道具只作为起点，不会被覆盖。
- **十字/纸片资源**：CubeStudio 的十字走全分辨率后，图标/`.mccsitem`/资源包/存库按钮在
  `cardMode` 下禁用，避免对 `gridRef=null` 调用体素导出。

**还没做的**：`condition` 类（弓、盾、鞘翅、钓竿、山羊角、狼铠）在资产目录里 `t: []`，
没有默认谓词贴图，所以既不能体素化也不能出图标；`select` 里的时钟/指南针/弩/收纳袋同理。
这些要补 `items-build` 的默认谓词解析，属于资产管线，不是 UI 开关。NBT（附魔、物品名、
已装内容）也仍未接。

## 方块实体头颅

`skeleton_skull`、`skeleton_wall_skull`、`dragon_head`、`dragon_wall_head` 不再走
`blocks.min.json` 的 `synth` 16³ 立方体，而是 `src/item/skulls.js` 里的真实方块实体模型：

- `SkullModel`：单个 8×8×8 `head` 盒，6 面；已接 `skeleton_skull`、`wither_skeleton_skull`、
  `zombie_head`、`creeper_head` 及各自 wall 变体，贴图走 26.4 `textures/entity/*`。
- `DragonHeadModel`：7 个盒子（上唇、上颅、左右角、左右鼻孔、下颚），42 面；
  `dragon_head` / `dragon_wall_head`，贴图 `textures/entity/enderdragon/dragon.png`（256×256）。
- 实体模型是 y 向下、正面朝 -Z；`ItemStudio` 用绕 X 轴 180° 转到 y 向上、正面朝 +Z。
- 方块状态按 26.4 `WallAndGroundTransformations` 实现：
  - 地面：`T(0.5,0,0.5) · R(-rotation*22.5°)`
  - 墙挂：`T(0.5 - stepX*0.25, 0.25, 0.5 - stepZ*0.25) · R(-opposite.toYRot())`
  - 最后的 `S(-1,-1,1)` 已烘进 `faceFront`。
- CubeStudio / ItemStudio 右栏新增「头颅状态」：地面 0..15 旋转、墙挂四朝向。
- 贴图不在 item/world 图集里：`Sampler.addImage()` 直接加载 26.4 原始 PNG，
  `quadsFromFaces()` 用骨架逐角点 UV，不再按矩形均分。
- `npm run skull:test` 断言 5 类头颅（10 个方块）的 6/42 面、0..16 方块空间、地面旋转换轴、
  墙挂抬升和逐角点 UV；
  `studio:coverage` 同时校验两张贴图的 26.4 SHA-256。

世界端 mesher 已接头颅分支：`SKULL_RE` 命中后不再走 `synth` 盒子，而是用
`skullFor()` 生成真实 `SkullModel` / `DragonHeadModel` 几何，按方块状态的
`rotation`（地面 0..15）或 `facing`（墙挂四向）套 `T·R`，并把实体皮肤从
`public/entity` 补进世界图集（bake 的 `ENTITY_FALLBACK`）。

## 复现

```bash
npm run studio:coverage   # 上表数字
npm run entity:parts      # 苦力怕 6 盒 + 对角相位
npm run entity:test       # 实体存档/骨架/图集
node scripts/item-edit-test.mjs   # 撤销/重做/复制新建
npm run item:voxel        # 体素图标
npm run ui:assert         # 14 区 UI 冒烟
```

`studio:coverage` 当前输出：Item 1,686 / 可编辑 1,565 / special 51；Cube 1,303 / 十字 111 /
无几何 0；Entity 11 / 贴图缺失 0。
