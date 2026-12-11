# 合并预演：`ui/workbench` ↔ `origin/v26.1`

结论先说：**这不是同一条 UI 线的分叉，直接 `git merge` 解决不了问题。**
两边共用 `85341a2` 这个基点，之后各自长成了不同的产品：

| | `ui/workbench`（本分支） | `origin/v26.1`（远端） |
| --- | --- | --- |
| 预演时的 HEAD | `7a4d51d` · alpha.34（后续 `3187e49` 只补了本文与结构十字修） | `6a334ac` · alpha.68 |
| 基点数 | 32 个提交 | 96 个提交 |
| 形态 | 一个统一外壳，六个工作区 | 世界页 + 三个独立工作室页（`item.html` / `struct.html` / `entity.html`） |
| 目录 | `src/ui` 16 个、`src/state` 2 个、`src/app` 2 个、`src/brand` 2 个 | `src/item` 9 个、`src/entity` 8 个、`src/lib` 11 个、`src/world/{sky,clouds,light,props}.js` |
| 没有的 | 没有 `src/entity`、没有独立工作室页 | 没有 `src/ui`、没有 `src/state/layout.js`、没有统一工作区 |

所以冲突文件只是表象：真正的差异是「壳」和「工作室」两套组织方式。文本合完也跑不起来，
必须选一条主干，再把另一边作为模块移植进来。

## 试合并的硬数据

在临时 worktree 里把本分支往 v26.1 上合（未动主仓库，已清理）：

```bash
git worktree add /tmp/mccs-merge origin/v26.1
git -C /tmp/mccs-merge merge --no-commit --no-ff 7a4d51d
git -C /tmp/mccs-merge diff --name-only --diff-filter=U
```

**14 个冲突文件、26 个冲突块**：

| 文件 | 冲突块 | 差异 | 建议 |
| --- | --- | --- | --- |
| `package.json` | 2 | 版本 alpha.34 vs .68，脚本各有新增 | 版本取 `26.2.0-alpha.4`，脚本取并集 |
| `package-lock.json` | 2 | 依赖树 | **不手合**，删掉重跑 `npm install` |
| `README.md` / `README.zh-CN.md` | 2 / 1 | 各自追加功能段 | 以本分支为底，补远端的摄影棚 / EntityStudio / 时间线拖动 |
| `docs/ITEMSTUDIO.zh-CN.md` | 1 | 两边各写一份 | 以本分支为主，吸收远端的 `?block=` 与特殊物品说明 |
| `public/struct/structures.json` | 6 | 本分支多了 `group` 字段，样本相同 | **取本分支**（是远端 + 分组） |
| `public/world/atlas.png` | 0（二进制） | 远端是新烘焙（1,268 方块 / 512×528） | **取远端**，但要连着资产管线一起换 |
| `public/world/blocks.json` | 0 | 远端已删除，改到 `src/assets` + `blocks.min.json` | 跟随远端删除，保留一段兼容读取 |
| `src/assets/blocks.js` | 2 | 远端改走 `fetchBlocks('blocks.min.json')` + `decode.js` | **取远端**，先补 `decode.js` 与压缩资产 |
| `src/struct/mesh.js` | 1 | 远端修了十字模型宽度（0.05–0.95） | **取远端**（已手工移植，见下） |
| `src/struct/render.js` | 2 | 仅 `mat4` 引用来源不同 | 取任一侧，无行为差异 |
| `src/item/render.js` | 1 | 两套实现：本分支 `createItemView()`，远端 `ItemRenderer` 类 | 暂留本分支；要远端的 `?block` / 特殊物品时再做适配层 |
| `src/App.jsx` | 6 | 本分支是外壳编排，远端是世界页编排 | **保留本分支**，把远端编辑器当新区块接进来 |
| `src/styles.css` | 1 | 两边都在尾部追加 | 本分支为底，追加远端页面样式（多数在各自 `*.css` 里） |

自动合并但**运行时仍需接线**的：`src/world/scene.js`（远端多 204 行：摄影棚地面与接地阴影）。
`src/struct/variant.js`、`nbtStruct.js` 两边内容一致，无需处理。

## 已经先拿的一项

`src/struct/mesh.js` 的十字模型修正（7 行）已移植：原版 block/cross 面宽 14.4、投下来是 0.05–0.95，
旧代码画 0–1，蜘蛛网一类模型会胖 11% 并戳出方块边界。API 未变，`ui:assert` 9 区仍全绿。

## 进度（A → E）

- ✅ **A · 引擎修复（`6b00e7a` · alpha.37）**：换远端 `public/world/{blocks.min.json,atlas.png}`
  + `src/assets/decode.js`；`assets/blocks.js` 走 `fetchBlocks('blocks.min.json')`；
  `src/world/blocks.js` 改成转发垫片，材质口径只剩一份。
  资产从 4.35 MB 降到 1.08 MB（blocks 3.9 MB → 624 KB），解码后 1,303 个方块；
  当时世界面数仍 180,621（水面/岩浆暂时跳过，透明 pass 在 B2 已补上，水面 5,598 面；岩浆保持跳过）。
  `ui:assert` 9 区全绿、`struct-sheet` 1152×820 不变、布局截图与 alpha.36 观感一致。
- ✅ **B · 摄影棚 + 天空云（B1/B2 全部完成）**：`studio.js`（方环地面 + 渐隐网格 + 中轴）与 `sky.js`
  （`sunDir(hour)` / `skyAt(hour)`，9.5 时与原 `palette.js` 常量一致）已移植；`scene.js` 加 `studio` 模式
  （`?world=off`）与 `studioShadow` 脚下软阴影，GL2 / WebGPU 都补了 studio 管线与天空 `uHor/uZen` uniform；
  视图菜单可切换，`?time=18` 可看日落。桌面 `studio` / `studio-sunset` 截图与全量 `check` 全绿。
  **B2 云层已做**：`clouds.js`（128×128 可平铺噪声）+ GL2/WebGPU 云管线（视线与 y=192 平面求交、REPEAT 采样、
  `?clouds=off`），世界与摄影棚截图都出现云带。
  **B2 光照/道具/水面已完成**：`light.js` 天光+方块光 BFS（0.16 s）、`props.js` 树/火把、
  11 float 顶点光照属性、GL2/WebGPU 双后端解包；水拆到单独透明 pass（5,598 面），岩浆保持跳过。
  `?light=off`、`?props=off`、`?clouds=off` 可做对照。
- ✅ **C · EntityStudio 第六工作区（alpha.42）**：`src/entity/*` 已移植，`EntityView` 从远端 `#cv` 单页脚本抽成可挂载类；
  实体区域接进布局 / `AREA_KINDS` / 顶栏，右栏模型 / 片段 / 时间 / 贴图 / 骨骼；四张 64×64 皮肤进 `public/entity/`；
  `ui:assert` 增加实体区（面数 42、贴图就绪、画布像素），`ui:audit` 增加 `.entity-row` 20px。
- ✅ **D · 物品引擎升级（alpha.43/44）**：移植 `catalog / grid / voxelize / mesh / pick / render`，新增 `VoxelItemView`；
  方块走 16³ 体素壳，平板物品保留旧四边形；`?block=` 深链与特殊物品按方块打开；`item:voxel` 对照验收；
  `pack.js` 导出原版 `item_model` 资源包，`item:pack` 校验 zip / CRC。
- ✅ **E · 收口合并（26.2.0-alpha.4）**：`ui/workbench` 并入 `v26.1`，新外壳成为 `index.html`；
  旧世界页保留 `/world.html`，防止世界侧新工具在迁移期丢失；该页现停止支持，仅作冻结夹具。

## 推荐路线：以本分支为壳，分四批移植

**A. 引擎修复（半天，低风险）**
- 取远端 `struct/{mesh,render}.js`、`assets/blocks.js`、`atlas.png`、`blocks.min.json`、`decode.js`
- 保留本分支 `Struct.jsx` / `ItemStudio.jsx`，只换数据层
- 验收：`npm run ui:assert`、`npm run struct:sheet`、布局/结构截图各一张

**B. 摄影棚地面 + 天空云（1 天，已完成）**
- ✅ B1：`src/lib/studio.js`、`world/sky.js`、`scene.js` 的 studio 模式与接地阴影；GL2 / WebGPU studio 管线；
  `useEngine` 读 `?world=off`；视图菜单「摄影棚（无世界）」；`ui-shot --studio [--time=18]`
- ✅ 验收：`out/studio.png`、`out/studio-sunset.png`，`npm run check` 全绿（9 区 / 居中 2.6px / RMSE 11.2）
- ✅ B2 云层：`clouds.js` + 双后端云管线，`?clouds=off`；`out/clouds-world2.png`、`clouds-studio2.png`
- ✅ B2 剩余：`light.js` 光照烘焙、`props.js` 道具、水透明 pass（alpha.41）

**C. EntityStudio 作为第六个工作区（1–2 天）**
- 远端 `EntityStudio.js` 是绑死 `#cv` / `#clip` 的单页脚本，不是 React 组件；要先抽成 `new EntityStudio(canvas, opts)`
- 在 `src/state/layout.js` 增加 `entity` 区域与第六个工作区，属性面板接骨骼/片段
- 资源 `public/entity/*.png` 从 jar 解出，不进仓库
- 验收：`entity:*` 测试脚本 + 新工作区断言

**D. 物品引擎升级（1 天，已完成）**
- ✅ 移植 `ItemRenderer`、`catalog.js`、`pick.js`、`voxelize.js`，新增 `VoxelItemView` 适配层
- ✅ 方块走体素、平板走旧四边形；`?block=` 深链与特殊物品按方块打开
- ✅ 验收：物品选择器断言保持 47 格；`npm run item:voxel` 出 12 方块对照图与 RMSE

**E. 收口合并（半天，已完成）**
- ✅ 以 `origin/v26.1` 为第二父提交合并；引擎侧取主线的 alpha.84/85，外壳侧保留 `src/ui` / `src/state` / `src/app`。
- ✅ 旧世界 App 保留为 `src/WorldApp.jsx` + `/world.html`，不丢粘贴结构 / 60fps 导出 / 语音驱动等能力；后续已停止支持，仅作冻结夹具。
- ✅ package 脚本取并集，`lucide-react` 与 `pngjs` 同时保留；lockfile 重新生成。
- 版本统一到 `26.2.0-alpha.4`，三处同步；`npm run check` 全绿后推送

## 不推荐的做法

- **把本分支 32 个提交 rebase 到 v26.1 上**：`src/ui` 在那边整个不存在，16 个 UI 文件会反复冲突，等于重放一遍。
- **手工合 `package-lock.json`**：必错，删了重装。
- **为了「先合上」接受任意一侧的 `App.jsx`**：两套编排互斥，合错等于丢掉一边的产品。
- **force push `ui/workbench` 或 `v26.1`**：两边都有独立提交，没有可回滚的备份点。

## 需要拍板

1. **A 方案**（推荐）：本分支当主干，按 A→E 移植。
2. **B 方案**：反过来，以 v26.1 为主干，本分支的外壳作为新 UI 层重写——32 个提交的 UI 要重新接线，成本更高。
3. **C 方案**：两条线继续并行，只 cherry-pick 引擎修复（结构十字、天空云、摄影棚），不追求单一产品。

给个方向，我就按对应顺序开工；每一步都单独提交、单独跑验收，可随时停。
