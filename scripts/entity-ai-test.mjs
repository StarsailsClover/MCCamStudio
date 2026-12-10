//    GitHub@StarsailsClover
import { MOBS, nextState, step } from '../src/entity/ai.js';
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
ok(step(MOBS.creeper, 'idle', { dist: 2, visible: true }).clip === 'idle', '苦力怕没有挥手动作，退化到 idle');
console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
