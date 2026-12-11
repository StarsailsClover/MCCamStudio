/* 右手掌（rhand）：第 7 根骨
 *
 * 它和别的骨不一样的地方只有一条：臂的下半段是顶点着色器绕折点折的，
 * 手掌是另一块几何，必须把同一个折角乘进自己的矩阵，否则一弯肘手掌就留在原地。
 * 这里用一份独立的「折点旋转」实现去对拍，而不是读 pose.js 里的中间量。
 */
import { BONES, BONE_COUNT, BONE_INDEX, buildCharGeometry, BEND_POINT } from '../src/lib/charGeom.js';
import { PIVOT, PARENT, restPose, buildBoneMatrices, normalizePose } from '../src/lib/pose.js';

let pass = 0, fail = 0;
/* 这个文件里条件在前、说明在后，本地包一层 */
const ok = (c, n, extra = '') => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (extra ? '  ' + extra : '')); } };
const near = (a, b, eps = 1e-5) => Math.abs(a - b) <= eps;
const near3 = (a, b, eps = 1e-5) => a.length === b.length && a.every((v, i) => near(v, b[i], eps));

/* ── 骨表 ── */
console.log('骨表');
ok(BONE_COUNT === 7, '现在是 7 根骨（加了右手掌）', String(BONE_COUNT));
ok(BONE_INDEX.rhand === 6, '手掌排在最后，前面六根的索引没动（着色器里的常量不用改）');
ok(BONES.includes('rhand'), 'BONES 里有 rhand');
ok(PARENT.rhand === 'rarm', '手掌挂在右臂上');
ok(JSON.stringify(PIVOT.rhand) === '[-5,12,0]', '枢轴在腕口（肩线 x=-5、臂盒底 y=12）');

/* ── 几何 ── */
console.log('几何');
{
  const skin = new Uint8Array(64 * 64 * 4).fill(255);
  const g = buildCharGeometry(skin, false, ['rhand']);
  ok(g.length > 0, '只构手掌也有顶点');
  /* 8 float 一顶点：pos.xyz, uv.xy, shade, part, overlay */
  let minY = 1e9, maxY = -1e9, badBone = 0, uniqUV = new Set(), n = 0;
  for (let i = 0; i < g.length; i += 8) {
    n++;
    const y = g[i + 1], bone = g[i + 6];
    if (bone !== 6) badBone++;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    uniqUV.add(g[i + 3].toFixed(4) + ',' + g[i + 4].toFixed(4));
  }
  ok(badBone === 0, '所有顶点的骨号都是 6', String(badBone));
  ok(near(minY, 9) && near(maxY, 12), '高度落在腕口到掌心（9..12）', `${minY}..${maxY}`);
  ok(uniqUV.size > 1, 'UV 不是退化成一点');
  /* 只构手掌时不该混进别的部位：顶点数 = 6 面 × 2 三角 × 3 顶点 + 第二层 */
  ok(n >= 36, '六个面都在（至少 36 个顶点）', String(n));
}

/* ── 矩阵 ── */
console.log('矩阵');
const apply = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
const boneMat = (buf, name) => buf.slice(BONE_INDEX[name] * 16, BONE_INDEX[name] * 16 + 16);

/* 独立实现：绕 (0, by, 0) 的 X 轴旋转，和顶点着色器里的折弯逐字对应 */
const bendPoint = (p, by, ang) => {
  if (p[1] >= by) return p;
  const d = [p[0], p[1] - by, p[2]];
  const c = Math.cos(ang), s = Math.sin(ang);
  return [d[0], c * d[1] - s * d[2] + by, s * d[1] + c * d[2]];
};

{
  const buf = buildBoneMatrices(restPose());
  ok(buf.length === BONE_COUNT * 16, '输出长度 = 7 × 16');
  const wrist = [-5, 9, 0];
  ok(near3(apply(boneMat(buf, 'rhand'), wrist), apply(boneMat(buf, 'rarm'), wrist)),
    '静止时手掌矩阵和臂矩阵等价（腕口不跳）');
}
{
  /* 手自己转：绕腕口转，而不是绕肩 */
  const p = normalizePose({ rhand: { ry: 0.6 } });
  const buf = buildBoneMatrices(p);
  const wristPivot = [-5, 12, 0];
  ok(near3(apply(boneMat(buf, 'rhand'), wristPivot), wristPivot), '腕口是枢轴：它自己不动');
  const tip = [-5, 9, 0];
  const got = apply(boneMat(buf, 'rhand'), tip);
  const want = apply(boneMat(buf, 'rarm'), (() => {
    /* 绕 Y 轴转 0.6，绕 (-5,12,0) */
    const d = [tip[0] + 5, tip[1] - 12, tip[2]];
    const c = Math.cos(0.6), s = Math.sin(0.6);
    return [c * d[0] + s * d[2] - 5, d[1] + 12, -s * d[0] + c * d[2]];
  })());
  ok(near3(got, want, 1e-4), '手掌绕腕口转了 0.6 弧度', JSON.stringify(got) + ' vs ' + JSON.stringify(want));
}
{
  /* 弯肘：手掌必须跟着折过去（这就是它和普通子骨唯一的区别） */
  const ang = 1.05;
  const p = normalizePose({ rarm: { bend: ang } });
  const buf = buildBoneMatrices(p);
  const tip = [-5, 9, 0];
  const got = apply(boneMat(buf, 'rhand'), tip);
  const want = apply(boneMat(buf, 'rarm'), bendPoint(tip, BEND_POINT.arm, ang));
  ok(near3(got, want, 1e-4), '弯肘后手掌贴在折过去的前臂上', JSON.stringify(got) + ' vs ' + JSON.stringify(want));
  /* 留在原地的那种错误实现会把掌尖放在 -5,9,0 上方，这里顺手钉一下「确实折走了」 */
  ok(!near3(got, apply(boneMat(buf, 'rarm'), tip), 1e-3), '不是留在原地的那个位置');
}
{
  /* 弯肘 + 手掌自转，两者要叠加；顺序是先绕腕口自转、再被折角折过去 */
  const ang = 0.8, wrist = 0.4;
  const p = normalizePose({ rarm: { bend: ang }, rhand: { rx: wrist } });
  const buf = buildBoneMatrices(p);
  const tip = [-5, 9, 0];
  const rotX = (q, pv, a) => {
    const d = [q[0] - pv[0], q[1] - pv[1], q[2] - pv[2]];
    const c = Math.cos(a), s = Math.sin(a);
    return [d[0] + pv[0], c * d[1] - s * d[2] + pv[1], s * d[1] + c * d[2] + pv[2]];
  };
  const p1 = rotX(tip, [-5, 12, 0], wrist);          /* 先绕腕口自转 */
  const want = bendPoint(p1, BEND_POINT.arm, ang);   /* 再跟臂一起折 */
  ok(near3(apply(boneMat(buf, 'rhand'), tip), want, 1e-4), '折角 + 腕转叠加，顺序是先折后转',
    JSON.stringify(apply(boneMat(buf, 'rhand'), tip)) + ' vs ' + JSON.stringify(want));
}

console.log(`\nhand-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
