# 眼睛：TNPmeme 的主脸是贴图层，不是 3D 眼屏

日期：2026-12-11

## 结论

TNPmeme 里有两套眼睛代码：

1. **主脸（`out_face.png` 实际走的那条）**：`eraseIris()` 把皮肤上的虹膜擦成眼白，
   再由 `paintFace` / `irisQuads` 把**原始虹膜像素**按 gaze 挪回去；睫毛行原样留在皮肤上。
2. **`buildEyePair()`**：独立小场景里的演示网格（大眼白 + 黑瞳孔 + 眼睑），
   单位是 `CELL_W 8.6 × CELL_H 12.6`，不是主脸。

上一版把第 2 套直接搬进 8×8 的脸，结果就是两颗放大的黑瞳孔——用户看到的
「把眉毛/睫毛换成手画的眼睛」正是它。**主脸必须走第 1 套。**

## 现在的主路径

`src/world/scene.js` 的 `setSkin()` 只建 `createFaceRig()`，**不建 `eyePair`**：

- `faceRig.blank`：只把虹膜列（Dissociate 是 u10 / u13 的 y13..14）擦成眼白，
  **y=12 的睫毛/眼线一格不动**。
- `paintFace(rig, gaze, blinkL, blinkR, ...)`：每帧从 `blank` 重烘 64×64，
  按 gaze 把 `rig.irises` 里的原始像素搬到新位置；不新画瞳孔、不放大虹膜。
- 虹膜横向夹在各自的 2 texel 眼窝里（u9..10 / u13..14）：不夹的话右眼往左看会把虹膜画到鼻梁 u12，像第三只眼。纵向也夹在眼带内，避免下半行掉到脸颊 y15。
- 眨眼：`sweep()` 覆盖**整个眼带**（`row..row+eye.h-1`）。只盖一行会留下
  下面一行的虹膜，闭眼时看起来「眼睛还在」。
- 静帧 `gaze=0, blink=0` 必须和原皮肤逐像素一致；`eye-rig-test` 钉死这一点。

代价：贴图层只有 1 texel 的位移粒度，gaze 是整格跳。TNPmeme 主脸用
`irisQuads` 做亚像素，是下一步可选项；但**不能再回到 `buildEyePair` 的放大眼珠**。

## 眼位（Dissociate）

- `eye = (8,13,8,2)`：眼带 v13..14；
- `iris = (10,13,1,2)`：左 u10、右镜像 u13；
- `v=12` 是睫毛/眼线（138,93,112），**不是虹膜**；
- 皮肤 UV → 头模型：`x = u - 12`，`y = 32 - (v - 8)`，眼带中心 `y=26`。

## 回归

- `scripts/eye-rig-test.mjs`
  - 睫毛行 y=12 不动；
  - 虹膜列擦成眼白；
  - 静帧贴图与原皮肤逐像素一致；
  - 闭眼后虹膜被眼皮色完全盖住；
  - Steve 单行眼仍正确。
- `scripts/_face-close4.mjs`：WebGL2 近景，睁眼/左看/闭眼各一张。
