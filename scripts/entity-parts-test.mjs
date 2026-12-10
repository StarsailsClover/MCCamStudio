/* E0：人形骨架表必须和原版常量对得上，且每个盒子的 UV 都能展开 */
//    GitHub@StarsailsClover
import { HUMANOID, boxOf, texOf } from '../src/entity/parts.js';
import { boxUV } from '../src/entity/boxUV.js';

let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };

const want = {
  head: [0, 0, -4, -8, -4, 8, 8, 8, 0, 0, 0],
  hat: [32, 0, -4, -8, -4, 8, 8, 8, 0, 0, 0],
  body: [16, 16, -4, 0, -2, 8, 12, 4, 0, 0, 0],
  right_arm: [40, 16, -3, -2, -2, 4, 12, 4, -5, 2, 0],
  left_arm: [40, 16, -1, -2, -2, 4, 12, 4, 5, 2, 0],
  right_leg: [0, 16, -2, 0, -2, 4, 12, 4, -1.9, 12, 0],
  left_leg: [0, 16, -2, 0, -2, 4, 12, 4, 1.9, 12, 0],
};

for (const p of HUMANOID) {
  const w = want[p.name];
  const got = [...p.tex, ...p.box, ...p.pose];
  ok(w && got.every((v, i) => Math.abs(v - w[i]) < 1e-6), `${p.name}: tex/box/pose 与原版常量一致`);
  const r = boxUV({ ...texOf(p), ...boxOf(p) });
  const face = r.north;
  ok(face[2] <= 64 && face[3] <= 64, `${p.name}: north UV ${face.join(',')}`);
}
ok(HUMANOID.length === 7, `人形骨架 7 个 part（含 hat）`);
console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
