/* 游玩规则的断言：物品栏、放置、攻击、潜行防走落。
 * 跑法：node scripts/play-test.mjs
 */
import {
  Inventory, HOTBAR_SIZE, MAX_STACK,
} from '../src/world/inventory.js';
import {
  placementFor, canPlace, placeBlock, pickEntity, rayBox, mobBox, toggleOpenable, doorHinge,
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

/* ── 放置状态 ───────────────────────────────────────────── */
{
  const mk = (names = {}) => {
    const props = { ...names };
    return {
      calls: [],
      world: {
        occludesAt: () => false,
        blockNameAtWorld: (x, y, z) => props[`${x},${y},${z}`]?.n || null,
        propsAtWorld: (x, y, z) => props[`${x},${y},${z}`]?.p || null,
      },
      scene: null,
    };
  };
  const run = (item, hit, look, names) => {
    const t = mk(names);
    const scene = { setBlock: (x, y, z, n, pr) => (t.calls.push([n, pr]), true), rebuildAround() {} };
    const at = placeBlock(scene, t.world, [8.5, 47, 8.5], hit, item, { look });
    return { at, call: t.calls[0] };
  };
  const onTop = { block: [0, 46, 0], face: [0, 1, 0], y: 47 };

  let r = run('oak_stairs', onTop, [1, 0, 0]);
  ok('楼梯 facing 跟着视线', r.call[1]?.facing === 'east' && r.call[1]?.half === 'bottom', JSON.stringify(r.call));
  r = run('oak_stairs', { block: [0, 47, 0], face: [0, 0, 1], y: 47.7 }, [0, 0, -1]);
  ok('楼梯侧面上半格 → half=top', r.call[1]?.half === 'top' && r.call[1]?.facing === 'north', JSON.stringify(r.call));

  r = run('oak_slab', onTop, [0, 0, 1]);
  ok('半砖默认 bottom', r.call[1]?.type === 'bottom', JSON.stringify(r.call));
  r = run('oak_slab', { block: [0, 46, 0], face: [0, 1, 0], y: 47, replace: true }, [0, 0, 1]);
  r = run('oak_slab', { block: [0, 47, 0], face: [0, 1, 0], y: 47 }, [0, 0, 1], { '0,47,0': { n: 'minecraft:oak_slab', p: { type: 'bottom' } } });
  ok('半砖叠半砖 → double 且原地替换', r.at?.join() === '0,47,0' && r.call[1]?.type === 'double', JSON.stringify(r));

  r = run('oak_log', { block: [0, 46, 0], face: [0, 1, 0], y: 47 }, [0, 0, 1]);
  ok('原木顶面 → axis=y', r.call[1]?.axis === 'y', JSON.stringify(r.call));
  r = run('oak_log', { block: [0, 47, 0], face: [1, 0, 0], y: 47.5 }, [0, 0, 1]);
  ok('原木侧面 → axis=x', r.call[1]?.axis === 'x', JSON.stringify(r.call));

  r = run('furnace', onTop, [1, 0, 0]);
  ok('熔炉朝玩家（视线反面）', r.call[1]?.facing === 'west', JSON.stringify(r.call));
  r = run('barrel', onTop, [0, -1, 0]);
  ok('木桶按最近视线反面（朝上）', r.call[1]?.facing === 'up', JSON.stringify(r.call));
  r = run('oak_trapdoor', { block: [0, 47, 0], face: [0, 0, 1], y: 47.5 }, [0, 0, -1]);
  ok('活板门侧面 → facing=命中面', r.call[1]?.facing === 'south', JSON.stringify(r.call));
  r = run('stone', onTop, [0, 0, 1]);
  ok('普通方块没有 props', r.call[1] === null);
}

/* ── 门 / 活板门 ─────────────────────────────────────────── */
{
  const solid = new Set(['0,46,0']);
  const names = new Map([['0,46,0', 'minecraft:stone']]);
  const map = new Map();
  const world = {
    occludesAt: (x, y, z) => solid.has(`${x},${y},${z}`),
    blockNameAtWorld: (x, y, z) => map.get(`${x},${y},${z}`)?.n || names.get(`${x},${y},${z}`) || null,
    propsAtWorld: (x, y, z) => map.get(`${x},${y},${z}`)?.p || null,
    setBlock: (x, y, z, n, p) => { map.set(`${x},${y},${z}`, { n, p }); solid.delete(`${x},${y},${z}`); if (n !== 'minecraft:air') solid.add(`${x},${y},${z}`); return true; },
  };
  const calls = [];
  const scene = { setBlock: (x, y, z, n, p) => (calls.push([x, y, z, n, p]), world.setBlock(x, y, z, n, p)), rebuildAround() {} };
  const at = placeBlock(scene, world, [8.5, 47, 8.5], { block: [0, 46, 0], face: [0, 1, 0], y: 47, x: 0.5, z: 0.5 }, 'oak_door', { look: [1, 0, 0] });
  ok('门放两格', at && at.join() === '0,47,0' && calls.length === 2, JSON.stringify(calls));
  ok('门下层 half=lower / 上层 half=upper',
    calls[0][4].half === 'lower' && calls[1][4].half === 'upper'
    && calls[0][4].facing === calls[1][4].facing && calls[0][4].hinge === calls[1][4].hinge,
    JSON.stringify(calls));
  ok('门默认关着', calls[0][4].open === 'false' && calls[1][4].open === 'false');
  ok('门铰链有值', ['left', 'right'].includes(calls[0][4].hinge));
  ok('门下面必须有实心块', placeBlock(scene, world, [8.5, 47, 8.5], { block: [0, 60, 0], face: [0, 1, 0], y: 61 }, 'oak_door', { look: [1, 0, 0] }) === null);

  /* 开合：两层一起翻 */
  const t = { blockNameAtWorld: (x, y, z) => (x === 0 && z === 0 ? 'minecraft:oak_door' : null), propsAtWorld: (x, y, z) => (y === 47 ? { half: 'lower', open: 'false' } : y === 48 ? { half: 'upper', open: 'false' } : null), setBlock: (...a) => calls.push(a) };
  ok('右键门开合', toggleOpenable(t, [0, 47, 0]) && calls.at(-2)[4].open === 'true' && calls.at(-1)[4].open === 'true', JSON.stringify(calls.slice(-2)));

  /* 活板门当梯子：打开 + 正下方同朝向梯子 */
  const climbWorld = (open, tf, lf) => ({
    blockNameAtWorld: (x, y, z) => (y === 70 ? 'minecraft:oak_trapdoor' : y === 69 ? 'minecraft:ladder' : null),
    propsAtWorld: (x, y, z) => (y === 70 ? { facing: tf, open } : y === 69 ? { facing: lf } : null),
  });
  const { climbable } = await import('../src/world/world.js').then((m) => ({ climbable: m.WorldModel?.prototype?.climbable })).catch(() => ({}));
  ok('World.climbable 有实现', typeof climbable === 'function');
  if (typeof climbable === 'function') {
    ok('打开的活板门 + 同向梯子 → ladder', climbable.call(climbWorld('true', 'east', 'east'), 0, 70, 0) === 'ladder');
    ok('关着的活板门 → 不算', climbable.call(climbWorld('false', 'east', 'east'), 0, 70, 0) === null);
    ok('朝向不同 → 不算', climbable.call(climbWorld('true', 'east', 'north'), 0, 70, 0) === null);
  }
}

/* ── 床 ────────────────────────────────────────────────── */
{
  const solid = new Set(['0,46,0']);
  const map = new Map();
  const world = {
    occludesAt: (x, y, z) => solid.has(`${x},${y},${z}`),
    blockNameAtWorld: (x, y, z) => map.get(`${x},${y},${z}`)?.n || null,
    propsAtWorld: (x, y, z) => map.get(`${x},${y},${z}`)?.p || null,
    setBlock: (x, y, z, n, p) => { map.set(`${x},${y},${z}`, { n, p }); return true; },
  };
  const calls = [];
  const scene = { setBlock: (x, y, z, n, p) => (calls.push([x, y, z, n, p]), world.setBlock(x, y, z, n, p)), rebuildAround() {} };
  const hit = { block: [0, 46, 0], face: [0, 1, 0], y: 47, x: 0.5, z: 0.5 };
  const at = placeBlock(scene, world, [8.5, 47, 8.5], hit, 'red_bed', { look: [1, 0, 0] });
  ok('床放两格', at && at.join() === '0,47,0' && calls.length === 2, JSON.stringify(calls));
  ok('床脚在放置格、头在 facing 一格',
    calls[0][1] === 47 && calls[0][4].part === 'foot' && calls[1][0] === 1 && calls[1][1] === 47 && calls[1][4].part === 'head',
    JSON.stringify(calls));
  ok('床两格朝向一致、默认没被占', calls[0][4].facing === 'east' && calls[1][4].facing === 'east'
    && calls[0][4].occupied === 'false' && calls[1][4].occupied === 'false');
  solid.add('1,47,0');
  const before = calls.length;
  ok('床头被实心块挡住 → 不放', placeBlock(scene, world, [8.5, 47, 8.5], hit, 'red_bed', { look: [1, 0, 0] }) === null && calls.length === before);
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


/* ── 背包屏的槽位搬运（slotops） ───────────────────────────────────── */
{
  const { slotMove, quickMove } = await import('../src/world/slotops.js');
  const inv = new Inventory();
  inv.slots[0] = { id: 'diamond_sword', count: 1 };
  inv.slots[2] = { id: 'grass_block', count: 32 };

  let cur = slotMove(inv, 0, null);
  ok('拿整组', cur.id === 'diamond_sword' && inv.slots[0] === null);
  cur = slotMove(inv, 9, cur);
  ok('放进空格', inv.slots[9].id === 'diamond_sword' && cur === null);

  cur = slotMove(inv, 2, null, { right: true });
  ok('右键拿一半', cur.count === 16 && inv.slots[2].count === 16);
  cur = slotMove(inv, 10, cur, { right: true });
  ok('右键放一个', inv.slots[10].count === 1 && cur.count === 15);
  cur = slotMove(inv, 10, cur);
  ok('左键合并到 16', inv.slots[10].count === 16 && cur === null);

  inv.slots[11] = { id: 'grass_block', count: 60 };
  cur = { id: 'grass_block', count: 8 };
  cur = slotMove(inv, 11, cur);
  ok('合并上限 64', inv.slots[11].count === 64 && cur.count === 4);

  inv.slots[12] = { id: 'dirt', count: 1 };
  cur = slotMove(inv, 12, { id: 'apple', count: 3 });
  ok('不同物品交换', inv.slots[12].id === 'apple' && cur.id === 'dirt' && cur.count === 1);

  const inv2 = new Inventory();
  inv2.slots[0] = { id: 'torch', count: 16 };
  inv2.slots[20] = { id: 'torch', count: 8 };
  quickMove(inv2, 0);
  ok('Shift 先合并同类', inv2.slots[20].count === 24 && inv2.slots[0] === null);

  const inv3 = new Inventory();
  inv3.slots[30] = { id: 'bread', count: 2 };
  quickMove(inv3, 30);
  ok('Shift 主栏→快捷栏空格', inv3.slots[0]?.id === 'bread' && inv3.slots[30] === null);

  const inv4 = new Inventory();
  for (let i = 0; i < 9; i++) inv4.slots[i] = { id: 'stone', count: 64 };
  inv4.slots[18] = { id: 'dirt', count: 1 };
  quickMove(inv4, 18);
  ok('Shift 无处可放时原地不动', inv4.slots[18]?.id === 'dirt' && inv4.slots[0].id === 'stone');
}

console.log(`\nplay-test: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
