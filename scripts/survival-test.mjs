/* 支撑规则 + 放置门槛。跑法：node scripts/survival-test.mjs */
import { canSurvive, dropUnsupported } from '../src/world/survival.js';
import { placeBlock } from '../src/world/interact.js';

let pass = 0, fail = 0;
const ok = (n, c, e = '') => { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('FAIL  ' + n + (e ? '  ' + e : '')); } };

function fake(entries = []) {
  const map = new Map();
  for (const [p, n] of entries) map.set(p.join(','), n);
  return {
    map,
    occludesAt: (x, y, z) => {
      const n = map.get([x, y, z].join(','));
      if (!n) return false;
      return !['minecraft:torch', 'minecraft:wall_torch', 'minecraft:ladder', 'minecraft:poppy', 'minecraft:wheat', 'minecraft:sugar_cane'].includes(n);
    },
    blockNameAtWorld: (x, y, z) => map.get([x, y, z].join(',')) || null,
    propsAtWorld: () => null,
    setBlock: (x, y, z, n) => { if (n === 'minecraft:air') map.delete([x, y, z].join(',')); else map.set([x, y, z].join(','), n); return true; },
  };
}
const D = 'minecraft:grass_block';

{
  const w = fake([[[0, 63, 0], D]]);
  ok('火把放在实心块上', canSurvive(w, [0, 64, 0], 'minecraft:torch'));
  ok('火把悬空不放', !canSurvive(w, [1, 64, 0], 'minecraft:torch'));
  ok('墙上火把要背后有墙', canSurvive(fake([[[0, 64, -1], 'minecraft:stone']]), [0, 64, 0], 'minecraft:wall_torch', { facing: 'south' }));
  ok('墙上火把背后空 → 不放', !canSurvive(fake(), [0, 64, 0], 'minecraft:wall_torch', { facing: 'south' }));
  ok('梯子要贴墙', canSurvive(fake([[[0, 64, -1], 'minecraft:stone']]), [0, 64, 0], 'minecraft:ladder', { facing: 'south' }));
  ok('梯子悬空不放', !canSurvive(fake(), [0, 64, 0], 'minecraft:ladder', { facing: 'south' }));
}
{
  ok('花要泥土', canSurvive(fake([[[0, 63, 0], D]]), [0, 64, 0], 'minecraft:poppy'));
  ok('花在沙子上不放', !canSurvive(fake([[[0, 63, 0], 'minecraft:sand']]), [0, 64, 0], 'minecraft:poppy'));
  ok('小麦要耕地', canSurvive(fake([[[0, 63, 0], 'minecraft:farmland']]), [0, 64, 0], 'minecraft:wheat'));
  ok('小麦在草上不放', !canSurvive(fake([[[0, 63, 0], D]]), [0, 64, 0], 'minecraft:wheat'));
  ok('仙人掌要沙子且四周空', canSurvive(fake([[[0, 63, 0], 'minecraft:sand']]), [0, 64, 0], 'minecraft:cactus'));
  ok('仙人掌旁边有方块不放', !canSurvive(fake([[[0, 63, 0], 'minecraft:sand'], [[1, 64, 0], 'minecraft:stone']]), [0, 64, 0], 'minecraft:cactus'));
  ok('甘蔗要临水', canSurvive(fake([[[0, 63, 0], D], [[1, 63, 0], 'minecraft:water']]), [0, 64, 0], 'minecraft:sugar_cane'));
  ok('甘蔗不临水不放', !canSurvive(fake([[[0, 63, 0], D]]), [0, 64, 0], 'minecraft:sugar_cane'));
}
{
  const w = fake([[[0, 63, 0], D], [[0, 64, 0], 'minecraft:torch']]);
  w.setBlock(0, 63, 0, 'minecraft:air');
  ok('拆掉支撑 → 火把跟着消失', dropUnsupported(w, [0, 63, 0]) === 1 && !w.blockNameAtWorld(0, 64, 0));
  const w2 = fake([[[0, 63, 0], D], [[0, 64, 0], 'minecraft:poppy']]);
  w2.setBlock(0, 63, 0, 'minecraft:air');
  ok('拆掉泥土 → 花消失', dropUnsupported(w2, [0, 63, 0]) === 1 && !w2.blockNameAtWorld(0, 64, 0));
  const w3 = fake([[[0, 63, 0], D], [[0, 64, 0], 'minecraft:poppy'], [[0, 65, 0], 'minecraft:air']]);
  ok('邻居不受影响时不动', dropUnsupported(w3, [0, 63, -2]) === 0 && w3.blockNameAtWorld(0, 64, 0) === 'minecraft:poppy');
}
{
  /* placeBlock：火把悬空被拦，落在实心块上带 wall/floor 分支 */
  const w = fake([[[0, 46, 0], 'minecraft:stone']]);
  const calls = [];
  const scene = { setBlock: (x, y, z, n, p) => (calls.push([x, y, z, n, p]), w.setBlock(x, y, z, n)), rebuildAround() {} };
  const onTop = { block: [0, 46, 0], face: [0, 1, 0], y: 47 };
  ok('地面火把能放', !!placeBlock(scene, w, [8.5, 47, 8.5], onTop, 'torch', { look: [0, 0, 1] }) && calls[0][3] === 'minecraft:torch');
  const before = calls.length;
  ok('悬空火把被支撑检查拦下', placeBlock(scene, w, [8.5, 47, 8.5], { block: [5, 46, 5], face: [0, 1, 0], y: 47 }, 'torch') === null && calls.length === before);
  const side = { block: [0, 46, 0], face: [0, 0, 1], y: 46.5, x: 0.5, z: 47 };
  const r = placeBlock(scene, w, [8.5, 47, 8.5], side, 'torch', { look: [0, 0, -1] });
  ok('点侧面 → wall_torch + facing=south', !!r && calls.at(-1)[3] === 'minecraft:wall_torch' && calls.at(-1)[4].facing === 'south', JSON.stringify(calls.at(-1)));
}

console.log(`survival-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
