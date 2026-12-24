# MCCamStudio ↔ Blockbench v5.2.4 差异对照（B4 之后）

> 对照基线：`JannisX11/blockbench` tag **v5.2.4**，commit `a9603c8f144de07ef2fad03102fe0ef648ff014e`。
> 本地：`/tmp/blockbench`。本文件只写能从源码核对的**功能面**与**行为面**差异，不凭印象。
> 结论一句话：**方块/物品的 Java 模型数据口径已高度对齐；编辑器工具面、display 场景预览、贴图绘制、动画系统则仍是一个子集。**

## 1. 总览

| 能力 | Blockbench v5.2.4 | MCCamStudio（B4，`alpha.69`） | 判定 |
|---|---|---|---|
| Java 方块/物品模型（cube + group + 多轴旋转 + shade + light_emission + cullface + tint + UV 旋转 / box UV / mirror_uv） | 完整 | ModelDoc + `.bbmodel` 5.0 + Java JSON 读写、资源包 / MCSE 导出 | **数据层对齐**，UI 是子集 |
| 工程格式 | `java_block / modded_entity / bedrock / optifine / free / image / skin / collada / fbx / gltf / obj / stl` | `mccs:model@1`、`.bbmodel`、`java_block`、MCSE 实体包 | **只覆盖 Java 系** |
| 建模工具 | 移动 / 缩放 / 旋转 / pivot / 顶点吸附 / stretch 手柄 | 数字字段 + 视口 XZ 拖动（Shift 改 Y）；无旋转手柄、无顶点吸附 | 差距大 |
| 镜像建模 | 开关式**实时**镜像编辑（移动/缩放/旋转/镜像组） | 选中立方体点「镜像 X」显式按钮 | 部分对齐，交互不同 |
| Outliner / 组 | 组 / 嵌套组 / 组变换 / 镜像组 / 锁定 / 导出开关 | 文档与网格支持组；ModelStudio 左轨只列扁平立方体，无组树 | 数据支持，UI 缺口 |
| Display 展示 | 10 槽位、原版预设、各槽位场景参考物（僵尸、盔甲架、展示框、书架…）、GUI 正交视图与 `fit_to_frame`、枢轴字段 | B6（`alpha.80`，UV 修复 `alpha.81`）：五套原版预设 + 当前/全部槽应用、十槽场景相机与 display_area、GUI 正交 + ±3.2001 裁切 + 16×16 框 + fit_to_frame、rotation_pivot/scale_pivot UI、按 `display_references.ts`/PreviewModel 重建的玩家/盔甲架/监视器/地面块/展示框/花盆/货架参考（含 item_frame、missing 占位） + 物品栏/HUD overlay、第一人称焦距自适应 | **预览场景基本对齐**；参考物变体（zombie/fox/armor_stand_small/alex）与 GUI front 光照/2D 参考精确位置仍缺 |
| tintindex | 面属性 `tint`；3D 预览不按 tint 染色 | 面属性 `tint` + 8 色预设分层染色预览 | **数据对齐 + 预览扩展** |
| 块状态与物品模型定义 | 资源包导出 blockstates variants / 26.4 item model definitions，支持多模型引用、weighted 随机变体、parent 模型 | B8（`alpha.84`）：显式 blockstate variants（多 key、weighted 数组、x/y、uvlock、self/短名/命名空间引用与告警）、parent 字段/预设/告警、item `minecraft:model` ↔ `range_dispatch` 十种 property 的专属字段与阈值项 | **数据与配置 UI 对齐**；无多模型文件编辑/几何继承，未做 condition/select/composite/special |
| 贴图绘制 | 铅笔/笔刷/橡皮/油漆桶/渐变/模糊/抖动/选区/移动/旋转/取色 | B7（`alpha.83`）：1px 铅笔（Bresenham 连续笔触）、橡皮、4 邻接油漆桶（含橡皮桶）、吸管取任意色、任意 hex 色板、上传 PNG、原版方块图集取图、一笔一步撤销 | **核心像素工具对齐**；尺寸/不透明度/柔和笔刷、渐变/模糊/抖动/选区/图层/贴图变换仍缺 |
| 贴图帧动画（mcmeta） | 读写 `frametime / interpolate / frames / width / height`，flipbook 预览 + 帧时间条 | 读写、自动识别竖条帧、循环/倒放/往返/自定义、播放/暂停、`index:time` 时间加权、插值混合预览、导出 `.png.mcmeta`；B7 起左轨时间条按 `steps(ticks)` 显示缩略图与播放头，可点击/拖动定位预览帧并自动暂停 | **字段对齐 + 时间条预览**；无 flipbook 帧重排/复制/删除/改尺寸编辑器（见 §3.3） |
| 实体骨骼 / 动画 | 骨架、关键帧、动画控制器、Molang 表达式、声音/粒子/指令关键帧、贝塞尔手柄曲线编辑 | EntityStudio：组=骨骼、三通道关键帧、linear/step/catmullrom/bezier、loop 四态；B9（`alpha.85`）起时间线框选/复制粘贴/批量插值/三轴曲线视图、sound/particle/timeline 特效关键帧、动画控制器与 Molang 字段透传（不解释 Molang） | **核心编辑与字段对齐**；无 Molang 求值、洋葱皮、多动画混合层、关键帧直接拖拽/曲线手柄拖动 |
| 多工程 / 标签页 / 开始页 / 插件 API / 主题快捷键 | 有 | 无（单工程工作区，壳与布局归 UI 线） | 未做，见 §2-F |
| 样本库与深链 | 非 Blockbench 对应功能（Web 版用 `?loadtype=` / `?loaddata=`） | `?model=door` / `?sample=armor_stand` 深链 + 4 个内置样本（`alpha.82` 起橡木门为 26.4 原版 2 半板 + alpha 窗格贴图） | **自有扩展** |

## 2. 功能面差异

### A. 建模与编辑工具

- **变换手柄**：Blockbench `main_tools.ts` 有 move / resize / rotate / pivot / vertex_snap / stretch；MCCamStudio 只有数值字段与移动拖拽（XZ 平面 + Shift Y），没有旋转/缩放手柄、没有 pivot 工具条（EntityStudio 有枢轴手柄，ModelStudio 没有）、没有顶点吸附（`vertex_snap`）。
- **网格 / 蒙皮 / 其他节点类型**：Blockbench 支持 `mesh`、`armature_bone`（IK/蒙皮）、`locator`、`billboard`、`bounding_box`、`spline_mesh`、`texture_mesh`；MCCamStudio 按 `MODELSTUDIO` §6 明确只做 cube + group（实体为 group=骨骼）。
- **组与 Outliner**：ModelDoc 的 outliner / group 变换 / 嵌套在网格与拾取里生效，但 ModelStudio 左侧是扁平立方体列表，没有新建组、拖放改父子、组显隐/锁定/导出开关、多选。
- **UV 编辑**：B7（`alpha.83`）有逐面 UV 数字字段、旋转 90°、铺满、六面同贴图、UV 面板矩形显示/整体拖动/8 个边角手柄缩放（texel 对齐、边界夹紧、一次拖拽一步撤销，反转 UV 保持端点）。尚无 Blockbench `uv/uv.js` 的多面同时编辑、逐顶点 UV、纹理随 UV 平移工具、UV 复制粘贴、自动 UV 重新展开与 Box UV 偏移拖拽。
- **尺寸约束**：没有 `cube_size_limiter`（java_block 坐标 [-16, 32] 提示/夹紧）与 `rotate_cubes` 限制提示，字段可越界写。

### B. 镜像建模

- Blockbench 是 **Toggle**（`mirror_modeling`，`mirror_modeling.ts:814`）：开启后普通编辑的 `init_edit / finish_edit` 自动同步 counterpart；MCCamStudio 是选中一个立方体后的显式「镜像 X」按钮。
- Blockbench 同步整棵层级：`getParentMirror` 会新建/复用镜像组、翻转组 `origin.x / rotation.y / rotation.z`（`mirror_modeling.ts:93-140`）；MCCamStudio 只把新立方体放到原立方体同一 parent 下，不处理不对称父组，且没有组镜像。
- Blockbench 支持每元素 `allow_mirror_modeling` 开关与 `apply_mirror_modeling` 动作；MCCamStudio 没有该开关。
- Blockbench `center = Format.centered_grid ? 0 : 8`；MCCamStudio 固定 8（对齐 `java_block` 的 16 格网格，未支持 `centered_grid` 格式）。
- Blockbench `getMirrorElement` 按几何对称找 counterpart（`mirror_modeling.ts:408-451`）；MCCamStudio 先几何对称匹配，失败时对显式按钮加**名字兜底**（`left/right` 或基础名+编号，左右命名对不再要求旧几何尺寸一致）。这是为了解决「原立方体先改尺寸再点镜像」时旧 counterpart 几何已不匹配的问题，属于扩展行为。

### C. Display 展示

- 槽位列表一致（10 个：`thirdperson_righthand/lefthand`、`firstperson_righthand/lefthand`、`ground`、`gui`、`head`、`embedded`、`fixed`、`on_shelf`，`display_mode.js:809-825`），导出字段一致（旋转/平移非零写，scale 非 1 或 mirror 写负 scale，默认省略，`display_mode.js:50-70`）。
- Blockbench 的 display 模式带**场景上下文**：按槽位摆参考物与基座——僵尸/小僵尸手臂、盔甲架、物品展示框/隐形框/顶框、书架（左右/中/底部对齐）、花盆、监示器等，并有各槽位原版预设值（`display_mode.js:360-460, 844-1007`）；MCCamStudio 只是把模型绕 [8,8,8] 施加 T·R·S 后居中取景，没有参考物、没有预设按钮。
- Blockbench `gui` 槽位用正交预览 + `updateGUISlotCrop` 裁切，并支持 `fit_to_frame`；MCCamStudio 的 display 预览仍是普通透视视口，`exportDisplay` 会丢弃 `fit_to_frame` 与未知槽/未知字段（严谨按 Java 标准字段输出）。
- Blockbench UI 暴露 `rotation_pivot / scale_pivot`；MCCamStudio 的 display 模块能读/保持/预览这些字段并写回非零值，但右栏 UI 只给了 rotation / translation / scale / mirror，没有枢轴字段编辑。
- `scale` 含 0 时：模块按 Blockbench 保留 0（不擅自改 0.001），预览矩阵照常计算（Blockbench 预览有额外兜底，属未覆盖的边界）。

### D. 贴图与绘画

- Blockbench 贴图绘制工具齐全（`painter.js`：画笔尺寸/不透明度/softness/流量、橡皮、油漆桶、渐变、模糊、抖动、选区、复制粘贴、贴图移动/旋转、色板）；MCCamStudio B7 起有 1px 铅笔（连续补点）、橡皮、4 邻接油漆桶、吸管、任意 hex + 16 色板、右键/Shift 次级擦除/清除、一笔一步撤销；缺画笔尺寸/不透明度/softness/流量、渐变/模糊/抖动、选区/复制粘贴、贴图整体移动旋转、贴图组/图层。
- Blockbench 支持贴图组 / 多层、PBR 通道、贴图旋转/偏移、颜色选择器任意 hex；MCCamStudio 单层 `source`（data URL），只有 PNG 上传、原版方块图集裁剪、导出 PNG。
- Blockbench 有动画贴图帧滑条（`flipbook_frame_timeline`）与逐帧拖动；MCCamStudio 有播放/暂停、frametime、顺序与 custom 帧序，但没有逐帧时间条拖动。

### E. 动画

- EntityStudio 已覆盖 rotation / position / scale 三通道、linear / step / catmullrom / bezier、loop 四态、关键帧增删改与时间线播放；这与 Blockbench `animate` 模式的基础骨架动画对齐。
- B9（`alpha.85`）已覆盖：动画控制器及状态字段（animations / transitions / sounds / particles / on_entry / on_exit / blend_transition / blend_transition_curve / blend_via_shortest_path）原样透传，动画 Molang 字段（anim_time_update / blend_weight / start_delay / loop_delay）保存原文不解释；sound / particle / timeline（指令）关键帧与 data_points 字段（effect / locator / script / file / bind_to_actor）；时间线框选、Shift/Ctrl 多选、复制/粘贴、批量删除、批量插值、三轴曲线视图。
- 仍缺：Molang 表达式求值与语法校验、洋葱皮、多动画混合层、关键帧点直接拖动时间/数值、曲线视图贝塞尔手柄拖动、特效关键帧多 data_points UI（数据层支持多个，编辑 UI 用第一个）、locator 等 effect 在 MCSE 运行时的实际消费。
- 实体外层（盔甲/马铠/披风）仍是独立 legacy 层，不随编辑后的骨骼走——这是产品集成层的已知限制，不是 Blockbench 能力差异。

### F. 工程 / 平台

- Blockbench 有开始页、模板、最近工程、多标签页、多工程并排、Merging、主题/语言/快捷键设置、插件与脚本 API。
- MCCamStudio 是单工程工作区：没做多工程/标签页/开始页/插件系统/自定义快捷键（插件与界面壳不在本轮美术台范围，界面归 UI 线）。
- 格式面：只支持 Java 系（`.bbmodel` / Java 方块 JSON / 资源包 / MCSE 实体包），没有 Bedrock（含 Molang/几何）、OptiFine JEM、皮肤、glTF/OBJ/FBX/STL/Collada 导入导出。B8（`alpha.84`）已支持 blockstate 单 key weighted variants / 旋转 / uvlock、parent 字段管理与 26.4 `range_dispatch` 物品定义；未做 `condition` / `select` / `composite` / `special` 物品模型类型、parent 几何继承、多模型文档管理，也没有 26.x `gui_light` / `front_gui_light` 开关（读入基本保留，未暴露编辑）。

## 3. 行为面差异（同一输入下的具体差别）

### 3.1 镜像

| 行为 | Blockbench v5.2.4 | MCCamStudio B4 |
|---|---|---|
| 触发方式 | 打开镜像建模开关，编辑动作结束 `finish_edit` 时自动同步 | 点「镜像 X」按钮时同步一次 |
| counterpart 不存在 | 复制 + `flip(0, 8)`，自动插到镜像父组 / 根 | 复制 + flipCube，插到原 cube 同一 parent 后，翻名去重 |
| counterpart 已存在 | extend 原元素 → flip → 恢复名字/颜色；`!mirror_uv && maintainUV` 时保留对方 UV | 先按几何找 twin；失败按翻转名配对（左右命名不要求旧几何一致）；默认 `mirrorUV=true` 翻 UV，关闭后沿用对方 faces/uv_offset/mirror_uv/box_uv/autouv |
| UV 翻转 | `mirror_uv` 默认 `true`（`mirror_modeling.ts:828`） | B4 默认改为 `true`（对齐）；`box_uv && axis===0` 才翻 `mirror_uv`；旋转 90/270 面特判同 Blockbench `flipCube` |
| 居中元素 | 若存在 counterpart 则删除；没有则保留（mesh 有 `createLocalSymmetry`） | cube 居中且存在 counterpart → 删除 counterpart；无 counterpart 不动（不创建新 cube）；没有 mesh 局部对称 |
| 多选 / 保持编辑侧 | 同时选中左右时按 `edit_side` 判断谁是 copy，避免互相覆盖；组也同步 | 单选用按钮，无 edit_side；连续操作时按钮镜像会切到 counterpart |
| 轴的维度 | 代码当前镜像轴写死 X（`flip(0, center)`），`symmetry_axes=[0]` | 同样只有 X；固定 center=8 |

### 3.2 display 预览

- 坐标系：两者都用 Blockbench 的 `rotation`（Euler XYZ）、`translation`（1/16 方块单位）、`scale`、`mirror→负 scale`；预览顺序 T·R·S 绕模型中心 [8,8,8]。
- 左手槽预览：MCCamStudio 将 `rotation.y/z`、`translation.x` 取反后套用（看向另一只手的方向）；Blockbench 则切换场景基座到左手位置（僵尸左手/盔甲架等），模型本身变换不取反。两者在视觉上接近但数学实现不同，特殊 `rotation_pivot` 下不等价。
- Blockbench 在 display 模式使用独立 `display_preview` 场景，带地面/参考物/正交切换；MCCamStudio 复用主编辑器相机，切槽后 `focusAll` 重新取景，画布只读（不拾取、不移动、禁用删除）。
- 导出：`exportDisplay` 丢掉默认槽、非标准槽与未知字段；Blockbench 仅导出 `Project.display_settings` 里已创建的槽（字段组合同标准）。

### 3.3 贴图帧动画 / mcmeta

| 项 | Blockbench v5.2.4 | MCCamStudio B4 |
|---|---|---|
| 帧数推断 | `ceil((getUVWidth()/getUVHeight()) / (width/height) - 0.05)`（`textures.js:240-247`，`animated_textures` 格式开关） | `textureFrameInfo` 用工程分辨率（或显式 `frame_width/height`，`0`=自动）对贴图宽高比算帧数；**没有** UV 宽高比校正项，贴图宽高与工程分辨率不一致时可能推断不同 |
| 单帧尺寸覆盖 | 无 `frame_width/frame_height` 属性；mcmeta 写宽高按 `getUVWidth()!=getUVHeight()` | 新增显式 `frame_width/frame_height` 字段，优先于自动推断，并写入 mcmeta 的 `width/height` |
| 导出 mcmeta | `{animation:{frametime,width?,height?,interpolate?:true,frames?}}`；backwards/back_and_forth 展开成整数数组，custom 支持 `"i:t"` → `{index,time}` | 字段一致；custom 保持字符串解析后同样输出对象/索引；仅 `frameCount>1` 输出 |
| 读入 mcmeta | 逐帧元素可为整数或 `{index,time}`；据此反推 loop/backwards/back_and_forth/custom | 同规则移植（`parseTextureMcmeta`）；另外支持读取 `width/height` 写入 frame_width/height |
| 预览顺序 | `playAnimationFrame` 对 custom 用 `parseInt(token)` —— `0:2` 里的 per-frame time 在预览被忽略，只取 index；backwards / back_and_forth / loop 同公式 | `parseFrameOrderString` 解析 `index:time`（小数时间），`animationTimeline` 按每帧持续 tick 数加权，**符合 Minecraft 语义** |
| 插值预览 | `frame_interpolate` 只保存/导入导出；flipbook 预览按离散帧切换（源码未找到混合逻辑） | 预览在 `frame_time` 周期内按线性比例把下一帧以 alpha 叠上去（扩展，更接近游戏内插值） |
| 帧时间轴 | 有帧时间条可拖动逐帧看 | 只有播放/暂停 + frametime / 顺序 / custom 文本；无逐帧时间条 |

### 3.4 tintindex 预览

- 面 `tint` 字段的默认/导出/导入与 Blockbench `CubeFace` 一致（默认 -1，非默认才写）。
- Blockbench 3D 预览不按 `tint` 染色；MCCamStudio 将带 tint 的面拆成独立图层，按 8 个固定预设（草、树叶、水、红石、青金石、金、铁、铜）在 FS 里乘 `uTint`。**这是扩展行为**：真实 Minecraft 草/树叶颜色随生物群系 colormap 变化，预设只是近似；未知 tint 值按自定义索引不染色（保留原贴图色）。
- 未实现 tint 的资源包/colormap 解析，也没有 Blockbench 那种「只在 UV/格式面板显示 tint 字段、不染色」的开关。

### 3.5 样本与深链

- `?model=<样本id/名称>` / `?sample=`：模块加载时读取，命中 4 个内置样本（`door/oak_door`、`lamp/street_lamp`、`fence_post/fence_post`、`armor_stand/armor_stand`）直接返回 ModelDoc；否则当作 URL 拉取文本并依次尝试 `.bbmodel` / Java model / `mccs:model@1`，加载后清掉地址栏 query 并切到「模型」工作区。
- 这是 MCCamStudio 的产品功能，不是 Blockbench 行为；Blockbench Web 版是 `?loadtype=...&loaddata=...` 项目加载参数，且没有内置样本库。
- 样本贴图由纯 JS PNG 编码器（`png.js`）在浏览器里现生成 data URL，不依赖外部文件；Blockbench 模板工程则带独立贴图资源。

### 3.6 其他行为差异

- **撤销粒度**：MCCamStudio 文档快照 + 按字段 key 合并（输入框连续编辑合并）；Blockbench 是带 aspects（elements/outliner/textures/display_slots）的细粒度 undo，多工程独立栈。B5-1 起同一 doc 对象的网格由 WeakMap 缓存，拖拽全程按 `startDoc` 收敛并在 pointerup 只入一次撤销，多选/切换选择不重建网格；快照内存开销仍高于细粒度 undo。
- **渲染**：MCCamStudio 是自研 WebGL2 前向渲染 + 逐面 shade，离屏 canvas 用于展示；Blockbench 是 Three.js 场景（有轮廓线、网格地面、多种预览模式如 wireframe/normal/UV）。MCCamStudio 只对齐了模型网格/UV/着色口径，不追求块式界面。
- **资源包导出**：MCCamStudio 额外输出 26.4 的 `items/<id>.json` 与 MCSE `patch-lines.txt`（`sails` 命名空间），带 `.png.mcmeta`；Blockbench 只导 Java 模型/贴图并依赖用户自己打包资源包。

### 3.7 B5-1 组树、多选与变换对照

| 项 | Blockbench v5.2.4 | MCCamStudio B5-1（`alpha.70`） |
|---|---|---|
| 大纲层级 | `Outliner` 根 children 混合 cube/group；组对象存 uuid/name/origin/rotation/visibility/locked/export/isOpen | ModelDoc 同形混合 children；`hierarchy.js` 纯函数操作，bbmodel 嵌套组/标志往返不丢 |
| 新建组/子组 | 大纲右键或「添加组」；组可嵌套；可把选中 cube 移入组 | 左轨新建组按钮/根级；组面板「子组」按钮；`Ctrl+G` 把多选 cube 在同一父组内编组 |
| 拖放改父子/排序 | 拖到组行中间进入为子节点，拖到上下边缘同层 before/after，根级 drop zone；可拖多选行 | B5-3 起拖动多选中的任一立方体行整批移动（保持 outliner 顺序，进入组/相对排序/根级各一次撤销快照）；防拖进自身/后代与锁定目标；B5-6 悬停折叠组 inside 区 500ms 自动展开（离开/结束拖拽取消，展开不入撤销、drop 一次快照） |
| 组标志 | visibility/locked/export 沿树继承到 cube 与子组；`isOpen` 只影响 UI | `nodeFlags` 计算有效继承；变换/删除/镜像均跳过锁定组内节点；组自身锁定不可平移/旋转/删除；显隐/锁定/导出可撤销；`draggable` 用有效 locked，锁定子树不可拖出 |
| 变换工具 | 移动/旋转/缩放三轴 gizmo 手柄（轴/环/平面中心）、枢轴工具（可点选点）、数值面板 | B5-4 起：移动 = X/Y/Z 直线箭头 + 中心相机平面自由移手柄；旋转 = X/Y/Z 朝相机半圆弧（32 段，射线平面求交累计角度，Shift 15°）；缩放 = X/Y/Z 轴 + XY/XZ/YZ 平面手柄（双轴同时缩放）+ 中心三轴等比（Shift 0.1）；均单次撤销、支持组/多选；保留画布水平拖拽与 X/Y/Z 轴按钮；B5-8 起旋转 E 外圈（绕相机法向自由旋转，父链/多组/锁定处理）与缩放 ± 双向轴柄也已具备；剩余：轴拖为屏幕投影近似；组选中时缩放不显示手柄（组无 scale 对齐 Blockbench） |
| 枢轴 | 组 origin / cube origin 为枢轴；拖动枢轴手柄在视图平面移动，支持枢轴点吸附 | 金色 `.model-pivot` 手柄反射 `selectionPivotWorld`；相机平面求射线交点，支持组与 cube origin；B5-2 起拖到可见立方体角点 10px 内自动吸附（8 角点含组旋转/缩放），Alt 关闭吸附；无任意边/面点吸附与屏幕投影距离外的吸附 |
| 多选 | 大纲/Ctrl 点选/框选，多选后整体变换 | Shift/Ctrl 点选 cube 多选、Shift 点选切换；组选中高亮整棵子树；B5-2 支持选择工具 **Ctrl/Cmd+拖空白框选**（屏幕 AABB 与框选矩形相交）；B5-3 多选立方体整体拖放；B5-5 自由套索 + 框选/套索 add·subtract（Shift 加选 / Alt 减选，套索工具栏切换）；B5-7 大纲 Shift/Ctrl 多组选择（多组手柄移动/旋转、复制/克隆/删除、右侧多组面板）；B5-9 框选/套索按组目标（命中立方体映射顶层祖先组，替换/加选/减选，工具栏切换）；B5-10 组+立方体混合选择（Ctrl/Shift 切换互相保留、混合平移/旋转/枢轴/世界轴旋转、复制/克隆/删除、混合面板；`topSelection` 剔除祖先组内后代防双重变换）；剩余：混合选择下组无 scale（UI 隐藏缩放） |
| 复制粘贴/克隆 | 剪贴板跨组、uuid 重映射、唯一名字；原位克隆；大纲右键菜单 | `Ctrl+C/V/D`、组/多选面板按钮；`copyNodes/pasteNodes/duplicateNodes` 重映射 uuid、`_copy`/`_copy2` 唯一名，可粘贴进选中组；B5-3 右键菜单（组/立方体/根级：重命名、新建子组、复制、克隆、折叠、删除、粘贴） |
| 大纲行内改名 | 双击节点名原地编辑 | B5-3 双击组/立方体名进入 `InlineRename`（自动聚焦全选、Enter/失焦提交、Esc 取消不清选择、锁定守卫、可撤销）；贴图行仍不支持 |
| 组 scale | 组无 scale（只 origin/rotation） | 一致：组面板无 scale，`scaleSelection` 只对子树 cube 生效 |
| 网格缓存/性能 | 脏标记触发重建，场景对象复用 | `buildModelMeshCached` WeakMap(doc→options)；240 cube 构网约 20ms、同 doc 缓存命中约 0.02ms、多选移动约 5ms |
| 撤销粒度 | aspects 细粒度 undo（elements/outliner/textures/display_slots） | 文档快照 + 字段合并；指针拖拽结束一次入栈；锁定/解锁/显隐/导出切换各占一步；折叠不入栈 |

## 4. 建议后续（B5 之后）

按「对自定义方块/物品产出收益」排序，而不是照抄 Blockbench 全部功能：

1. **ModelStudio 组树与变换手柄**（P1，B5-1 `alpha.70` / B5-2 `alpha.71` / B5-3 `alpha.72` / B5-4 `alpha.73` / B5-5 `alpha.74` / B5-6 `alpha.75` / B5-7 `alpha.76` / B5-8 `alpha.77` / B5-9 `alpha.78` / B5-10 `alpha.79`）：组树/拖放/显隐/锁定/导出、多选变换、旋转/缩放/枢轴拖拽、复制粘贴/克隆、三轴直线箭头手柄、Ctrl+拖框选、枢轴角点吸附、行内双击改名、右键菜单、多选整体拖放、旋转半圆弧、缩放平面手柄与中心等比/移动中心平面、自由套索与框选 add/subtract、拖拽悬停折叠组 500ms 自动展开、大纲多组选择与多组变换/剪贴板/删除、旋转外圈 E 自由旋转、缩放 ± 双向轴柄、框选/套索按组选择、组+立方体混合选择（变换/剪贴板/删除/面板）均已具备；剩余：轴拖投影近似、混合选择下组无 scale（对齐 Blockbench 组伪变换模型）。
2. **Display 预设与场景参考**（P1，B6 `alpha.80`，参考物 UV 修复 `alpha.81` **完成**）：五套原版预设（按 `display_mode.js:125-281` 精确数值）、当前/全部槽应用、十槽 Blockbench 场景相机/display_area（`display_mode.js:1040-1160`、`display_references.ts`）、GUI 正交 + ±3.2001 裁切 + fit_to_frame、rotation_pivot/scale_pivot UI 与通道重置、玩家/盔甲架/监视器/地面块/展示框/花盆/货架参考（`alpha.81` 起 `displayReferenceDefs.js` 原样移植 `display_references.ts` 元素、`displayReferences.js` 按 PreviewModel/refModel 的 pos 中心/origin 枢轴/反转 UV 端点/面旋转与 `texture.vert.glsl` 光照公式建网格；玩家/盔甲架沿用原版贴图，frame=missing 方块+item_frame，frame_invisible=missing 方块，花盆/货架用 `public/entity/ref/*`）+ GUI 物品栏/HUD overlay、焦距 45 / 第一人称最优焦距；剩余变体参考（zombie/fox/armor_stand_small/alex）与货架克隆槽。
3. **UV 面板与贴图工具**（P1，B7 `alpha.83` **完成核心**）：UV 面板拖矩形移动/8 边角手柄缩放、反转 UV/texel 对齐/夹紧/一步撤销；橡皮、油漆桶（4 邻接 + 擦除桶）、吸管任意色、任意 hex；帧时间条按 ticks 权重显示缩略图、拖动/点击定位并暂停；剩余扩展见 §7。
4. **块状态变体与多模型引用**（P2，B8 `alpha.84` **完成核心**）：blockstate 多 key/单 key weighted 数组、weight/x/y/uvlock、model 引用解析、default/facing4/random 预设、重复键/非法值告警；parent 字段 + 16 个原版预设 + 同包引用/自指告警；26.4 item definition 的 `minecraft:model` ↔ `range_dispatch`（damage/count/cooldown/time/compass/crossbow/pull/use_duration/use_cycle/bundle/fullness/custom_model_data 与各自专属字段、threshold 排序、scale/fallback）；剩余：多额外模型文件编辑、parent 几何继承、condition/select/composite/special 物品模型类型。
5. **动画补齐**（P2，B9 `alpha.85` **完成核心**）：时间线框选（拖拽矩形、Shift/Ctrl 加选）、Shift/Ctrl 点选、复制/粘贴（相对时间、覆盖同时间帧、超时长自动扩 length、新 uuid）、批量插值/删除；三轴曲线视图（按通道采样、播放头、关键帧标记可点选）；sound / particle / timeline（指令）特效关键帧轨道与 data_points 字段编辑；动画控制器与状态字段通过结构化 UI + 状态 JSON 透传，动画 Molang 字段透传不解释；`.bbmodel` 与 MCSE 动画表往返；剩余：Molang 求值、洋葱皮、多动画混合层、关键帧/曲线手柄拖拽、多 data_points 编辑 UI。
6. **明确不做**（与 `docs/MODELSTUDIO.zh-CN.md` §6 一致）：mesh/IK/蒙皮、Molang 求值、Bedrock/OptiFine/glTF/OBJ、皮肤/PBR、插件系统、界面外壳复刻。

## 5. 本次 B4 验证与证据

- `node scripts/model-b4-test.mjs`：310 断言（PNG 编码、样本、tint、mesh 染色分层、display 往返/左右手预览、mirror `flipCube` 面交换/UV/box_uv/mirror_uv/居中/命名配对、mcmeta、深链、bbmodel/Java/资源包导出往返）。
- `node scripts/test-all.mjs --node`：47 / 47 组通过。
- `node scripts/model-b4-ui-check.mjs`：puppeteer + WebGL2 真点击回归，覆盖样本下拉、镜像（默认 UV 翻转 / 关闭后沿用 / 删除后新建 / 改尺寸再更新）、tint 选择器与绘图变化、4 帧贴图自动识别 / backwards / 播放暂停 / 上传 `.mcmeta` / zip 含 `.png.mcmeta`、display `gui` 与左手槽预览 / 重置 / 回编辑视图、`?model=door` 与 `?sample=armor_stand` 深链；页面零 JS 错误。
- 截图：`out/model-b4.png`（armor_stand 样本）、`out/model-b4-display.png`（door 的 GUI display 预览）、`out/model-b4-anim.png`（fence_post + 4 帧火焰贴图 + mcmeta 自定义顺序/插值）。
- **B5-1（`alpha.70`）**：`node scripts/model-b5-test.mjs` 124 断言全过；`node scripts/test-all.mjs --node` 48/48 组通过；`node scripts/model-b5-ui-check.mjs`（`model:b5-ui`）真鼠标/真键盘回归全过（大纲树、拖放、折叠、标志、旋转/缩放工具、枢轴金点、Shift 多选、缓存命中、Ctrl+C/V/D/G、撤销、子组）；旧 `model:ui`、`model:b4-ui` 重跑全过；截图 `out/model-b5.png`。
- **B5-2（`alpha.71`）**：`node scripts/model-b5-test.mjs` 135 断言全过；`node scripts/test-all.mjs --node` 48/48 组通过；`node scripts/model-b5-2-ui-check.mjs`（`model:b5-2-ui`）真鼠标验证 X/Y/Z 直线手柄拖拽移动/旋转/缩放与撤销、枢轴角点吸附/Alt 关闭、Ctrl+拖空白框选、组选中缩放隐藏手柄；旧 `model:ui`、`model:b4-ui`、`model:b5-ui` 重跑全过；截图 `out/model-b5-2.png`。
- **B5-3（`alpha.72`）**：`node scripts/model-b5-test.mjs` 139 断言全过；`node scripts/test-all.mjs --node` 48/48 组通过；`node scripts/model-b5-3-ui-check.mjs`（`model:b5-3-ui`）真鼠标验证行内双击改名/Esc/撤销、右键立方体与组菜单、根级粘贴、多选整体拖入组与相对排序单次撤销、截图 `out/model-b5-3.png`；旧 `model:ui`、`model:b4-ui`、`model:b5-ui`、`model:b5-2-ui` 重跑全过。
- **B5-4（`alpha.73`）**：`node scripts/model-b5-test.mjs` 162 断言全过；`node scripts/test-all.mjs --node` 48/48 组通过；`node scripts/model-b5-4-ui-check.mjs`（`model:b5-4-ui`）真鼠标验证 X 半圆弧旋转/撤销、XY 平面手柄双轴缩放/撤销、中心手柄三轴等比/撤销、移动中心平面自由移/撤销，截图 `out/model-b5-4-rotate.png` / `out/model-b5-4-scale.png`；`model:b5-2-ui` 旋转段升级后与旧 `model:ui`、`model:b4-ui`、`model:b5-ui`、`model:b5-3-ui` 全过。
- **B5-5（`alpha.74`）**：`node scripts/model-b5-test.mjs` 182 断言全过；`node scripts/test-all.mjs --node` 48/48 组通过；`node scripts/model-b5-5-ui-check.mjs`（`model:b5-5-ui`）真鼠标验证矩形框选替换 / Ctrl+Shift 加选 / Ctrl+Alt 减选（不转相机）、套索切换与 25 点实时多边形 / 替换 / 加选 / 减选 / 清空 / 切回、均不污染撤销栈，截图 `out/model-b5-5-lasso.png` / `out/model-b5-5-box-add.png`；旧 `model:ui`、`model:b4-ui`、`model:b5-ui`、`model:b5-2-ui`、`model:b5-3-ui`、`model:b5-4-ui` 全过。
- **B5-6（`alpha.75`）**：`node scripts/model-b5-6-ui-check.mjs`（`model:b5-6-ui`）真合成 DragEvent 验证悬停 320ms 不展开、移出 inside 取消、dragend 取消、620ms 自动展开并显示组内子行、展开不移动节点、drop 进组并仅一次撤销（组保持展开），截图 `out/model-b5-6.png`；`model-b5-test` 182 断言、`test:node` 48/48、旧 7 个 ModelStudio 浏览器回归全过。
- **B5-7（`alpha.76`）**：`node scripts/model-b5-test.mjs` 196 断言全过；`node scripts/test-all.mjs --node` 48/48 组通过；`node scripts/model-b5-7-ui-check.mjs`（`model:b5-7-ui`）真鼠标验证 Ctrl/Shift 多选/取消组、主选高亮、右侧「多选 2 个组」面板、点立方体清空组多选、多组 X 轴平移与 Y 弧旋转各一次撤销、多组复制粘贴/克隆/删除及撤销，截图 `out/model-b5-7.png`；旧 8 个 ModelStudio 浏览器回归全过。
- **B5-8（`alpha.77`）**：`node scripts/model-b5-test.mjs` 212 断言全过；`node scripts/test-all.mjs --node` 48/48 组通过；`node scripts/model-b5-8-ui-check.mjs`（`model:b5-8-ui`）真鼠标验证 E 外圈 65 点外圈可见/命中/自由旋转至少两轴变化/不切轴按钮/撤销、-X 负向轴柄命中与 ×1.2 缩放/撤销、移动/旋转隐藏 `.gizmo-neg`，截图 `out/model-b5-8-rotate.png` / `out/model-b5-8-scale.png`；旧 9 个 ModelStudio 浏览器回归全过。
- **B5-9（`alpha.78`）**：`node scripts/model-b5-test.mjs` 221 断言全过；`node scripts/test-all.mjs --node` 48/48 组通过；`node scripts/model-b5-9-ui-check.mjs`（`model:b5-9-ui`）真鼠标验证按组按钮切换、按组框选替换（inner 内 base → 顶层 g1）/加选 g2/减选 g2、按组套索替换/加选、切回按立方体恢复 cube 选择、不修改文档，截图 `out/model-b5-9.png`；旧 10 个 ModelStudio 浏览器回归全过。
- **B5-10（`alpha.79`）**：`node scripts/model-b5-test.mjs` 237 断言全过；`node scripts/test-all.mjs --node` 48/48 组通过；`node scripts/model-b5-10-ui-check.mjs`（`model:b5-10-ui`）真鼠标验证 Ctrl 点立方体/组混合与互保、Ctrl+Shift 框选加混合、混合 X 轴平移与 Y 弧旋转并避免组内 base 双重变换、一次撤销、混合复制粘贴/克隆/删除与撤销、含组缩放隐藏，截图 `out/model-b5-10.png`；旧 11 个 ModelStudio 浏览器回归全过。
- **B6（`alpha.80`）**：`node scripts/model-b6-test.mjs` 479 断言全过；`node scripts/test-all.mjs --node` 49/49 组通过；`node scripts/model-b6-ui-check.mjs`（`model:b6-ui`）真实 DOM 下拉/按钮/输入框/鼠标拖拽/滚轮 + 画布像素验证：五套预设当前槽与全部槽（含 block/head 默认槽不写出、缺槽提示）、GUI 正交 span=8/±3.2001 裁切框居中/画布越界像素=0、GUI 与第一人称相机锁定、物品栏九格/完整/HUD overlay、rotation_pivot/scale_pivot 输入与 ↺、fit_to_frame 开关与 bbmodel 不导出、玩家/盔甲架参考贴图加载、十槽相机/area/参考物、Home 回正与退出恢复编辑相机，截图 `out/model-b6-gui.png` / `out/model-b6-gui-fit.png` / `out/model-b6-third-player.png` / `out/model-b6-third.png` / `out/model-b6-first.png`；旧 12 个 ModelStudio 浏览器回归全过。
- **B6 修复（`alpha.81`）**：`node scripts/model-b6-test.mjs` 684 断言全过；`node scripts/model-b6-ui-check.mjs`（`model:b6-ui`）新增 frame 双纹理 / flower_pot / shelf 贴图加载断言与 `out/model-b6-fixed.png`、`out/model-b6-pot.png`、`out/model-b6-shelf.png` 截图，全部通过；玩家参考截图 `out/model-b6-third-player.png` 中袖口在肩部、皮肤在臂端、裤腰在上、鞋在下（修复了旧版 y 向下实体经通用网格翻转后躯干/四肢 UV 上下颠倒的问题），盔甲架/展示框/花盆/货架按 Blockbench 定义与贴图渲染。


## 6. `alpha.82` 渲染口径补充

- 背面剔除对齐原版/Blockbench 单面材质：`render.js` 开启 `CULL_FACE`；此前双面渲染会让 alpha 镂空门窗横向看到内侧表面。display 槽负 scale（mirror）在 UI 侧传 `flipWinding`，渲染器切 `frontFace(CW)` 保持正面。仅此行为变化，不新增 Blockbench 功能面。


## 7. `alpha.83` B7：UV 面板、像素工具与帧时间条

- 纯逻辑：新增 `src/model/textureTools.js`（hex↔rgba、`paintLine` Bresenham、`floodFill` 4 邻接精确连通/擦除桶、`pickPixel`、`normalizeUVRect`/`uvHandleIndices`/`moveUVRect`/`resizeUVRect`/`uvDeltaFromPixels`，全部直接操作 ImageData 同构数据）；`texAnim.js` 新增 `frameStepAtTime` 与 `animTimeForRatio`（按 `animationTimeline` 步进/ticks 权重回算播放头与预览时间）。
- UI：右栏面面板新增 UV 面板：按 `uv_width×uv_height` 等比显示选中面贴图，叠加当前面 UV 矩形（含反转 UV、3px 门条等窄矩形）与 8 个边/角手柄；拖矩形整体平移、拖边/角改端点（物理 min/max 对应反转端点，texel 对齐、夹 [0,uvW]×[0,uvH]）；pointerdown 记录 startDoc，首次移动入撤销栈、移动中用 startDoc 计算并 `snapshot:false` 实时预览、松手结束；Box UV 立方体禁用并提示。绘制面板新增铅笔/橡皮/油漆桶/吸管四工具、任意 hex 输入与当前 hex 显示；铅笔/橡皮拖动用 Bresenham 补点，右键/Shift+左键作为铅笔擦除或油漆桶清除，一笔一步撤销；吸管从 canvas ImageData 取像素色（透明像素不改色）。左轨贴图动画面板在 frametime/顺序下新增帧时间条：按 `steps` 的 ticks 权重渲染逐帧缩略图格（`FrameThumb` 从竖/横排 strip 精确裁帧）、高亮当前步、`model-animline` 播放头；点击/拖动时间条按比例 seek 并暂停，播放按钮恢复；`__modelHost` 新增 `paintState/uvState/seekAnim/animView` 调试入口。
- 回归：`scripts/model-b7-test.mjs` 55 断言（笔触/橡皮/油漆桶连通与对角不连通/吸管/UV 反转端点/移动夹紧/缩放夹紧/帧步进与 seek 回绕）；新增 `scripts/model-b7-ui-check.mjs`（`npm run model:b7-ui`）真鼠标/真指针验证门 16×32 UV 面板比例与 8 手柄、整体平移 +2/+2、反转 UV 拖 w 改 min 端点、正 UV SE 缩放 +1U/+2V、越界夹紧 [0,0,16,32]、各步单次撤销/重做、任意 hex 输入、快速拖拽补点、橡皮、油漆桶连通边界、吸管取色与透明不改色、四帧时间条缩略图颜色、62%→帧 2/12%→帧 0、自动暂停、播放头位置、画布帧变化与播放恢复；截图 `out/model-b7-uv.png` / `out/model-b7-paint.png` / `out/model-b7-frames.png`。
- 仍未覆盖（诚实边界）：UV 面板只编辑当前选中单面（无多面 UV 同时选择/编辑、无 Box UV 偏移拖、无逐顶点 UV/UV 复制粘贴/自动展开）；画笔无尺寸/不透明度/softness/流量/渐变/模糊/抖动/选区/图层；帧时间条只做预览 scrub，不含 Blockbench flipbook 编辑器的帧重排/复制/删除/改尺寸与逐帧时间编辑。


## 8. `alpha.84` B8：块状态变体与多模型引用

- 源码口径核对：26.4 资源包用 `blockstates/<name>.json` 的 `variants` 描述方块外观（单 key 可写模型数组按 `weight` 随机，条目支持 `model` / `weight` / `x` / `y` / `uvlock`；多 key 对应属性组合）；用 `items/<name>.json` 的 `model` 描述物品模型，旧版 `overrides` 在 1.21.4+ 被 `minecraft:range_dispatch` 等模型类型替代（按 `property` 数值阈值匹配 `entries[].threshold` 与 `model`，带属性专属字段和 `fallback`）。
- 纯逻辑：新增 `src/model/packConfig.js`，覆盖 blockstate 配置归一化/导出/预设/告警、item definition 归一化/导出/告警、model/parent 引用解析、pack 级同包引用检查；默认配置仍输出旧 `none`/`facing4` 与 `minecraft:model`，不破坏旧往返。
- UI：右栏「工程」新增父模型输入（datalist 16 个原版父模型 + 解析提示 + 清除）、方块状态区（预设、变体键、模型条目、weight/x/y/uvlock、增删与语法告警）、物品模型区（`model` / `range_dispatch`、10 种 property 专属字段、scale/fallback、阈值条目增删排序与告警）。
- 回归：`scripts/model-b8-test.mjs` 119 断言；`scripts/model-b8-ui-check.mjs` 真实键鼠 DOM 回归通过，截图 `out/model-b8-blockstate.png` / `out/model-b8-item.png`；`test:node` 51/51 组通过，旧 14 个 ModelStudio 浏览器回归全通过。
- 差异仍存：Blockbench 可同时打开/编辑多个模型工程并在同一资源包里处理多模型引用与父模型继承；MCCamStudio 当前只编辑一份 ModelDoc 的配置，外部模型引用只做解析/导出/告警，不解析 parent 几何、不创建附加模型文件；物品模型只覆盖 `range_dispatch`，未实现 `condition` / `select` / `composite` / `special`。


## 9. `alpha.85` B9：动画补齐（时间线编辑 / 特效关键帧 / 控制器透传）

- 源码口径核对：Blockbench v5.2.4 `js/animations/keyframe.js` 中 `KeyframeDataPoint` 对 `sound` / `particle` / `timeline`（指令）通道保留 `effect` / `locator` / `script` / `file` / `bind_to_actor`（x/y/z 仅 `transform` 通道生效），特效关键帧挂在 `animations[].animators.effects` 且 `type:'effect'`；`Animation.properties` 含 `anim_time_update` / `blend_weight` / `start_delay` / `loop_delay`；`AnimationController` / `AnimationControllerState` 见 `animation_controllers.js`，状态含 `animations` / `transitions` / `sounds` / `particles` / `on_entry` / `on_exit` / `blend_transition` / `blend_transition_curve` / `blend_via_shortest_path`。
- 数据层：`doc.js` 扩展 `EFFECT_KEYFRAME_CHANNELS` / `ALL_KEYFRAME_CHANNELS` / `ANIMATION_MOLANG_FIELDS`，`normalizeKeyframe` 支持特效通道与 point 字段，`normalizeAnimation` 保留 `effects` animator type 与 Molang 字段，新增 `normalizeAnimationController` / `normalizeControllerState` / `createAnimationController` / `createAnimationControllerState`，`normalizeModel` 保留 `animation_controllers`；`bbmodel.js` 读写 `animation_controllers`、effects 帧与 Molang 字段，默认空值不写；`docAnim.js` 跳过 effects animator 并新增 `sampleTrackCurve`；`exportMcse.js` 动画表追加 `effects`、Molang 字段与 `controllers`（uuid→状态名映射），旧表无扩展时不写可选键。
- 纯操作：新增 `src/entity/animTimeline.js`（`copyKeyframes` / `pasteKeyframes` / `deleteKeyframes` / `setInterpolationMany` / `isKeyframeSelected`），复制深拷贝负载并剥离 uuid，粘贴生成新 uuid、同时间覆盖、超时长自动扩展 length，特效通道固定回 `effects`；`docEdit.js` 新增 `setEffectKeyframe`、`patchKeyframe` 特效字段支持、`patchAnimation` Molang 字段、`addAnimationController` / `removeAnimationController` / `patchAnimationController` / `addControllerState` / `removeControllerState` / `patchControllerState`。
- UI：`Entity.jsx` 时间线新增「特效 / 曲线 / 控制器」开关、复制/粘贴按钮；特效轨道按 sound/particle/timeline 分别增删与字段编辑（effect / locator / script / bind_to_actor）；轨道空白拖拽框选、Shift/Ctrl 点选、多选批量插值/删除；曲线视图按选中骨骼与通道采样 X/Y/Z 三轴 SVG 曲线，显示播放头与可选关键帧标记；控制器面板含四个动画 Molang 字段、控制器名称/初始状态、状态增删/名称/on_entry/on_exit/blend_transition/最短路径/状态 JSON 透传。所有写入走 `commitDoc` 撤销栈。
- 回归：`scripts/entity-animation-b9-test.mjs` 125 断言；新增 `scripts/entity-animation-b9-ui-check.mjs`（`npm run entity:b9-ui`）真实鼠标拖拽框选/键盘输入/下拉/按钮/JSON 应用/bbmodel 导出全部通过，截图 `out/entity-b9-curve.png` / `out/entity-b9-controllers.png`；`test:node` 52/52 组通过，旧 `entity:model-ui` 浏览器回归保持通过。
- 仍未覆盖：Molang 求值/表达式编辑器、洋葱皮、多动画混合层、关键帧点时间/数值直接拖拽、曲线贝塞尔手柄拖动、特效关键帧多 data_points 编辑 UI、MCSE 运行时消费 effects/controllers（当前只导出数据表）。
