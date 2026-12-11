# 视频抽帧：无索引视频的静默挂死

2026-12-11 · `src/lib/videoTrack.js` · 提交 `feat(track): pick seek or realtime sampling per video`

## 症状

拖一个 `MediaRecorder` 录出来的 `.webm` 进「视频动作追踪」：进度条停在 0 %，
没有报错，也没有超时。等多久都不会结束。

## 根因

抽帧原来是「逐帧 seek」这一条路：

```js
video.currentTime = t;
await new Promise((res) => video.addEventListener('seeked', res));  // 永不 resolve
```

`seeked` 事件只有在浏览器真的完成一次定位之后才发。没有索引的视频（时长头缺失、
没有 cue 表）无从定位，浏览器既不解码也不报错，就什么都不做 —— **事件永远不来，
Promise 永远 pending**。

更麻烦的是 `duration` 也是 `Infinity`，于是 `n = dur * fps` 用一个假的 20 s 去算，
帧数凭空多出来一倍，看起来像「在跑」，其实第一帧就卡住了。

这类视频在现实中很常见：手机/网页录屏、`MediaRecorder`、任何边下边播的 webm。

## 修法

**不要把「能不能 seek」当成容器格式的属性。** 同一个 `.webm`，编码器收尾有没有写
cue 决定它能不能 seek，而 `.mp4` 如果 moov 在尾部又没有 faststart 也一样。所以按
「试一次，不回话就换路」来判断。

三条改动：

1. **seek 带超时**（`SEEK_TIMEOUT = 2500`）。`seekOnce()` 超时返回 `false`，
   并把自己挂的监听器摘干净。这是止血的一刀：没有它，所有退化路径都无从谈起，
   因为连「失败」这个信号都没有。
2. **两条路，逐帧判**。`sampleSeek()` 走快路（一次 seek 一帧，比实时快一个量级），
   全程任何一帧 seek 不回话就整体返回 `null`，交给 `sampleRealtime()` 走慢路
   （`play()` + `requestAnimationFrame`，`currentTime` 走到采样点就抓一帧）。慢路
   的代价是**等真实时长** —— 20 s 的片子就是 20 s，但它是「能出结果」换来的。
3. **`duration === Infinity` 要探**（`probeDuration()`）。把 `currentTime` 甩到
   `1e101`，浏览器为了「定位」会去算总长，补上后发 `durationchange`，再回 0。
   探不到就当 0，由 `maxSeconds` 兜底。

回退链的顺序是有讲究的：`canSeek()` 先看 `seekable` 区间（`TimeRanges` 不是数组，
只能 `start(i)/end(i)`），但它会骗人（区间报了、索引没有），所以**还要真等一次
`seeked`** 才承认这条路能走。

## 怎么验

- `scripts/video-track.mjs`（26 项）：假 video 对象直接打 `canSeek` / `seekOnce` /
  `probeDuration` —— 包括「`seeked` 永不到达时 80 ms 内必须返回 `false`」，这条就是
  挂死那个 bug 的回归测试。另外强制 `mode: 'play'` 跑真 mp4，验证慢路的时刻序列
  也是单调且铺到片尾的。
- `scripts/pose-video.mjs`（10 项，新增）：真 MediaPipe + 一段真人站立的 `.mp4`
  （`scripts/fixtures/stand.mp4`，由 `stand.jpg` 用 ffmpeg 循环 2.5 s 生成，10 KB），
  **从隐藏的 file input 塞进去**，走完整 UI 路径，最后断言时间轴上出现了
  「自定义 · 视频追踪」、50 个关键帧、全程躯干不倾斜。原来只测到「照片能认出人」，
  UI 接线其实一直没验过。

## 顺带

`mirror` 参数早就有，UI 上一直没有入口。视频正面朝镜头时左右手是对的，背朝镜头
就整体反了 —— 这不是算法能猜的（除非做左右手置信度判断，BlazePose 不给），所以
做成按钮旁边的复选框，让人自己勾。

## 遗留

- 慢路在 `requestVideoFrameCallback` 可用时还能更准（解码帧时刻 vs `currentTime`），
  现在用 rAF 够用。
- 没有取消。20 s 的视频点了就得等，中途想放弃只能刷新页面。要做的话得让
  `sampleRealtime` 接受一个 `AbortSignal`，并在 UI 上把「完成」按钮换成「取消」。
