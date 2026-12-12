# MCCamStudio 上下文锚点

> 建立时间：2026-12-11　用途：在切到 TNPmeme 等其他项目后，快速恢复 MCCS 的当前状态、已定方案与未完成项。

## 1. 仓库与分支

- 项目：MCCamStudio（浏览器 Minecraft 世界/动画工作室）
- 仓库：`StarsailsClover/MCCamStudio`
- 主分支：`v26.1`
- 面部修复提交：`856b923 fix(face): cover old brow in the panel preview too`（眼层主线；前序 `db673f7`、`a50137f`、`2d5ee86`）
- 本锚点提交：以 `856b923` 为基线，后续可能继续前进
- 云端工作目录：`/home/user/Doubao/chats/38459753449163522/MCCamStudio`
- 本地验证工作树：`D:\Workspace\01-Active\_mccam-eyecheck`（detached 于 `9172ffa`，独立 `node_modules`）
- 本地原始工作副本：`D:\Workspace\01-Active\MCCamStudio`（旧提交 `6893f29`，带用户未提交的 docs 改动，**不要动**）

## 2. 面部/眼动当前方案（已定）

主脸统一走 **TNPmeme 主脸的贴图路线**，不再使用 `buildEyePair` 作为主脸：

- `scene.setSkin()` 只创建 `createFaceRig()`，`this.eyePair = null`
- `render()` 不绘制 3D 眼屏，脸部始终 `paintFace`
- `paintFace`：
  - 只擦虹膜列（Dissociate 为 `u10/u13, y13..14`）
  - `y=12` 睫毛/眼线整行保留
  - 每帧从 `blank` 重烘 64×64，把 `rig.irises` 的原皮肤像素搬到 gaze 位置
  - 不新画瞳孔、不放大虹膜
- 眨眼：`sweep()` 覆盖整个眼带 `row..row+eye.h-1`，不是只盖一行
- 虹膜夹紧：横向夹在每只眼自己的 2 texel 眼窝（`u9..10` / `u13..14`），纵向夹在眼带内
- 静帧 `gaze=0, blink=0` 与原皮肤逐像素一致

Dissociate 关键值：

- 皮肤：`public/skins/character.png`，64×64
- `row=13`，`iris={x:10,y:13,w:1,h:2}`，`eye={x:8,y:13,w:8,h:2}`，`browRow=12`
- `y12` 睫毛色 `(138,93,112)`；`y13 x10=(166,111,133)`，`x13=(208,168,184)`；`y14 x10=(196,156,172)`，`x13=(224,204,212)`
- Steve 单行眼：`row=12,h=1`

## 3. 已明确否决

- 把 TNPmeme 的 `buildEyePair()` 当主脸：会在 8×8 脸上产生放大黑瞳孔/合成高光，即用户说的“手画眼”
- 用合成瞳孔/高光/纯色眼白 socket 覆盖原皮肤
- 把 `y12` 睫毛行误判成虹膜擦掉

TNPmeme 参考结论：主脸走 `eraseIris` + `paintFace`/`irisQuads`；`buildEyePair` 只是独立演示网格，不是主脸。

## 4. 测试与验证

- `node scripts/test-all.mjs --node`：33/33 组
- `node scripts/eye-rig-test.mjs`：20 pass / 0 fail
- `node scripts/expression-test.mjs`：22/22
- `node scripts/brow-test.mjs`：22/22
- 云端 WebGL2 近景：`scripts/_face-close4.mjs`
- 本地真实 WebGPU：Edge `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`，工作树 `_mccam-eyecheck`，截图在 `out/eyecheck/`
- 云端 headless WebGPU 已证实不可用：`WebGPU device lost: destroyed Device was destroyed`

## 5. 未完成 / 待决策

1. **亚像素虹膜**：当前贴图路线只有 1 texel 位移，gaze 整格跳；TNPmeme 主脸的 `irisQuads` 纹理面板支持亚像素。下一步可接，但不要重新启用 `buildEyePair`。
2. **纵向 gaze**：目前只把两行虹膜压进眼带，没有真正上下移动；是否值得做待视觉优先级确认。
3. **用户验收**：当前“贴图路线 + 原皮肤虹膜”的视觉效果尚未得到用户最终验收；近距离/低对比光照下虹膜偏淡。
4. **遗留代码**：`src/lib/eyePair.js` 与后端 `setEyeGeometry` 仍作为可选实验保留；`scene.js` 已不调用，若重新接上可能复发“放大黑瞳孔”。
5. **调试产物**：云端 `scripts/_face-*.mjs`、本地 `scripts/local-*.mjs` 均未提交，不属于 `v26.1`。

## 6. 快速恢复入口

- 面部像素：`src/lib/face.js` → `createFaceRig` / `paintFace` / `sweep`
- 场景路径：`src/world/scene.js` → `setSkin()` / `render()` 脸部段
- 回归：`scripts/eye-rig-test.mjs`
- 研究记录：`_devdocs/research/2026-12-11-eye-screens.md`
- 审计：`_devdocs/AUDIT.md` 第二十二、二十三批

## 7. 跨项目备注（TNPmeme）

- TNPmeme 克隆：`/tmp/TNPmeme`，主脸关键函数：`src/lib/skin.js` 的 `eraseIris`，`src/lib/lid.js` 的 `lidQuads` / `irisQuads`
- 2026-12-11 已处理 Lastress：TNPmeme 提交 `da5c759 fix(face): detect lash-line eye band and add Lastress preset`。
  旧 `autoDetect` 把红色刘海当虹膜，选出 `eye=8×8`，`eraseIris` 又从刘海取眼白，导致左下正面放大面板出现大片黑块。
  现改为「睫毛线 + 下一行眼白」的结构检测，Lastress 自动得到 `eye={8,13,8,2}`, `iris={10,13,1,2}`；并加了 `npm run test:eye-detect`。
- 左下正面放大图已改为整脸单次绘制，去掉左右两格中间的 12px 缝（TNPmeme `17e98db fix(layout): remove center gutter from face loupe`）。
- 已导出 Lastress 8s/1280×960/30fps 视频：`/home/user/Doubao/chats/38459753449163522/TNPmeme-Lastress-8s.mp4`。
  实时画布与导出视频同帧（t=3.2s）像素差 mean=0.65，说明预览/生成走同一个 `draw()`，不是两套渲染。

## 8. 2026-12-11 眼层落地（TNPmeme 式独立 quad）

代码提交：`2acab49 feat(face): render iris and lids as independent decal quads`；后续 `03b0171` 预览眼窝框、`07dfa2d` 面板眼带信息、`a514537` 镜像/加深、`2d5ee86` 眼皮从眼窝顶起算、`a50137f` 面板重排（当前 HEAD）。默认已回到原皮肤，不默认镜像。

- 新增 `src/lib/faceLayers.js`：`buildFaceLayers(rig,gaze,blinkL,blinkR,{mode})`
  - 虹膜：1×2 texel，直接从原始皮肤的 `u10/u13` 采样；`dx=clamp(gaze.x,-0.5,0.5)`，`dy=clamp(gaze.y*0.5,-0.275,0.275)` 做亚像素位移
  - 眼皮：纯色 quad，颜色写进 decal 贴图 `(0,0)` 一格；`home=eyeY(13)`，睁眼高度 0，闭眼压到 `vEnd=14`。不能再用 `lashY(12)`，否则睁眼也会盖住眉毛/刘海
  - 睫毛：皮肤 `y12` 的 2×1 真像素，只在 `blink>0.001` 时出现
  - z 层级：`Z_IRIS=4.530`、`Z_LID=4.531`、`Z_LASH=4.532`；必须在外胀头发壳 `4.52` 之外，不要回到 `4.03`，否则远处会被体素侧壁吃掉
- 底图：`paintFaceBase()` 只烘嘴/眉，虹膜/眨眼完全交给 decal；`paintFace()` 仅留给面板的近似预览
- GL2：`setSkin()` 同时建 `skinTex` + `decalTex`；`updateDecalLid()` 1×1；`setFaceDecalGeometry()` 独立 VAO/VBO；绘制时 `POLYGON_OFFSET_FILL(-2,-2)`，画完恢复底图
- WebGPU：`skin` + `decal` 两张纹理、`bgChar`/`bgDecal` 两个 bind group，角色 draw 后补一次 decal draw
- 面板：`WorldApp.jsx` 的“面部 / 眼动” section，按 TNPmeme 的 ①②③④ 分组：168×168 预览、视线 X/Y、闭眼 L/R、睫毛模式分段按钮、眼皮色、虹膜来源/加深；预览用底图 + 真实虹膜 sprite 合成
- 视觉验证：`/tmp/e-face.png`、`/tmp/e-gazeL.png`、`/tmp/e-blink.png`、`/tmp/face-panel.png`
- 真机 WebGPU（2026-12-12，`a50137f`）：`backendName=webgpu`；强制睁眼 `faceDecalCount=12`；默认/镜像/闭眼截图在本地 `_mccam-eyecheck`。默认已不镜像，镜像仍可手动切，UV 会水平翻转

## 9. 2026-12-12 三层脸修正（在 8 的基础上）

- 8 节的 `Z_IRIS=4.530` 已被推翻：眼层在头发壳外，眼皮会压刘海。现改为 `Z_SCLERA=4.010`、`Z_IRIS=4.020`、`Z_LID=4.030`、`Z_LASH=4.040`，脸皮在 `paintFaceBase(...,{holeEyes:true})` 挖 2×2 alpha=0 眼窝，眼白 quad 补孔。
- `faceLayers` 睁眼固定 4 个 quad（2 眼白 + 2 虹膜，24 顶点）；`irisAlign` 控制虹膜在眼窝内的静止位置，默认 0（眼窝中心）。
- 面板新增“对齐”滑杆和“写入当前关键帧”按钮（gazeX/gazeY/blinkL/blinkR → `setFace`）。
- 刘海遮挡由头发壳 4.52 自然完成；闭眼截图 `three-blink.png` 里眼皮和睫毛都在刘海下。

## 10. 2026-12-12 AtlasPicker / 间距锁定 / 手臂修正

- 当前三层 z 已改为 `Z_SCLERA=4.010`、`Z_IRIS=4.020`、`Z_LID=4.030`、`Z_LASH=4.040`；第 8 节的 4.530 是历史，不要再接回去。
- 面板顶部是 TNPmeme `AtlasPicker`：`src/components/AtlasPicker.jsx`，蓝框眼带 / 红框虹膜，拖动热更新 `scene.setFaceRects(eye, iris)`。
- 虹膜间距默认锁定；`faceStyle.irisLock=false` 时用 `faceStyle.irisGap`，几何在 `faceLayers.js` 的 `gap`，眼窝孔不跟着动。
- 手臂箱体已对齐 TNPmeme：`rarm [-8,-4]`、`larm [4,8]`、`rleg [-4,0]`、`lleg [0,4]`；不要再向内缩，否则会和 body 共面。
- 回归：`node scripts/eye-rig-test.mjs` = 33 pass；`node scripts/test-all.mjs --node` 本地 34/35（`hole-test` 依赖 ffmpeg，本地没装）。

## 11. 2026-12-12 真正复用 TNPmeme lidQuads / irisQuads

- `src/lib/tnpLid.js` 是 `TNPmeme/src/lib/lid.js` 的搬运版：`eyesOf/autoLid/autoLash/lashStrip/lidQuads/irisOffsets/irisQuads` 全部保留；唯一改动是顶点 part 从 TNPmeme 的 `1` 改成 MCCS 的 `BONE_INDEX.head`。
- `src/lib/faceLayers.js` 现在是适配器：虹膜几何 = `irisQuads`，眼皮/睫毛几何 = `lidQuads`；MCCS 只补眼白、把 UV 重映射到 64×64 decal、覆盖 z 层级、加单眼偏移。不要再把 `eyesOf`/`lidQuads` 的公式在 faceLayers 里重写一遍。
- 睁眼不画 `lidQuads` 的 lash（底图已有原睫毛），闭眼才画；这是 MCCS 与 TNPmeme 独立贴图管线的差异，不是改 TNPmeme 的几何公式。
- 当前回归：`eye-rig-test` 33 pass / 0 fail；`test-all --node` 37/38（`hole-test` 本地缺 ffmpeg）；`npm run build` 通过。
- 仍待：用户对本地 WebGPU 新版睁眼/闭眼近景验收；`eyeModel.js` 的 3D 眼珠/肌肉仍未进主路径。

## 12. 2026-12-12 删掉高光瞳孔，改回 TNPmeme 真实皮肤虹膜

- 用户明确否决“带高光的瞳孔 / 手画眼”：`face.js` 不再挖 `holeEyes`，`faceLayers.js` 不再生成眼白/瞳孔/高光 quad；`buildFaceLayers` 睁眼只输出两只 `irisQuads`，闭眼才输出 `lidQuads` 的 lid + lash。
- 眼白回到皮肤底图：`createFaceRig` 的 `eraseIris` 把虹膜列填成 `sampleSclera`；虹膜像素块放在 decal `x=4` 起（左 4..4+w-1，右 4+w..4+2w-1），`remapIris` 从 decal 块采样，不再采底图（底图已擦）。
- z 层级最终为 `Z_IRIS=4.440`、`Z_LID=4.450`、`Z_LASH=4.460`：脸面之后、头发外壳 4.52 之前，刘海会真实遮住眼皮/虹膜；`4.6` 的“能看见”是把眼层贴到头发外面，已废弃。
- `updateDecalIris` 两个后端都改成整张 64×64 decal 上传（`bytesPerRow=256`），解决小块 `writeTexture` 行对齐导致虹膜块丢失；按 `irisKey` 缓存，只在换皮肤/改选区时传一次。
- 回归：`eye-rig-test` 35 pass / 0 fail；`test-all --node` 38/39，唯一 `hole-test` 仍是本地缺 `ffmpeg`。
- 本地近景：`face-zoom.png`（睁眼，真实虹膜 1×2）、`three-blink.png`（闭眼，眼皮在刘海下）、`eye-gazeL/R.png`（左右眼动）。


## 13. 2026-12-12 动作过渡 / 拼接重叠 / WebGPU 回归（当前）

- 当前 `v26.1` HEAD：`400bbd9 docs(audit): record action crossfade and overlap stitching`；前一条 `251c357 feat(anim): crossfade action switches and overlap stitch seams`。
- 面部最终方案仍按第 12 节：真实皮肤虹膜 decal、`Z_IRIS=4.440`、`Z_LID=4.450`、`Z_LASH=4.460`；瞳孔/高光/自绘眼一律不要再加。
- 换动作：`src/lib/transition.js` 做 `blendPose/blendFace/transitionWeight`；`anim.pickAction` 在播放中保留旧动作做 0.35s 交叉淡化，暂停时硬切；`App.poseRef` 在切回待机时也锁帧计时；过渡结束由 `App.pruneTransition` 清理，不写撤销历史。
- 拼接：`joinTracks` 已改成重叠语义 —— B 的相位从追加点开始走，接缝末帧取 B 在 gap 秒的姿势，不再「A 定格 0.35s → B 第一帧」。B 在过渡段内的零散帧不落轨，接缝带宽度仍等于面板过渡秒数。
- 回归：`npm run test:node` 41/41；`transition-test` 23 pass；`stitch-test` 42 pass；`shell-anim` 86 pass；`transition-gpu` 14 pass（`out/reg-t6/transition-mid.png`）。
- WebGPU：云端无 `navigator.gpu`，真机复验仍需本地 Edge 159 / Intel Iris Xe；本地工作树 `D:\Workspace\01-Active\_mccam-eyecheck` 已快进到 `400bbd9`，但 2026-12-12 本轮切换后本地电脑离线，WebGPU 世界/动作/导出回归尚未在本轮重跑。
- 已知限制：`retimeSeam` 拉长过渡只平移后续帧，接缝末帧的 B 相位仍是旧 gap 的采样；要彻底修需在接缝上存 B 轨并重采样。BBS 的 Rhino 状态机/脚本过渡未接。
