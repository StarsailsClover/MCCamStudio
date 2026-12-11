/* 月相回归：取样点与贴图格子的对照。
 * 依据是 jar 里的 data/minecraft/timeline/moon.json（原样抄在下面），不是记忆：
 *   period_ticks 192000，键每 24000 tick 一个，键值即 MoonPhase 名字，顺序为
 *   full_moon, waning_gibbous, third_quarter, waning_crescent,
 *   new_moon, waxing_crescent, first_quarter, waxing_gibbous
 * 同序也用于 scripts/bake-celestial.mjs 拼 4×2 的 moon_phases.png，所以 phase 直接就是格子号。 */
//    GitHub@StarsailsClover
import { moonPhaseOf, tickFromHour } from '../src/world/env.js';
import { buildMoonQuad } from '../src/world/skymesh.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; } else { fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); }
};

const PHASES = ['full_moon', 'waning_gibbous', 'third_quarter', 'waning_crescent',
  'new_moon', 'waxing_crescent', 'first_quarter', 'waxing_gibbous'];

/* 键位：day N 的第一刻就是 phase N */
for (let d = 0; d < 8; d++) ok(`day ${d} -> ${PHASES[d]}`, moonPhaseOf(d * 24000) === d, String(moonPhaseOf(d * 24000)));
/* 一天之内不换相 */
ok('mid-day keeps the phase', moonPhaseOf(24000 + 11999) === 1);
ok('next tick turns over', moonPhaseOf(24000 + 12000) === 1 && moonPhaseOf(2 * 24000) === 2);
/* 八天一轮 */
ok('period 192000 wraps', moonPhaseOf(192000) === 0 && moonPhaseOf(192000 + 5 * 24000) === 5);
/* 负数也落在 0..7（回放负时间不至于把贴图算飞） */
ok('negative ticks stay in range', moonPhaseOf(-1) === 7 && moonPhaseOf(-192001) === 7);

/* 采样点用的是 tickFromHour：06:00 = tick 0，12:00 = 6000，00:00 = 18000 */
ok('06:00 is tick 0', tickFromHour(6) === 0);
ok('12:00 is tick 6000', tickFromHour(12) === 6000);
ok('00:00 is tick 18000', tickFromHour(0) === 18000);
ok('hour 9.5 -> full moon on day 0', moonPhaseOf(0 * 24000 + tickFromHour(9.5)) === 0);
/* day 2 06:00 -> third_quarter，day 3 -> waning_crescent（与 moon.json 的键序对齐） */
ok('day 2 06:00 -> third_quarter', moonPhaseOf(2 * 24000 + tickFromHour(6)) === 2);
ok('day 3 06:00 -> waning_crescent', moonPhaseOf(3 * 24000 + tickFromHour(6)) === 3);

/* 贴图格子：4 列 2 行，行优先；八相各占一格且不重叠。
 * 顶点 5 float 一个（pos3 + uv2），六顶点两个三角形，所以 uv 落在每组的第 3、4 位。 */
const cells = new Set();
for (let p = 0; p < 8; p++) {
  const q = buildMoonQuad(0, p);
  const us = [], vs = [];
  for (let i = 0; i < q.length; i += 5) { us.push(q[i + 3]); vs.push(q[i + 4]); }
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const cell = `${Math.round(u0 * 4)},${Math.round(v0 * 2)}`;
  ok(`phase ${p} maps to cell ${(p % 4)},${Math.floor(p / 4)}`, cell === `${p % 4},${Math.floor(p / 4)}`, cell);
  ok(`phase ${p} cell is one quarter by one half`, Math.abs(u1 - u0 - 0.25) < 1e-6 && Math.abs(v1 - v0 - 0.5) < 1e-6);
  ok(`phase ${p} has a distinct cell`, !cells.has(cell), cell);
  cells.add(cell);
}

console.log(`moon-phase-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
