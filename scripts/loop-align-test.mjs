/* 导出时长对齐整循环的单测：往上取整、正好整数倍不跳级、没有动作时原样
 * 用法：node scripts/loop-align-test.mjs
 *
 * 这个函数看着像一行 ceil，实际有两个坑：浮点（4s×3 落在 11.999999999，
 * 直接 ceil 会变成四个循环）和上限（撞到 60s 时应该收在能放下的最大整循环，
 * 而不是给个超长的片子）。
 */
import { alignToLoops } from '../src/lib/timeline.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const r = (a, b, c) => alignToLoops(a, b, c);

ok('6s / 4s 循环 → 两个循环 8s', r(6, 4).seconds === 8 && r(6, 4).loops === 2);
ok('正好一个循环不动', r(4, 4).seconds === 4 && r(4, 4).loops === 1);
ok('正好三个循环不跳到四个（浮点 epsilon）', r(12, 4).loops === 3, JSON.stringify(r(12, 4)));
ok('比一个循环还短 → 一个循环', r(1, 4).seconds === 4 && r(1, 4).loops === 1);
ok('小数循环长度也对：5s / 4.5s → 9s', r(5, 4.5).seconds === 9, JSON.stringify(r(5, 4.5)));
ok('没有动作（duration 0）原样返回', r(6, 0).seconds === 6 && r(6, 0).loops === 0);
ok('负的 duration 当没有', r(6, -1).loops === 0 && r(6, -1).seconds === 6);
ok('负数秒当 0 → 一个循环', r(-3, 4).seconds === 4);
ok('上限内正常对齐（59 / 10 → 60）', r(59, 10, 60).seconds === 60 && !r(59, 10, 60).capped);
ok('撞上限收在最大整循环并标记 capped', r(75, 10, 60).seconds === 60 && r(75, 10, 60).capped);
ok('循环长度大于上限：至少给一个循环并标记 capped', r(5, 80, 60).seconds === 80 && r(5, 80, 60).capped);
ok('返回的 seconds 最多四位小数（不再抖）', String(r(7, 3.3333).seconds).split('.')[1]?.length <= 4 || !String(r(7, 3.3333).seconds).includes('.'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
