//    GitHub@StarsailsClover
import { MOBS, nextState, step, simulate, advance, resolveAttack } from '../src/entity/ai.js';
let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };
const z = MOBS.zombie;
ok(nextState('idle', { dist: 30, visible: true }, z) === 'idle', '视野外 → idle');
ok(nextState('idle', { dist: 8, visible: true }, z) === 'run', '半视野内 → run');
ok(nextState('idle', { dist: 14, visible: true }, z) === 'walk', '视野内远处 → walk');
ok(nextState('idle', { dist: 2, visible: true, cooldown: 0 }, z) === 'attack', '贴脸 → attack');
ok(nextState('idle', { dist: 2, visible: true, cooldown: 1 }, z) === 'idle', '冷却中 → idle');
const r = step(z, 'idle', { dist: 6, visible: true });
ok(r.clip === 'run' && Math.abs(r.speed - 1.76) < 1e-6, `run：clip=${r.clip} speed=${r.speed}`);
{
  const c = step(MOBS.creeper, 'idle', { dist: 2, visible: true });
  ok(c.state === 'fuse' && c.clip === 'ignite' && c.fuse === 1.5, `苦力怕贴脸 → fuse ${c.fuse}s + ignite`);
}
ok(step(MOBS.skeleton, 'idle', { dist: 2, visible: true }).clip === 'shoot', '骷髅贴脸 → shoot');
ok(step(MOBS.villager, 'idle', { dist: 30, visible: true }).clip === 'look', '村民待机 → look');
/* 演示推进：远处起步 → 靠近 → 进入攻击 */
{
  const far = simulate(MOBS.zombie, 0.2);
  const mid = simulate(MOBS.zombie, 3.0);
  const near = simulate(MOBS.zombie, 9.0);
  ok(far.state === 'walk' || far.state === 'run', `t=0.2 远距离 ${far.state} dist=${far.dist.toFixed(1)}`);
  ok(mid.dist < far.dist, `t=3.0 已经在靠近：${mid.dist.toFixed(1)}`);
  ok(['attack', 'idle', 'walk', 'run'].includes(near.state), `t=9.0 状态 ${near.state} dist=${near.dist.toFixed(1)}`);
  console.log('   trace:', [0.2, 3, 9].map((t) => `${t}s=${simulate(MOBS.zombie, t).state}`).join(' '));
}

{
  /* 引信 1.5s：0.5s 时还在倒，1.6s 时该炸 */
  let st = { state: 'idle', fuse: 0 };
  const sense = { dist: 2, visible: true };
  st = advance(MOBS.creeper, st, 0.5, sense);
  ok(!st.exploded && Math.abs(st.fuse - 1.0) < 1e-6, `引信 0.5s 后剩 ${st.fuse.toFixed(2)}s`);
  st = advance(MOBS.creeper, st, 1.1, sense);
  ok(st.exploded, '再过 1.1s 触发爆炸事件');
  const z = advance(MOBS.zombie, { state: 'idle', fuse: 0 }, 0.5, sense);
  ok(!z.exploded && z.fuse === 0, '僵尸没有引信');
}

{
  ok(resolveAttack('zombie', { state: 'attack' }).damage === 3, '僵尸挥爪 3 点');
  ok(resolveAttack('skeleton', { state: 'attack' }).kind === 'arrow', '骷髅是箭伤');
  const boom = resolveAttack('creeper', { state: 'fuse', exploded: true });
  ok(boom && boom.damage === 22 && boom.vanish, '苦力怕爆炸 22 点并消失');
  ok(resolveAttack('creeper', { state: 'fuse', exploded: false }) === null, '引信未炸无伤害');
  ok(resolveAttack('villager', { state: 'attack' }).damage === 0, '村民不造成伤害');
}

{
  /* 苦力怕：引信 → dead 窗口 3 秒 → 复位重生 */
  const seen = new Set();
  let deadFrames = 0;
  for (let t = 0; t < 20; t += 0.05) {
    const r = simulate(MOBS.creeper, t, 1 / 30);
    seen.add(r.state);
    if (r.state === 'dead') deadFrames++;
  }
  ok(seen.has('fuse') && seen.has('dead'), `苦力怕出现 fuse/dead：${[...seen].join(',')}`);
  ok(deadFrames >= 30 && deadFrames % 60 === 0, `dead 共 ${deadFrames} 帧（每次 3s = 60 帧）`);
  const z = new Set();
  for (let t = 0; t < 20; t += 0.05) z.add(simulate(MOBS.zombie, t, 1 / 30).state);
  ok(!z.has('dead'), '僵尸不会消失');
}

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);

