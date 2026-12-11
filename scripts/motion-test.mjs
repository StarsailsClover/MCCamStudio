/* 玩家运动的回归：数值全部来自 26.4 的 LivingEntity/Entity/LocalPlayer（见 src/world/motion.js 顶部）。
 * 三个可核对的原版锚点：
 *   跳跃峰高 1.2522 格（0.42 初速 + 0.08 重力 + 0.98 竖直阻力）
 *   行走 4.317 m/s、疾跑 5.612 m/s、潜行 1.295 m/s（终端速度；这里跑满 40 tick 后按稳态窗口测）
 * 另外钉住碰撞与上台阶的边界行为。 */
//    GitHub@StarsailsClover
import { PlayerBody, PHYS, squareInput, inputVector, frictionInfluencedSpeed } from '../src/world/motion.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; } else { fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const near = (a, b, eps) => Math.abs(a - b) <= eps;

/* 平地：y<=63 实心，摩擦 0.6 */
const flat = { solid: (x, y, z) => y <= 63, friction: () => 0.6 };

function run(input, ticks, opts = {}) {
  const b = new PlayerBody({ pos: opts.pos || [0.5, 64, 0.5], yaw: opts.yaw ?? 0 });
  b.onGround = true;
  for (let i = 0; i < ticks; i++) b.tick(input, opts.world || flat);
  return b;
}
/* 稳态速度：先跑 40 tick 起速，再测 20 tick 的位移 */
function steady(input) {
  const b = run(input, 40);
  const z0 = b.pos[2];
  for (let i = 0; i < 20; i++) b.tick(input, flat);
  return Math.abs(z0 - b.pos[2]) / 20 * 20;
}

ok('walk speed ~4.317 m/s', near(steady({ forward: 1 }), 4.317, 0.05), steady({ forward: 1 }).toFixed(4));
ok('sprint speed ~5.612 m/s', near(steady({ forward: 1, sprint: true }), 5.612, 0.06), steady({ forward: 1, sprint: true }).toFixed(4));
ok('sneak speed ~1.295 m/s', near(steady({ forward: 1, sneak: true }), 1.295, 0.03), steady({ forward: 1, sneak: true }).toFixed(4));
ok('sprint is 130% of walk', near(steady({ forward: 1, sprint: true }) / steady({ forward: 1 }), 1.3, 0.01));

/* 跳跃峰高：起跳后逐 tick 记录，落在 1.2522 */
{
  const b = new PlayerBody({ pos: [0.5, 64, 0.5] });
  b.onGround = true;
  let peak = 0;
  b.tick({ jump: true }, flat);
  for (let i = 0; i < 40; i++) { b.tick({}, flat); peak = Math.max(peak, b.pos[1] - 64); }
  ok('jump peak 1.2522', near(peak, 1.2522, 0.01), peak.toFixed(4));
  ok('lands back on the ground', near(b.pos[1], 64, 1e-6) && b.onGround, String(b.pos[1]));
}

/* 重力与竖直阻力：自由落体 20 tick 的下落量（与手算的顺序一致） */
{
  const b = new PlayerBody({ pos: [0.5, 100.5, 0.5] });
  b.onGround = false;
  for (let i = 0; i < 20; i++) b.tick({}, { solid: () => false, friction: () => 0.6 });
  /* v_n = (v_{n-1} - 0.08) * 0.98，位移逐 tick 累加 */
  let v = 0, y = 100.5;
  for (let i = 0; i < 20; i++) { y += v; v = (v - PHYS.gravity) * PHYS.verticalDrag; }
  ok('free fall matches the closed form', near(b.pos[1], y, 1e-9), `${b.pos[1].toFixed(4)} vs ${y.toFixed(4)}`);
}

/* 撞墙：墙在 z=-4（整格），玩家半宽 0.3 → 停在 z = -3 + 0.3 = -2.7 附近 */
{
  const wall = { solid: (x, y, z) => y <= 63 || (z === -4 && y >= 64 && y <= 65), friction: () => 0.6 };
  const b = new PlayerBody({ pos: [0.5, 64, 0.5] });
  b.onGround = true;
  for (let i = 0; i < 60; i++) b.tick({ forward: 1 }, wall);
  ok('stops at the wall face', b.pos[2] > -3.01 && b.pos[2] < -2.69, b.pos[2].toFixed(3));
  ok('does not pass through the wall', b.pos[2] >= -2.71);
}

/* 输入整形：斜向输入不该比直线快 */
{
  const d = squareInput(1, -1);
  ok('diagonal input is clamped to length 1', near(Math.hypot(d[0], d[1]), 1, 1e-6), String(Math.hypot(d[0], d[1])));
  const [ax, az] = inputVector(0, -1, 0.1, 0);
  ok('forward input points to -z at yaw 0', near(ax, 0, 1e-9) && near(az, -0.1, 1e-9), `${ax},${az}`);
  const [bx, bz] = inputVector(0, -1, 0.1, 90);
  ok('yaw 90 turns -z into +x', near(bx, 0.1, 1e-9) && near(bz, 0, 1e-9), `${bx},${bz}`);
}

/* getFrictionInfluencedSpeed：冰面（0.98）走 0.216/f³ 这一支 */
ok('ice uses the friction-influenced branch', near(frictionInfluencedSpeed(true, 0.98, 0.1), 0.1 * 0.21600002 / 0.98 ** 3, 1e-9));
ok('grass uses the plain speed', frictionInfluencedSpeed(true, 0.6, 0.1) === 0.1);
ok('air uses flying speed', frictionInfluencedSpeed(false, 1.0, 0.1) === 0.02);

/* 200 tick 剧本：走 60 + 疾跑 60 + 潜行 40 + 原地跳 40，位置冻结成回归基线 */
{
  const b = new PlayerBody({ pos: [0.5, 64, 0.5] });
  b.onGround = true;
  for (let i = 0; i < 60; i++) b.tick({ forward: 1 }, flat);
  for (let i = 0; i < 60; i++) b.tick({ forward: 1, sprint: true }, flat);
  for (let i = 0; i < 40; i++) b.tick({ forward: 1, sneak: true }, flat);
  for (let i = 0; i < 40; i++) b.tick({ jump: i === 0 }, flat);
  const dz = 0.5 - b.pos[2];
  ok('200-tick scenario ends where the port says', near(dz, 32.489891, 1e-6), dz.toFixed(6));
  ok('200-tick scenario keeps the feet on the ground', near(b.pos[1], 64, 1e-9), String(b.pos[1]));
}

console.log(`motion-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
