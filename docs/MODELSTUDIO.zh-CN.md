# ModelStudio 锚点：按 Blockbench 官方仓库分阶段补齐建模能力

状态：**B8 块状态变体与多模型引用完成**（`26.2.0-alpha.84`；B7 UV 面板/贴图工具见 §9，B6 Display 参考 + 橡木门原版样本/背面剔除见 §8）。写于 2026-12-24，基线 `26.2.0-alpha.65`；Blockbench 源码差异对照见 `docs/BLOCKBENCH-PARITY.zh-CN.md`。

B0 已落地：

- `src/model/doc.js` —— ModelDoc（`mccs:model@1`）工厂、归一化、box UV 六面表、ZYX 旋转 / rescale / 角点、大纲遍历；
- `src/model/bbmodel.js` —— `parseBBModel` / `toBBModel`（`.bbmodel` 5.0 读写，兼容 4.x 内联组）；
- `src/model/javaModel.js` —— `toJavaBlockModel` / `fromJavaBlockModel`（Java 方块/物品模型 JSON，26.4 默认）；
- `scripts/model-doc-test.mjs` —— 纯 node 回归，已挂进 `npm run test:node`（`model-doc` 组）与 `npm run model:test`。

B2 已落地（`alpha.67`）：`src/model/{transform,mesh,pick,render,edit,exportPack}.js` + `src/ui/ModelStudio.jsx`（第九工作区「模型」）；
`model-render`（148 断言）与 `model-edit`（124 断言）进 `test:node`，`npm run model:ui` 做浏览器端回归并出图 `out/model-studio.png`。

B3 已落地（`alpha.68`）：`src/entity/{presetToDoc,modelMesh,docAnim,docEdit,exportMcse}.js`，`EntityView` 本体改为消费 ModelDoc，
Entity 工作区新增骨架树/枢轴拖拽/关键帧时间线；`entity-model`（705 断言）进 `test:node`，`npm run entity:model-ui` 浏览器回归并出图 `out/entity-model.png`；
细节见 `docs/ENTITY-MODEL.zh-CN.md`。

B4 已落地（`alpha.69`）：`src/model/{png,tint,texAnim,display,mirror,samples,deepLink}.js` + ModelStudio 贴图动画/展示/镜像/tint 控件；
`model-b4`（310 断言）进 `test:node`，`npm run model:b4-ui` 浏览器回归并出 `out/model-b4*.png`；
功能面与行为面的 Blockbench v5.2.4 差异对照见 `docs/BLOCKBENCH-PARITY.zh-CN.md`。

B6 已落地（`alpha.80` / 参考物修复 `alpha.81`）：`src/model/{displayPresets,displayScene,displayReferences,displayReferenceDefs}.js` + `display.js`/`mesh.js`/`render.js`/`ModelStudio.jsx` 展示场景升级：
五套原版 display 预设（item/block/handheld/rod/armor_stand）、当前槽/全部槽应用、`rotation_pivot`/`scale_pivot` UI 与通道重置、
GUI 正交相机 + ±3.2001 裁切 + 16×16 裁切框 + `fit_to_frame` + 物品栏九格/完整物品栏/HUD 参考 overlay、
十槽 Blockbench 场景相机与 display_area、玩家/盔甲架/监视器/地面块/展示框/花盆/货架参考物（`alpha.81` 起按 `display_references.ts` 元素定义与 PreviewModel/refModel UV 规则重建）、第一人称焦距自适应；
`model-b6`（479 断言）进 `test:node`，`npm run model:b6-ui` 浏览器回归并出 `out/model-b6-{gui,third-player,third,first}.png`。

ModelStudio 是把 MCCamStudio 从「看模型 / 摆方块」推进到「做模型」的建模线：自定义方块与物品模型、
实体骨架与关键帧动画、`.bbmodel` 互通、按 MCSE 26.4.1 的出口打包。本文件记录 Blockbench 官方仓库的
能力基线、已核实的数据口径，以及后面的批次划分。附件《MCCamStudio 改造方案·MCSE 美术台》里的 P0–P3
仍然有效，这里的 B 系列是它的落地顺序（B1 = P0，B2 = P1，B3 = P2，B4 = P3 的进阶部分）。

## 1. 为什么以 Blockbench 官方仓库为基准

MCCamStudio 不打算模仿 Blockbench 的界面，但必须对齐它的**数据口径**：

- Blockbench 是 Java 方块模型的事实标准编辑器，`.bbmodel` 是唯一能双向带走的工程格式；
- 它的 `java_block` 编解码逐行对应 Mojang 的模型加载逻辑，26.3+ 的 `shade_direction_override`、
  `light_emission`、1.21.11+ 的多轴旋转都是先在 Blockbench 里落的口径；
- 实体板（B3）要和现有 `src/entity/*`（原版骨骼、片段、原版动画）合流，骨骼 + 关键帧的字段名直接沿用
  Blockbench 的 `animators / keyframes / data_points`，以后导入导出不用再翻译一次。

调研对象：`https://github.com/JannisX11/blockbench`，tag `v5.2.4`，commit `a9603c8f144de07ef2fad03102fe0ef648ff014e`（2026-11-30）。

## 2. Blockbench v5.2.4 能力地图（已核实）

### 2.1 模式、工具、格式

| 层 | 5.2.4 实况 | 出处 |
|---|---|---|
| 模式 | `edit` / `paint` / `pose` / `display` / `animate` | `js/modes.ts` |
| 工具 | `move` / `resize` / `rotate` / `pivot` / `vertex_snap` / `stretch`（另有 paint 模式的画笔、橡皮、填充、取色、选色、贴图移动/旋转） | `js/interface/main_tools.ts`、`js/texturing/painter.js` |
| 格式 | `java_block`、`modded_entity`、`bedrock`、`optifine`、`free`、`image`、`skin`、`collada`、`fbx`、`gltf`、`obj`、`stl` | `js/io/format.ts`、`js/formats/*` |
| java_block 格式特性 | `optional_box_uv`、`uv_rotation`、`java_face_properties`、`cullfaces`、`display_mode`、`texture_mcmeta`、`texture_folder`、`pbr`、`animated_textures`、`parent_model_id`、`vertex_color_ambient_occlusion`、`rotate_cubes`、`cube_size_limiter`（坐标 [-16, 32]） | `js/formats/java/java_block.ts` 952 行起 |
| 建模动作 | 镜像建模（`modeling/mirror_modeling.ts`）、缩放（`modeling/scale.ts`）、UV 面板（`uv/uv.js`）、顶点吸附 | `js/modeling/*` |
| 大纲节点类型 | `cube`、`group`、`mesh`、`locator`、`null_object`、`billboard`、`armature_bone`、`bounding_box`、`spline_mesh`、`texture_mesh` | `js/outliner/types/*` |

我们需要的部分：`java_block` 的立方体 + 组 + 贴图 + 动画 + display；实体的骨架（= 组树）与关键帧。
`mesh`、`armature_bone`（IK/蒙皮）、`locator`/`billboard`、Molang、皮肤、glTF/OBJ 导出、插件系统不在范围内（见第 6 节）。

### 2.2 `.bbmodel` 5.0 的字段

`js/formats/bbmodel.js`：`FORMATV = '5.0'`。顶层：

```jsonc
{
  "meta": { "format_version": "5.0", "model_format": "java_block", "box_uv": false },
  "resolution": { "width": 16, "height": 16 },
  "elements": [ /* Cube */ ],
  "groups": [ /* Group 属性，不含 children */ ],
  "outliner": [ /* 立方体是 uuid 字符串；组是 { uuid, isOpen, children } */ ],
  "textures": [ { /* name,id,width,height,uv_width,uv_height,uuid,path,source,... */ } ],
  "animations": [ /* 只有存在动画时才写 */ ],
  "display": { /* 只有存在 display 设置时才写 */ }
}
```

- **5.0 与 4.x 的组**：5.0 把组属性挪到 `groups[]`，`outliner` 里只剩 `{uuid,isOpen,children}`；
  4.x 的组属性（`name/origin/rotation/shade/mirror_uv/...`）内联在 `outliner` 的组对象里。两种都要能读。
- **面的 `texture`**：`textures` 数组的**下标**或 `null`。
- **贴图 `source`**：内嵌资源是 `data:image/png;base64,...`；只存路径时是 `path` / `relative_path`。
- **Cube.getSaveCopy**（`cube.js` 344 行）：`from/to/autouv/color` 总是写；`visibility/export/shade/mirror_uv/inflate/stretch/rotation/uv_offset` 只在非默认时写；
  `origin` 总是写；`type:'cube'`、`uuid` 总是写。
- **Face.getSaveCopy**（`face.ts` 66 行）：`uv` 总是写；`texture` 是下标或 `null`；`rotation/tint/cullface/enabled` 只在非默认时写。

### 2.3 Cube 默认值与几何

`js/outliner/types/cube.js`：

- 默认值：`shade:true`、`mirror_uv:false`、`uv_offset:[0,0]`、`inflate:0`、`stretch:[1,1,1]`、`rescale:false`、`visibility:true`、`export:true`、`autouv:0`；面默认 `rotation:0`、`tint:-1`、`cullface:''`、`enabled:true`。
- **inflate / stretch**（`adjustFromAndToForInflateAndStretch`）：以盒子中心为锚，`half + inflate` 再乘 `stretch`；
  Java 导出时 `inflate` 直接烘焙进 `from/to`，`stretch` 不导出（Bedrock 专属）。
- **box UV**（`updateUV` 1290 行）：尺寸取 `Math.floor(to - from + 1e-7)`（`w,h,d`），六面矩形：

  | 面 | from | size |
  |---|---|---|
  | east | `[0, d]` | `[d, h]` |
  | west | `[d + w, d]` | `[d, h]` |
  | up | `[d + w, d]` | `[-w, -d]` |
  | down | `[d + 2w, 0]` | `[-w, d]` |
  | south | `[2d + w, d]` | `[w, h]` |
  | north | `[d, d]` | `[w, h]` |

  加 `uv_offset`；`mirror_uv` 先对每面 `from[0] += size[0]; size[0] *= -1`，再把 east / west 的 from、size 对调。
- **旋转**：`Format.euler_order` 默认 `'ZYX'` → `R = Rz · Ry · Rx`（先把点绕 X 转，再 Y，最后 Z；three.js `Euler(x,y,z,'ZYX')` 已验证等价）。
- **rescale**（`getRescalingFactor` 1138 行）：`f(angle) = 1 / cos(min(|angle|, 90 - |angle|))`；
  网格缩放 `[f(y)·f(z), f(x)·f(z), f(x)·f(y)]`，再绕 `origin` 旋转。
- **坐标上限**：`cube_size_limiter.coordinate_limits = [-16, 32]`（测试时算上 inflate）。

### 2.4 `java_block` 编译规则（26.4 口径）

`js/formats/java/java_block.ts` 215–430 行（compile）：

- `from/to` 先扣/加 `inflate`；
- `shade:false` 只在 **< 26.3** 写；**≥ 26.3** 改用 `shade_direction_override`（`Format.java_cube_shade_direction_override = compare(version, '>=', '26.3')`）；
- `light_emission` 非 0 才写；
- **旋转**：`Format.rotation_limit = !compare(version, '>=', '1.21.11')`。≥ 1.21.11 时，多轴（>1 个非零）或 `|angle| > 45` 写 `rotation: {x,y,z,origin}`；
  否则写 `{angle, axis, origin}`（`axis` 取第一个非零轴）。`rescale` 写 `rotation.rescale: true`；
- **面**：`texture === null` 的面整面省略；`uv` 按 `n * 16 / resolution` 换算；`rotation`、`cullface`、`tintindex`（`tint ≥ 0`）非默认才写；
  `enabled === false` 的面只留 texture 等字段、不写 `uv`；
- **没有面的立方体整个不导出**；一个带贴图的面都没有时写 `color`（编辑器标记色）；
- 根字段：`format_version`、`credit`、`parent`、`ambientocclusion:false`、`texture_size`（非 16×16）、
  `textures`（只列用到的 + `particle`）、`elements`、`display`、`gui_light:'front'`。
- 解析（parse）是同一套规则的逆运算；缺 `#id` 的贴图会建空贴图占位；缺 `uv` 的面按 auto-UV 处理（不是「禁用」）。

### 2.5 动画

`js/animations/animation.js`、`keyframe.js`、`timeline_animators.js`：

- 动画对象：`{ uuid, name, loop, override, length, snapping, selected, animators: { [boneUuid]: { name, keyframes } } }`；
  `loop ∈ { once, loop, hold, hold_on_last_frame }`（我们默认 `once`）。
- 骨骼通道：`rotation` / `position` / `scale`（`transform: true`，最多 2 个 data point；scale 可 `uniform`）。
- 关键帧：`{ uuid, channel, time, color(-1), uniform, interpolation, data_points:[{x,y,z}], bezier_*（仅 bezier） }`；
  `interpolation ∈ { linear, catmullrom, bezier, step }`；时间单位秒。
- `position` / `rotation` 的 `data_points[0]` 是数值，`data_points[1]` 可以是表达式（Molang，Bedrock 用；我们透传不解释）。

## 3. ModelDoc（`mccs:model@1`）

`src/model/doc.js`。纯数据，无 React / DOM / WebGL，可直接在 node 里跑。

```jsonc
{
  "format": "mccs:model@1",
  "version": 1,
  "name": "brass_lantern",
  "model_format": "java_block",          // 与 bbmodel meta.model_format 同义
  "resolution": { "width": 16, "height": 16 },
  "box_uv": false,                        // 新建的立方体默认是否 box UV（对应 Project.box_uv）
  "parent": "", "credit": "", "ambientocclusion": true,
  "java_block_version": "26.4",
  "display": {},
  "textures": [ { "uuid", "id": "0", "name": "base.png", "source": null, "width": 16, "height": 16,
                  "uv_width": 16, "uv_height": 16, "path": "block/base", "particle": false } ],
  "elements": [ /* cube */ ],
  "outliner": [ "cube-uuid", { "type": "group", "uuid", "name", "origin", "rotation", "shade", "mirror_uv",
                               "reset", "visibility", "export", "locked", "autouv", "isOpen", "children": [ ... ] } ],
  "animations": [ /* 同 2.5 */ ]
}
```

立方体（`normalizeCube` 后的完整字段）：

```jsonc
{
  "uuid", "type": "cube", "name": "cube",
  "box_uv": false, "from": [0,0,0], "to": [1,1,1], "origin": [0,0,0], "rotation": [0,0,0],
  "rescale": false, "inflate": 0, "stretch": [1,1,1], "mirror_uv": false, "uv_offset": [0,0],
  "shade": true, "light_emission": 0, "shade_direction_override": "",
  "visibility": true, "export": true, "locked": false, "autouv": 0, "color": 0,
  "faces": { "north": { "uv": [0,0,0,0], "texture": "<texture-uuid|null>", "rotation": 0, "tint": -1,
                         "cullface": null, "enabled": true }, /* east south west up down */ }
}
```

和 bbmodel 5.0 的两点表示差异（都是为了少一份会不同步的数据）：

1. **组只存一棵树**：组属性内联在 `outliner` 的组对象里，不单独存 `groups[]`；`bbmodel.js` 写文件时拆出去、读文件时合回来。
2. **面的 `texture` 存纹理 uuid**，不存下标；下标换算留在 `bbmodel.js` / `javaModel.js`。

另外标准 Blockbench `.bbmodel` 不保存工程名（用文件名）；MCCamStudio 在根上额外写 `name` 保留工程名，读取时 `json.name` 缺失回落 `'model'`，对方忽略这个扩展字段即可。

已提供的纯函数：`createModel / createCube / createGroup / createFace / createTexture / createAnimation`、
`normalizeModel / normalizeCube / normalizeGroup / normalizeFace / normalizeAnimation / normalizeKeyframe`、
`boxUV(el)`、`applyBoxUV(el)`、`rotateVec3(v, rot)`、`rescalingFactor(angle)`、`elementPoint(el, p)`、
`cubeCorners(el)`、`cubeBounds(el)`、`cubeBox(el)`、`outlinerCubes(doc)`、`outlinerGroups(doc)`。

编解码测试口径（`scripts/model-doc-test.mjs`）：

- box UV：`[0,0,0]→[2,3,4]`（w=2,h=3,d=4）六面矩形、`uv_offset:[1,2]`、`mirror_uv`、小数尺寸向下取整；
- 旋转：基向量结果 + ZYX 顺序证据 + 45° rescale 后角点落在 `(2,1,0)`；
- `toBBModel → parseBBModel` 逐字段相等且幂等；4.x 内联组、缺 uuid 的大纲、越界贴图下标、孤儿立方体；
- `toJavaBlockModel`：inflate 烘焙、UV ×16/resolution、多轴/单轴/旧格式旋转、`shade` vs `shade_direction_override`、
  只列用到的贴图、`enabled:false` 不写 uv、空立方体不导出、`#missing` / 缺 `#id` 占位贴图、`parent`/`display`/`particle` 透传；
- `fromJavaBlockModel(toJavaBlockModel(doc))` 再导出与第一次逐字段相等。

## 4. 分阶段路线

| 批次 | 内容 | 对应附件 | 状态 |
|---|---|---|---|
| B0 | ModelDoc 底座 + `.bbmodel` 5.0/4.x 编解码 + `java_block` 26.4 编解码 + node 回归 | P1 第 1–2 条的前半 | **完成**（`alpha.65`） |
| B1 | 结构工作区：NBT 写入器、`structDoc`、编辑操作、视口拾取编辑、导出 `.nbt`（DataVersion 5141） | P0 | **完成**（`alpha.66`） |
| B2 | 模型工作区：ModelDoc 渲染 + 立方体建模工具 + 逐面/box UV 编辑 + 贴图管理 + 资源包导出 + `.bbmodel` 导入导出 | P1 | **完成**（`alpha.67`） |
| B3 | 实体骨骼与动画：`presetToDoc`、通用骨架网格、Outliner 树 / pivot 编辑、时间线关键帧、MCSE Java 模型类与动画表导出（display 模式留 B4） | P2 | **完成**（`alpha.68`） |
| B4 | 进阶：多档分辨率、tintindex 预览、镜像建模、display 展示槽、贴图动画（mcmeta）、样本库、深链 `?model=` | P3 | **完成**（`alpha.69`） |
| B5 | 收口：文档双语、性能（大模型网格缓存）、与 ItemStudio/CubeStudio/EntityStudio 的入口合并 | P3 | 进行中（B5-1…B5-10 完成，`alpha.70–79`） |
| B6 | Display 预设与场景参考：五套原版预设、GUI 正交裁切与 fit_to_frame、pivot 字段、十槽相机/参考物 | P1 | **完成**（`alpha.80`，参考物 UV 修复 `alpha.81`） |

### B1 · 结构工作区（P0，已完成，`alpha.66`）

与 ModelStudio 并行、互不依赖，先把「最划算」的做完：

- `src/world/nbt.js` 补 `writeNBT(root)`（大端、TAG_End 收尾）；结构外层 gzip 走 `CompressionStream('gzip')`（node 侧用 `zlib`）。
- `src/struct/structDoc.js`：`{ size, palette:[{name, props, nbt?}], blocks:Uint16Array, dataVersion }`；
  `parseStructure → serializeStructure` 往返保留方块实体 NBT 与 air palette。
- 纯函数编辑：`setBlock / setBox / fillBox / eraseBox / replaceBlock / rotateY / mirror / resize / pruneAir`。
- 视口拾取（射线命中格 → 线框高亮）、左键放 / 右键删 / Shift 框选；右栏调色板复用 `blocks.min.json` 与 ItemStudio 分类图标；撤销/重做；导出 `.nbt`。
- 验收：`scripts/struct-edit-test.mjs` 6 个原版样本 + 1 个箱子样本往返一致；`ui:assert` / `struct:sheet` 基线不破；导出件能被 MCSE 结构方块加载。

### B1 落盘说明

- 落盘与本节原计划的对应、文档 schema、编辑语义、限制写在 `docs/STRUCT-EDIT.zh-CN.md`；回归 `scripts/struct-edit-test.mjs`（进 `test:node`）与浏览器端 `scripts/struct-edit-ui-check.mjs`（`npm run struct:edit-ui`，先 `npm run build`）。
- 调色板 B1 先用方块名列表 + 搜索（1303 项），逐方块小图标与 ItemStudio 同款的 3D 图标烘焙放到 B5 收口。

### B2 · 模型工作区（P1）

- **渲染**：扩 `src/item/render.js` 支持 ModelDoc（逐面 UV / box UV / face rotation 90/180/270 / `enabled:false` / inflate / rescale / 多轴旋转 / 组变换）。
  先做正交投影 + 逐面着色（与现有物品渲染同一套），不做 PBR。
- **编辑**：`ItemStudio` 新增「模型」模式（或独立 ModelStudio 工作区，等 UI 线排期）：新建空模型、放置/删除立方体、
  移动/缩放/旋转（数字字段 + 拖拽）、pivot 编辑、box UV 开关、逐面 UV 矩形编辑器与 UV 旋转、`mirror_uv`、`inflate`、`cullface`。
- **贴图**：新建 16×16 / 32×32 画布（复用现有像素画笔）、上传 PNG、从 jar 取原版贴图；`source` 存 data URL。
- **导出**：
  - Java 方块模型 `assets/<ns>/models/block/<name>.json`、物品模型 `models/item/<name>.json`（`parent` 或自带 elements）；
  - `blockstates/<name>.json`（`variants`，支持显式一 key 多变体 weighted 数组 / `model` / `weight` / `x` / `y` / `uvlock`，详见 §10）与 26.4 的 `items/<name>.json`（`{"model":{"type":"minecraft:model","model":"..."}}` 或 `range_dispatch` 阈值覆盖，详见 §10）；
  - 贴图 `textures/block|item/<name>.png`；zip 沿用 `src/item/pack.js` 的 CRC 结构；
  - `.bbmodel` 导入 / 导出（贴图 base64 内嵌）；「MCSE 导出」预设：命名空间 `sails` + `patches/client.patch` 的 `resource-copy` 行片段。
- **验收**：`item:sheet` 能对自定义模型出图；`model-doc-test` 维持绿；导出的 zip 在 MCSE 资源包里物品栏 / 手持 / 掉落三处一致。

### B2 落盘说明（`alpha.67`）

- **纯函数层**（全部 node 可测，不依赖 DOM）：
  - `src/model/transform.js` —— 平移/缩放/旋转矩阵、`elementMatrix` / `groupMatrix`、`modelMatrices`（与 `doc.js` 的 `elementPoint` 等价，Ry90 `(x,y,z)→(z,y,-x)`）。
  - `src/model/mesh.js` —— `buildModelMesh(doc)`：按贴图 uuid 分层输出 `Float32Array(pos3+uv2+shade1)` 与 `quads`；六面顶点顺序、三角索引、UV 四角、面旋转 `[a2,a0,a3,a1]`、box UV 1/64 texel 防渗边、`mirror_uv` 东西对调，全部按 Blockbench v5.2.4 `js/outliner/types/cube.js` / `js/util/three_custom.js` 抄口径；未绑贴图面进棋盘格层，`enabled:false` / `visibility:false` 跳过。
  - `src/model/pick.js` —— `rayBox`（局部空间 slab）+ `rayCubes`，命中返回最近立方体、面、命中点、法线与局部坐标（含组 / 立方体旋转）。
  - `src/model/render.js` —— 相机纯函数（透视/正交、球坐标、`cameraRay`、`projectPoint`）+ `ModelRenderer`（WebGL2：贴图网格 + 线框两套 program，NEAREST 采样，棋盘格兜底贴图）。
  - `src/model/edit.js` —— 不可变编辑：`insertCube / removeCube / duplicateCube / patchCube / patchFace / setCubeBoxUV / setModelBoxUV / addTexture / patchTexture / removeTexture / bindFaceTexture / bindCubeTexture / rotateFaceUVRect`；`bindFaceTexture` 遇零矩形自动铺满整张 `tex.uv_width×tex.uv_height`。
  - `src/model/exportPack.js` —— `exportModelJson` / 自 `packConfig.js` 重导出的 `exportItemDefinition` / `exportBlockstate`（预设 `none` / `facing4`，B8 起支持显式 weighted variants）/ `buildModelPack`（zipStore，含 `pack.mcmeta`、`models/block|item`、`blockstates`、26.4 `items/<id>.json`、`textures/block|item`、`README.txt`）；`mcse:true` 时命名空间 `sails` 并追加 `patch-lines.txt`（每行 `resource-copy\tresources/assets/<ns>/...\tassets/<ns>/...`）；`exportBBModelText` 给 `.bbmodel` 存档（贴图 base64 内嵌、根带 `name`）。
- **UI**：`src/ui/ModelStudio.jsx`（第九工作区「模型」，`TopBar` / `layout.js` / `AreaTree` / `App` / `styles.css` 接入）。左轨立方体与贴图列表 + 新建/复制/删除；中间 WebGL2 画布（左键点选、拖空白旋转、中键/右键/Alt 旋转、Shift+中键平移、滚轮缩放；移动工具左键拖 XZ、Shift 改 Y）；右栏工程名/分辨率/全局 Box UV、立方体 from/to/origin/rotation/inflate/mirror_uv/Box UV/shade、六面切换、面贴图/启用/旋转/UV 矩形旋转/UV 四字段/铺满/六面同贴图/cullface；原版贴图选择器（`loadAssets('world')` 图集裁剪）；像素画笔（16 色 + 取色器，一笔一次撤销）；`.bbmodel` / Java JSON 导入，`.bbmodel` / 资源包 / MCSE 导出。
- **回归**：`scripts/model-render-test.mjs`（148 断言）、`scripts/model-edit-test.mjs`（124 断言）进 `npm run test:node`；`scripts/model-ui-check.mjs`（`npm run model:ui`，puppeteer 真鼠标 + WebGL2 像素校验 + 画笔取色 + 原版贴图 + zip CRC）通过并出图 `out/model-studio.png`。`ui:audit` 与 `ui:assert` 已登记「模型」工作区。
- **限制（留给 B4/B5）**：拖拽移动只做 XZ 平面 + Shift 的 Y 平移（旋转/缩放手柄未做）；贴图只有单层 `source`（不做 mcmeta 动画帧）；原版贴图选择器按图集裁剪到立方体整图（不含 tintindex 染色预览）；组树 UI、镜像建模与顶点吸附未做；资源包导出只带用到的贴图，不做着色/发光通道。

### B3 · 实体骨骼与动画（P2）

- `presetToDoc()`：现有 `src/entity/*` 的人形 / 四足 / 飞行等盒模型转成 ModelDoc（组树 = 骨骼，`origin` = pivot），
  逐字段对齐原版（`HumanoidModel` 等）后与当前渲染做 RMSE 比对（`entity:shot` 口径）。
- 通用骨架网格 `src/entity/modelMesh.js`：按 outliner 树构建，复用 `src/entity/boxUV.js` 的展开公式；`EntityView` 改为消费 ModelDoc。
- 骨骼编辑：Outliner 树（增删组 / 立方体、拖拽改父子、重命名）、pivot 拖动、`rotation` 数字字段；
  每个组 / 立方体的 `visibility / export / mirror_uv / locked`。
- 动画编辑：时间线关键帧（`rotation / position / scale`），插值 `linear / catmullrom / step / bezier`，`loop` 四态；
  与现有 `src/lib/curve.js`（贝塞尔手柄）对接而不是另写一套。预览直接走 `doc.animations` 采样。
- 导出：`.bbmodel`（工程存档）；MCSE 出口 = `assets/sails/textures/entity/<mob>.png` + Java 模型类源码 + 动画关键帧常量 / JSON 表
  （26.4.1 实体模型只有 Java 类，没有模型 JSON；不做 `.jem`）。
- **验收**：`scripts/entity-model-test.mjs`：`presetToDoc → 网格` 与原画面 RMSE ≤ 阈值；新骨骼绕 pivot 转 90° 顶点断言；
  `.bbmodel` 往返；两骨骼四足测试模型导出后在 MCSE 里替换某生物外观成功。

### B3 落盘说明（`alpha.68`）

- **`src/entity/presetToDoc.js`** —— `presetToDoc(kind, { baby, parts, clips, clipNames })`：把 `rigFor()` 的部件表转成 ModelDoc
  （`model_format:'modded_entity'`，64×64 单贴图）。组 = 骨骼（`origin` = PartPose 枢轴、`rotation` = 静态 PartPose 旋转）；
  组里的立方体是模型空间绝对坐标（盒局部 + 枢轴 + 宝宝村民 `prePivot`），`preRot` 存在立方体自己的 `origin/rotation`；
  面 UV 按 `entity/boxUV.js` 展开表逐面写入（texel），`mirror_uv` 走 mirror。`inflate/grow` 已烘进 `from/to`，UV 仍用原始 `uv` 尺寸。
  僵尸/尸壳/溺尸的双臂前举 -90° 按原版 `animateZombieArms` 放在片段初值里（`mapPose` 同款）；苦力怕片段按
  `mapPose('creeper')` 的对角相位映射到 `leg_fl/fr/bl/br` 并复刻无臂通道的兜底；每实体默认带自己的片段表。
- **`src/entity/modelMesh.js`** —— `buildEntityMesh(doc, pose)`：遍历 outliner（组 = 骨骼链），输出与旧 `buildRig` 同形的面数组
  `{part, dir, corners, uv, uvs}`；`cubeBox` 处理 inflate/stretch，立方体绕自己 `origin` 做 `rotation`；骨骼变换
  `applyBone`（绕枢轴缩放 → 绕枢轴静态 rotation → 绕枢轴动画 rotation → 父空间 position，静态/动画分开两次旋转以复刻旧
  `buildRig` 的 stat→rot 顺序，四足 body 90° + 走路 z 摆动能逐顶点对上）；`visibility:false` 的骨骼整棵子树跳过。
  辅助 `meshBounds` / `boneBounds`。
- **`src/entity/docAnim.js`** —— `sampleDocPose(doc, anim, time, {channels})`：rotation/position/scale 三通道，插值
  `linear / step / catmullrom（非均匀 Hermite）/ bezier（Blockbench 手柄：bezier_left/right_time/value，缺省 ±0.1s 缓入缓出）`，
  loop 四态（`loop` 回卷；`once/hold/hold_on_last_frame` 停在末帧）；`animationTime`、`boneTrack`、`findAnimation`。
- **`src/entity/docEdit.js`** —— 不可变编辑：`renameBone`（同步迁移所有动画 `animators` 键与 `name`）、`patchBone`、`patchEntityCube`、
  `addBone` / `addCubeToGroup`（默认 boxUV + 绑第一张贴图）/ `removeNode`（连带子树立方体与动画）/ `reparentNode`（防环）、
  `setKeyframe` / `patchKeyframe` / `removeKeyframe` / `clearBoneChannel`、`addAnimation` / `removeAnimation` / `patchAnimation`、`listBones` / `getNodeInfo`。
- **`src/entity/EntityView.js`** —— 本体网格改走 `sampleDocPose + buildEntityMesh`；盔甲/外层衣物/马铠/披风仍是独立的 legacy 层
  （只读旧 pose）；新增 `setDoc / setEditMode / setPlaying / projectModelPoint / screenDeltaToModel`（pivot 手柄与拖拽换算）。
- **`src/ui/Entity.jsx`** —— 顶栏「编辑」chip：右栏骨架树（组/立方体行、HTML5 拖放改父子、拖「根」回根、可见性灯泡、重命名、增删骨骼/子骨/方块、
  枢轴与旋转数字字段、立方体 from/to/origin/rotation、可见/导出/锁定/镜像 UV 开关、撤销重做）；画布金色枢轴手柄拖动（相机平面）；
  底部时间线（暂停/播放、动画下拉、loop 四态、时长、三通道轨道与关键帧菱形、点击拨时间、+ 当前时间加帧、关键帧插值/XYZ/删除、新建动画）；
  `.bbmodel` 与 MCSE 导出（导出前把 public 实体贴图读成 data URL 塞进 `textures[0].source`）。
- **`src/entity/exportMcse.js`** —— `exportEntityJavaClass`（`ModelPart`/`PartDefinition`/`PartPose.offset[AndRotation]`/`CubeListBuilder.texOffs.addBox`，
  UV 盒尺寸从 north/up 面矩形反推、几何差量作为 `inflate`，mirror 用最后参数，自带 rotation 的立方体包成 `_r` 子骨骼）、
  `exportAnimationTable`（`sails:entity_animation@1` JSON：逐骨骼逐通道关键帧 + 插值 + bezier 手柄 + loop）、
  `buildEntityMcsePack`（`pack.mcmeta` + `assets/<ns>/textures/entity/<name>.png` + `assets/<ns>/entity/<name>_animations.json` +
  `java/<pkg>/<Class>.java` + `patch-lines.txt`（仅 assets 的 resource-copy 行）+ `README.txt`，zipStore）。
- **回归**：`scripts/entity-model-test.mjs`（705 断言：预设结构、15 种实体 × 全部内置片段 × 9 个时间点与旧 `buildRig` 逐顶点/UV = 0、
  软件光栅化 RMSE = 0、绕 pivot 90°、隐藏/位置/缩放通道、mirror 带互换、四类插值/loop、docEdit 全家桶、bbmodel 往返、MCSE Java/JSON/zip）；
  `scripts/entity-model-ui-check.mjs`（puppeteer 真鼠标：编辑开关、树行、字段、pivot 拖拽、撤销重做、增删、拖放改父子、时间线加帧/改插值/改值/删帧、
  循环/新建动画、导出 zip CRC 与 screenshot）。
- **限制**：display 模式与实体 `.bbmodel` 的 Blockbench 预览坐标换算留 B4/B5（doc 内是 Java y 向下实体空间）；盔甲/外层衣物仍挂在 legacy 骨架上，
  编辑骨骼后它们不跟随；pivot 拖拽只在相机平面（X/Y/Z 精确值用数字字段）；时间线不显示缩放/位移曲线编辑器。

### B4 · 进阶（P3 + Blockbench 进阶能力）

- 多档贴图分辨率（16 / 32 / 64，`uv_width/uv_height` 已预留）；`tintindex` 在预览里按层染色（与 26.4 `ItemTint` 对齐）。
- 镜像建模（`modeling/mirror_modeling.ts` 的语义：对选中立方体跨 pivot 镜像并交换 east/west、翻面 UV）。
- 贴图动画：`texture.mcmeta` 帧表读取与预览、导出（HUD 线已有 mcmeta 解析可以借用）。
- 完整资源包：`pack.mcmeta`、`atlases` 不需要改（26.4.1 的 `blocks.json` directory source 已覆盖 `block/`、`item/` 前缀）。
- 深链与样本：`?model=`、模型样本库（门、灯、栅栏柱、盔甲架式多层盒）。

### B4 落盘说明（`alpha.69`）

- **纯逻辑模块**：
  - `src/model/doc.js`：`normalizeTexture` 新增 `frame_time/frame_interpolate/frame_order_type/frame_order/frame_width/frame_height`。
  - `src/model/png.js`：纯 JS RGBA8 PNG 编码器（CRC32/Adler32、zlib stored 多块）→ `makePngBytes/makePngDataUrl/encodePngRGBA/bytesToBase64`。
  - `src/model/tint.js`：8 个 `TINT_PRESETS`（草、树叶、水、红石、青金石、金、铁、铜）与 `tintColor/tintHex/tintLabel`。
  - `src/model/texAnim.js`：按 Blockbench `frameCount` 公式现算帧数（显式 `frame_width/height` 优先）、`textureFrameInfo/isAnimatedTexture`、帧顺序解析、`animationTimeline/frameAtTime/frameSourceRect/exportFrameIndices`、mcmeta 生成/解析（支持 `index:time` 帧时长覆盖与 `interpolate`）。
  - `src/model/display.js`：10 槽位 `DISPLAY_SLOTS`、`normalizeDisplaySlot`（负 scale→mirror+abs）、`exportDisplay`（默认省略/负 scale 写回/枢轴非零写出/未知槽清洗）、`rotationMatrixXYZ`、左右手预览变换（左槽 rotation.y/z 与 translation.x 取反）。
  - `src/model/mirror.js`：Blockbench `Cube.flip`/`flipNameOnAxis`/`getMirroredElement` 语义的 `flipCube/findMirrorCube/findCounterpartForMirror/mirrorModelCube`；显式镜像按钮、UV 也镜像（默认开，关时 counterpart 沿用自己 UV）、左右名字兜底、居中 cube 有 counterpart 时删除。
  - `src/model/samples.js`：4 个内置样本（橡木门 26.4 原版双半板 2 盒 3px 厚 + alpha 镂空 16×32 贴图、路灯 4 盒、栅栏柱 3 盒、盔甲架 11 盒），贴图用 `png.js` 现生成。
  - `src/model/deepLink.js`：`?model=`/`?sample=` 样本或 URL 拉取，自动识别 `.bbmodel` / Java model / `mccs:model@1`。
  - `mesh.js`/`render.js`：`buildModelMesh` 支持 `tintPalette`（按 tint 拆 `tex|tint:n` 层）与 `displaySlot`；FS 加 `uTint`；`cubeOutline/modelBounds` 透传 display。
  - `bbmodel.js`/`javaModel.js`/`exportPack.js`：写帧动画字段、`exportDisplay` 清洗、资源包写 `.png.mcmeta` 并更新 README。
- **UI**：头部样本下拉；左轨贴图动画区（帧数/单帧尺寸/frametime/插值/顺序/播放暂停/custom 帧序/导入 mcmeta；B7 起含帧时间条与逐帧缩略图）；右栏「展示」区（槽位下拉、rotation/translation/scale、mirror X/Y/Z、重置）与顶点镜像按钮 + UV 也镜像；面面板 tintindex 数字 + 色块 + 预设下拉；深链首屏自动进模型工作区；display 模式画布只读并显示角标；动画贴图 ~30fps 刷新。
- **回归**：`scripts/model-b4-test.mjs`（310 断言）、`scripts/model-b4-ui-check.mjs`（`npm run model:b4-ui`，真实 DOM/文件上传/WebGL2 像素校验）全部通过；`test:node` 47/47；旧 `model:ui`、`ui:audit`、`ui:assert` 全过；出图 `out/model-b4.png` / `model-b4-display.png` / `model-b4-anim.png`。
- **限制**：镜像只做 X 轴、显式按钮非实时、不镜像父组；display 预览无原版预设/场景参考物/GUI 正交裁切/`fit_to_frame`/枢轴字段 UI；tint 用固定 8 色近似而非生物群系 colormap；帧数推断不按贴图 UV 宽高比校正（与 Blockbench 有边界差异）；mcmeta 预览把 `interpolate` 与逐帧 `time` 按 Minecraft 语义解释（Blockbench flipbook 预览为离散帧且忽略 `index:time` 时间），详见 `docs/BLOCKBENCH-PARITY.zh-CN.md`。

### B5-1 落盘说明（`alpha.70`）

- **层次树纯逻辑**（`src/model/hierarchy.js`）：沿用 ModelDoc 的混合 `children`（cube uuid 字符串 / 子组对象）。提供 `outlinerRows`、`nodeFlags`/`isNodeLocked`、`addGroup`、`patchGroup`/`patchNode`、`groupCubes`、`moveNode`/`moveNodeRelative`（拖放改父子 + 同层排序，带防成环）、`removeNode`/`removeNodes`（删组连带子树）、`copyNodes`/`pasteNodes`/`duplicateNodes`（自包含剪贴板，重映射 uuid、唯一命名 `_copy`/`_copy2`，可嵌套）。
- **多选 / 组变换**（`src/model/transformEdit.js`）：世界空间增量工具——`translateCubes`、`rotateCubes`、`scaleCubes`、`moveCubesOrigin`、`rotateGroup`、`translateGroupOrigin`、`selectionPivotWorld`、`translateSelection`、`rotateSelection`、`scaleSelection`、`moveSelectionPivot`；锁定节点与锁定组内子树跳过。组只有 origin/rotation，没有 scale（对齐 Blockbench 组模型）；立方体局部增量经父组世界矩阵逆换算，缩放以盒中心为锚，旋转按欧拉角相加。`transform.js` 新增 `parentMatrixOf`/`worldPivot`，`modelMatrices` 透传 hidden/locked/noExport 继承标志；拉取模型时 `pick.js` 跳过 hidden；`doc.js` `outlinerCubes` 支持 `exportOnly` 并正确继承组 export 标志；`javaModel.js` 导出走 `exportOnly`；`mirror.js` 镜像跳过自身或祖先组锁定的立方体。
- **网格缓存与性能**（`src/model/mesh.js`）：`buildModelMeshCached(doc, options)` 用 `WeakMap<doc, Map<optionsKey, mesh>>` 按不可变文档对象缓存；同一 doc 下多选/切换选择/拖拽不重建，文档变更产生新对象才重建。新增 `cubesOutline`（多选/组选线框可只看子树 cube）与 `meshBuildStats` 供回归观察。240 立方体实测构网约 20ms，缓存命中 0.02ms 级。
- **UI**（`src/ui/ModelStudio.jsx` + `src/styles.css`）：
  - 左轨改为可折叠「大纲」树：组行显示折叠箭头、文件夹、显隐/锁定/导出三个继承标志开关；立方体行显示自己的显隐/锁定；支持拖放到组行中间改父子、拖到上下边缘同层排序、拖到底部「拖到此处移到根级」；组行可重命名、改 origin/rotation、mirror_uv、显示、锁定、导出，或新建「子组」；删除组连带子树。
  - 选择状态互斥三元：单选 cube、多选 cube、单组；`Ctrl/Cmd`、`Shift` 点选 cube 加入多选；组选中时线框高亮整棵子树；失效 uuid 自动清理；`window.__modelHost` 暴露 selection/rows/selectCubes/toggleCube/selectGroup/patchNode/patchGroup/moveNode/pivotScreen/meshBuilds 等调试钩子。
  - 剪贴板与动作：`Ctrl+C/V/D/G` 复制、粘贴、原位克隆、将多选 cube 编组到父组内；`Delete`/`Backspace` 删除选择（锁定节点拦截）；全部经过快照撤销栈（锁定/解锁/显隐/导出切换也各占一步撤销），折叠只改 UI `isOpen` 不入撤销栈。多选面板提供 编组 / 复制 / 克隆 / 粘贴 / 删除 按钮。
  - 工具条扩展为 选择 | 移动 | 旋转 | 缩放 | 枢轴 + 镜像；旋转/缩放/枢轴工具显示 X/Y/Z 轴按钮（默认 Y），提示栏与鼠标指针同步更新。移动拖拽（Shift 锁世界 Y）、旋转拖拽（水平 0.5°/px，Shift 吸附 15°）、缩放拖拽（1+dx/120，Shift 吸附 0.1，最小 0.05）基于按下时文档收敛并在 pointerup 只入一次撤销；选择工具保留左键点选/Shift 多选与空白拖拽轨道旋转。
  - 金色枢轴手柄 `.model-pivot` 反射到当前选中对象/多选的 `selectionPivotWorld`（组选时为组 origin），支持鼠标拖动或在枢轴工具下点画布拖拽；移动在过枢轴且垂直相机视线的平面上求射线交点，世界 delta 交给 `moveSelectionPivot`，支持组 origin 与 cube origin。
  - 全局快捷键监听改为 `keyActionsRef.current` + 空依赖 `useEffect([])` 只挂一次，避免选择/重命名导致重渲染时反复卸载监听丢键。
- **回归**：`scripts/model-b5-test.mjs`（124 断言，注册进 `test-all.mjs` 与 `package.json` `model:b5-test`）覆盖树操作/编组/拖放防环/删除子树/剪贴板 uuid 重映射与唯一名/继承标志/网格缓存与 240 立方体性能/bbmodel 嵌套组往返/镜像锁定跳过；`scripts/model-b5-ui-check.mjs`（`npm run model:b5-ui`）用 puppeteer 真鼠标 + 真键盘覆盖新建组/改名/拖放/折叠/显隐/锁定/导出/旋转/金点拖拽/旋转缩放工具/Shift 多选/缓存命中/Ctrl+C·V·D·G/撤销/子组/截图 `out/model-b5.png`；旧 `model:ui`、`model:b4-ui` 回归均通过；`test:node` 48/48 组通过。
- **限制**：没有 Blockbench 的三轴对象坐标 gizmo 手柄（当前用工具条选轴 + 水平拖拽）；没有框选/套索多选、拖拽多行组、右键菜单与行内双击改名（改名在右栏输入框）；没有组 scale（与 Blockbench 一致）；枢轴拖动仅相机平面拖动，没有点选吸附顶点/立方体角点；撤销仍为文档快照，不是 Blockbench 的 aspects 细粒度 undo。

### B5-2 落盘说明（`alpha.71`）

- **纯逻辑**（`src/model/screenSelect.js`）：`projectWorld`、`cubeWorldCorners`（含 inflate / 组与立方体旋转 / 父链矩阵的 8 个世界角点）、`cubeScreenRect`（投影屏幕 AABB）、`marqueeSelectCubes`（与框选矩形相交即选，跳过 hidden，按 outliner 顺序去重）、`snapCornerCandidates`、`snapPointNear`（可见立方体角点里找 <= maxPx 的最近投影点并返回世界坐标）。
- **UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）**：
  - 三轴 SVG 手柄 `.model-gizmo`：移动 / 旋转 / 缩放工具选中对象时按枢轴投影显示 X 红 / Y 绿 / Z 蓝三轴与箭头标签；每帧由 `updateGizmoHandle` 用 ref 反射，不触发 React 重渲染；`gizmo-hit` 透明加粗描边承接鼠标。
  - 轴拖拽 `onGizmoDown/Move/Up`：点击手柄自动切当前轴；移动沿轴按屏幕投影比例换算世界位移（Shift 吸附 1 单位），旋转沿轴 0.5°/px（Shift 15°），缩放沿轴 1+px/120（Shift 0.1，最小 0.05）；pointerup 一次入撤销栈；选择工具隐藏手柄，组选中时缩放工具不显示（组无 scale，对齐 Blockbench）。
  - 框选：选择工具下 **Ctrl/Cmd + 从空白拖拽** 显示实时 `.model-marquee` 蓝框；松手用当前相机调用 `marqueeSelectCubes` 替换选择（空白清空）；不修改文档、不入撤销栈；普通左键拖空白仍保持原有旋转视角（兼容旧回归）。
  - 枢轴吸附：拖动金色枢轴点时，若指针投影距任一可见立方体角点 <=10px 自动吸附到该角点（`snapPointNear`），按住 Alt 关闭吸附；`moveSelectionPivot` 仍只移动 origin。
  - 提示与调试：工具栏 tooltip/底部 hint 更新；`window.__modelHost` 新增 `gizmoScreen()`（枢轴屏幕坐标 + 各轴方向/长度/轴向量/每像素世界单位）。
- **回归**：`scripts/model-b5-test.mjs` 扩到 135 断言（screenSelect 投影/框选/隐藏/角点吸附/组旋转平移后的角点）；新增 `scripts/model-b5-2-ui-check.mjs`（`npm run model:b5-2-ui`）：真鼠标拖 X/Y/Z 手柄验证移动、旋转、缩放与撤销，枢轴角点吸附与 Alt 自由，Ctrl+拖框选实时框/2 立方体选中/不污染撤销栈/空白清空，组选中缩放隐藏手柄，截图 `out/model-b5-2.png`；旧 `model:ui`、`model:b4-ui`、`model:b5-ui` 全过；`test:node` 48/48 组通过。
- **限制（B5-2 当时；B5-4 已补齐旋转半圆弧与缩放平面/中心手柄，见下）**：轴拖屏幕投影近似（强透视下面元位移与指针有轻微偏差）；框选只支持 Ctrl/Cmd 空白拖拽，无套索、无框选内加法；多行拖拽/行内双击改名/右键菜单已在 B5-3 补齐。

### B5-3 落盘说明（`alpha.72`）

- **纯逻辑**（`src/model/hierarchy.js`）：新增 `moveNodes(doc, uuids, parentUuid, index)`（批量移入组/根，按顺序追加，非法/成环由 `moveNode` 跳过）与 `moveNodesRelative(doc, uuids, targetUuid, position)`（批量 inside / before / after；after 以上一个成功落位节点为锚点，保持原顺序）。
- **UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）**：
  - 行内改名：组名 / 立方体名双击进入 `InlineRename`（自动聚焦全选；Enter 或失焦提交，Esc 取消且不冒泡清空选择）；空值/未变化不提交；锁定节点（含继承锁）拒绝进入；改名走 `patchGroupUndo` / `patchNodeUndo` 入撤销栈并 flash 提示。
  - 右键菜单：组行、立方体行、大纲空白区（根级）分别打开固定定位 `.model-ctxmenu`（带 `.model-ctxbackdrop` 点击外部关闭；捕获阶段 Esc 关闭并阻止全局 Esc 清空选择）。菜单项：组 = 重命名 / 新建子组 / 复制 / 克隆 / 折叠·展开 / 删除组；立方体 = 重命名 / 复制 / 克隆 / 删除；根级 = 新建立方体 / 新建组 / 粘贴（`pasteSelection({parentUuid:null})` 强制根级）；删除为红色 danger，禁用项置灰。菜单打开时位置按视口 clamp。
  - 多选整体拖放：拖动多选中的任一立方体行时，`dragRowStart` 按 outliner 顺序收集全部未锁选中立方体写入 `dragListRef`，拖动中读列表；放入组、相对 before/after、拖到根级分别用 `moveNodes` / `moveNodesRelative` 一次提交（单个撤销快照），保持选中顺序；禁止拖到自身/自身后代/锁定目标（`draggable` 改用有效 `row.locked`），多选拖放后选择保持不变。
  - 调试/回归：保留 `model:b5-ui` / `model:b5-2-ui` 旧行为；新增 `model:b5-3-ui`。
- **回归**：`scripts/model-b5-test.mjs` 扩到 139 断言（moveNodes / moveNodesRelative 批量顺序与移回根级）；新增 `scripts/model-b5-3-ui-check.mjs`（`npm run model:b5-3-ui`）：双击立方体改名 Enter/撤销、Esc 取消、右键立方体重命名、Esc 关菜单保持选择、右键组新建子组/撤销、复制组→根级菜单粘贴→撤销、组双击改名、真实 Ctrl 多选后整体拖入组保持顺序+一次撤销、整体相对排序 after 保持顺序+一次撤销、截图 `out/model-b5-3.png`；旧 `model:ui` / `model:b4-ui` / `model:b5-ui` / `model:b5-2-ui` 全过；`test:node` 48/48 组通过。
- **限制**：多选只针对立方体（当前选择模型一次只选一个组）；拖拽悬停折叠组不会自动展开、无多行拖拽预览缩略；右键菜单不含镜像/复制为其他格式等次要项，无二级子菜单；贴图行仍是双击进入像素画笔，不支持行内改名；无跨窗口文件拖放。

### B5-4 落盘说明（`alpha.73`）

- **纯逻辑**（`src/model/gizmoMath.js`）：`RING_BASIS` 右手基（e1×e2=axis）、`ringPointsWorld`（传 eye 时取朝向相机一侧半圆弧，对齐 Blockbench `TransformGizmoRotate` 的 `CircleGeometry(..., arc=0.5)` 朝向逻辑；不传 eye 为整圆）、`projectRing`、`intersectRayPlane`、`ringAngleFromRay`（射线与旋转平面求交后按右手基 atan2 得角度）、`wrapAngle`（跨 ±180° 累计）、`centerScaleFactor`（dx-dy / 120，24px≈×1.2，下限 0.05）、`scaleFactorsForPlane`（世界位移沿两轴分量 / 2×baseLen 换算缩放因子）；`SCALE_PLANES` 定义 xy/xz/yz 的轴与法向。
- **多轴缩放**（`src/model/transformEdit.js`）：新增 `scaleCubesAxes(doc, uuids, factors)`（factors 可数组或 `{x,y,z}`，只缩指定轴、每轴绕盒子中心、锁定的 cube 跳过）与 `scaleSelectionAxes(doc, sel, factors)`（组选中返回原 doc）。
- **UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）**：
  - 旋转工具：隐藏线性轴/平面/中心手柄，显示 X/Y/Z 三条朝向相机的半圆弧（各 32 段、半径 `0.98×baseLen`，红/绿/蓝描边 + 16px 透明 hit 弧）；拖拽时每帧用射线与过枢轴、法向为轴的平面求交，累计绕轴角度（Shift 15° 吸附），一次 pointerup 入撤销栈；支持组（`rotateGroup`）与多选。
  - 缩放工具：线性轴保留；新增 XY/XZ/YZ 三个平面手柄（偏移 0.46×baseLen、半边长 0.125×baseLen 的投影四边形，法向对应轴颜色：YZ 红 / XZ 绿 / XY 蓝）；拖拽时射线与手柄平面求交，按世界位移沿两轴分量同时缩放两轴（Shift 0.1 吸附），一次快照撤销；中心手柄 `.gizmo-center` 屏幕右/上拖拽三轴等比缩放（Shift 0.1，最小 0.05）。
  - 移动工具：中心手柄 `.gizmo-center` 为相机朝向平面自由平移（射线与过枢轴、法向为 eye−target 的平面求交，Shift 1 单位吸附），保留 X/Y/Z 线性轴与画布 XZ/Shift Y 拖拽。
  - 层级与调试：`.model-gizmo` z-index 提到 5（高于金色枢轴点），中心手柄可稳定命中且视觉覆盖枢轴点；枢轴点在选择/枢轴工具下仍可拖拽吸附。`__modelHost.gizmoScreen()` 增 `pivot / worldBaseLen / rings[a].points / planes[xy| xz | yz] / center`。
- **回归**：`scripts/model-b5-test.mjs` 扩到 162 断言（环世界点/半弧朝向相机/投影/射线求交/右手角度/wrapAngle/中心等比/平面双轴因子/多轴缩放跳过锁定与组）；`scripts/model-b5-2-ui-check.mjs` 旋转段改为真实鼠标拖半圆弧（保留其余三轴移动/缩放/框选/吸附断言）；新增 `scripts/model-b5-4-ui-check.mjs`（`npm run model:b5-4-ui`）：真鼠标拖 X 半圆弧旋转/撤销、XY 平面手柄双轴缩放/撤销、中心手柄三轴等比/撤销、移动中心方框相机平面自由移/撤销、旋转/缩放截图 `out/model-b5-4-rotate.png`、`out/model-b5-4-scale.png`；旧 `model:ui` / `model:b4-ui` / `model:b5-ui` / `model:b5-3-ui` 全过；`test:node` 48/48 组通过。
- **限制**：旋转工具未做 Blockbench 的 E 外圈屏幕空间自由旋转（当前 Euler 增量按 X/Y/Z 轴）；缩放轴手柄仍为 + 方向单箭头，未画 ± 双向；移动中心手柄是相机平面自由移而非世界 XY/XZ/YZ 三平面手柄；平面缩放用世界轴分量换算（组旋转下的立方体缩放仍按本地 from/to，与原有单轴缩放同口径）。

### B5-5 落盘说明（`alpha.74`）

- **纯逻辑**（`src/model/screenSelect.js`）：`pointInPolygon(pt, polygon)`（奇偶规则、边界算命中）、`rectPolygonOverlap(rect, polygon)`（矩形四角入多边形 / 多边形点入矩形 / 边相交三段判定）、`lassoSelectCubes(doc, info, w, h, polygon)`（可见立方体投影 AABB 与套索多边形相交即选，按 outliner 顺序去重、跳 hidden；少于 3 点/退化点返回空）、`combineSelection(current, hits, mode)`（replace 替换 / add 并集保留原顺序追加去重 / subtract 差集）。
- **UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）**：
  - 选择工具下空白处 **Ctrl/Cmd+拖拽** 仍为矩形框选（replace）；**Ctrl/Cmd+Shift+拖拽** 为加选（add，实时框变绿）；**Ctrl/Cmd+Alt+拖拽** 为减选（subtract，实时框变红且不再触发 Alt 旋转相机）；松手时把命中结果与拖拽开始时的选择集合 `combineSelection` 合并，保留现有选择顺序，加选时主选落到最后新命中。
  - 工具栏选择工具旁新增 **套索** 切换按钮（`Lasso` 图标）；激活时选择工具的 Ctrl/Cmd+拖空白改为自由套索：拖拽中累积屏幕点（间距 ≥2px）渲染 `.model-lasso` 虚线半透明多边形（z-index 6，pointer-events none），按同样 Shift/Alt 规则加选/减选；松手把最终点并入后用 `lassoSelectCubes` 判定，隐藏并清空折线；模式状态存 `SESSION.marqueeMode`，`__modelHost.marqueeMode()/setMarqueeMode()` 可查可切。
  - 套索/框选只改选择，不改文档、不污染撤销栈；`hideMarquee` 同时隐藏矩形框与套索。
- **回归**：`scripts/model-b5-test.mjs` 扩到 182 断言（点在多边形内/边界/凹口、AABB-多边形相交、套索命中/外离/擦角/少于 3 点/退化/隐藏、`combineSelection` 三模式）；新增 `scripts/model-b5-5-ui-check.mjs`（`npm run model:b5-5-ui`）：真鼠标验证 Ctrl 框选替换、Ctrl+Shift 框选加选（实时框 add 标记）、Ctrl+Alt 框选减选（不旋转相机）、套索切换与实时多边形（25 点）/替换/加选/减选/清空、切回矩形、不污染撤销栈；截图 `out/model-b5-5-lasso.png`、`out/model-b5-5-box-add.png`；旧 `model:ui` / `model:b4-ui` / `model:b5-ui` / `model:b5-2-ui` / `model:b5-3-ui` / `model:b5-4-ui` 全过；`test:node` 48/48 组通过。
- **限制**：套索/框选都按立方体投影屏幕 AABB 判定（非逐像素轮廓），被遮挡立方体只要可见（`hidden` 标志跳过）仍可能被选中；套索不自动平滑/闭合少于 2px 的细节；仍仅选立方体，不支持多组选择；无触屏长按套索。

### B5-6 落盘说明（`alpha.75`）

- **UI（`src/ui/ModelStudio.jsx`）**：新增 `DRAG_HOVER_EXPAND_MS = 500` 与 `dragHoverOpenRef`；`dragRowOver` 命中折叠组（`isOpen === false`）的中间 inside 区域（组行 44% 中段）时调用 `scheduleDragHoverOpen(uuid)`，500ms 后再次校验拖拽仍活跃、组仍折叠且未锁定，用 `patchGroup(doc, uuid, { isOpen: true })` + `applyDoc(..., { snapshot:false })` 原地展开（不改选择、不移动节点、不入撤销栈）；离开 inside 区、切到其他行、`dragRowDrop` / `dragRowEnd` / 根级 drop 或组件卸载都会 `cancelDragHoverOpen()` 清掉计时。展开后继续悬停仍走原 `dragRowDrop` 的 `moveNodes` 逻辑（一次快照撤销）。
- **回归**：新增 `scripts/model-b5-6-ui-check.mjs`（`npm run model:b5-6-ui`）：合成 DragEvent 真流程验证 —— 悬停 320ms 不展开；移到组上边缘 before 区取消计时后 380ms 仍不展开；悬停 300ms 后 dragend 取消；悬停 620ms 自动展开（`isOpen=true`、组内 crystal 行出现、组行保持 `dragover-inside` 高亮、base 仍在根级）；展开后 drop 到组内（crystal+base 都在组中、组保持展开、仅改大纲）；Ctrl+Z 一次撤销把 base 移回根级且组保持展开；截图 `out/model-b5-6.png`；旧 `model:ui` / `model:b4-ui` / `model:b5-ui` / `model:b5-2-ui` / `model:b5-3-ui` / `model:b5-4-ui` / `model:b5-5-ui` 全过；`model-b5-test` 182 断言、`test:node` 48/48 组通过。
- **限制**：悬停展开只针对折叠组（`isOpen === false`）的 inside 区，悬停展开不闪提示；不支持悬停自动滚动大纲（大纲很短暂无必要）；仍只支持拖动立方体多选（组单选拖动）。

### B5-7 落盘说明（`alpha.76`）

- **纯逻辑**（`src/model/transformEdit.js`）：新增 `selectionGroupUuids(sel)`（`groupUuids` 数组优先，兼容单 `groupUuid`，`cubeUuids` 返回空）；`selectionPivotWorld` 多组取首个有效组 origin；`translateSelection` / `rotateSelection` / `moveSelectionPivot` 对 `groupUuids` 数组逐个 reduce（每个组按自己的父链换算、锁定组由 `translateGroupOrigin` / `rotateGroup` 内部跳过）；`scaleSelection` / `scaleSelectionAxes` 多组仍返回原 doc（组无 scale）。
- **UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）**：
  - 选择状态新增 `selGroups`（state + ref + `SESSION.selGroups`），`applySelection(primary, list, groupUuid, groupUuids)` 第四参扩展多组数组；`selGroup` 仍为主选组（兼容旧单组 API/测试）；新增 `orderedSelectedGroups`（主选在前）与 `toggleGroupSelection`（Shift/Ctrl 点组行切换加选/移除，移除到最后时清空选择）；组行 `.on` 按 `selGroups` 高亮并加 `.primary` 左蓝条；点击立方体仍清空组多选（组选与立方体选择互斥）。
  - 变换：`currentSelSpec` 返回 `{groupUuids}`；所有手柄/枢轴拖拽走 `selectionGroupUuids`；点击任一已选组内立方体保持多组选择；多组轮廓线框合并 `subtreeCubeUuids`；组多选时缩放工具仍整体隐藏。
  - 右侧面板：`selGroups.length > 1` 时显示「多选 N 个组」面板（组名列表 + 复制 / 克隆 / 粘贴 / 删除）；`copySelection` / `duplicateSelection` / `deleteSelection` 支持多组批量；组右键菜单若右键的组在多选内则对整组多选执行复制/克隆/删除；粘贴仍优先进入主选组。调试钩子新增 `selectGroups(uuids, primary)` / `toggleGroup(uuid)`，`selection()` 返回增 `groups` 数组（保留 `group` 主选兼容）。
- **回归**：`scripts/model-b5-test.mjs` 扩到 196 断言（`selectionGroupUuids` 兼容、多组 pivot/平移/旋转/枢轴移动/缩放拒绝、失效 uuid 跳过、锁定组跳过）；新增 `scripts/model-b5-7-ui-check.mjs`（`npm run model:b5-7-ui`）：真鼠标 Ctrl/Shift 多选与取消、主选高亮、右侧多组面板、点立方体清空、多组 X 轴手柄平移与一次撤销、多组 Y 旋转弧与一次撤销、多组复制粘贴/克隆/删除与撤销；截图 `out/model-b5-7.png`；旧 `model:ui` / `model:b4-ui` / `model:b5-ui` / `model:b5-2-ui` / `model:b5-3-ui` / `model:b5-4-ui` / `model:b5-5-ui` / `model:b5-6-ui` 全过；`test:node` 48/48 组通过。
- **限制**：组多选只通过大纲 Shift/Ctrl 点击（框选/套索仍只选立方体）；不支持组+立方体混合选择；仅选嵌套父组与子组时两者都会各自变换（未做祖先去重）；组无 scale；多选组粘贴进入主选组而非根级。

### B5-8 落盘说明（`alpha.77`）

- **纯逻辑**（`src/model/gizmoMath.js`）：新增 `cameraRingBasis(eye, target)`（right=屏幕右、up=屏幕上、normal=right×up=eye−target，与现有 pan 基一致）、`ringPointsBasis(pivot, basis, radius, {segments})` 通用整圆环点、`ringAngleFromRayBasis(ray, pivot, basis, normal)` 通用环角度；`ringAngleFromRay` 内部复用该通用函数。
- **任意世界轴旋转**（`src/model/transformEdit.js`）：新增 `rotateCubesAroundAxis(doc, uuids, worldAxis, deltaDeg)`、`rotateGroupAroundAxis(doc, groupUuid, worldAxis, deltaDeg)`、`rotateSelectionAroundAxis(doc, sel, worldAxis, deltaDeg)` —— 世界轴经父链矩阵逆转置换算到父空间单位轴，用 Rodrigues 3×3 左乘 `Rz·Ry·Rx`，按 ZYX 规则（含 ±90° gimbal 兜底）分解回欧拉角；锁定节点跳过、多组 reduce、组无 scale 不变。
- **UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）**：
  - 旋转工具新增 E 外圈 `.gizmo-ering`：64 段（65 点）相机朝向平面整圆、半径 `1.24×baseLen`、浅灰描边 + 16px 透明 hit；`gizmo-ering` 类与 X/Y/Z `.gizmo-ring` 分开，旧测试/截图兼容；存储 `gizmoScreen().rings.e`（pivot/basis/normal/points）；拖外圈走 `ringAngleFromRayBasis` 通用采样，按相机法向调用 `rotateSelectionAroundAxis`（Shift 15° 吸附、一次撤销），不改左上 X/Y/Z 轴按钮；组/多选同样生效。
  - 缩放工具为 X/Y/Z 每个轴增加负向手柄 `.gizmo-neg`（负向线/命中线/箭头/`−X` 标签），仅 `scale` 工具显示、`move`/`rotate` 隐藏；`onGizmoDown(e, ax, sign)` 负向时 `screenDir` 取反，向外拖拽因子增大（24px≈×1.2），仍走原 `scaleSelection` 与一次撤销；正负向共用 `gizmoScreen().axes[a].neg {end, dir}`。
  - tooltip / hint 同步：旋转提「外圈 E 绕相机视线自由旋转」，缩放提「± 双向」。
- **回归**：`scripts/model-b5-test.mjs` 扩到 212 断言（cameraRingBasis 正交/单位/对齐 eye−target、ringPointsBasis 整圆、通用环角度、绕世界 Z 90°、预旋转 [30,20,10]+Z15° 矩阵精确合成、组绕轴/锁定跳过、父组旋转下子组世界轴左乘 Rx90 等价）；新增 `scripts/model-b5-8-ui-check.mjs`（`npm run model:b5-8-ui`）：真鼠标命中并拖 E 外圈自由旋转（至少两轴欧拉角变化、不切轴按钮、撤销）、缩放 -X 轴柄向外拖 ×1.2 不改 Y/Z 与撤销、移动/旋转隐藏负向轴柄、截图 `out/model-b5-8-rotate.png` / `out/model-b5-8-scale.png`；旧 `model:ui` / `model:b4-ui` / `model:b5-ui` / `model:b5-2-ui` / `model:b5-3-ui` / `model:b5-4-ui` / `model:b5-5-ui` / `model:b5-6-ui` / `model:b5-7-ui` 全过；`test:node` 48/48 组通过。
- **限制**：E 外圈与世界轴旋转只绕各节点自身 origin（与现有旋转工具一致，不是整体选择围绕共同世界枢轴公转）；gimbal lock 时把 z 归零写入 x/y；缩放负向轴柄只在缩放工具显示；轴拖仍是屏幕投影近似。

### B5-9 落盘说明（`alpha.78`）

- **纯逻辑**（`src/model/hierarchy.js`）：新增 `groupUuidsForCubes(doc, cubeUuids, opts = {})` —— 遍历 outliner 记录每个命中立方体的祖先组链；默认取 `ancestors[0]` 顶层组（避免嵌套父子组同选），`opts.topLevel === false` 取最近直属组；根级未编组立方体忽略，结果按 outliner 组行顺序去重。
- **UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）**：
  - 选择状态新增 `marqueeTarget`（`'cube' | 'group'`，state + ref + `SESSION.marqueeTarget`）；工具栏套索按钮旁新增「框选/套索按组」切换按钮（`FolderTree` 图标），点击自动切到选择工具并切换目标；`__modelHost.marqueeTarget()/setMarqueeTarget()` 可查可切。
  - 框选/套索 pointerdown 记录 `target`，组目标下 `startSel` 取 `orderedSelectedGroups()`；拖拽中实时框/套索多边形写 `dataset.target='group'`，CSS 加虚线边框/虚线描边标记；松手先把命中立方体经 `groupUuidsForCubes` 映射成组 uuid（仍是 replace/add/subtract 走 `combineSelection`），再 `applySelection(null, [], primary, merged)` 提交；减选保留原主选、加选主选落到最后新命中组；立方体目标路径保持原样。
  - 套索与框选 modifier（Ctrl/Cmd 替换、+Shift 加选、+Alt 减选）在按组与按立方体两种目标下语义一致；按组/按立方体都不改文档、不污染撤销栈。
- **回归**：`scripts/model-b5-test.mjs` 扩到 221 断言（未编组忽略、直属映射、嵌套默认顶层/`topLevel:false` 最近、跨组按 outliner 顺序去重、未知/空命中）；新增 `scripts/model-b5-9-ui-check.mjs`（`npm run model:b5-9-ui`）：真鼠标验证按组按钮切换、按组框选替换命中 inner 内 base → 顶层 g1（不选 inner）、框选加选/减选 g2、按组套索替换/加选、实时框 `target=group`（虚线）、切回按立方体后框选恢复选 base、不修改文档；截图 `out/model-b5-9.png`；旧 `model:ui` / `model:b4-ui` / `model:b5-ui` / `model:b5-2-ui` / `model:b5-3-ui` / `model:b5-4-ui` / `model:b5-5-ui` / `model:b5-6-ui` / `model:b5-7-ui` / `model:b5-8-ui` 全过；`test:node` 48/48 组通过。
- **限制**：按组模式命中映射到顶层祖先组，想直接选内层组仍在大纲点选（纯函数支持 `topLevel:false` 但 UI 未暴露）；未编组立方体在按组模式下被忽略；仍不支持组+立方体混合选择；命中判定仍是立方体屏幕 AABB/套索多边形，不按组包围盒。

### B5-10 落盘说明（`alpha.79`）

- **纯逻辑**（`src/model/transformEdit.js`）：新增 `topSelection(doc, sel)` 归一化混合选择 —— 剔除落在已选祖先组内的子组与立方体（防止祖先组与后代节点双重变换）；`translateSelection` / `rotateSelection` / `moveSelectionPivot` / `rotateSelectionAroundAxis` 对 `{groupUuids, cubeUuids}` 同时应用组与立方体变换；`scaleSelection` / `scaleSelectionAxes` 仅缩放未落在选中组内的立方体（组无 scale）；`selectionPivotWorld` 优先首个有效组，否则主选立方体。
- **UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）**：
  - `applySelection` 不再用组清空立方体，可同时保存 `selList` 与 `selGroups`；`toggleGroupSelection` / `toggleCubeSelection` 的 Ctrl/Shift 切换互相保留另一类选择（移除到空时保留另一类）；选择失效清理、轮廓线框（组子树 + 选中立方体并集）、`currentSelSpec` 均同时携带 `groupUuids` 与按主选排序的 `cubeUuids`；变换工具点击任一已选组内或已选立方体保持混合选择。
  - 框选/套索：replace 只替换目标类型并清空另一类；add/subtract 在目标类型上合并时保留另一类选择（按组/按立方体两种目标都适用）；主选规则各自保持。
  - 右侧面板新增混合分支「多选 N 组 + M 立方体」：列出选中组与立方体、复制/克隆/粘贴/删除；`copySelection` / `duplicateSelection` 合并 `[groups..., cubes...]`（`copyNodes` 自动去重组内立方体）；`deleteSelection` 统一先删未锁组再删未锁立方体，一次撤销；含组选择时缩放工具仍隐藏（组无 scale）。
- **回归**：`scripts/model-b5-test.mjs` 扩到 237 断言（`topSelection` 去重、混合平移/旋转/缩放/枢轴移动/世界轴旋转、组内立方体本地坐标/旋转不变、嵌套父子组仅顶层组、混合缩放只作用于组外立方体）；新增 `scripts/model-b5-10-ui-check.mjs`（`npm run model:b5-10-ui`）：真鼠标验证 Ctrl 点立方体保留组、Ctrl 点组保留立方体、混合面板、Ctrl+Shift 框选加立方体保留组、混合 X 轴平移 / Y 弧旋转与一次撤销（组内 base 不双重变换）、混合复制粘贴/克隆/删除与撤销、含组选择缩放隐藏手柄；截图 `out/model-b5-10.png`；旧 `model:ui` / `model:b4-ui` / `model:b5-ui` / `model:b5-2-ui` / `model:b5-3-ui` / `model:b5-4-ui` / `model:b5-5-ui` / `model:b5-6-ui` / `model:b5-7-ui` / `model:b5-8-ui` / `model:b5-9-ui` 全过；`test:node` 48/48 组通过。
- **限制**：混合选择仍不显示任何组的 scale（只对组外立方体应用缩放 API，UI 直接隐藏缩放工具）；混合粘贴仍优先进入主选组；框选/套索按组目标只产组、按立方体目标只产立方体（通过 Ctrl 点击或 add 保留混合）。


### B6 落盘说明（`alpha.80`；参考物 UV 修复 `alpha.81`）

- **纯逻辑**：
  - `src/model/display.js`：`fit_to_frame` 归一化/内部 `patchDisplay` 保留/`exportDisplaySlot` 默认不写（`includeFitToFrame` 可选，对齐 Blockbench `DisplaySlot.export` 不写、Bedrock 才写）；`resetDisplayChannel`；`on_shelf` 默认忽略 `translation.y`（`shelfAlignBottom` 可选）；`displayAreaPoint` 实现 `T(pos)·R(rot)·S(scale)` 场景变换；`patchDisplay` 负 scale 自动转 mirror+abs。
  - `src/model/displayPresets.js`：逐项抄 Blockbench v5.2.4 `display_mode.js:125-281` 的 `item / block / handheld / rod / armor_stand` 五套预设；`applyDisplayPreset(display,id,{slotId,all})` 对齐 `applyPreset`：未覆盖槽返回 `no_slot` 不动文档、`all` 只应用覆盖槽、缺省枢轴重置为 0、其余字段 extend 合并并保留 mirror/fit。
  - `src/model/displayScene.js`：10 槽 Blockbench 场景相机（第三/第一/头/GUI/地面/固定/嵌入/货架）、`displayAreaFor`（player/armor_stand/monitor/block/frame/frame_invisible/flower_pot/shelf 左中右）、GUI 正交 [0,0,32]→[0,0,0] span=8 与 ±3.2001 裁切、`fitMeshToFrame` 等比居中装入 GUI 方框、焦距 45 换算普通槽 FOV 与第一人称 `getOptimalFocalLength(aspect)` 自适应 FOV；参考物网格（`alpha.81` 修复）：`displayReferenceDefs.js` 原样移植 `js/display_mode/display_references.ts` 的 player(steve)/armor_stand/monitor/block/frame_block/frame/flower_pot/shelf 元素，`displayReferences.js` 按 PreviewModel/refModel 重建：`pos` 是盒子中心、`origin` 为旋转枢轴、面 UV 端点直接取四角（含 up/down 反转端点）并按 updateUV 旋转、贴图 v 向下与 unflipped 上传对应；`player` 直接使用定义里的 12 个元素（含 9×9 头部外层，双臂 22.5°），贴图沿用仓库原版 `player_steve.png`/`armorstand.png` 及其余 `public/entity/ref/*` 资产；参考物不套 display_area（对齐 `refModel.load` 直接挂 scene），光照用 `texture.vert.glsl` 的 LIGHTSIDE=0 公式，monitor 为 unlit #101013；GUI 物品栏九格/完整物品栏/HUD 走 DOM overlay。旧实现把 y 向下实体 ModelDoc 直接喂 y 向上通用网格再翻转 y，导致玩家躯干/四肢 UV 上下颠倒（头部因跨 y=0 巧合正常）且只抬单臂，已移除。
  - `src/model/mesh.js` / `render.js`：`buildModelMesh`/`cubeOutline` 支持可选 `displayArea`（缺省保持旧 0..16 预览行为；无显式 display 数据时也按默认槽变换后套 area），缓存 key 区分 area；`ModelRenderer` 增加参考图层 `setReference`（先画参考物再画主模型）、FS `vWorld`/`uClip`/`uClipOn` 实现 GUI 裁切、缺贴图参考白色剪影 + tint。
- **UI（`src/ui/ModelStudio.jsx` + `src/styles.css`）**：展示区新增预设下拉 + 当前槽/全部槽按钮、场景参考下拉、`rotation_pivot`/`scale_pivot` 三轴输入与 ↺ 通道重置、GUI `fit_to_frame` 开关；切槽自动套用 Blockbench 场景相机并缓存/恢复进入前编辑相机，GUI 与第一人称相机锁定拖拽/滚轮（Home 恢复该槽场景相机）；画布新增 `.model-guicrop` 16×16 裁切框与物品栏/HUD/准星参考 overlay；`__modelHost` 新增 `displayRef/setDisplayRef/displayScene/applyPreset/resetDisplayChannel/setDisplayFit/overlayRect/refLayers/refReady/refImageLoaded`，`meshInfo()` 在展示槽返回场景 area/clip/fitted。
- **回归**：`scripts/model-b6-test.mjs` 684 断言（预设五套数值/单槽/all/缺槽/枢轴重置/不可变、fit 导出口径、通道重置、on_shelf、displayAreaPoint、10 槽相机/FOV/GUI 裁剪、Blockbench 参考物元素几何/层/贴图路径、玩家右/左臂与躯干/头部 UV 上下方向、头顶反转端点 `[16,8,8,0]`、盔甲架立柱 UV 方向、frame 双纹理层、场景网格/fit_to_frame/缓存 key）；`scripts/model-b6-ui-check.mjs`（`npm run model:b6-ui`）：真实 DOM 下拉/按钮/鼠标拖拽/滚轮/输入框 + 画布像素，覆盖五套预设当前槽/全部槽/缺槽提示、GUI 正交与裁切框居中/像素全部在裁切框内、GUI 与第一人称相机锁定、参考 overlay 切换、枢轴真实输入与 ↺、fit_to_frame 真实开关与导出不写、player/armor_stand/frame/flower_pot/shelf 多贴图加载与参考层切换、头盔/第一人称/地面/展示框/花盆/货架相机与 area、Home 回正、退回编辑恢复相机；截图 `out/model-b6-gui.png`、`out/model-b6-gui-fit.png`、`out/model-b6-third-player.png`、`out/model-b6-third.png`、`out/model-b6-first.png`、`out/model-b6-fixed.png`、`out/model-b6-pot.png`、`out/model-b6-shelf.png`；旧 12 个 ModelStudio 浏览器回归全过；`test:node` 49/49 组通过。
- **限制**：`fit_to_frame` 仅预览生效，Java/bbmodel 导出按 Blockbench 口径不写（无 Bedrock 导出）；参考物未覆盖 zombie/baby_zombie/armor_stand_small/fox/player alex 变体；GUI 参考 `inventory_nine/full/hud` 为 DOM 简化对齐而非 Blockbench 2D ReferenceImage 精确像素位置；货架两侧克隆槽与 GUI 前置光照（front_gui_light）未做；玩家参考皮肤固定为原版 Steve（未做 Blockbench 蓝白参考皮肤/Alex 变体）。

### B5 · 收口

- 文档：`docs/MODELDOC.zh-CN.md`（schema + 编解码规则）、`docs/STRUCT-EDIT.zh-CN.md`、`docs/ENTITY-MODEL.zh-CN.md`（中英各一份）。
- 性能：立方体变换矩阵缓存、网格按 model 版本号失效重建；>= 200 立方体的模型不卡输入。
- 入口：ItemStudio「模型」模式、CubeStudio、EntityStudio 共用同一个 ModelDoc 与同一套渲染 / 导出代码。

## 5. 与现有模块的边界

- **ItemStudio**：管原版物品 / 方块资产（图标、贴图、模型 JSON 只读消费）；ModelStudio 管「新做的模型」，B2 起是独立的第九工作区「模型」，B5 再收口与 ItemStudio / CubeStudio / EntityStudio 的入口合并。
- **CubeStudio**：方块定义与方块搭建（原版方块组合体）；ModelDoc 的方块模型（`elements`）给它们提供自定义形状，不反向依赖。
- **EntityStudio**：原版实体骨骼 / 动画复刻；B3 把它从硬编码预设迁到 ModelDoc，两边最终共用 `modelMesh.js`。
- **MCSE 对接**：资源包走 `assets/sails/...`，实体走 Java 类，结构走 `.nbt`（DataVersion 5141）；MCCamStudio 只产出文件与 `resource-copy` 行，不直接改 `client.patch`。

## 6. 明确不做

- Blockbench 的 `mesh` / 蒙皮骨架 / IK / locator / billboard / 粒子编辑器；
- Molang 表达式求值与动画控制器（只透传字符串）；
- `bedrock` / `optifine` / `collada` / `fbx` / `gltf` / `obj` / `stl` 的导入导出；
- 皮肤（`.skin`）与 PBR 贴图通道；
- 插件系统与 Blockbench 的界面布局复刻（外壳归 UI 线）。

## 7. 验收命令

```bash
npm run model:test        # node scripts/model-doc-test.mjs
npm run model:render-test # node scripts/model-render-test.mjs（148 断言）
npm run model:edit-test   # node scripts/model-edit-test.mjs（124 断言）
npm run entity:model-test # node scripts/entity-model-test.mjs（705 断言）
npm run model:b4-test     # 335 断言
npm run model:b5-test     # 237 断言（组树/多选变换/缓存/屏幕框选/枢轴吸附/批量排序/旋转弧与平面缩放数学/套索与集合合并/多组变换/世界轴旋转/按组映射/混合选择）
npm run test:node         # 49 组，含 model-doc / model-render / model-edit / model-b4 / model-b5 / model-b6 / entity-model
npm run build
npm run model:ui          # puppeteer 真鼠标回归 + out/model-studio.png（需先 build）
npm run model:b4-ui       # B4 浏览器回归 + out/model-b4*.png（需先 build）
npm run model:b5-ui       # B5 浏览器回归 + out/model-b5.png（需先 build）
npm run model:b5-2-ui     # B5-2 三轴手柄/框选/吸附回归 + out/model-b5-2.png（需先 build）
npm run model:b5-3-ui     # B5-3 大纲改名/右键菜单/多选拖放回归 + out/model-b5-3.png（需先 build）
npm run model:b5-4-ui     # B5-4 旋转弧/缩放平面/中心手柄回归 + out/model-b5-4-*.png（需先 build）
npm run model:b5-5-ui     # B5-5 套索/框选增删回归 + out/model-b5-5-*.png（需先 build）
npm run model:b5-6-ui     # B5-6 拖拽悬停折叠组自动展开回归 + out/model-b5-6.png（需先 build）
npm run model:b5-7-ui     # B5-7 多组选择/变换/剪贴板删除回归 + out/model-b5-7.png（需先 build）
npm run model:b5-8-ui     # B5-8 旋转外圈 E / 缩放 ± 双向轴柄回归 + out/model-b5-8-*.png（需先 build）
npm run model:b5-9-ui     # B5-9 框选/套索按组选择回归 + out/model-b5-9.png（需先 build）
npm run model:b5-10-ui    # B5-10 组+立方体混合选择回归 + out/model-b5-10.png（需先 build）
npm run model:b6-test     # B6 Display 预设/场景纯逻辑 684 断言
npm run model:b6-ui       # B6 Display 预设+场景参考回归 + out/model-b6-*.png（需先 build）
npm run model:b7-test     # B7 贴图绘制/UV 矩形/帧时间条纯逻辑 55 断言
npm run model:b7-ui       # B7 UV 面板+贴图工具+帧时间条回归 + out/model-b7-*.png（需先 build）
npm run model:b8-test     # B8 blockstate/item definition/parent/告警纯逻辑 119 断言
npm run model:b8-ui       # B8 块状态与物品模型配置 UI 回归 + out/model-b8-*.png（需先 build）
npm run entity:model-ui   # puppeteer 真鼠标回归 + out/entity-model.png（需先 build）
```

## 8. B6 之后：橡木门样本修复（`26.2.0-alpha.82`）

- 问题：旧 `sampleDoor` 是自造 5 盒门框/把手 + 16×32 手绘贴图，UV `[0,0,16,16]` 只采样上半且门框不是原版几何，窗格与贴图都失真。
- 修复：从 26.4 烘焙数据 `public/world/blocks.min.json` + `public/world/atlas.png` 解码 `minecraft:oak_door`：原版是两块 3px 厚半板（`half=lower/upper`），门框/四格窗格/把手全在 `block/oak_door_top` 的 48px alpha 镂空里。样本改为 2 盒 `door_lower`/`door_upper`（x 0..3、各 y 0..16/16..32、z 0..16）及五面原版逐面 UV，贴图 16×32 由 atlas 精确裁剪的 top/bottom 合并内嵌；带 `gui`（含 `fit_to_frame:true`）/`ground` display 预设，label/description 同步。
- 渲染：`src/model/render.js` 启用背面剔除（`CULL_FACE/BACK`，网格索引 `[0,2,1,2,3,1]` 为 CCW）；此前双面渲染会让斜视时对侧透明面填住窗格。`draw()` 新增 `flipWinding`，`ModelStudio.jsx` 在当前 display 槽 scale 乘积为负（mirror 奇数轴）时切 `gl.frontFace(CW)` 再恢复 CCW，避免镜像展示模型内外翻转；参考层保持 CCW。
- 回归：`model-b4-test` 335 断言（门样本 2 盒几何/面 enable/逐面 UV/PNG alpha 解码 top 48px、bottom 0px/`fit_to_frame`）；`model-b4-ui-check` 镜像配对改用 armor_stand 左右臂、tint 选面改用默认相机可见的南面，door 2 盒；`model-b6-ui-check` 适配 32 高门 fit 初值与 GUI 断言；`test:node` 49/49，13 个 ModelStudio 浏览器回归全通过，`out/model-b4-display.png` 与 `out/model-b6-gui.png` 为原版门 + 透明四格窗孔。


## 9. B7：UV 面板、贴图工具与帧时间条（`26.2.0-alpha.83`）

- 纯逻辑：`src/model/textureTools.js`（`hexToRgba/rgbaToHex`、`paintLine` Bresenham、`floodFill` 4 邻接精确连通/擦除、`pickPixel`、`normalizeUVRect`、`uvHandleIndices`、`moveUVRect`、`resizeUVRect`、`uvDeltaFromPixels`）；`src/model/texAnim.js` 新增 `frameStepAtTime` / `animTimeForRatio` 供时间条 seek。
- UI 右栏「面」：UV 面板按贴图 `uv_width×uv_height` 等比显示（16×32 门为 1:2），叠加当前面 UV 矩形与 8 个边/角手柄；拖矩形整体平移、拖边/角缩放，反转 UV 下物理边映射到正确端点，整数 texel 对齐并夹在 UV 域内，一次拖拽一步撤销（startDoc + 实时 `snapshot:false`）；Box UV 立方体禁用并提示。
- UI 绘制面板：四工具 铅笔 / 橡皮 / 油漆桶 / 吸管；任意 hex `<input type=color>` + 16 色板 + 当前 hex 显示；铅笔/橡皮 Bresenham 连续补点，右键/Shift+左键次级擦除，油漆桶右键/Shift 清除连通区，吸管取任意像素色且透明像素不改色；全部一步撤销、可重做。
- UI 左轨贴图动画：`帧时间条` 按 `animationTimeline.steps` 的 ticks 权重展示步进格（`FrameThumb` 裁出竖/横排物理帧缩略图），高亮当前步；点击/拖动按比例 seek、暂停播放并显示播放头 `model-animline`，播放按钮恢复；custom `index:time` 权重也会体现在格宽与 seek 时间中。
- 回归：`model-b7-test` 55 断言；`model-b7-ui` 新增 56 项真实 DOM/鼠标验证（见脚本头注释），截图 `out/model-b7-uv.png` / `out/model-b7-paint.png` / `out/model-b7-frames.png`；全量 50 组 node 测试与 14 个 ModelStudio 浏览器回归通过。
- 限制：UV 面板只编辑当前单面；无多面 UV、Box UV 偏移拖拽、逐顶点 UV、UV 复制粘贴/自动展开；画笔无尺寸/不透明度/softness/渐变/选区/图层/贴图变换；时间条只做预览 scrub，无 flipbook 帧重排/增删/改尺寸编辑器。


## 10. B8：块状态变体与多模型引用（`26.2.0-alpha.84`）

- **纯逻辑**：新增 `src/model/packConfig.js`（`normalizeBlockstateConfig` / `normalizeItemDefinition` / `resolveModelRef` / `normalizeParentRef` / `blockstatePreset` / `exportBlockstate` / `exportItemDefinition` / `blockstateWarnings` / `itemDefinitionWarnings` / `packConfigWarnings` / `blockstateSummary` / `itemDefinitionSummary`）。
  - blockstate 配置 `{ variants: [{ key, entries: [{ model, weight, x, y, uvlock }] }] }`：单条目导出对象、多条目导出数组；`weight=1` / `x=0` / `y=0` / `uvlock=false` 省略，非法值导出时清洗（weight 归 1，旋转归 0）；预设 `default`（空键 self）、`facing4`（north/east/south/west → y 0/90/180/270）、`random`（空键 4 项等权旋转）；单 key 多条目的显式配置优先生效，空配置回退旧 `none`/`facing4` 行为。
  - 模型引用解析：`self` / 空 / `@self` → `<ns>:<kind>/<name>`；带冒号原样；`block/...`、`item/...` → `<ns>:...`；短名 → `<ns>:<kind>/<短名>`；去 `.json`。`parent` 无命名空间按 `minecraft:` 解析，UI datalist 提供 16 个原版父模型预设。
  - 26.4 item definition：保留 `minecraft:model` 单模型默认输出；`minecraft:range_dispatch` 支持 10 个 property（`damage`、`count`、`cooldown`、`time`、`compass`、`crossbow/pull`、`use_duration`、`use_cycle`、`bundle/fullness`、`custom_model_data`）与各自专属字段（`normalize`、`wobble`、`natural_only`、`target`、`remaining`、`period`、`index`），通用 `scale` / `fallback` / 阈值 `entries` 按 threshold 升序稳定导出；默认值不写出。
  - 告警：重复/含空白变体键、空 entries、非法 weight/rotation、未知 property、负/非整数 index、period<=0；同命名空间未随包导出的 blockstate/item 引用或 parent、parent 自指均提示（`minecraft:` 原版引用不告警）。
- **数据接线**：`doc.js` normalizeModel 增加 `parent` / `blockstate` / `item_definition`；`bbmodel.js` 读写顶层 `mccs.blockstate` / `mccs.item_definition`（默认工程不写 `mccs`，旧往返不变）；`exportPack.js` 接入配置、告警与 README 摘要，并继续重导出 `exportBlockstate` / `exportItemDefinition` 兼容旧调用。
- **UI 右栏**：新增父模型输入（datalist + 解析提示 + 清除）、方块状态区（摘要、预设按钮、变体键/模型项增删、模型引用、权重 NumberField、X/Y 旋转、uvlock、语法告警）、物品模型区（类型切换 `model` ↔ `range_dispatch`，按 property 动态显示 normalize/index/target/wobble/natural_only/remaining/period，scale/fallback/阈值项增删与告警）；全部写入文档并纳入撤销合并。
- **回归**：`scripts/model-b8-test.mjs` 119 断言；新增 `scripts/model-b8-ui-check.mjs`（`npm run model:b8-ui`）真实键盘/NumberField/下拉/按钮/输入事件验证预设、变体与阈值项增删、告警、撤销重做、zip 内容与 `.bbmodel` mccs 往返，截图 `out/model-b8-blockstate.png` / `out/model-b8-item.png`；`test:node` 51/51 组通过，旧 14 个 ModelStudio 浏览器回归全通过。
- **诚实边界**：只编辑当前文档的配置并做 self/外部引用，不自动生成或编辑多个额外模型文件（同包被引用的模型需另行导出）；`parent` 只做字段/UI/告警/导出，不解析或继承父模型几何；item 覆盖仅实现 `range_dispatch`，未做 `condition` / `select` / `composite` / `special` 模型类型；`packConfigWarnings` 不检查 range_dispatch 空 entries。
