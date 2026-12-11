# EntityAsset · 实体骨骼与动画（E0）

实体线第一块：**盒子 UV 展开**。原版实体的模型不是 JSON，是 284 个 `ModelPart` class，
但它们的立方体 UV 都走 `EntityModel.createCube` 的同一张表——所以先把这张表钉死，
后面骨骼、动画才有可对照的基准。

## `src/entity/boxUV.js`

```js
boxUV({ u: 16, v: 16, w: 8, h: 12, d: 4 })
// → { up:[20,16,28,20], down:[28,16,36,20],
//     west:[16,20,20,32], north:[20,20,28,32],
//     east:[28,20,32,32], south:[32,20,40,32] }
```

布局（texel，原点左上）：

```
      ┌──────┬──────┐
 v    │  up  │ down │
 v+d  │ west │north │ east │ south │
      └──────┴──────┘
      u    u+d  u+d+w  u+2d+w  u+2d+2w
```

- `mirror` 不再把整段 UV 翻到另一条展开带。原版 `CubeListBuilder.mirror()` 是 **west/east 两条带互换 + 每个面在自己的矩形内水平翻 u**，v 不动；`buildRig` 做带互换，`faceUV(..., mirror)` 做面内翻。原版左右腿共用同一段 0,22 贴图时不会跳到 48..64；
- `boxCorners` 给 8 个角（1/16 方块单位，y 向下为正），供后续蒙皮/网格用。

## 验收（`npm run entity:test`）

- 六面矩形都在该贴图尺寸内、互不重叠（实体贴图 64×32 / 64×64 都可能）；
- 面积和 = 盒子表面积 `2(wh + wd + hd)`；
- 平移后相对布局不变；mirror 只在面内翻 u，不跳到另一条展开带。

## 人形骨架常量（从 `client.jar` 读）

`javap -p -c net/minecraft/client/model/HumanoidModel.class` 里的 `createMesh` 就是全部真相，
`src/entity/parts.js` 原样搬过来（单位 1/16 方块，y 向下）：

| part | texOffs | box (x,y,z,w,h,d) | pose |
| --- | --- | --- | --- |
| head | (0,0) | (-4,-8,-4, 8,8,8) | (0,0,0) |
| hat | (32,0) | (-4,-8,-4, 8,8,8) | (0,0,0)，grow 0.5 |
| body | (16,16) | (-4,0,-2, 8,12,4) | (0,0,0) |
| right_arm | (40,16) | (-3,-2,-2, 4,12,4) | (-5,2,0) |
| left_arm | (40,16) | (-1,-2,-2, 4,12,4) | (5,2,0) |
| right_leg | (0,16) | (-2,0,-2, 4,12,4) | (-1.9,12,0) |
| left_leg | (0,16) | (-2,0,-2, 4,12,4) | (1.9,12,0) |

`npm run entity:parts` 把这张表和期望值逐项比对（含 hat 与左右镜像的偏移）。

**粗/细手臂**：玩家模型有两套——classic 4 texel（Steve）与 slim 3 texel（Alex），
原版是 `new PlayerModel(boolean slim)`。`humanoid({ slim: true })` 会把手臂盒子改成
`right (-2,-2,-2, 3,12,4)` / `left (-1,-2,-2, 3,12,4)`，pivot 仍钉在 ±5：左臂内缘落在 x=4，
正好贴住 8 texel 宽的身体右缘，不会留出 1 texel 的悬空缝。玩家皮肤的左臂 UV 取 `(32,48)`，
右臂取 `(40,16)`；僵尸贴图没有 `(32,48)` 这一段，所以这两项只在 `humanoid()` 里覆盖，不改全局 `HUMANOID`。

**僵尸默认臂**：`ZombieModel` 每帧调用 `AnimationUtils.animateZombieArms`，待机时 base xRot 为
`-90°`（`-π/2.25` 只用于 aggressive/挥臂分支）。`mapPose('zombie'|'husk'|'drowned', …)` 会把
双臂的 xRot 先加 `-90°`，再叠加走路/挥手片段；否则会渲染成玩家那种垂臂站姿。

**UV 必须在盒子局部坐标算**：`buildRig` 先用 `FACES[dir](x,y,z,w,h,d)` 在盒子的局部坐标里
算 `faceUV`，得到 `uvs`，再把这些角点绕枢轴旋转。不能拿旋转后的世界包围盒重算 UV——前臂
`-90°` 平举后局部 y 会变成世界 z，4×12 的竖直手臂贴图会被横过来；`EntityView`、
`EntityStudio`、`src/world/mobs.js` 都直接消费 `f.uvs`。`npm run entity:parts` 有回归断言：
手臂旋转前后 north 面 `uvs` 必须完全一致，且 v 跨度仍是 12 texel。

## 对照证据

`npm run entity:shot -- <zombie.png> out/entity-uv.png` 把六面矩形画在贴图上（不同颜色 = 不同朝向）。
僵尸头的 **north 面正好压在脸上**（眼睛在框内），身体 north 落在胸口，手臂 north 落在袖口——
和原版的已知锚点一致：

![zombie UV](../docs/assets/entity-uv-zombie.png)

## 站姿预览（E1 起点）

`npm run entity:pose` 用正交投影把 42 个面画成线框（左：前视，右：侧视，颜色按 part 区分），
用来确认比例：头顶 -8、肩 0、胯 12、脚底 24，手臂 4×12、腿 4×12。

![rig wireframe](../docs/assets/entity-rig-wire.png)

这一步还是线框（不采样贴图）；贴图版要等软件光栅器接上 `boxUV` 的 UV 采样。

## 关键帧插值（E1）

`src/entity/anim.js`：一条通道就是 `[[t, xRot, yRot, zRot], …]`（秒），`sampleTrack()` 线性插值并按时长回绕，
`poseAt(anim, t)` 一次取齐所有骨骼的欧拉角。

```js
sampleTrack([[0,0,0,0],[0.5,-30,0,0],[1,0,0,0]], 0.25)  // → [-15, 0, 0]
```

`npm run entity:anim` 覆盖端点、中点、关键帧命中、循环回绕、多通道互不干扰。

## 走路四帧（E1 打通）

`npm run entity:walk -- <zombie.png>` 把 `poseAt(WALK, t)` 的角度喂给 `buildRig()`，四帧横排：

![walk cycle](../docs/assets/entity-walk.png)

腿在第二帧分开、第三帧交叉、第四帧换步——相位对，左右反相也对。
第四个参数可换片段：`walk | run | wave | idle`（挥手到 -160°，抬臂过头）。

## 浏览器入口 `entity.html`

第四个 Vite 入口：`npm run dev` 后开 `/entity.html`，下拉选片段、拖时间条看姿势。
贴图放 `public/entity/zombie.png`（从 `client.jar` 解；`.gitignore` 用白名单只跟踪实际用到的实体单图，构建产物 `atlas.png` 仍忽略）。

**贴图必须是 26.4 jar 原始字节**：`studio:coverage` 对 12 张实体底层/外层图做 SHA-256 断言。
之前 `zombie.png` 被一张 444B、12 色的手绘占位图顶替，浏览器里看起来像“非原版材质”；
现在恢复成 jar 内 700B、38 色的原图，盔甲架也换回 809B 原图。
这一版已经是 WebGL2 真盒体渲染；村民用 26.4 `VillagerModel` 的 7 部件（头/帽檐/鼻/身/双臂/双腿）。

**村民变体**：`src/entity/villager.js` 把 26.4 `VillagerProfessionLayer` 的三层拆开——
`type/<type>.png`（群系长袍）→ `profession/<profession>.png`（职业围裙/帽子）→
`profession_level/<level>.png`（等级徽章）。7 个群系、14 个职业、5 个等级；职业为 `none`
时只叠 type，`nitwit` 不叠等级。type 层的帽子按 `png.mcmeta` 的 `hat: full/partial/none`
走 `VILLAGER_NO_HAT`（去掉 head 的 hat 盒和 hat_rim），和原版 `VillagerProfessionLayer.submit`
的 `useHat` 判定一致。统一下拉是 `村民变体`，深链 `?mob=villager&vtype=snow&vprof=librarian&vlevel=5`；
纹理仍是 26.4 jar 原始字节，`studio:coverage` 对成年 26 张 + 幼年 8 张图逐张做 SHA-256。

**幼年村民**：26.4 有独立的 `BabyVillagerModel`，不是把成年模型缩 0.5。`BABY_VILLAGER`
6 个部件：`arms`（两只手 + 中间臂，子节点先绕 X 轴 -60° 再平移）、3 texel 高的双腿、
8×8×7 的头（帽/帽檐/鼻挂在 head 上）、4×5×3 的内身和 4.4×6.4×3.4 的外袍；
基贴图换成 `villager_baby.png`，type 层换成 `baby/<type>.png`。原版对 `isBaby` 直接跳过
profession / profession_level 两层，所以幼年只有 `base + baby/type`，下拉里的职业/等级会禁用。
深链加 `&baby=1`；NO_HAT 仍按职业的 hat 元数据选择，幼年无帽模型 54 面、有帽 66 面。

## 边界：只做 MCCS

实体资产（骨骼 / 贴图 / 动画）**只在 MCCS 内产出与预览**，不同步做 Aprism mod 侧的导出。
需要落地成别的格式时再单独开线，避免两条资产管线互相拖。

## 下一步

这一节原来列的三件事都已完成：与 `zombie.png` 的逐像素比对变成了 `F/E/W/U` 自检贴图，
部件层级从模型类的 `javap` 读了出来，动画链路（关键帧、混合、片段、行为机）落在
`anim.js` / `clips.js` / `ai.js` 里。村民成年三层变体与 `BabyVillagerModel` 也已接完。

**边界**：EntityStudio 只负责实体构建、建模、骨骼、UV 和原版动画；交易、等级经验、
繁殖、AI 目标和生成规则归玩法线，不在这里补。

仍未完成：

1. 世界端 mesher 没有方块属性，所以世界里的楼梯永远是 `straight`、门永远只有下半截。
   结构查看器没有这个限制。头颅例外：`mesher` 已有 skull 分支，按 `rotation` / `facing`
   调 `skullFor()` 生成真实 `SkullModel` / `DragonHeadModel` 几何。
2. 皮革马铠仍是缺口。
3. `player_head` / `piglin_head` 还没有独立模型：前者需要玩家皮肤来源，后者需要
   `PiglinHeadModel`（耳朵/猪鼻），仍暂时走 `synth` 盒子。

## 背部装备：披风与鞘翅（alpha.46）

`src/entity/back.js` 把两件背部装备做成独立资产，不改玩家基础骨架、皮肤或专用 UV：

- **披风**：`PlayerCapeModel.createCapeLayer()` 的 `cape` 盒 `[-5,0,-1,10,16,1]`，
  `texOffs(0,0)`，挂点 `(0,0,2)`，初始绕 Y 180°；`setupAnim` 的默认 X 倾斜 6° 和
  呼吸摆动在 `backRig()` 里实现。`body` 摆动通过 `buildRig` 的 `parentRot` 带走子节点。
- **鞘翅**：`ElytraModel.createLayer()` 的左右翼 `[-10,0,0,10,20,2]`，
  `CubeDeformation(1)` 只放大几何、UV 仍按 10×20×2；pivot `±5`，静止
  `xRot=15° / yRot=∓15°`，滑翔展开目标 `20° / ±90°`。贴图
  `/entity/elytra.png` 是 26.4 jar 原始字节，SHA-256
  `6adbbc0f7d39cd233083f672a6624141d3de47885efdd1f387d50e92c75eeb2d`。
- **官方披风纹理**：26.4 jar 没有默认披风资源，`public/entity/cape_*.png` 来自
  Minecraft Wiki 的 64×32 官方 Cape 资源（Migrator / One Vanilla / Mojang Office /
  Birthday），不是手绘占位；`entity-back-test` 固定四张图的存在性与 PNG 头。
- **UI**：实体工作区玩家（粗臂/细臂）右栏新增「装备 · 背部」：无 / 披风 / 鞘翅；
  披风可选 4 个官方样式，鞘翅可选静止/滑翔展开。深链
  `?mob=player&back=cape&cape=migrator&yaw=0` 或
  `?mob=player&back=elytra&backopen=1`。
