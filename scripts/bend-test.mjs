/* 弯折数学单测：只测 src/lib/bend.js，不碰 GL/WebGPU。
 * 这份逻辑就是两个后端 VS 里的那段，所以它对了，GPU 上的折法才会对。
 */
import { bendVertex, BEND_SLOT, bendAffected } from '../src/lib/bend.js';
import { BONE_INDEX, BEND_POINT } from '../src/lib/charGeom.js';
import { buildCharGeometry } from '../src/lib/charGeom.js';
import { playerYawForCamera } from '../src/world/controller.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + ' ' + extra); }
};
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;

console.log('槽位');
ok('rarm → x / arm 折点', BEND_SLOT[BONE_INDEX.rarm].axis === 'x' && BEND_SLOT[BONE_INDEX.rarm].point === BEND_POINT.arm);
ok('lleg → w / leg 折点', BEND_SLOT[BONE_INDEX.lleg].axis === 'w' && BEND_SLOT[BONE_INDEX.lleg].point === BEND_POINT.leg);
ok('head 没有槽位', !BEND_SLOT[BONE_INDEX.head]);
ok('body 没有槽位', !BEND_SLOT[BONE_INDEX.body]);

console.log('基本折法');
{
  const [x, y, z] = bendVertex(0, 14, 0, BONE_INDEX.rarm, { x: Math.PI / 2 });
  ok('下半段 y=14 转 90° 落到折点正后方', near(x, 0) && near(y, 16) && near(z, -2), `got ${x},${y},${z}`);
}
{
  const [x, y, z] = bendVertex(0, 20, 0, BONE_INDEX.rarm, { x: Math.PI / 2 });
  ok('上半段 y=20 不动', x === 0 && y === 20 && z === 0);
}
{
  const [x, y, z] = bendVertex(1, BEND_POINT.arm, 3, BONE_INDEX.rarm, { x: 1.1 });
  ok('折点上的顶点不动', x === 1 && y === BEND_POINT.arm && z === 3);
}
{
  const [x, y, z] = bendVertex(-6, 3, 0, BONE_INDEX.rleg, { z: -Math.PI / 2 });
  ok('腿负角往 +z 送', near(x, -6) && near(y, 6) && near(z, 3), `got ${x},${y},${z}`);
}
{
  const [x, y, z] = bendVertex(2, 3, -1, BONE_INDEX.lleg, { w: Math.PI });
  ok('180° 下半段翻到折点上方', near(x, 2) && near(y, 9) && near(z, 1), `got ${x},${y},${z}`);
}
{
  const [x, y, z] = bendVertex(0, 14, 0, BONE_INDEX.rarm, { x: 0 });
  ok('bend=0 恒等', x === 0 && y === 14 && z === 0);
}
{
  const [x, y, z] = bendVertex(0, 12, 0, BONE_INDEX.head, { x: Math.PI / 2 });
  ok('头骨即使有 bend 值也不变形', x === 0 && y === 12 && z === 0);
}

console.log('真顶点');
{
  const base = new Uint8Array(64 * 64 * 4).fill(255);
  const verts = buildCharGeometry(base, 0.02);
  const stride = 8;
  const nArm = bendAffected(verts, stride, BONE_INDEX.rarm, { x: 0.6 });
  const nLeg = bendAffected(verts, stride, BONE_INDEX.rleg, { z: 0.6 });
  const nHead = bendAffected(verts, stride, BONE_INDEX.head, { x: 0.6 });
  ok('右臂有顶点被折', nArm > 0, `n=${nArm}`);
  ok('右臂只有下半段被折（少于该骨一半的顶点）', nArm < 700, `n=${nArm}`);
  ok('右腿有顶点被折', nLeg > 0, `n=${nLeg}`);
  ok('头骨一个顶点都不动', nHead === 0);
  /* 每骨顶点数应一致才谈得上「一半」，顺手核一下 */
  let cnt = 0;
  for (let i = 0; i < verts.length; i += stride) if (Math.round(verts[i + 6]) === BONE_INDEX.rarm) cnt++;
  ok('右臂顶点数 > 被折数', cnt > nArm, `total=${cnt} bent=${nArm}`);
  /* 折点以下必须真有行：只有上下两个顶点时，GPU 再 smoothstep 也是一条直边 */
  const rows = new Set();
  for (let i = 0; i < verts.length; i += stride) {
    if (Math.round(verts[i + 6]) === BONE_INDEX.rarm) rows.add(Math.round(verts[i + 1] * 100) / 100);
  }
  ok('右臂折点以下逐格有顶点（能弯成弧）', [12, 13, 14, 15, 16].every((y) => rows.has(y)), [...rows].sort((a, b) => a - b).join(','));
  ok('右臂细分行数明显多于盒体 2 行', rows.size >= 8, `rows=${rows.size}`);
}

console.log('朝向');
for (const az of [0, 0.35, 0.75, 1.57, -1.2, 2.9]) {
  const yaw = playerYawForCamera(az);
  /* 模型空间 0 面向 +z；镜头正前方是 (−sin az, −cos az) */
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const dot = fx * -Math.sin(az) + fz * -Math.cos(az);
  ok(`az=${az} 角色正面对齐镜头前向`, Math.abs(dot - 1) < 1e-9, `dot=${dot}`);
}

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
