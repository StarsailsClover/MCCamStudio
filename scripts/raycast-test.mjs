//    GitHub@StarsailsClover
import { pick, REACH_SURVIVAL } from '../src/world/raycast.js';
let pass = 0, fail = 0;
const ok = (n, c, e = '') => { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + e); } };
const w = { occludesAt: (x, y, z) => y <= 63 || (z === 3 && x >= 0 && x <= 3 && y >= 64 && y <= 65) };

ok('down hits the floor top', JSON.stringify(pick(w, [0.5, 64.6, 0.5], [0, -1, 0]).block) === '[0,63,0]');
ok('face points up', String(pick(w, [0.5, 64.6, 0.5], [0, -1, 0]).face) === '0,1,0');
ok('up hits nothing', pick(w, [0.5, 64.6, 0.5], [0, 1, 0]) === null);
ok('forward hits the wall face at z=3', JSON.stringify(pick(w, [0.5, 64.6, 0.5], [0, 0, 1]).block) === '[0,64,3]');
ok('face points back at the eye', String(pick(w, [0.5, 64.6, 0.5], [0, 0, 1]).face) === '0,0,-1');
ok('reach stops short at 2.5', pick(w, [0.5, 64.6, 0.5], [0, 0, 1], 2.0) === null);
ok('straight shot hits the wall', pick(w, [0.5, 64.6, 0.5], [0, 0, 1]).block[2] === 3);
/* 起点在方块里 */
ok('starts inside a block', pick(w, [0.5, 63.5, 0.5], [0, 0, 1]).t === 0);
/* 沿 -x 方向也能命中 z=3 那面墙的边缘格：走一步先到 z=3 再往 x 走 */
ok('diagonal hits the wall too', pick(w, [0.5, 64.6, 0.5], [0.6, 0, 0.8]).block[2] === 3);
ok('diagonal keeps the hit inside the reach', pick(w, [0.5, 64.6, 0.5], [0.6, 0, 0.8]).t <= REACH_SURVIVAL);
console.log(`raycast-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
