# 实体骨骼与动画（B3）· Entity ModelDoc

> ModelStudio 分阶段路线的 P2 落点（见 `docs/MODELSTUDIO.zh-CN.md`）：把 EntityStudio 从硬编码 `parts` + `buildRig`
> 迁到 ModelDoc，补上骨骼树、pivot / rotation 编辑、时间线关键帧与 MCSE 出口。基线 `26.2.0-alpha.68`。
>
> **B9 追加（`26.2.0-alpha.85`，见 §10）**：时间线框选 / 复制粘贴 / 批量插值 / 三轴曲线视图、sound / particle / timeline（指令）特效关键帧、动画控制器与 Molang 字段原样透传（不解释 Molang）。

## 1. 数据流

```
rigFor(kind,{baby}) / HORSE_ARMOR_PARTS
   └─ presetToDoc() → ModelDoc (model_format:'modded_entity', 64×64, 1 贴图)
        ├─ modelMesh.buildEntityMesh(doc, pose)  ← docAnim.sampleDocPose(doc, anim, t)
        │      └─ EntityView._upload → _packFaces → WebGL2（与旧 buildRig 逐顶点/UV 相等）
        ├─ docEdit.*（不可变：骨骼树/关键帧编辑 → React 状态 / undo）
        ├─ toBBModel / parseBBModel（.bbmodel 5.0 往返，根带 name）
        └─ exportMcse.buildEntityMcsePack → Java 模型类 + 动画 JSON 表 + PNG 贴图 + patch-lines
```

## 2. 坐标与字段口径

- 实体模型空间沿用 Java `ModelPart`：1/16 方块为单位，**y 向下为正**（头顶 -8、脚底 +24），北面 `-z`。
  ModelDoc 的其它部分（方块/物品）是 y 向上；实体文档用 `model_format:'modded_entity'` 标识，自己的一套网格/导出按实体空间处理。
- 组 = 骨骼：`origin` = `PartPose` 枢轴，`rotation` = 静态 `PartPose` 旋转（度，绕枢轴按 Z→Y→X 依次旋转，与 `rig.js rotateAboutPivot` 一致）。
- 立方体：`from/to` 是**模型空间绝对坐标**（盒局部 + 枢轴 + 宝宝村民 `prePivot`）；`origin` = `pose + prePivot`，`rotation` = `preRot`；
  `inflate` 为 0（预设的 grow 已烘进 `from/to`，UV 仍按原始 `uv` 尺寸预先算在六个面里）。
- 面：`faces[dir].uv = [u0,v0,u1,v1]`（texel，按 `entity/boxUV.js` 的表）；`cube.mirror_uv` 与原版
  `CubeListBuilder.mirror()` 一样做 west/east 条带互换 + 面内水平翻 u。全部面绑 `textures[0].uuid`。
- 动画：`doc.animations[]`（Blockbench 口径：`animators[bone].keyframes[{channel,time,interpolation,data_points,...}]`，`loop` 四态）。
  `rotation/position/scale` 是叠加在静态姿态上的增量；`position` 单位 texel，`scale` 缺省 1。

### 预设转换细节

| 来源 | 处理 |
|---|---|
| `HUMANOID / humanoid({slim}) / SKELETON / CREEPER / ARMOR_STAND / VILLAGER / BABY_VILLAGER` | 逐 part → 组；每盒坐标加枢轴；`boxes[]` 多盒/`uv` 覆盖尺寸/`mirror`/`prePivot`/`preRot` 逐项保留 |
| 僵尸 / 尸壳 / 溺尸 | `right_arm`/`left_arm` 片段值先叠 -90°（原版 `animateZombieArms`），组静态 rotation 保持 0；片段缺手臂轨道时补 -90° 常量帧 |
| 苦力怕 | 片段通道按 `mapPose('creeper')` 映射：right_arm→leg_bl、left_arm→leg_br、right_leg→leg_fl、left_leg→leg_fr；缺臂通道时 leg_br 跟 leg_fl、leg_bl 跟 leg_fr（复刻旧兜底） |
| 马 / 猪 / 牛 / 羊 / 鸡 | `ANIMAL_PARTS`（也可传 `parts: HORSE_ARMOR_PARTS` 得 0.1 外扩马铠层）；马固定带 `idle` + `horse_walk` |

## 3. 网格 `modelMesh.js`

- `buildEntityMesh(doc, pose)` 返回 `[{part, cube, uuid, dir, corners[4], uv, uvs[4], cellKind}]`，面顺序 = outliner 顺序 × 组内立方体 × `up,down,west,north,east,south`（与旧 `buildRig` 完全一致）。
- 立方体：`cubeBox(cube)` → 六个面角点 → 绕 `cube.origin` 转 `cube.rotation` → 组链（叶到根）：
  `applyBone(p, group, anim)` = 绕枢轴 `scale` → 绕枢轴静态 `rotation` → 绕枢轴动画 `rotation` → 父空间 + `position`。
  静态与动画**分开两次旋转**，与旧 `buildRig` 先 `stat` 后 `rot` 的顺序一致（四足 body 静态 90° + 走路 z 摆动也能逐顶点相等）。
- UV 在盒子相对坐标里用 `faceUV(dir, local, rect, mirror)` 计算，再随顶点一起变，不随世界包围盒重算。
- `visibility:false` 的组整棵子树跳过、立方体跳过；未挂到 outliner 的立方体以自身名作为 part 渲染，不丢几何。

## 4. 动画 `docAnim.js`

- `sampleDocPose(doc, animRef, time, {channels})` → `{bone:{rotation,position,scale}}`，直接喂 `buildEntityMesh`。
- `animationTime`：`loop` 按 length 回卷（负时间也回卷）；`once/hold/hold_on_last_frame` 夹在 `[0,length]` 停在末帧。
- 插值（取左关键帧的 `interpolation`）：
  - `linear`：分量线性；
  - `step`：保持左帧直到右帧；
  - `catmullrom`：非均匀 Hermite 切线（前/后键有限差分，端点用本段斜率）；
  - `bezier`：三次贝塞尔，控制点来自左帧 `bezier_right_time/value` 与右帧 `bezier_left_time/value`（三轴各一条；缺失时默认 ±0.1s、值偏移 0，缓入缓出）；x 控制点夹在区间内保证单调，二分求 s。
- `src/lib/curve.js` 是时间轴相机轨道的切线手柄视图（另一数据形状），这里保持与 Blockbench 关键帧手柄相同的字段语义，未直接复用其采样函数。

## 5. 编辑 `docEdit.js`

每次调用 `normalizeModel(doc)` 深拷贝后修改返回新文档。骨骼名同时是 `animators` 键，因此 `renameBone` 迁移所有动画的键与 `name` 字段。
`reparentNode` 拒绝把组挂进自己/后代/同一父；`removeNode` 删组会连带子树立方体并清掉对应 animator；`setKeyframe` 同骨骼同通道同时间（±1e-4）覆盖，自动排序；`patchKeyframe` 可改插值/值/handles，切 bezier 自动补默认手柄。

## 6. Entity 工作区编辑界面

- 顶栏「编辑」chip：进入后右栏顶部出现「骨架编辑」，画布底部出现时间线，画布左键留给编辑（右键拖动仍旋转相机，滚轮缩放）。
- 骨架树：组（蓝）与立方体（金）行；点击选中；拖放行到组上成为子节点；拖到「根」条回顶层；眼睛按钮切可见性；右键面板操作见下。
- 选中后属性：名字（Enter/失焦提交，组改名同步动画键）；枢轴/旋转（NumberField，可拖可点输入）；立方体另有起点/终点/枢轴/旋转；可见/导出/锁定（立方体加镜像 UV）。
- 工具条：撤销/重做、+骨骼（根）、+子骨（选中组下）、+方块（选中组下，4×8×4、实体 boxUV 展开）、删除。
- 画布金色圆点 = 选中骨骼的 pivot 手柄：拖动在相机平面移动枢轴（`screenDeltaToModel`），一次拖动只记一个撤销快照；精确数值用数字字段。
- 时间线：播放/暂停；动画下拉（doc.animations）；loop 四态；时长；选中骨骼的旋转/位移/缩放三条轨道，◆ = 关键帧（点击选中并把时间拨到该帧、自动暂停），点轨道空白处按比例拨时间；点击 + 以当前采样值（吸附 `snapping` 帧率）加帧；关键帧编辑条：插值下拉、X/Y/Z 数字字段、删除；「+」新建动画。
- 导出：`.bbmodel`（把 `public/entity/<kind>.png` 读成 data URL 内嵌 `textures[0].source`）；MCSE（同上贴图 → `buildEntityMcsePack`，下载 zip；告警/文件数与最后动作显示在提示行）。

## 7. MCSE 导出 `exportMcse.js`

```
pack.mcmeta
assets/<ns>/textures/entity/<name>.png              贴图（data URL PNG 解码；没有就告警跳过）
assets/<ns>/entity/<name>_animations.json           sails:entity_animation@1 动画表（逐骨骼逐通道关键帧、插值、bezier 手柄、loop）
java/<pkg>/<Class>EntityModel.java                  PartDefinition + CubeListBuilder + PartPose 的实体模型类
patch-lines.txt                                     resource-copy 行（只含 assets/ 条目；java 不进 patch）
README.txt                                          接入说明
```

- Java 类名：`entityClassName(name)`（未含 Entity/Model 时补 `EntityModel`）；包默认 `com.sails.client.model`；层名默认 `<name>_entity`。
- 立方体 UV 盒尺寸从 `faces.north`（w,h）与 `faces.up`（d）反推，`texOffs = (north.u - d, north.v - d)`；几何尺寸与 UV 盒的差量作为 `addBox(..., inflate, mirror)`（马身 0.05、马铠 0.1、村民帽子 0.51 等）。
  立方体自带 rotation（宝宝村民 preRot -60°）包成子骨骼 `<bone>_<cube>`，构造器与字段/ getter 一并生成。
- 动画表 `coordinateSpace: java_modelpart_y_down`，`units: {seconds, degrees, texels, multiplier}`；`rotation` 为叠加在静态姿态上的增量。
- **游戏内验收**仍属于 MCSE 侧：本仓库自动化验证到 zip CRC、Java 源码结构、动画表内容与 `.bbmodel` 往返；实际在 MCSE 替换某生物外观需进游戏确认。

## 8. 回归

- `scripts/entity-model-test.mjs`（`npm run entity:model-test`，705 断言，已进 `npm run test:node` 的 `entity-model` 组）：
  预设结构（僵尸/骷髅/苦力怕/村民/幼年/粗细臂/盔甲架/马/猪/牛/羊/鸡）、15 种实体 × 全部内置片段 × 9 时间点与旧 `buildRig` 逐字段相等、
  软件光栅化 RMSE=0、绕 pivot 90°、隐藏组/隐藏立方体、position/scale 通道、mirror 带互换、四类插值/loop、docEdit 全家桶、
  `.bbmodel` 往返（含改名+bezier 后幂等）、Java/JSON/zip/patch-lines。
- `scripts/entity-model-ui-check.mjs`（`npm run entity:model-ui`，需先 `npm run build`）：puppeteer 真鼠标回归，输出 `out/entity-model.png`、
  `out/entity-model.bbmodel`、`out/entity-model-mcse.zip`。
- `ui:audit` 全部合规；`ui:assert` 16 区域全部通过（Entity 既有 42 面/贴图/右栏 252px 断言保持）。

## 9. 限制（留给 B4/B5）

- `display` 模式（手持/展示框变换预览）未做；B4/B5 做实体 `.bbmodel` 与 ModelStudio 预览的统一坐标换算（当前 doc 为实体 y 向下）。
- 盔甲、流浪者/溺尸外层、村民职业层、马铠/披风仍走 legacy `buildRig`，不跟随骨骼编辑后的新骨架。
- pivot 拖拽在相机平面；时间线只编辑关键帧点/值/插值，不含曲线图手柄拖拽；未做镜像建模与顶点吸附。
- 新建的立方体不会随 `from/to` 改动自动重算已存的逐面 UV（需要手动调整或重新调用 boxUV 辅助）。


## 10. B9 动画补齐（`26.2.0-alpha.85`）

- **数据层**：`doc.js` 新增 `EFFECT_KEYFRAME_CHANNELS`（sound / particle / timeline=指令）、`ALL_KEYFRAME_CHANNELS`、`ANIMATION_MOLANG_FIELDS`；`normalizeKeyframe` 对特效通道保留 `data_points` 的 `effect / locator / script / file / bind_to_actor`；`normalizeAnimation` 为 `effects` animator 保留 `type:'effect'` 并透传 `anim_time_update / blend_weight / start_delay / loop_delay` 原文；新增 `normalizeAnimationController` / `normalizeControllerState` / `createAnimationController` / `createAnimationControllerState`，`normalizeModel` 保留 `animation_controllers`。`sampleDocPose` 跳过 effects animator，新增 `sampleTrackCurve` 供曲线视图；`bbmodel.js` 读写上述字段与 `animation_controllers`（空值不写，旧工程往返保持）；`exportMcse.js` 动画表追加 `effects`、Molang 字段与 `controllers`（状态 uuid 映射为名称）。
- **编辑纯函数**：`docEdit.js` 新增 `setEffectKeyframe`（按通道+时间覆盖排序）、`patchKeyframe` 支持特效 point 字段、`patchAnimation` 支持 Molang 字段、动画控制器/状态增删改（自动重名后缀、initial_state 维护、数值清洗）；新增 `src/entity/animTimeline.js`：`copyKeyframes` / `pasteKeyframes` / `deleteKeyframes` / `setInterpolationMany` / `isKeyframeSelected`（跨骨骼/特效通道，复制剥离 uuid、粘贴生成新 uuid、同时间覆盖、超时长自动扩 length）。
- **UI**：时间线顶栏新增「特效 / 曲线 / 控制器」开关与复制/粘贴按钮；开关「特效」追加 sound/particle/timeline 三条轨道（无骨骼也可加帧），加帧后字段编辑条按通道显示 effect/locator/script/bind_to_actor；轨道空白处拖拽矩形框选，Shift/Ctrl 点击多选，多选条支持批量插值与批量删除；「曲线」显示当前骨骼/通道三轴 SVG 曲线、网格、播放头与可点选关键帧标记；「控制器」面板含四个动画 Molang 输入、控制器/状态结构化字段与状态 JSON 透传（应用后保持其余字段，不求值 Molang）。
- **回归**：`scripts/entity-animation-b9-test.mjs` 125 断言（`npm run entity:b9-test`）；新增 `scripts/entity-animation-b9-ui-check.mjs`（`npm run entity:b9-ui`）真实鼠标框选/输入/下拉/状态 JSON/bbmodel 导出全部通过，截图 `out/entity-b9-curve.png` / `out/entity-b9-controllers.png`；`test:node` 52/52，旧 `entity:model-ui` 回归通过。
- **限制**：特效关键帧每帧只编辑第一个 data_point；不支持关键帧直接拖拽时间/数值、曲线贝塞尔手柄拖动、Molang 求值、洋葱皮、多动画混合层；MCSE 动画表导出含 effects/controllers，但游戏侧消费属 MCSE 运行时代码。
