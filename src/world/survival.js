/* 方块的支撑规则：`Block.canSurvive` 的最小可用集。
 * 只覆盖「放下去会明显不对」的那几类：火把、梯子、地毯、植物、作物、仙人掌、甘蔗、铁轨、按钮/拉杆。
 * 支撑一律按整格判定（world.occludesAt），不区分半砖/台阶的薄面。
 */
//    GitHub@StarsailsClover

import { VEC, OPP } from './stairs.js';

const DIRT = new Set([
  'minecraft:grass_block', 'minecraft:dirt', 'minecraft:coarse_dirt', 'minecraft:podzol',
  'minecraft:mycelium', 'minecraft:rooted_dirt', 'minecraft:moss_block', 'minecraft:mud',
  'minecraft:muddy_mangrove_roots', 'minecraft:farmland', 'minecraft:soul_soil',
  'minecraft:crimson_nylium', 'minecraft:warped_nylium',
]);
const SAND = new Set(['minecraft:sand', 'minecraft:red_sand', 'minecraft:suspicious_sand']);
const PLANT = /(^|_)(dandelion|poppy|blue_orchid|allium|azure_bluet|red_tulip|orange_tulip|white_tulip|pink_tulip|oxeye_daisy|cornflower|lily_of_the_valley|torchflower|sunflower|lilac|rose_bush|peony|short_grass|tall_grass|fern|large_fern|dead_bush|bush|sweet_berry_bush|pink_petals|wildflowers|sapling)$/;
const CROP = /^(wheat|carrots|potatoes|beetroots)$/;

function at(world, p) {
  return world?.blockNameAtWorld ? world.blockNameAtWorld(p[0], p[1], p[2]) : null;
}
function solid(world, p) {
  return !!(world?.occludesAt && world.occludesAt(p[0], p[1], p[2]));
}
function below(pos) { return [pos[0], pos[1] - 1, pos[2]]; }
function above(pos) { return [pos[0], pos[1] + 1, pos[2]]; }
function waterNear(world, pos) {
  for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const n = at(world, [pos[0] + d[0], pos[1], pos[2] + d[1]]);
    if (n === 'minecraft:water') return true;
  }
  return false;
}

export function canSurvive(world, pos, name, props = null) {
  if (!world || !name) return true;
  const nm = name.replace(/^minecraft:/, '');
  const pr = props || {};

  if (/wall_torch$|wall_torch$/.test(nm)) {
    const b = VEC[OPP[pr.facing || 'north']];
    return solid(world, [pos[0] + b[0], pos[1], pos[2] + b[2]]);
  }
  if (/torch$|_torch$/.test(nm)) return solid(world, below(pos));
  if (/lantern$/.test(nm)) return solid(world, below(pos)) || solid(world, above(pos));
  if (/_(button|lever)$/.test(nm)) {
    const face = pr.face || 'wall';
    if (face === 'floor') return solid(world, below(pos));
    if (face === 'ceiling') return solid(world, above(pos));
    const b = VEC[OPP[pr.facing || 'north']];
    return solid(world, [pos[0] + b[0], pos[1], pos[2] + b[2]]);
  }
  if (/rail$/.test(nm)) return solid(world, below(pos));
  if (nm === 'ladder') {
    const b = VEC[OPP[pr.facing || 'north']];
    return solid(world, [pos[0] + b[0], pos[1], pos[2] + b[2]]);
  }
  if (nm === 'vine') {
    if (solid(world, above(pos))) return true;
    for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      if (solid(world, [pos[0] + dx, pos[1], pos[2] + dz])) return true;
    }
    return false;
  }
  if (/carpet$/.test(nm)) return solid(world, below(pos));
  if (/_pressure_plate$/.test(nm)) return solid(world, below(pos));
  if (nm === 'snow' || /_snow$/.test(nm)) return solid(world, below(pos));
  if (/_flower_pot$/.test(nm)) return solid(world, below(pos));
  if (/_(sign|banner)$/.test(nm)) {
    if (/wall_(sign|banner)$/.test(nm)) {
      const b = VEC[OPP[pr.facing || 'north']];
      return solid(world, [pos[0] + b[0], pos[1], pos[2] + b[2]]);
    }
    return solid(world, below(pos));
  }
  if (CROP.test(nm)) return at(world, below(pos)) === 'minecraft:farmland';
  if (nm === 'sugar_cane') {
    const b = at(world, below(pos));
    /* SugarCaneBlock.canSurvive：水看的是脚下那格的四邻（pos.below()），不是甘蔗自己这层 */
    return (DIRT.has(b) || SAND.has(b) || b === 'minecraft:sugar_cane') && waterNear(world, below(pos));
  }
  if (nm === 'cactus') {
    if (!SAND.has(at(world, below(pos)))) return false;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (solid(world, [pos[0] + dx, pos[1], pos[2] + dz])) return false;
    }
    return true;
  }
  if (PLANT.test(nm)) {
    const b = at(world, below(pos));
    if (nm === 'dead_bush') return DIRT.has(b) || SAND.has(b);
    if (nm === 'sugar_cane') return true;
    return DIRT.has(b) && b !== 'minecraft:farmland';
  }
  return true;
}

/* 方块变化后，六个邻居里失去支撑的方块掉下去（Block.updateShape 的简化版）。返回移除数量。 */
export function dropUnsupported(world, pos) {
  if (!world?.setBlock) return 0;
  let n = 0;
  const checks = [
    [pos[0], pos[1] + 1, pos[2]], [pos[0], pos[1] - 1, pos[2]],
    [pos[0] + 1, pos[1], pos[2]], [pos[0] - 1, pos[1], pos[2]],
    [pos[0], pos[1], pos[2] + 1], [pos[0], pos[1], pos[2] - 1],
  ];
  for (const p of checks) {
    const nm = at(world, p);
    if (!nm || nm === 'minecraft:air') continue;
    const pr = world.propsAtWorld ? world.propsAtWorld(...p) : null;
    if (canSurvive(world, p, nm, pr)) continue;
    world.setBlock(p[0], p[1], p[2], 'minecraft:air');
    n++;
  }
  return n;
}
