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

- `mirror` 只沿 u 翻（`64 - u`），v 不动——原版左手/右手的模型就是这么镜像的；
- `boxCorners` 给 8 个角（1/16 方块单位，y 向下为正），供后续蒙皮/网格用。

## 验收（`npm run entity:test`）

- 六面矩形都在 64×64 内、互不重叠；
- 面积和 = 盒子表面积 `2(wh + wd + hd)`；
- 平移后相对布局不变；mirror 只翻 u。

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
`right (-2,-2,-2, 3,12,4)` / `left (0,-2,-2, 3,12,4)`，pivot 仍钉在 ±5，所以肩宽不变、只是变细。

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
贴图放 `public/entity/zombie.png`（从 `client.jar` 解，`public/entity/*.png` 已进 `.gitignore`，不进仓库）。
这一版是 2D canvas 近似（只画朝前的面 + 深度排序）；换成 WebGL2 时几何和插值都不用改。

## 边界：只做 MCCS

实体资产（骨骼 / 贴图 / 动画）**只在 MCCS 内产出与预览**，不同步做 Aprism mod 侧的导出。
需要落地成别的格式时再单独开线，避免两条资产管线互相拖。

## 下一步

1. 用 `zombie.png` 做逐像素对照：把 `boxUV` 的六个面贴到盒子上，和原版截图/渲染比对；
2. 盒子层级（head/body/arm/leg 的 pivot、rotation）从 `client.jar` 的 class 里读常量；
3. 动画：`AnimationDefinition` 的关键帧 → 插值 → 应用到 part 的 rotation。

## 渲染（WebGL2）

`entity.html` 从 `alpha.50` 起用 WebGL2 绘制骨架：每帧按 `poseAt()` 重建 42 个面，一次
`drawArrays` 画完。

- **相机**：拖拽转、滚轮缩放。实体前向是 `-z`，所以默认 `yaw = π`，否则一进来是后脑勺。
- **顶点**：`pos3 + uv2`、stride 20，每帧重建后写进 `DYNAMIC_DRAW` 缓冲。42 面离性能边界很远。
- **UV**：由角点在面内的几何位置算出，**不依赖角点索引**。`rig.js` 的角点环从右上开始，
  而 UV 环从左上开始，按索引配对会让每个面整体转 180°——僵尸一度把脸长在后脑勺上。
  现在 `u` 沿「从盒外看」的左边起算，`v` 永远沿模型 `+y`。
- **贴图尺寸**：按图片 `naturalWidth/Height` 换算。骷髅是 64×32，僵尸是 64×64，写死 64 会错位。
- **透明**：`if (a < 0.1) discard`，骷髅肋骨之间的洞就是靠这个才真的透空，而不是黑块。

调试入口：`?tex=label` 换成程序化生成的 64×64 贴图，在头的四个面写 `F`/`E`/`W`/`U`，
不依赖实体贴图就能验方向；`npm run gl:shot -- <页面>` 无头截图并打印 `__stats()` / `__dbg()`。
