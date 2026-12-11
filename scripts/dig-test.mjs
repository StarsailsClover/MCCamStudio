/* 挖掘数值：硬度表 + getDestroyProgress。锚点全部能在原版里对出来：
 *   徒手草方块 0.9 s（18 tick）、徒手石头 7.5 s（150 tick）、火把一碰就掉、基岩挖不动 */
//    GitHub@StarsailsClover
import { destroyProgressPerTick, DIG_DELAY } from '../src/world/dig.js';
import { hardnessOf, needsCorrectTool, HARDNESS } from '../src/world/hardness.js';

let pass = 0, fail = 0;
const ok = (n, c, e = '') => { if (c) pass++; else { fail++; console.log('FAIL ' + n + ' ' + e); } };
const ticks = (name) => Math.ceil(1 / destroyProgressPerTick(name));

ok('stone is 1.5 and needs a tool', hardnessOf('minecraft:stone') === 1.5 && needsCorrectTool('minecraft:stone'));
ok('dirt is 0.5', hardnessOf('minecraft:dirt') === 0.5);
ok('obsidian is 50', hardnessOf('minecraft:obsidian') === 50);
ok('bedrock is unbreakable', hardnessOf('minecraft:bedrock') === -1);
ok('grass block breaks in 18 ticks by hand', ticks('minecraft:grass_block') === 18, String(ticks('minecraft:grass_block')));
ok('stone takes 150 ticks by hand', ticks('minecraft:stone') === 150, String(ticks('minecraft:stone')));
ok('torch is instant', destroyProgressPerTick('minecraft:torch') >= 1);
ok('bedrock never progresses', destroyProgressPerTick('minecraft:bedrock') === 0);
ok('unlisted blocks default to hardness 0', hardnessOf('minecraft:not_a_block') === 0);
ok('the 5 tick delay is the vanilla constant', DIG_DELAY === 5);
ok('table covers the demo palette', ['minecraft:grass_block', 'minecraft:dirt', 'minecraft:stone', 'minecraft:oak_log', 'minecraft:oak_leaves', 'minecraft:sand', 'minecraft:gravel']
  .every((n) => HARDNESS[n]));
ok('deepslate inherits the tool requirement through copy', needsCorrectTool('minecraft:deepslate_iron_ore'));

console.log(`dig-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
