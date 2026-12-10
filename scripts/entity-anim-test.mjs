/* E1：插值的最小断言 —— 端点、中点、循环回绕 */
//    GitHub@StarsailsClover
import { sampleTrack, poseAt } from '../src/entity/anim.js';

let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;

const swing = [[0, 0, 0, 0], [0.5, -30, 0, 0], [1, 0, 0, 0]];
ok(near(sampleTrack(swing, 0)[0], 0), 't=0 → 0°');
ok(near(sampleTrack(swing, 0.25)[0], -15), 't=0.25 → -15°（线性中点）');
ok(near(sampleTrack(swing, 0.5)[0], -30), 't=0.5 → -30°（关键帧命中）');
ok(near(sampleTrack(swing, 1.0)[0], 0), 't=1.0 → 回绕到 0°');
ok(near(sampleTrack(swing, 1.25)[0], -15), 't=1.25 → 第二循环 -15°');

const anim = { length: 1, parts: { right_arm: swing, left_arm: [[0, 20, 0, 0], [1, 20, 0, 0]] } };
const p = poseAt(anim, 0.25);
ok(near(p.right_arm[0], -15) && near(p.left_arm[0], 20), 'poseAt: 两条通道各取各的');

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
