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

/* ── 第三人称镜头碰撞（Camera.getMaxZoom） ───────────────────────── */
{
  const { clipCamera, nearPlaneCorner } = await import('../src/world/cameraClip.js');
  const near = (a, b, eps) => Math.abs(a - b) <= eps;
  /* 一面墙在 z = -1（法向 +z），相机从角色往 -z 后拉 */
  const world = { occludesAt: (x, y, z) => z <= -2 && z >= -3 && y >= 0 && y <= 4 };
  const look = [0.5, 1.62, 0.5];
  const dir = [0, 0, -1];
  const r = clipCamera(world, look, dir, 4, { fov: 0.9, aspect: 16 / 9, near: 0.08 });
  ok('camera clips at the wall', r.clipped && near(r.dist, 1.5, 0.12), r.dist.toFixed(3));
  const open = clipCamera({ occludesAt: () => false }, look, dir, 4);
  ok('camera keeps the requested distance in the open', !open.clipped && open.dist === 4);
  const j = nearPlaneCorner({ fov: 0.9, aspect: 16 / 9, near: 0.08 });
  ok('near-plane corner is ~0.11 blocks', j > 0.1 && j < 0.13, j.toFixed(4));
}

console.log(`raycast-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
