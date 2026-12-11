# 视频动作追踪：关键点 → 六骨

日期：2026-12-11
提交：`feat(track): video mocap — keypoints to six bones`

## 分层

```
video 元素  ──抽帧──▶  canvas  ──MediaPipe──▶  33 关键点  ──poseTrack──▶  mccam-track/1
   │                                              │
   └ sampleVideo（seek 到 t、逐帧 drawImage）      └ poseFromLandmarks（纯函数）
```

拆成两层的理由只有一个：**中间那一层必须是可注入的**。真 MediaPipe 要拉 20 MB 的 WASM，
放进无头回归里既慢又脆；而「视频解码 → 时间戳 → 轨道」这段胶水又非测不可。所以
`sampleVideo(video, { infer })` 的 `infer` 是参数，测试塞一个假推理进去，整条链路照样跑。

## 姿态反推（poseTrack.js）

对每个肢体段取方向向量，用「把静止方向转到目标方向的最小旋转」（四元数，`rotBetween`）
得到旋转矩阵，再走 `bvh.js` 的 `eulerFromM3` 分解成 `Rz·Ry·Rx`——**和 BVH 导入共用同一份
欧拉约定**，两边算出来的角度可以直接互换。

父子关系按骨架来：手臂挂躯干，所以要先乘 `bodyInv`；腿挂根，直接用。

**bend**：两段夹角 `acos(dot(upper, fore))`，伸直为 0、弯 90° 为 1.57，和编辑器里 bend 滑杆
同量纲。符号看弯曲朝向——`bend > 0` 是向后折（膝），`< 0` 是向前折（肘）。侧向弯曲时
z 分量接近 0、符号会跳，这时退回按解剖学的默认方向。

## 四个坑

**1. BlazePose 的世界坐标原点在髋，没有上下起伏。**
第一版想用 `hip.y` 推 `ty`，算出来永远是 0——人被蹲下去，髋还是 `(0,0,0)`。绝对位移在这套
坐标里根本不存在。用归一化坐标去推又会被相机移动带跑，比不做更糟。**直接不产出 `ty`**，
升降留给用户在时间轴上自己加，代码里也写死了这句注释。

**2. 模型必须本地化，WASM 不能。**
`storage.googleapis.com` 大陆不可达 → 模型进 `public/models/`（5.7 MB）。
WASM 两套（SIMD / 非 SIMD）加起来 18.7 MB，进 git 太重 → 留在 CDN。
但 jsdelivr 在云端 CI 上时通时不通（同一份代码两次跑一次成功一次 `Failed to fetch`），
所以源做成数组，unpkg 在前、jsdelivr 在后。

**3. `opts.fps` 一度同时是抽帧率和轨道帧率。**
结果 20 fps 的轨道变成了 12 fps，时间轴吸附网格（0.05 s）对不上。拆成 `fps`（抽帧）和
`keyFps`（轨道，固定 20）。

**4. 低通的「上一帧没有这个通道」不能回落到 target。**
`smooth()` 里 `from = a[ch] ?? target` 会让新出现的通道第一帧就跳到位，低通等于没做。
应该是 `?? 0`——上一帧没有这个通道，意味着那时它是 0。

## 验证

- `scripts/pose-track-test.mjs`（22 条，纯 node）— 合成关键点：站直零旋转、前平举 `rx=-π/2`、
  侧平举、屈肘 `bend=-π/2`、屈膝 `bend>0`、前倾 30°、丢帧保持、`alpha` 越大越跟手、
  `rotBetween` 的反平行分支
- `scripts/video-track.mjs`（11 条，浏览器 + 假推理）— 用 `ffmpeg` 生成的 2 秒 mp4，
  抽 24 帧、时间戳落点、轨道按 20 fps 铺满、手臂从垂到抬是渐变的
- `scripts/pose-real.mjs`（9 条，浏览器 + 真 MediaPipe + 真人照片）— 引擎拉起（WASM + 模型）、
  33 点、肩髋可信度、肩在髋上方（验证 y 轴方向）、关键点能反推出姿势、站直不倾斜、
  手臂垂下不抬臂、没有离谱屈曲

第三条是真正有说服力的那条：**一张真人照片 → 33 点 → 六骨，躯干几乎零转角**。
