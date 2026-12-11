# 撤销栈：按手势合并，不按计时器

2026-12-11 · `src/lib/history.js` · 提交 `feat(editor): undo/redo with gesture-level history`

## 为什么是快照，不是反向操作

这个编辑器所有改动都是**不可变**的：`setChannel` / `moveKeys` / `insertKey` 每次
都产出新对象，`customRef` 一换引用，渲染循环下一帧就读到新轨道。

所以「撤销」不需要为 20 个通道各写一个反向操作 —— 存下改动前的那个对象引用就
够了。代价只是内存：一条 50 帧的轨道约 5 KB，上限 120 步约 600 KB，可以忽略。

反过来写的坏处很实际：`moveKeys` 的夹取、`insertKey` 的求值、面部 gaze 的合并
清理，每一个都要配一个精确的逆运算，漏一个就是「撤销之后轨道变形」。

## 合并靠 key，不靠 debounce

拖一帧会连着发几十次 `applyCustom`。如果每次都入栈，Ctrl+Z 一次只退一个像素。

做法是给每类操作一个 key：

| 操作 | key |
| --- | --- |
| 拖关键帧 | `'drag'` |
| 单帧时间滑杆 | `'t'` |
| 时长滑杆 | `'dur'` |
| 骨通道滑杆 | `'ch:rarm.rx'` |
| 面部滑杆 | `'face:blinkL'` |
| 插帧 / 删帧 / 导入 / 追踪 / 复制 | `null`（离散，每次都记） |

`record(h, prev, key)` 的规则：**同 key 的连续记录只保留最早那个 before**。

用 key 而不是 debounce 的原因：debounce 会把「拖一下、停 300 ms、再拖」合成
一步，而用户认为那是两步。key 只在「没有别的操作插进来」时合并，语义正好。

手势结束由 `window` 上的 `pointerup` 统一收尾（`endGesture` 把 key 清空）。
挂在 window 而不是每个控件上，是因为滑杆、轨道、按钮全都要算手势，逐个挂必然漏。

## 两个必须踩到的坑

**1. `Shift+Z` 要先判，不能先判 `Z`。**

第一版写成：

```js
if (k === 'z') undo();
else if (k === 'y' || (k === 'z' && e.shiftKey)) redo();
```

`Shift+Z` 的 `e.key` 仍然是 `'z'`，于是重做永远进不来，两次「重做」把撤销栈一路
退到最初 —— 表现是 `__track()` 变成 `null`（第一条历史就是「从没有自定义轨道
到有」）。测试里那句 `Cannot read properties of null (reading 'keys')` 就是这么来的。

**2. 撤销要能退到「根本没有自定义轨道」。**

第一次从内置动作复制副本时，before 是 `null`，不是「某个轨道」。如果 `record`
把 `null` 当成「没有历史」跳过，那么「复制副本」这一步就永远撤不掉。所以
`stack` 里允许存 `null`，`undo` 用 `{ track } | null` 这种包装返回，把「没得撤」
和「撤回到 null」分开。

## 怎么验

- `scripts/history-test.mjs`（23 项）：空栈、单步、null 起点、同 key 合并、
  手势结束分步、不同 key 分步、离散编辑打断合并、重做栈失效、连续撤销、
  上限丢最老的、**500 次 pointermove 只占一步**。
- `scripts/timeline-drag.mjs`（18 → 22）：真鼠标拖完整组之后按 Ctrl+Z，
  断言一次就退回拖动前；Ctrl+Shift+Z 回到拖动后；点 UI 上的「撤销」按钮同样生效。
  这三条一起把「键盘 → 历史栈 → 轨道 → 渲染」串起来。

调试口加了只读窗口：`window.__mccam.hist.{len,redoLen,key,undo,redo}`。无头测试
不该靠数按钮颜色去猜栈里有几步。

## 遗留

- 撤销不恢复**选择**（多选状态）。退回后 `selExtra` 被清空，只保留主动帧的
  下标（并夹到合法范围）。要恢复的话，历史条目得连 `{selKey, selExtra}` 一起存。
- 撤销不恢复播放头位置。
- 切到内置动作再切回来，历史仍然有效，但 `doUndo` 会把动作切回 `custom` ——
  这是有意的（否则撤销看得见但画面不变），只是第一次遇到会有点意外。
