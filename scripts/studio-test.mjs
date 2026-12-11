/* studio-test —— 摄影棚地面的纯几何断言，不开浏览器 */
import { buildStudio } from '../src/lib/studio.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };

const y = 64, cx = 0.5, cz = 0.5;
const g = buildStudio(cx, cz, y);

ok('顶点是 pos3+col4 的整数倍', g.length % 7 === 0, 'len=' + g.length);
ok('三角形数量够铺满', g.length / 7 / 3 > 500, 'tris=' + g.length / 7 / 3);

const YS = new Set();
const COLORS = new Set();
let aMin = 1, aMax = 0, badY = 0, badA = 0;
for (let i = 0; i < g.length; i += 7) {
  const yy = g[i + 1];
  YS.add(+yy.toFixed(4));
  /* 存进 Float32Array 会丢精度，容差按 1e-4 给 */
  if (Math.abs(yy - (y - 0.001)) > 1e-4 && Math.abs(yy - (y + 0.003)) > 1e-4) badY++;
  const a = g[i + 6];
  aMin = Math.min(aMin, a); aMax = Math.max(aMax, a);
  if (a < -1e-6 || a > 1 + 1e-6) badA++;
  COLORS.add(`${g[i + 3].toFixed(3)},${g[i + 4].toFixed(3)},${g[i + 5].toFixed(3)}`);
}

ok('只有地面层和网格层两个高度', badY === 0 && YS.size === 2, JSON.stringify([...YS]));
ok('分层不重合（不会 z-fighting）', Math.abs((y + 0.003) - (y - 0.001)) > 0.002);
ok('alpha 都落在 [0,1]', badA === 0);
ok('中心不透明', aMax === 1, 'max=' + aMax);
ok('最外圈完全淡出', aMin === 0, 'min=' + aMin);

/* 中轴两条线应该是强调色的蓝，普通网格是灰 */
const axis = [...COLORS].filter((c) => c.startsWith('0.420,0.560,0.930'));
ok('中轴用强调色', axis.length === 1, JSON.stringify(axis));
ok('普通网格是中性灰', [...COLORS].some((c) => c.startsWith('0.205,0.228')));

/* 地板铺到 ±120：找一个 x 接近 -120 的顶点 */
let minX = Infinity, maxX = -Infinity;
for (let i = 0; i < g.length; i += 7) { minX = Math.min(minX, g[i]); maxX = Math.max(maxX, g[i]); }
ok('地板铺到 120 格以外', minX <= cx - 118 && maxX >= cx + 118, `x ∈ [${minX}, ${maxX}]`);

/* 同一位置挪动角色，几何应该整体跟着走 */
const g2 = buildStudio(8.5, cz, y);
const minX2 = (() => { let m = Infinity; for (let i = 0; i < g2.length; i += 7) m = Math.min(m, g2[i]); return m; })();
ok('跟着角色平移', Math.abs(minX2 - minX - 8) < 0.01, `dx=${(minX2 - minX).toFixed(3)}`);

console.log(`\nstudio-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
