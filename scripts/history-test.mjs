/* history.js 的单测：撤销栈的骨架，不碰浏览器
 * 用法：node scripts/history-test.mjs
 */
import { createHistory, record, endGesture, undo, redo, canUndo, canRedo, HISTORY_LIMIT } from '../src/lib/history.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
};

/* 轨道用最小的可辨识对象：{ id } 就够，撤销栈不认轨道结构 */
const T = (id) => ({ id, keys: [] });

let h = createHistory();
ok('空栈不能撤销/重做', !canUndo(h) && !canRedo(h));
ok('空栈 undo 返回 null', undo(h, T(9)) === null);
ok('空栈 redo 返回 null', redo(h, T(9)) === null);

/* 一次独立编辑：记一步 */
h = createHistory();
record(h, T(1), null);
ok('记一步后能撤销', canUndo(h) && h.stack.length === 1);
const u1 = undo(h, T(2));
ok('撤销回到改动前', u1 && u1.track.id === 1, JSON.stringify(u1));
ok('撤销后能重做', canRedo(h));
const r1 = redo(h, T(1));
ok('重做回到撤销前', r1 && r1.track.id === 2, JSON.stringify(r1));
ok('重做用光后又不能重做', !canRedo(h));
ok('第一步的 before 是 null 也能撤销（回到没有自定义轨道）', (() => {
  const g = createHistory();
  record(g, null, null);
  const u = undo(g, T(5));
  return u && u.track === null;
})());

/* 手势合并：同 key 的连续记录只留最早那个 before */
h = createHistory();
record(h, T(1), 'drag');
record(h, T(2), 'drag');
record(h, T(3), 'drag');
ok('同 key 连发只占一步', h.stack.length === 1, String(h.stack.length));
const u2 = undo(h, T(4));
ok('合并后撤销回到手势开始前（不是上一帧）', u2 && u2.track.id === 1, JSON.stringify(u2));

h = createHistory();
record(h, T(1), 'drag');
endGesture(h);
record(h, T(2), 'drag');
ok('手势结束后同 key 算新的一步', h.stack.length === 2, String(h.stack.length));

/* key 变了就该分步：拖一下滑杆、再拖另一个滑杆 */
h = createHistory();
record(h, T(1), 'ch:rarm.rx');
record(h, T(2), 'ch:rarm.ry');
ok('不同 key 分步', h.stack.length === 2);
h = createHistory();
record(h, T(1), 'ch:rarm.rx');
record(h, T(2), null);
ok('离散编辑打断合并', h.stack.length === 2);

/* 新改动让重做失效 */
h = createHistory();
record(h, T(1), null);
record(h, T(2), null);
undo(h, T(3));
ok('撤销后可以重做', canRedo(h));
record(h, T(9), null);
ok('新改动清空重做栈', !canRedo(h));

/* 撤销不会改动历史之外的东西；连续撤销到最后再撤返回 null */
h = createHistory();
record(h, T(1), null);
record(h, T(2), null);
const a = undo(h, T(3));
const b = undo(h, a.track);
ok('连续撤销两次', a.track.id === 2 && b.track.id === 1, `${a?.track.id} ${b?.track.id}`);
ok('撤到底再撤返回 null', undo(h, b.track) === null);

/* 上限：超了就丢最老的 */
h = createHistory(3);
for (let i = 0; i < 6; i++) record(h, T(i), null);
ok('栈长不超过上限', h.stack.length === 3, String(h.stack.length));
ok('丢的是最老的那几条', h.stack[0].track.id === 3, JSON.stringify(h.stack.map((e) => e.track.id)));
ok('默认上限是 120', HISTORY_LIMIT === 120);

/* 同一步重复记录不会让栈无限长（这是拖动时真正会发生的） */
h = createHistory();
for (let i = 0; i < 500; i++) record(h, T(i), 'drag');
ok('500 次 pointermove 只占一步', h.stack.length === 1, String(h.stack.length));

/* 撤销取回的正是记录时刻的那个引用，不是复制品 */
h = createHistory();
const before = T(7);
record(h, before, null);
ok('撤销取回的就是记录时的那个对象', undo(h, T(8)).track === before);

console.log(`\nhistory: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
