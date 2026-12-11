/* 头颅方块实体模型：静态几何/UV 回归
 * 26.4 SkullModel 6 面，DragonHeadModel 42 面；模型必须在 0..16 方块空间内。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { skullFor } from '../src/item/skulls.js';

const bounds = (faces) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const f of faces) for (const c of f.corners) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], c[i]); hi[i] = Math.max(hi[i], c[i]);
  }
  return { lo, hi };
};

const skeleton = skullFor('minecraft:skeleton_skull');
assert.ok(skeleton, 'skeleton_skull 未注册');
assert.equal(skeleton.faces.length, 6);
assert.equal(skullFor('minecraft:skeleton_wall_skull').faces.length, 6);
const sb = bounds(skeleton.faces);
assert.ok(sb.lo[0] >= 3.99 && sb.hi[0] <= 12.01, '骷髅头 x 未居中');
assert.ok(sb.lo[1] >= -0.01 && sb.hi[1] <= 8.01, '骷髅头 y 未落在 0..8');
assert.ok(sb.lo[2] >= 3.99 && sb.hi[2] <= 12.01, '骷髅头 z 未居中');
assert.ok(skeleton.faces.every((f) => f.uvs?.length === 4), '骷髅头缺少逐角点 UV');

const dragon = skullFor('minecraft:dragon_head');
assert.ok(dragon, 'dragon_head 未注册');
assert.equal(dragon.faces.length, 42);
assert.equal(skullFor('minecraft:dragon_wall_head').faces.length, 42);
const db = bounds(dragon.faces);
for (let i = 0; i < 3; i++) {
  assert.ok(db.lo[i] >= -0.01 && db.hi[i] <= 16.01, `龙首轴 ${i} 超出 16³`);
}
assert.ok(Math.abs((db.lo[0] + db.hi[0]) / 2 - 8) < 0.01, '龙首 x 未居中');
assert.ok(Math.abs((db.lo[2] + db.hi[2]) / 2 - 8) < 0.01, '龙首 z 未居中');
assert.ok(dragon.faces.every((f) => f.uvs?.length === 4), '龙首缺少逐角点 UV');

for (const f of ['skull_skeleton.png', 'skull_dragon.png']) {
  const p = `public/entity/${f}`;
  assert.ok(fs.existsSync(p), `${p} 缺失`);
  const b = fs.readFileSync(p);
  assert.equal(b.toString('ascii', 1, 4), 'PNG', `${p} 不是 PNG`);
}

console.log('skull models: skeleton 6 面 / dragon 42 面 · 0..16 方块空间 · UV 完整');
