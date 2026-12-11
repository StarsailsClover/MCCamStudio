/* 游玩规则的断言：物品栏、放置、攻击、潜行防走落。
 * 跑法：node scripts/play-test.mjs
 */
import {
  Inventory, HOTBAR_SIZE, MAX_STACK,
} from '../src/world/inventory.js';
import {
  placementFor, canPlace, placeBlock, pickEntity, rayBox, mobBox,
  attackStrength, attackAmount, knockbackVector, dropOfBlock, REACH_ENTITY,
} from '../src/world/interact.js';
import { attackDamage, attackCooldownTicks, blockOfItem } from '../src/world/items.js';
import { PlayerBody, PHYS } from '../src/world/motion.js';

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (extra ? '  ' + extra : '')); }
}
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/* ── 物品栏 ─────────────────────────────────────────────── */
{
  const inv = new Inventory({ hotbar: [['stone', 60]] });
  ok('开局选中 0', inv.selected === 0);
  ok('add 先补未满的堆', inv.add('stone', 10) === 0 && inv.slots[0].count === MAX_STACK);
  ok('add 溢出进下一格', inv.slots[1].count === 6 && inv.slots[1].id === 'stone');
  ok('countOf 跨格', inv.countOf('stone') === 70);
  ok('consumeSelected 扣 1', inv.consumeSelected(1) && inv.slots[0].count === 63);
  inv.creative = true;
  ok('创造模式不扣', inv.consumeSelected(1) && inv.slots[0].count === 63);
  inv.creative = false;
  ok('select 夹紧', inv.select(99) === 8 && inv.select(-3) === 0);
  ok('scroll 回绕', inv.scroll(1) === 1 && (inv.select(8), inv.scroll(1) === 0));
  const empty = new Inventory({});
  ok('空格 add', empty.add('bread', 3) === 0 && empty.slots[0].id === 'bread');
  ok('丢整组', (() => { const d = empty.dropSelected(true); return d.count === 3 && empty.slots[0] === null; })());
  ok('默认快捷栏 9 格', HOTBAR_SIZE === 9);
}

/* ── 方块物品 / 伤害表 ───────────────────────────────────── */
{
  ok('草方块是方块物品', blockOfItem('grass_block') === 'minecraft:grass_block');
  ok('剑不是方块物品', blockOfItem('diamond_sword') === null);
  ok('钻石剑 7 点', attackDamage('diamond_sword') === 7);
  ok('空手 1 点', attackDamage(null) === 1);
  ok('钻石剑冷却 13 tick', attackCooldownTicks('diamond_sword') === 13);
  ok('空手冷却 5 tick', attackCooldownTicks(null) === 5);
}

/* ── 放置 ───────────────────────────────────────────────── */
{
  const solid = new Set(['0,46,0', '5,47,5']);
  const names = new Map([['0,46,0', 'minecraft:stone'], ['5,47,5', 'minecraft:stone'], ['1,46,1', 'minecraft:water']]);
  const world = {
    occludesAt: (x, y, z) => solid.has(`${x},${y},${z}`),
    blockNameAtWorld: (x, y, z) => names.get(`${x},${y},${z}`) || null,
  };
  const hitFace = { block: [0, 46, 0], face: [0, 1, 0] };
  ok('实心方块 → 面向偏移一格', placementFor(world, hitFace).pos.join() === '0,47,0');
  const hitWater = { block: [1, 46, 1], face: [0, 1, 0] };
  ok('可替换方块 → 直接替换本体', placementFor(world, hitWater).pos.join() === '1,46,1'
    && placementFor(world, hitWater).replace === true);
  ok('空气格可放', canPlace(world, [3, 47, 3], [0.5, 47, 0.5]));
  ok('实心格不可放', !canPlace(world, [0, 46, 0], [0.5, 47, 0.5]));
  ok('与玩家重叠不可放', !canPlace(world, [0, 47, 0], [0.5, 47, 0.5]));
  ok('潜行身高更矮，齐脚仍算重叠', !canPlace(world, [0, 47, 0], [0.5, 47, 0.5], true));
  /* placeBlock：调世界 + 重烘 */
  const calls = [];
  const scene = { setBlock: (x, y, z, n) => (calls.push(['set', x, y, z, n]), true), rebuildAround: (...a) => calls.push(['rebuild', ...a]) };
  const at = placeBlock(scene, world, [8.5, 47, 8.5], hitFace, 'grass_block');
  ok('placeBlock 落在脸上', at && at.join() === '0,47,0');
  ok('placeBlock 调了 setBlock + rebuild', calls[0][0] === 'set' && calls[0][4] === 'minecraft:grass_block' && calls[1][0] === 'rebuild');
  ok('非方块物品不放置', placeBlock(scene, world, [8.5, 47, 8.5], hitFace, 'diamond_sword') === null);
}

/* ── 攻击 ───────────────────────────────────────────────── */
{
  ok('rayBox 正前方', near(rayBox([0.5, 0.5, 0.5], [1, 0, 0], [2, 0, 0, 3, 1, 1]), 1.5));
  ok('rayBox 平行不中', rayBox([0, 5, 0], [1, 0, 0], [0, 0, 0, 1, 1, 1]) === Infinity);
  const mobs = [{ kind: 'zombie', x: 2, y: 0, z: 0.5 }, { kind: 'pig', x: 5, y: 0, z: 0.5 }];
  const near1 = pickEntity(mobs, [0.5, 1, 0.5], [1, 0, 0], { reach: REACH_ENTITY });
  ok('3 格内选中最近的僵尸', near1 && near1.index === 0);
  ok('超出 3 格不选', pickEntity([mobs[1]], [0.5, 1, 0.5], [1, 0, 0]) === null);
  ok('被方块挡住不选', pickEntity(mobs, [0.5, 1, 0.5], [1, 0, 0], { blockDist: 1.0 }) === null);
  ok('僵尸盒子 0.6×1.95', near(mobBox(mobs[0])[3] - mobBox(mobs[0])[0], 0.6));
  ok('蓄力 0 tick = 0', attackStrength(0, 13) === 0);
  ok('蓄力满 = 1', attackStrength(13, 13) === 1);
  ok('半蓄力伤害 0.4 倍', near(attackAmount(10, 0.5), 10 * (0.2 + 0.8 * 0.25)));
  const kb = knockbackVector([0, 0, 0], [1, 0, 0]);
  ok('击退水平 0.4 + 垂直 0.4', near(kb[0], 0.4) && near(kb[1], 0.4) && near(kb[2], 0));
}

/* ── 掉落 ───────────────────────────────────────────────── */
{
  ok('草方块掉泥土', dropOfBlock('minecraft:grass_block') === 'dirt');
  ok('石头掉石头', dropOfBlock('minecraft:stone') === 'stone');
  ok('玻璃不掉', dropOfBlock('minecraft:glass') === null);
  ok('未知方块回退同名', dropOfBlock('minecraft:andesite') === 'andesite');
}

/* ── 潜行防走落 ─────────────────────────────────────────── */
{
  /* 一条 1 格宽的平台：x ∈ [-1,1]，y<47 是实心；走过边缘不许掉 */
  const solid = (x, y, z) => y < 47 && Math.abs(x) <= 1;
  const world = { solid: (x, y, z) => solid(Math.floor(x), Math.floor(y), Math.floor(z)), friction: () => 0.6 };
  const safe = new PlayerBody({ pos: [0.5, 47, 0.5], yaw: 90 });
  for (let i = 0; i < 60; i++) safe.tick({ forward: 1, strafe: 0, sneak: true }, world);
  /* 原版潜行允许半个身子悬空（碰撞盒还压着支撑面就站得住），只要求不掉下去 */
  ok('潜行不会掉下平台', safe.pos[1] === 47 && safe.pos[0] < 2.45, `x=${safe.pos[0].toFixed(2)} y=${safe.pos[1]}`);

  const run = new PlayerBody({ pos: [0.5, 47, 0.5], yaw: 90 });
  run.tick({ forward: 0, strafe: 0 }, world);
  for (let i = 0; i < 60; i++) run.tick({ forward: 1, strafe: 0 }, world);
  ok('不潜行走下去会掉', run.pos[1] < 46.5, `y=${run.pos[1].toFixed(2)}`);
  ok('潜行视高 1.27', near(PHYS.sneakEye, 1.27));
}

console.log(`\nplay-test: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
