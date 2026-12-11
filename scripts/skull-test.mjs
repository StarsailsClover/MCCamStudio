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

for (const id of [
  'skeleton_skull', 'wither_skeleton_skull', 'zombie_head', 'creeper_head',
  'skeleton_wall_skull', 'wither_skeleton_wall_skull', 'zombie_wall_head', 'creeper_wall_head',
  'player_head', 'player_wall_head',
]) {
  assert.equal(skullFor('minecraft:' + id)?.faces.length, 6, `${id} 不是 6 面 SkullModel`);
}

const skeleton = skullFor('minecraft:skeleton_skull');
assert.ok(skeleton, 'skeleton_skull 未注册');
assert.equal(skeleton.faces.length, 6);
assert.equal(skullFor('minecraft:skeleton_wall_skull').faces.length, 6);
const sb = bounds(skeleton.faces);
assert.ok(sb.lo[0] >= 3.99 && sb.hi[0] <= 12.01, '骷髅头 x 未居中');
assert.ok(sb.lo[1] >= -0.01 && sb.hi[1] <= 8.01, '骷髅头 y 未落在 0..8');
assert.ok(sb.lo[2] >= 3.99 && sb.hi[2] <= 12.01, '骷髅头 z 未居中');
assert.ok(skeleton.faces.every((f) => f.uvs?.length === 4), '骷髅头缺少逐角点 UV');
const skullWall = skullFor('minecraft:skeleton_wall_skull');
const wb = bounds(skullWall.faces);
assert.ok(wb.lo[1] >= 3.99 && wb.hi[1] <= 12.01, '墙挂骷髅头 y 未抬到 4..12');
assert.ok(wb.lo[2] >= 7.99 && wb.hi[2] <= 16.01, '墙挂骷髅头 z 未贴到墙面');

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
/* 地面旋转 4 档 = 90°，深度轴换到 x 轴；证明状态变换真的生效，不是只改标签 */
const turned = skullFor('minecraft:dragon_head', { rotation: 4 });
const rb = bounds(turned.faces);
assert.ok(rb.lo[0] >= -0.01 && rb.hi[0] <= 16.01, '龙首 90° 旋转后 x 超出方块');
assert.ok(rb.lo[2] > 3 && rb.hi[2] < 13, '龙首 90° 旋转后 z 深度没有换轴');
const dragonWall = skullFor('minecraft:dragon_wall_head');
const dw = bounds(dragonWall.faces);
assert.ok(dw.lo[1] >= 3.99 && dw.lo[1] <= 4.01, '墙挂龙首 y 未抬到 4');

/* PiglinHeadModel：头 10×8×8 + 鼻 + 2 獠牙 + 2 耳 = 6 盒 × 6 面；
 * 耳朵是 head 的子骨，静态 ±30° 必须已经烘进几何（z 范围会比头宽）。 */
for (const id of ['piglin_head', 'piglin_wall_head']) {
  const p = skullFor('minecraft:' + id);
  assert.ok(p, `${id} 未注册`);
  assert.equal(p.faces.length, 36, `${id} 不是 6 盒 × 6 面`);
  assert.ok(p.faces.every((f) => f.uvs?.length === 4), `${id} 缺少逐角点 UV`);
}
const pig = skullFor('minecraft:piglin_head');
const pb = bounds(pig.faces);
assert.ok(pb.lo[0] < 1 && pb.hi[0] > 15, '猪灵头没有按 10 texel 宽居中');
assert.ok(pb.lo[1] >= -0.01 && pb.hi[1] <= 8.01, '猪灵头 y 未落在 0..8');
assert.ok(pb.lo[0] < 1 && pb.hi[0] > 15, '猪灵耳没有形成外扩轮廓');

for (const f of ['skull_skeleton.png', 'skull_dragon.png', 'piglin.png', 'player_steve.png']) {
  const p = `public/entity/${f}`;
  assert.ok(fs.existsSync(p), `${p} 缺失`);
  const b = fs.readFileSync(p);
  assert.equal(b.toString('ascii', 1, 4), 'PNG', `${p} 不是 PNG`);
}

console.log('skull models: skeleton 6 面 / dragon 42 面 · 0..16 方块空间 · UV 完整');
