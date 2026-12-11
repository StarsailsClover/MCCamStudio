# 视频追踪：可取消 + rVFC 抽帧

> 2026-12-11 · 分支 `v26.1`

## 为什么

无索引的 `MediaRecorder` 视频要走**实时播放**：20 秒的片子就要真的等 20 秒。
这段时间里按钮是禁用的、页面没有退路 —— 用户点错了文件只能等它跑完，
或者刷新页面把已经做的工作全丢掉。这不是性能问题，是「能不能用」的问题。

另外抽帧用的是 `requestAnimationFrame`：它只保证「下一帧要画了」，不保证
**视频真的推进到了下一帧**。解码跟不上时，同一帧会被取两次、时间戳却是
`currentTime` 的估值。

## 做法

- `AbortSignal` 从 `trackVideo` → `sampleVideo` → `sampleSeek` / `sampleRealtime`
  一路传下去，每个循环体开头 `checkAbort`；`sampleRealtime` 的中止发生在
  rVFC/rAF 回调里，置一个 `abortedHere` 再抛，避免「已经 resolve 了又抛」。
- 中止统一抛 `Error`，`name = 'AbortError'`。上层按名字判，不按文案判。
- UI：`vidBusy` 非空时按钮旁边出现「取消」，`vidAbortRef` 存当次的
  `AbortController`；`finally` 里只有「还是自己这一把」才清空，防止把下一次
  的 controller 抹掉。
- 抽帧优先 `requestVideoFrameCallback`：回调在**帧真的被呈现**时来，参数里
  带 `mediaTime`（这一帧的呈现时刻），直接拿它当时间戳。没有这个 API 就退回
  rAF + `currentTime`。

## 一个容易被忽略的细节

`sampleRealtime` 以前在 `video.play()` 成功后起 rAF。现在 `schedule()` 既可能
起 rAF 也可能起 rVFC，销毁时必须两条都取消（`cancelAnimationFrame` +
`cancelVideoFrameCallback`），否则中止之后回调还会来一次，往已经作废的数组里
push 一帧。

## 测试

`video-track` 26 → **32**：

- 预中止（`abort()` 在调用之前）：立刻抛 `AbortError`，`< 400 ms`，连解码都不进；
- 中途中止：推理故意拖慢 18 ms/帧，260 ms 后 abort，必须 `< 1.2 s` 抛出（片长 2 s）；
- 不忙的时候 UI 上没有「取消」按钮；
- 这个 Chromium 确实有 `requestVideoFrameCallback` —— 也就是说实时路真的走了 rVFC 分支
  （前面的「实时路取到足够帧 / 时间戳单调」断言就是在这条分支上过的）。

## 还没做的

- 中止后已经抽到的帧直接丢弃（没有「保留前 N 帧」）；
- 没有「暂停/继续」；
- 精度档 `pose_landmarker_full` 仍不可选（lite 是唯一路径）。
