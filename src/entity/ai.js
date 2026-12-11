/* 实体 AI（MCCS 内）：不是服务端那套 Goal，而是「看什么动作」的行为机。
 * 每个实体一套 {感知 → 状态 → 片段 + 位移}，只驱动动画与移动，不碰方块世界。
 */
//    GitHub@StarsailsClover

export const MOBS = {
  zombie: { name: '僵尸', speed: 1.1, sight: 16, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'wave' } },
  husk: { name: '尸壳', speed: 1.1, sight: 16, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'wave' } },
  drowned: { name: '溺尸', speed: 1.1, sight: 16, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'wave' } },
  skeleton: { name: '骷髅', speed: 1.2, sight: 16, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'shoot' } },
  stray: { name: '流浪者', speed: 1.2, sight: 16, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'shoot' } },
  wither_skeleton: { name: '凋灵骷髅', speed: 1.2, sight: 16, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'shoot' } },
  creeper: { name: '苦力怕', speed: 1.0, sight: 12, fuse: 1.5, vanishSec: 3, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'ignite' } },
  villager: { name: '村民', speed: 0.9, sight: 8, clips: { idle: 'look', walk: 'walk', run: 'walk', attack: 'idle' } },
};

/* 状态：idle | walk | run | attack；输入是「到目标的距离」与是否看得见 */
export function nextState(state, { dist, visible, cooldown = 0 }, mob) {
  if (!visible || dist > mob.sight) return state === 'walk' ? 'idle' : state === 'run' ? 'walk' : 'idle';
  if (dist <= 2.2) {
    if (mob.fuse) return 'fuse';          // 苦力怕：贴脸先点引信，不走 attack
    return cooldown <= 0 ? 'attack' : 'idle';
  }
  if (dist <= mob.sight / 2) return 'run';
  return 'walk';
}

/* 每 tick 推进：返回 { state, clip, speed } */
export function step(mob, state, sense) {
  const s = nextState(state, sense, mob);
  const speed = s === 'run' ? mob.speed * 1.6 : s === 'walk' ? mob.speed : 0;
  const clip = s === 'fuse' ? (mob.clips.attack || 'idle') : (mob.clips[s] || mob.clips.idle);
  return { state: s, clip, speed, fuse: s === 'fuse' ? (mob.fuse || 0) : 0 };
}

/* 演示用：让一个假想目标站在玩家前方，按 dt 推进，返回这一帧该播什么
 * （EntityStudio 的「AI 演示」按钮直接吃这个结果） */
export function simulate(mob, t, dt = 1 / 30, start = 12) {
  let dist = start, state = 'idle', cd = 0, clipT = 0, cur = mob.clips.idle;
  let fuse = mob.fuse || 0, deadUntil = -1;
  for (let now = 0; now < t; now += dt) {
    if (now < deadUntil) {                  // 引信炸完：本体消失一段时间再重生
      state = 'dead';
      cur = mob.clips.idle;
      clipT += dt;
      if (now + dt >= deadUntil) dist = start;
      continue;
    }
    const s = step(mob, state, { dist, visible: dist <= mob.sight, cooldown: cd });
    if (s.state !== state) clipT = 0;
    state = s.state;
    if (state === 'fuse') {
      fuse -= dt;
      if (fuse <= 0 && mob.vanishSec) { deadUntil = now + mob.vanishSec; fuse = mob.fuse; state = 'dead'; }
    } else if (state === 'attack') { cd = 1.0; } else cd = Math.max(0, cd - dt);
    if (s.speed > 0 && dist > 2.2) dist = Math.max(2.2, dist - s.speed * dt);
    if (state === 'idle' && dist <= 2.2 && cd <= 0) dist = start;   // 打不到就重新靠近
    clipT += dt;
    cur = s.clip;
  }
  return { state, clip: cur, time: clipT, dist };
}

/* 逐帧推进（带状态的版本）：引信倒数到 0 时给出 exploded 事件 */
export function advance(mob, st, dt, sense) {
  const next = step(mob, st.state, sense);
  let fuse = st.fuse || 0;
  let exploded = false;
  if (next.state === 'fuse') {
    fuse = (fuse > 0 ? fuse : (mob.fuse || 0)) - dt;
    if (fuse <= 0) { exploded = true; fuse = 0; }
  } else fuse = 0;
  return { state: next.state, clip: next.clip, speed: next.speed, fuse, exploded };
}

/* 命中结算：不同实体的「伤害 / 击退 / 是否消失」——引信炸完苦力怕自己也没了 */
export const ATTACK = {
  zombie:   { damage: 3,  knockback: 0.4, vanish: false },
  stray: { damage: 4, knockback: 0.2, vanish: false, ranged: true },
  wither_skeleton: { damage: 4, knockback: 0.2, vanish: false, ranged: false },
  skeleton: { damage: 4,  knockback: 0.2, vanish: false, ranged: true },
  creeper:  { damage: 22, knockback: 1.2, vanish: true },
  villager: { damage: 0,  knockback: 0,   vanish: false },
};

/* 返回一次命中的结果；非攻击状态返回 null */
export function resolveAttack(mobKey, st) {
  const a = ATTACK[mobKey];
  if (!a) return null;
  if (st.state === 'fuse') return st.exploded ? { ...a, kind: 'blast' } : null;
  if (st.state === 'attack') return { ...a, kind: a.ranged ? 'arrow' : 'melee' };
  return null;
}
