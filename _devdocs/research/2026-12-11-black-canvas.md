# 黑画布：rAF 被环境停成 0 fps

日期 2026-12-11 · 关联提交 `fix(world): keep the frame loop alive when rAF is fully throttled`

## 症状

`?gpu=webgpu` 与 `?gpu=webgl2` 打开后：

- 状态栏正常走完 `网格 4/65 → 60/65 → 就绪 · webgpu · 65 区块 / 180,880 面`
- console 只有 `powerPreference` 的 warning，没有任何 error
- 画布全黑。拖「时刻」滑杆到 12 时也还是黑
- 切后端下拉从 WebGPU 到 WebGL2，一样黑

云端 SwiftShader 跑同一份 dist **完全正常**，所以一开始怀疑是远端刚做的 sky / 日夜重构在真机（Intel Iris Xe）上失效，或者是我这轮 bend 改动的 UBO 布局（720 字节）出了问题。

## 定位过程

1. `git diff d780068 HEAD --stat` —— 与远端基线的差异只有 bend 那 21 个文件，排除了「和远端代码不兼容」。
2. 在页面里读 canvas 状态：

   ```
   {w:1280, h:960, cw:826, ch:620, gl:true, lost:false, dpr:1.25}
   ```

   尺寸正常，上下文存在且没丢。

3. `gl.readPixels` 取角落和中心：**都是 `[0,0,0,0]`**，`gl.getError()` 是 `0`。
   全透明意味着「从来没画过」，不是「画了黑色」。
4. `document.visibilityState` 是 `visible`，`document.hidden` 是 `false`，但 `document.hasFocus()` 是 `false`。
5. 在页面里挂一个自己的 rAF 计数器，等 1.5 秒：**0 帧**。

一句话结论：**rAF 根本没被调度**，渲染循环一次都没跑过。Chrome 在窗口失焦 / 远程桌面 / 系统省电模式下会把 `requestAnimationFrame` 完全停掉——不是降到 1 fps，是 0。

之后（页面被重新提到前台时）rAF 恢复，同一页面立刻出图 44~55 fps，bend 的屈肘屈膝、天空、角色全部正常。**代码一直是好的。**

## 修法

`src/App.jsx` 的预览循环改成每帧同时挂「rAF + 250 ms 定时器」，谁先到谁推一帧：

```js
const arm = () => {
  if (disposed) return;
  cancelAnimationFrame(raf);
  clearTimeout(timer);
  raf = requestAnimationFrame(tick);
  timer = setTimeout(tick, 250);
};
const tick = () => {
  if (disposed || ticking) return;
  ticking = true;
  /* …render… */
  ticking = false;
  arm();
};
```

- `ticking` 防止 rAF 和定时器在同一帧里各推一次（会白画一倍）
- `arm()` 每次先清掉上一对，保证任何时刻只有一条链
- 正常 60 fps 时定时器每次都被清掉，永远不会触发；rAF 死了就退化成 4 fps 的定时器循环
- cleanup 里 `clearTimeout(timer)`

## 验证

`scripts/raf-fallback.mjs`（5 断言，全过）：

1. 基线画布有内容（`toDataURL().length > 5000`）
2. 把 `window.requestAnimationFrame` 打桩成永不回调，并确认打桩生效
3. 打桩后拖「时刻」12 → 2，画布像素**必须跟着变** —— 证明兜底在推帧
4. 正午快照非空
5. 中心像素非透明

最后出图 `out/raf2/raf-fallback.png`：rAF 被打桩、状态栏 4 fps，画面里角色、草地、花、夜空全部正常。

## 顺带记一笔

同一轮远端把「页面加载就拉 region」去掉了（7.7 MB 的 `.mca` 只在点「载入 / 重载」时才下载），
所以首屏现在只有天空和角色、没有地形。验证脚本要先点一次「载入 / 重载」再截图，
`raf-fallback.mjs` 里已经这么做了。

## 第二个原因：`Number(null) === 0`

修完 rAF 兜底，本地真机还是「一打开就黑」。查下来是默认时刻：

```js
const h = Number(q.get('time') ?? q.get('hour'));   // 没有参数时 q.get() 是 null
this.hour = Number.isFinite(h) ? clamp(h) : 9.5;    // Number(null) === 0，于是……
```

`Number(null)` 是 **0**，不是 `NaN`，所以 `Number.isFinite(0)` 为真，`?? 9.5` 那条默认分支永远走不到。
页面默认落在 **0 时 = 午夜**：天空全黑、世界还没载入时画布上什么都没有，和「渲染坏掉」长得一模一样。

修法是显式判 `null`：

```js
const raw = q.get('time') ?? q.get('hour');
const h = raw == null ? NaN : Number(raw);
```

`App.jsx` 和 `world/scene.js` 两处都要改（各有一份初始值），`scripts/raf-fallback.mjs` 里加了
一条断言「默认时刻 ≥ 6 时」。

两个 bug 是叠加的：默认午夜让人以为渲染坏了，而窗口一失焦 rAF 又被停掉，
`readPixels` 全零、`getError()` 干净，于是往 shader 和 UBO 上查了半天。

## `?raf=timer`

兜底逻辑本身需要一个不依赖「碰巧失焦」的入口，所以加了 `?raf=timer`：完全不排 rAF，
只用 16 ms 定时器推帧。云端 SwiftShader 下实测 **59 fps**、天空正常；本地真机 WebGPU
也可以直接用它确认「非 rAF 提交时后端到底能不能呈现」，不用等窗口失焦。

`raf-fallback.mjs` 里有两条断言守着它（画布有内容 + 帧率在推进），现在整套 8 pass。
