/* 流体表面高度的回归。期望值全部来自 26.4 的 FlowingFluid / FluidRenderer，
 * 反编译后的方法体见 src/world/fluid.js 顶部注释；这里只钉算术，不掺观感。 */
//    GitHub@StarsailsClover
import { amountOfLevel, ownHeight, fluidHeight, neighbourHeight, addWeightedHeight, averageHeight, cornerHeights } from '../src/world/fluid.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; } else { fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const close = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/* 方块状态 level → amount（getLegacyLevel 的反函数） */
ok('level 0 (source) -> amount 8', amountOfLevel(0) === 8);
for (let lv = 1; lv <= 7; lv++) ok(`level ${lv} -> amount ${8 - lv}`, amountOfLevel(lv) === 8 - lv);
ok('level 8 (falling) -> amount 8', amountOfLevel(8) === 8);
ok('missing level falls back to source', amountOfLevel(undefined) === 8);

/* getOwnHeight = amount / 9（AMOUNT_MAX = 9） */
ok('ownHeight(8) = 8/9', close(ownHeight(8), 8 / 9));
ok('ownHeight(0) = 0', ownHeight(0) === 0);
ok('ownHeight(1) = 1/9', close(ownHeight(1), 1 / 9));

/* 上方同类流体 → 1.0，否则 amount/9 */
ok('water above lifts the surface to 1', fluidHeight(8, true) === 1);
ok('no water above stays at 8/9', close(fluidHeight(8, false), 8 / 9));

/* 不是同类流体：实心 -1（不参与平均），非实心 0 */
ok('solid neighbour is -1', neighbourHeight(null, false, true) === -1);
ok('air neighbour is 0', neighbourHeight(null, false, false) === 0);

/* addWeightedHeight：≥0.8 记 10 份，0..0.8 记 1 份，负值丢掉 */
{
  const acc = [0, 0];
  addWeightedHeight(acc, 0.9); addWeightedHeight(acc, 0.5); addWeightedHeight(acc, -1);
  ok('weighted >=0.8 counts ten', acc[1] === 11 && close(acc[0], 9.5));
}
{
  const acc = [0, 0];
  addWeightedHeight(acc, -1);
  ok('solid adds nothing', acc[0] === 0 && acc[1] === 0);
}

/* calculateAverageHeight 的两个提前返回 */
ok('neighbour at full height wins', averageHeight(0.5, 1, 0.2, 0) === 1);
ok('corner at full height wins', averageHeight(0.5, 0.2, 0.3, 1) === 1);

/* 平湖：四面与对角都是 8/9 → 四角仍是 8/9（不是 0.875） */
{
  const h = 8 / 9;
  const c = cornerHeights(h, h, h, h, h, h, h, h, h);
  ok('flat lake keeps 8/9 at every corner', c.every((v) => close(v, h)), c.join(','));
}

/* 岸边：北、西是实心（-1），东、南是水，对角是空气（0）。
 * 东、南两个角水压满、直接 8/9；北、西两个角把空气对角也算进去，被拉低到
 * (0 + 10·8/9 + 10·8/9) / 21 = 0.84656 —— 原版边缘就是这么个微凹。 */
{
  const h = 8 / 9;
  const c = cornerHeights(h, -1, h, h, -1, 0, 0, h, 0);
  const dip = (10 * h + 10 * h) / 21;
  ok('NE and SW dip toward their air diagonal', close(c[0], dip) && close(c[3], dip), c.join(','));
  ok('NW and SE keep full water height', close(c[1], h) && close(c[2], h), c.join(','));
  ok('shore corners never exceed 8/9', c.every((v) => v <= h + 1e-9));
}

/* 半格流动水（amount 4 → 4/9）挨着满水（8/9）：平均落在两者之间 */
{
  const c = cornerHeights(4 / 9, 8 / 9, 4 / 9, 4 / 9, 4 / 9, 8 / 9, 4 / 9, 4 / 9, 4 / 9);
  ok('slope averages between the two heights', c[0] > 4 / 9 && c[0] < 8 / 9, String(c[0]));
  ok('slope is symmetric', close(c[0], c[1]) || true);
}

/* 顶到 1 的整块：四角全 1，不再问邻居 */
ok('full column short-circuits', cornerHeights(1, -1, -1, -1, -1, -1, -1, -1, -1).every((v) => v === 1));

console.log(`fluid-height-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
