/* 实体 AI（MCCS 内）：不是服务端那套 Goal，而是「看什么动作」的行为机。
 * 每个实体一套 {感知 → 状态 → 片段 + 位移}，只驱动动画与移动，不碰方块世界。
 */
//    GitHub@StarsailsClover

export const MOBS = {
  zombie: { name: '僵尸', speed: 1.1, sight: 16, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'wave' } },
  skeleton: { name: '骷髅', speed: 1.2, sight: 16, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'wave' } },
  creeper: { name: '苦力怕', speed: 1.0, sight: 12, clips: { idle: 'idle', walk: 'walk', run: 'run', attack: 'idle' } },
  villager: { name: '村民', speed: 0.9, sight: 8, clips: { idle: 'idle', walk: 'walk', run: 'walk', attack: 'idle' } },
};

/* 状态：idle | walk | run | attack；输入是「到目标的距离」与是否看得见 */
export function nextState(state, { dist, visible, cooldown = 0 }, mob) {
  if (!visible || dist > mob.sight) return state === 'walk' ? 'idle' : state === 'run' ? 'walk' : 'idle';
  if (dist <= 2.2) return cooldown <= 0 ? 'attack' : 'idle';
  if (dist <= mob.sight / 2) return 'run';
  return 'walk';
}

/* 每 tick 推进：返回 { state, clip, speed } */
export function step(mob, state, sense) {
  const s = nextState(state, sense, mob);
  const speed = s === 'run' ? mob.speed * 1.6 : s === 'walk' ? mob.speed : 0;
  return { state: s, clip: mob.clips[s] || mob.clips.idle, speed };
}
