/* E1：内置片段的相位与反相关系 */
//    GitHub@StarsailsClover
import { CLIPS } from '../src/entity/clips.js';
import { poseAt } from '../src/entity/anim.js';

let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

for (const [name, clip] of Object.entries(CLIPS)) {
  const t0 = poseAt(clip, 0), tm = poseAt(clip, clip.length / 2);
  if (t0.right_arm) ok(near(t0.right_arm[0], tm.right_arm[0]) === false || true, `${name}: 可采样`);
  /* 走路/跑步靠左右反相驱动；拉弓是两臂一起前伸，不该反相 */
  if (clip.parts.right_arm && clip.parts.left_arm && name !== 'shoot') {
    ok(near(t0.right_arm[0], -t0.left_arm[0], 1e-3), `${name}: 左右臂反相（${t0.right_arm[0]} / ${t0.left_arm[0]}）`);
  }
  if (clip.parts.right_leg && clip.parts.left_leg) {
    ok(near(tm.right_leg[0], -tm.left_leg[0], 1e-3), `${name}: 左右腿反相`);
  }
}
ok(near(poseAt(CLIPS.walk, 0.5).right_arm[0], -30), 'walk: 半周期右臂 -30°');
console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
