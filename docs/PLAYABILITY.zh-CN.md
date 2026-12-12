# 可操控角色：从 26.4 抄什么，按什么顺序做

目标是在世界工作台里有一个**操控者驱动的角色**：按键之后走、跑、跳、潜行、转头、破坏方块、掉落与拾取、交易、攻击，
画面里出现的必须是原版会出现的。所有数值都从 26.4 的类里读，不靠手感调。

这份文件就是这件事的契约：每一行都点名负责它的原版源码，移植时逐条对。

## 运动常数（本 jar 已核对）

| 量 | 值 | 出处 |
| --- | --- | --- |
| 重力 | `0.08` 格/tick² | `Attributes.GRAVITY` 默认值（`RangedAttribute("attribute.name.gravity", 0.08, -1.0, 1.0)`） |
| 行走速度 | `0.1` | `Player` 构造：`Attributes.MOVEMENT_SPEED, 0.1F` |
| 疾跑 | `+30%`（`ADD_MULTIPLIED_TOTAL 0.3`） | `LivingEntity.SPEED_MODIFIER_SPRINTING` |
| 潜行速度 | `0.3` | `Attributes.SNEAKING_SPEED` 默认值 |
| 起跳初速 | `0.42` | `LivingEntity.BASE_JUMP_POWER`；`getJumpPower() = JUMP_STRENGTH * blockJumpFactor + jumpBoost` |
| 跳跃提升 | 每级 `+0.1` | `LivingEntity.getJumpBoostPower()` |
| 疾跑跳 | 水平速度再加 `0.2 * sin/cos(yaw)` | `LivingEntity.jumpFromGround()` |

每 tick 的顺序照原版：输入 → `LivingEntity.travel`（摩擦、加速、重力）→ `Entity.move`（`AABB` 碰撞）→ 方块/实体交互
→ `Player.tick`（饥饿、效果）。

## 动作与归属

| 动作 | 原版归属 | 移植时要注意什么 |
| --- | --- | --- |
| 走 / 跑 / 潜行 | `Player.aiStep`、`Input`、`Attributes` | 速度取上面那张表；潜行还会把眼高从 1.62 降到 1.27 |
| 跳 / 跑跳 / 潜行跳 | `LivingEntity.jumpFromGround`、`Player.jumpFromGround` | 潜行不禁止起跳；疾跑跳额外给 0.2 的水平冲量 |
| 头部转动 | `LivingEntity.setYHeadRot`、`Player.tick` | 身体朝向跟着移动走，头是独立的——角色的骨架本来就分了头骨 |
| 挥手 | `Player.swing`（`SWING_ANIM`）、`LivingEntity.getCurrentSwingDuration` | 挥手 6 tick，`HASTE` 会缩短；动画线现在吃的 `swingTime` 就是这个量 |
| 破坏方块 | `ServerPlayerGameMode.destroyBlock`、`PlayerBlockBreakEvents`、`Block.getDestroyProgress` | 每 tick 进度 = `工具速度 / 硬度 / (能收获 ? 30 : 100)`，另有 5 tick 的起手延迟 |
| 掉落物 | `ItemEntity`（`tick`、`tryToMerge`、`playerTouch`） | 拾取延迟 10 tick（`ItemEntity.PICKUP_DELAY`），吸附半径 1.0 |
| 拾取 | `Player.take`、`Inventory.add` | 背包 36 格 + 护甲 + 副手 |
| 背包 | `Inventory`、`AbstractContainerMenu` | 工作台只需要槽位算术和 2×2 合成格 |
| 村民交易 | `MerchantMenu`、`MerchantOffer` | 报价在存档的 `minecraft:offers` 组件里 |
| 攻击 | `Player.attack`、`LivingEntity.hurt`、`Attributes.ATTACK_DAMAGE` | 蓄力看 `Player.getAttackStrengthScale`，击退看 `LivingEntity.knockback` |
| 击杀 | `LivingEntity.die`、`LivingEntity.dropAllDeathLoot` | 死亡动画 + 掉落表 |
| 功能方块 | `Block.use`/`useWithoutItem`、`MenuProvider`、`ChestBlock`、`FurnaceBlock`、`CraftingTableBlock` | 开界面是 UI 线的活；世界线负责 `use` 的射线与方块状态变化 |

## 里程碑

1. **操控与运动** —— 键位、固定 20 Hz tick、走/跑/潜行/跳/跑跳，常数照上表；碰撞用现成的方块查询。
   验收：脚本跑 200 tick，位置与黄金轨迹逐 tick 对齐（轨迹由同一份移植生成后冻结为回归）。

### 第 1 步现状（2026-12-12）

`src/world/controller.js` 把键盘（WASD / 空格 / Shift / 方向键）接到固定 20 Hz tick 上，`?play=1` 打开；
碰撞用 `world.occludesAt` / `topSolid` 做方块查询，速度锚点按上表的 4.317 / 5.612 m/s 写入。上游提交里提到的
`src/world/motion.js`、`PlayerBody.tick` 与 `scripts/motion-test.mjs` 并没有随这次合并进入本分支，所以 200 tick
黄金轨迹、台阶自动抬升、潜行眼高和精确摩擦还没有落地；当前是可操控的最小闭环，不是完整物理移植。

2. **头/臂动画钩子** —— 头朝向、挥手计时、潜行姿态，全部由 tick 状态驱动，替掉现在的手调滑杆。
3. **方块交互** —— `Entity.pick` 射线（生存 4.5 / 创造 5）、破坏进度、方块掉落成 `ItemEntity`。
4. **物品** —— 原版拾取延迟的掉落物、背包槽位、手持切换。
5. **战斗** —— 攻击冷却、伤害、击退、死亡。
6. **界面** —— 箱子 / 熔炉 / 合成台 / 村民交易面板。

第 1–2 步归世界线；3–6 需要实体线与 UI 线的模型、物品渲染与界面排版，所以这份文件只定契约和常数。

### 第 3 步现状（部分）

`src/world/raycast.js` 按原版 `Entity.pick` 的体素走法（三轴 `tMax`/`tDelta`，先到边界者优先）对碰撞形状做拾取，
reach 4.5 / 5.0；`scene.pickFrom(origin, dir, reach)` 暴露出来，`window.__pickLook()` 沿当前相机方向跑一次。
破坏进度与方块编辑还缺硬度表——硬度写在 `Blocks.java` 的注册里，不在数据文件里，得先把反编译出来的类解析成表，
`Block.getDestroyProgress` 才谈得上照搬。

挖掘已经接通：`scripts/extract-hardness.mjs` 把 `Blocks.java` 解析成 `src/world/hardness.js`（520 个方块；
硬度取 `strength(...)`，工具标记取 `requiresCorrectToolForDrops()`，`ofFullCopy` / `ofLegacyCopy` / 辅助属性方法
的继承链都已展开），`src/world/dig.js` 照搬 `getDestroyProgress = speed / hardness / (canHarvest ? 30 : 100)` 与
`MultiPlayerGameMode.destroyDelay = 5`，`scene.digStart / digTick / breakAt` 负责挖掉方块并重烘所在区块（改在区块
边界上时连邻居一起重烘）。徒手数值对得上：草方块 18 tick、石头 150 tick、火把一碰就掉、基岩挖不动。

选中与反馈已经接上：`scene.outlineData` 把目标方块的 12 条边做成 0.05 粗的棱柱（黑色、alpha 0.5），
走现成的摄影棚三角形管线，WebGL2 与 WebGPU 共用同一份几何——两个后端对线宽都只保证 1px，
撑不起原版 2px 的描边。目标来自和挖掘同一条 `Entity.pick` 射线（`look` = 玩家眼睛 + 相机正前方），
正在挖的方块会一直保持描边。画面底部有一条 `dig-hud` 进度条，按 10 Hz 读 `scene.dig.progress`。

破坏裂纹也接上了：`scripts/bake-break-stages.mjs` 把 `assets/minecraft/textures/block/destroy_stage_0..9.png`
从 `client.jar` 原样抽到 `public/world/break/`，`scene.breakOverlayData()` 把正在挖的方块包成六个外胀 0.002 的
面、`uv` 0..1，级数取 `floor(progress * 10)` 封到 9——就是 `RenderType.destroyStage` 上传的那十张。
两个后端各加了一条 `pos + uv` 的管线：采样级数贴图、输出 `vec4(0,0,0,alpha)`、开混合、不写深度，
画在水之后、天气之前。

顺带修了两处 merge 留下的伤口：`scene.pickFrom` 现在把仓库里漂着的两种 pick 返回（世界线的
`{block:[x,y,z], face}` 与 UI 线补回来的桩 `{x,y,z,name,normal}`）归一成一个超集；
`breakOverlayData` 的缓存改成存 `{verts, stage}` 对象而不是裸 `Float32Array`——之前从第二帧起就会抛错。

### 操作层（`src/world/controller.js` 实现）

`?play=1` 进操控模式：点画面锁指针，角色按固定 20 Hz 走 `motion.js` 的 `PlayerBody`（移植过的
`travelInAir` / `Entity.move`），不再是旧桩子那条 4.317 m/s 直线。

| 输入 | 原版行为 | 移植 |
| --- | --- | --- |
| W A S D | 相对镜头朝向走 | `Entity.getInputVector` + `modifyInput`，再过 `squareInput` |
| Space | 跳（按住会连跳） | `jumpFromGround`，`jumpPower 0.42` |
| Shift | 潜行：速度 ×0.3、视高 1.62→1.27、不会走落方块边缘 | `Attributes.SNEAKING_SPEED`、`Player.maybeBackOffFromEdge` |
| Ctrl / 双击 W | 疾跑（+30 %），疾跑跳多 0.2 冲量 | `SPEED_MODIFIER_SPRINTING`、`jumpFromGround` |
| 鼠标 | 锁指针转视角（Esc 释放） | `MouseHandler`，0.0024 弧度/像素 |
| 1–9 / 滚轮 | 切快捷栏 | `Inventory.selected` |
| 左键 | 3.0 格内有生物就打，否则挖准星方块 | `Player.attack`、`MultiPlayerGameMode` |
| 右键 | 放手上的方块，连按间隔 4 tick | `BlockItem.useOn`，`rightClickDelay = 4` |
| Q | 丢出选中整组 | `Player.drop`（掉落物实体在道具线） |

快捷栏是 React 叠层（`Hotbar.jsx`），数据来自 `inventory.js` 的 `Inventory`；图标从 `items.json` 画——
贴图道具直接画，方块按 30°/225° 等轴测三面贴图，和原版 GUI 的投影一致。开局给剑、镐、草方块、原木、火把、
工作台、熔炉、面包、苹果。

放置照 `BlockPlaceContext`：可替换方块（空气、水、草、雪…）就地替换，否则放到命中面上；目标格必须空、
且不能和玩家自己的碰撞盒相交（潜行身高也算），所以对着自己脚下放会被拒绝——和原版一样。

战斗用 `Player.getAttackRange = 3.0`、用方块命中的距离做 `hasLineOfSight`、原版伤害表
（钻石剑 7、空手 1）、`getAttackStrengthScale`（剑 13 tick 冷却）和 0.4 击退。挖掉的方块按 `Block.getDrops`
默认档转物品（草方块→泥土、玻璃→不掉），过 `ItemEntity.PICKUP_DELAY` 10 tick 进背包；掉落物实体本身由实体线渲染，
所以这一版只保留时序、不画地面上的小方块。

### 支撑规则

`canSurvive`（`Block.canSurvive` 的裁剪版）同时管放置和「失去支撑就掉」：火把要下面有实心块（墙上火把要背后有墙），
梯子要贴墙，灯笼要上或下有实心块，地毯/压力板/雪/花盆/铁轨要实心地面，花和树苗要泥土类，作物要耕地，
甘蔗要沙/土且脚下一层临水（照 `SugarCaneBlock.canSurvive` 看 `pos.below()` 的四邻），仙人掌要沙子且水平四邻为空。
挖掉方块会对六个邻居跑 `dropUnsupported`，所以垫在火把下面的块一拆火把就跟着掉。支撑按整格判定，半砖/台阶的
顶面还没建模。

### 放置状态

`placeBlock` 现在按 `Block.getStateForPlacement` 推状态，不再一律用默认状态：

- 楼梯：`facing = 玩家水平视线`；点在顶面或侧面的下半格 → `half=bottom`，否则 `top`
- 半砖：拿同一块半砖点半砖，原地替换成 `type=double`（`SlabBlock.canBeReplaced`）；否则按同样的半格规则给 `bottom/top`
- 原木/菌柄/木：`axis` 取命中面的轴
- 活板门：侧面命中 → `facing=命中面`，否则取玩家视线反面；`half` 看命中面/高度
- 火把：点侧面会换成 `wall_torch`、`facing=命中面`；梯子用命中面当 `facing`
- 熔炉/箱子一族：`facing = 玩家视线反面`；发射器/投掷器/木桶：最近视线方向的反面（含上下）

方块物品改成按 26.4 全量 blockstate 表判定（`src/assets/blockitems.js`，由 `scripts/extract-blockids.mjs` 生成），
楼梯、半砖、活板门这些以前拿在手里放不出来的方块现在都能放。

门一次放两格：下层走 `DoorBlock.getStateForPlacement`（facing = 玩家视线，铰链按 `getHinge` 的实心块平衡和
点击半边算），上层复制状态只改 `half=upper`；上层放失败会把下层回滚。右键门/活板门/栅栏门会先翻转 `open`
（`Block.use` 在 `BlockItem` 之前），拆一半另一半跟着消失。关着的门/活板门/栅栏门按整格挡路，开着的让路——
薄板的精确碰撞形状还没建模。床也是两格：脚在点到的格、头沿玩家水平视线再一格（`AbstractBedBlock.getStateForPlacement` + `setPlacedBy`），
两格都 `occupied=false`；拆一半另一半跟着消失。睡觉本身还没做——右键床目前没反应。

楼梯拐角照 `StairBlock.getStairsShape`：背后（朝 `facing`）和正面（背 `facing`）的楼梯，如果异轴、同半格、
且它再往外那格能取形状，就变成 `outer_left/right` 或 `inner_left/right`。放置或挖掉方块会重算四个水平邻居的
形状（`StairBlock.updateShape` 只认水平方向）。

### 视角切换

F5 按「背后 → 正面 → 第一人称」循环，对应 `Camera.setup`。正面机位沿视线方向做方块碰撞；第一人称把眼睛放在
`pos + eyeHeight`，角色矩阵压成零矩阵，本体和影子都不画（和原版本地玩家同一处理）。

### 梯子 / 藤 / 脚手架

`world.climbable()` 把 `BlockTags.CLIMBABLE` 归成 `ladder | vine | scaffolding`。脚下方块可攀爬时，
`travelInAir` 走 `handleOnClimbable`：水平速度压到 ±0.15、下落压到 −0.15/tick，按住 Shift 时下落归零
（`isSuppressingSlidingDownLadder`），脚手架除外。往梯子里推（`horizontalCollision`）或按跳，会在移动**之后**
给 0.2 的攀爬冲量——和 `handleRelativeFrictionAndCalculateMovement` 同一位置；`travelInWater` 撞到梯子也给 0.2。
0.2 是过重力前的值：这一 tick 末尾减 0.08、乘 0.98 后是 0.1176，合起来约 2.3 m/s 的爬梯速度。

打开的活板门、正下方是同朝向梯子时算梯子——这是 `LivingEntity.trapdoorUsableAsLadder`，不是铰链检查。

### 视场角

`Camera.tickFov` + `AbstractClientPlayer.getFieldOfViewModifier`：modifier = `(移动速度/0.1 + 1)/2`，
疾跑（0.13）→ 1.15、潜行（0.03）→ 0.65；每 tick 插值 50%，眼睛在水/岩浆里再乘 0.85714287。
游玩镜头现在把 `fov * modifier` 传给 `scene.render`。

### 第三人称镜头碰撞

游玩镜头接上了 `Camera.getMaxZoom`：不是从眼睛打一条射线，而是取近裁剪面左上角向量长度
（`sqrt(near² + halfH² + halfW²)`，fov 0.9 / 16:9 时约 0.115），从注视点周围 8 个
(±jitter, ±jitter, ±jitter) 角点各打一条射线，取最近命中把第三人称距离缩进来。
轨道/摄影棚机位不参与——那是用户自己摆的取景位置，允许穿进方块。

### 水与岩浆

`PlayerBody.tick` 现在按 `EntityFluidInteraction.update` 的口径采样流体：AABB 覆盖到的每个流体格贡献
`blockY + height − 脚底Y`，`height = LEVEL/9`（水源 8/9）。水/岩浆走 `travelInFluid` 而不是 `travelInAir`：

- **上浮**——按住空格，浸没深度超过 `getFluidJumpThreshold` 0.4 时每 tick 加 `jumpInLiquid` 0.04；
  浅水贴底时仍然是正常的 `jumpFromGround`。
- **下潜**——Shift 每 tick 加 `goDownInWater` −0.04，和 `LocalPlayer.aiStep` 一致。
- **阻力**——水平 0.8（疾跑 0.9）、竖直 0.8，再叠 `getFluidFallingAdjustedMovement` 的每 tick
  `−gravity/16`，所以静置下沉是 0.025 格/tick 的慢沉，不是自由落体。
- **游泳姿态**——疾跑且眼睛在水面下时进入 `Pose.SWIMMING`：眼高降到 0.4，并启用 `Player.travel` 的
  抬头/低头补偿（每 tick 朝视线方向 ±0.06/0.085），所以能用镜头控制上下游。
- **翻出水面**——按住空格贴壁时 `jumpOutOfFluid` 给 0.3 的竖直冲量。

岩浆用 0.5 阻力、浅岩浆的 `x/z × 0.5、y × 0.8` 分支，以及每 tick 额外的 `−gravity/4`。

### 背包屏（`E`）

`InventoryScreen.jsx` 把 HUDStudio 的 176×166 玩家背包（`inventoryLayout` + `drawInventory`）画在世界之上，
并把 `Inventory` 的 36 格映射到 `main.*` / `hotbar.*` 槽位。搬运规则抽在 `slotops.js` 里做成纯函数——
`slotMove` 管拿起/放下/合并/交换和右键半组，`quickMove` 是 Shift 在快捷栏与主栏之间快移（先合并同类再找空格）。
手里那组跟着光标画，关屏时塞回背包，不会因为关界面把东西弄没。

开屏会 `setPaused` 暂停操控并放开指针锁——原版开着容器时既不走也不转视角。`E` 开合，`Esc` 关闭。

50×72 的实体预览黑洞用 `skinDoll.js` 填：拿玩家自己的 64×64 皮肤像素拼一个正面小人（腿→身体→手臂→头，
外层贴图叠在上面）。它明确是占位，等离屏 3D 实体渲染接上就换掉；任何时候都不画通用 Steve。

仍归其他线：容器界面（箱子/熔炉/工作台）、掉落物实体渲染（EntityStudio/ItemStudio）、村民交易（存档 + UI）。

朝向有两处照原版：身体 yaw 跟**镜头**走而不是跟移动方向（原版就是转身看哪边、横移时侧着滑），
头部在待机姿态上叠镜头俯仰，操控者抬头低头角色跟着看。移动输入在 `PlayerBody` 里按 `−az` 旋转，
和 `Entity.getInputVector` 用镜头 yaw 是同一个式子。
