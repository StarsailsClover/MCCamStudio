/* 世界侧的生物行为机：巡游 / 发现 / 追 / 出手，并把片段挂到 mob.clip 上。
 *
 * 和 `entity/ai.js` 那套「演示用」的区别：这里的位移是真在世界里走，要接地、要能被
 * 场景时钟定帧。所以状态是**按固定步长从 0 推到 t**的：只要 t 一样，步进的次数和结果
 * 就一样，?time= 拍出来的帧永远不会漂。推进有上限（见 GUARD），免得定帧跳到很后面时卡死。
 */
//    GitHub@StarsailsClover

import { clipLength } from './mobs.js';

const DT = 1 / 30;
const GUARD = 40000;          // 一次最多推 40000 步（约 22 分钟场景时间）

export const BRAIN_SPEED = {
  zombie: 1.35, husk: 1.3, drowned: 1.3, skeleton: 1.45, stray: 1.45,
  wither_skeleton: 1.45, creeper: 1.25, villager: 0.8,
};

/* 确定性「随机」：同样的小数输入永远得到同一个 0..1 —— 巡游方向靠它，不能用 Math.random */
const hash01 = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function newState(mob) {
  const cfg = mob.brain || {};
  return {
    t: 0,
    /* 从「出生的那一刻」开始算：页面跑了几十秒之后再放的生物，不能一出现就冲到人脸上 */
    t0: mob.brainAt ?? 0,
    x: mob.x, z: mob.z, yaw: mob.yaw || 0,
    phase: 0,                       // 步态相位（弧度），按走过的距离累加
    hp: cfg.hp ?? 3,
    alive: true,
    gone: false,                    // 炸完/消失，不再画
    cd: 0,                          // 出手冷却
    fuse: 0,                        // 苦力怕引信
    mode: 'idle',
    heading: mob.yaw || 0,
    wanderUntil: 0,
    seed: (mob.x * 7.13 + mob.z * 3.71) % 1,
  };
}

/* 每步：先感知，再定状态，最后按状态给位移和片段 */
function stepOne(b, mob, target, dt) {
  const cfg = mob.brain || {};
  const kind = mob.kind;
  const speed = cfg.speed ?? BRAIN_SPEED[kind] ?? 1.2;
  const sight = cfg.sight ?? 11;
  const reach = cfg.reach ?? 1.5;

  b.cd = Math.max(0, b.cd - dt);

  const dx = target[0] - b.x, dz = target[2] - b.z;
  const dist = Math.hypot(dx, dz);

  if (b.fuse > 0) {                 // 引信烧着：站着不动，烧完就没了
    b.fuse -= dt;
    if (b.fuse <= 0) { b.gone = true; b.alive = false; }
    b.mode = 'fuse';
    return;
  }

  let move = 0;
  if (dist <= reach) {
    if (b.cd <= 0) {
      b.mode = 'attack';
      if (kind === 'creeper') { b.fuse = 1.4; mob.clip = { name: 'swell', at: b.t, phase: null }; }
      else { b.cd = cfg.cooldown ?? 1.7; mob.clip = { name: 'attack', at: b.t, phase: null }; }
    } else {
      b.mode = 'idle';
    }
  } else if (dist <= sight) {
    b.mode = 'chase';
    b.heading = Math.atan2(-dx, -dz);
    move = speed;
  } else {
    b.mode = 'wander';
    if (b.t >= b.wanderUntil) {
      b.wanderUntil = b.t + 2.2 + hash01(b.seed + b.t) * 3.4;
      b.heading = hash01(b.seed * 3.7 + b.t * 0.83) * Math.PI * 2;
    }
    move = speed * 0.42;
  }

  if (move) {
    b.x += -Math.sin(b.heading) * move * dt;
    b.z += -Math.cos(b.heading) * move * dt;
    b.yaw = b.heading;
    b.phase += move * 4.2 * dt;     // 一步 1.5 格：4.2 rad/格
  }
}

/* 定帧采样：把状态从 0 推到 t，返回这一帧（形状和 MOBS_SAMPLE 一致，另带 clip/gone） */
export function BRAIN_SAMPLE(mob, t, target, world) {
  const b = mob.brainState || (mob.brainState = newState(mob));
  const cfg = mob.brain || {};

  let guard = 0;
  const local = t - b.t0;
  while (b.t + DT <= local && guard++ < GUARD) {
    b.t += DT;
    if (!b.alive) continue;
    stepOne(b, mob, target || [b.x, 0, b.z], DT);
    /* 一次性片段播完就摘掉，别让它一直压在姿态上 */
    const c = mob.clip;
    if (c && c.phase == null && c.name && b.t - c.at > clipLength(c.name) + 1e-6) mob.clip = null;
  }

  let y = mob.y;
  if (cfg.snap !== false && world) {
    const top = world.topSolid(Math.floor(b.x), Math.floor(b.z));
    if (top != null) y = top + 1;
  }

  const moving = b.mode === 'chase' || b.mode === 'wander';
  return {
    kind: mob.kind,
    x: b.x, y, z: b.z, yaw: b.yaw,
    pose: {},
    /* walk 给 1 只是为了让 mobAnimPose 别走「没有 anim」的短路；
     * phase 里减掉 t*4.2，合起来正好等于累加出来的步态相位。 */
    anim: moving ? { walk: 1, phase: b.phase - t * 4.2 } : null,
    clip: mob.clip || null,
    gone: b.gone,
  };
}

/* 被打：掉血 → 播 hurt（推一下），血光就交给 hurt 的 flash 轨道 */
export function brainHit(mob, dmg = 1, t = 0) {
  const b = mob.brainState;
  if (!b || !b.alive) return null;
  b.hp -= dmg;
  if (b.hp <= 0) {
    b.alive = false;
    mob.clip = { name: 'death', at: t, phase: null };
    return 'death';
  }
  mob.clip = { name: 'hurt', at: t, phase: null };
  return 'hurt';
}
