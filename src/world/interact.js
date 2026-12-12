/* 交互规则：放置、攻击、拾取判定。全是纯函数 + 一层薄薄的世界适配，方便单测。
 *
 * 出处：
 *   BlockItem.useOn → BlockPlaceContext：
 *     1) 点到的格子本身 replaceable 就放它，否则放到「点到的格子 + 命中面」；
 *     2) 新位置不能与任何实体碰撞盒相交（玩家自己也算）；
 *     3) 放完 ItemStack.shrink(1)（创造模式不扣）。
 *   Player.attack / GameMode：
 *     1) 实体射线 3.0 格（`Player.getAttackRange` = 3.0），方块 4.5 / 5.0；
 *     2) 中间隔着方块时打不到（`hasLineOfSight`）；
 *     3) 伤害看 `Attributes.ATTACK_DAMAGE`，蓄力看 `getAttackStrengthScale`；
 *     4) 击退 `LivingEntity.knockback`：水平 0.4，向上 0.4。
 */
//    GitHub@StarsailsClover

import { PHYS } from './motion.js';
import { REPLACEABLE, blockOfItem } from './items.js';
import { stairShapeAt, refreshStairsAround, VEC, CCW } from './stairs.js';
import { canSurvive } from './survival.js';

export const REACH_ENTITY = 3.0;        /* Player.getAttackRange */
export const REACH_BLOCK = 4.5;         /* survival 的方块交互距离 */
export const KNOCKBACK = 0.4;

/* 玩家 AABB（脚在 pos，宽 0.6、高 1.8 / 潜行 1.5）——和 motion.js 同一份口径 */
export function playerBox(pos, sneaking = false) {
  return [
    pos[0] - PHYS.width / 2, pos[1], pos[2] - PHYS.width / 2,
    pos[0] + PHYS.width / 2, pos[1] + (sneaking ? PHYS.sneakHeight : PHYS.height), pos[2] + PHYS.width / 2,
  ];
}

const overlaps = (a, b) => a[0] < b[3] - 1e-7 && a[3] > b[0] + 1e-7
  && a[1] < b[4] - 1e-7 && a[4] > b[1] + 1e-7
  && a[2] < b[5] - 1e-7 && a[5] > b[2] + 1e-7;

/* 放置目标格：命中格 replaceable → 命中的那一格；否则按命中面偏移一格。
 * 返回 { pos:[x,y,z], replace:boolean } 或 null（没有视线命中）。 */
export function placementFor(world, hit, itemBlock = null) {
  if (!hit || !hit.block) return null;
  const nm = world?.blockNameAtWorld ? world.blockNameAtWorld(...hit.block) : null;
  if (nm && REPLACEABLE.has(nm)) return { pos: hit.block.slice(), replace: true };
  /* SlabBlock.canBeReplaced：点在同一半砖上、手里也是这块半砖 → 直接叠成双层。
   * bottom 要「顶面命中」或「上半格 + 侧面命中」；top 反过来。 */
  if (itemBlock && /_slab$/.test(itemBlock) && nm === itemBlock) {
    const pr = world?.propsAtWorld ? world.propsAtWorld(...hit.block) : null;
    const type = pr?.type || 'bottom';
    const above = (hit.y != null ? hit.y : hit.block[1] + 0.5) - hit.block[1] > 0.5;
    const f = hit.face || [0, 0, 0];
    const horiz = !f[1];
    if (type === 'bottom' ? (f[1] > 0 || (above && horiz)) : (f[1] < 0 || (!above && horiz))) {
      return { pos: hit.block.slice(), replace: true };
    }
  }
  const f = hit.face || [0, 0, 0];
  if (!f[0] && !f[1] && !f[2]) return null;
  return { pos: [hit.block[0] + f[0], hit.block[1] + f[1], hit.block[2] + f[2]], replace: false };
}

/* 能不能放：格子里得是空气（或 replaceable），且不能和玩家自己重叠。
 * 原版还会跑 `BlockState.canSurvive`，这里只做「整块方块」这一档。 */
export function canPlace(world, pos, playerPos, sneaking = false, replaceInto = null) {
  if (!world) return false;
  if (world.occludesAt(...pos)) return false;
  const nm = world.blockNameAtWorld(...pos);
  /* replaceInto：半砖叠半砖这种「点在自己身上」的替换，原版由 canBeReplaced 放行 */
  if (nm && !REPLACEABLE.has(nm) && nm !== replaceInto) return false;
  const cell = [pos[0], pos[1], pos[2], pos[0] + 1, pos[1] + 1, pos[2] + 1];
  return !overlaps(cell, playerBox(playerPos, sneaking));
}

/* 门的铰链：DoorBlock.getHinge。左/右上下的实心块计 −1/+1，邻门优先，最后按点击在门框的哪半边。 */
const CW = { north: 'east', east: 'south', south: 'west', west: 'north' };
function isDoorLower(world, p) {
  const n = world?.blockNameAtWorld ? world.blockNameAtWorld(...p) : null;
  if (!n || !/_door$/.test(n)) return false;
  const pr = world.propsAtWorld ? world.propsAtWorld(...p) : null;
  return (pr?.half || 'lower') === 'lower';
}
export function doorHinge(world, pos, facing, hit) {
  const left = CCW[facing], right = CW[facing];
  const lv = VEC[left], rv = VEC[right];
  const occ = (x, y, z) => (world?.occludesAt ? world.occludesAt(x, y, z) : false);
  const lp = [pos[0] + lv[0], pos[1], pos[2] + lv[2]];
  const rp = [pos[0] + rv[0], pos[1], pos[2] + rv[2]];
  const balance = (occ(lp[0], lp[1], lp[2]) ? -1 : 0) + (occ(lp[0], lp[1] + 1, lp[2]) ? -1 : 0)
    + (occ(rp[0], rp[1], rp[2]) ? 1 : 0) + (occ(rp[0], rp[1] + 1, rp[2]) ? 1 : 0);
  const dl = isDoorLower(world, lp), dr = isDoorLower(world, rp);
  if ((!dl || dr) && balance <= 0) {
    if ((!dr || dl) && balance >= 0) {
      const [sx, , sz] = VEC[facing];
      const cx = (hit?.x != null ? hit.x : pos[0] + 0.5) - pos[0];
      const cz = (hit?.z != null ? hit.z : pos[2] + 0.5) - pos[2];
      const leftSide = (sx >= 0 || !(cz < 0.5)) && (sx <= 0 || !(cz > 0.5))
        && (sz >= 0 || !(cx > 0.5)) && (sz <= 0 || !(cx < 0.5));
      return leftSide ? 'left' : 'right';
    }
    return 'left';
  }
  return 'right';
}

/* 门/活板门/栅栏门的开合：右键先试交互，再试放置（原版 InteractionResult 的顺序） */
export function toggleOpenable(world, pos) {
  const nm = world?.blockNameAtWorld ? world.blockNameAtWorld(...pos) : null;
  if (!nm) return false;
  const pr = world.propsAtWorld ? world.propsAtWorld(...pos) : null;
  const open = !(pr && (pr.open === true || pr.open === 'true'));
  const val = open ? 'true' : 'false';
  if (/_door$/.test(nm)) {
    const half = pr?.half || 'lower';
    const a = half === 'upper' ? [pos[0], pos[1] - 1, pos[2]] : [pos[0], pos[1] + 1, pos[2]];
    world.setBlock(pos[0], pos[1], pos[2], nm, { ...(pr || {}), open: val });
    const nb = world.blockNameAtWorld(...a);
    const np = world.propsAtWorld ? world.propsAtWorld(...a) : null;
    if (nb === nm) world.setBlock(a[0], a[1], a[2], nb, { ...(np || {}), open: val });
    return true;
  }
  if (/_trapdoor$|_fence_gate$/.test(nm)) {
    world.setBlock(pos[0], pos[1], pos[2], nm, { ...(pr || {}), open: val });
    return true;
  }
  return false;
}

/* 放置状态：照 26.4 的 Block.getStateForPlacement 那几条，按方块类分派。
 *   StairBlock：FACING = getHorizontalDirection()（玩家看向），HALF 看命中面/点击高度
 *   SlabBlock：点在同一半砖上 → TYPE=double，否则按面/高度给 bottom|top
 *   RotatedPillarBlock：AXIS = 命中面的轴
 *   TrapDoorBlock：侧面命中 → FACING=命中面；否则 FACING=玩家朝向的反面，HALF 看命中面
 *   AbstractFurnaceBlock / ChestBlock：FACING = 玩家水平朝向的反面
 *   DispenserBlock / BarrelBlock：FACING = 最近视线方向的反面（含上下）
 * 楼梯的 inner/outer SHAPE 还没算（要先看四邻），先给 straight。 */
const OPP = { north: 'south', south: 'north', east: 'west', west: 'east', up: 'down', down: 'up' };
const HORIZ_FACING = new Set(['furnace', 'blast_furnace', 'smoker', 'chest', 'trapped_chest', 'ender_chest']);
const ANY_FACING = new Set(['dispenser', 'dropper', 'barrel']);

function faceName(f) {
  if (!f) return 'up';
  if (f[1] > 0) return 'up';
  if (f[1] < 0) return 'down';
  if (f[0] > 0) return 'east';
  if (f[0] < 0) return 'west';
  if (f[2] > 0) return 'south';
  return 'north';
}

function hdir(look) {
  if (!look) return 'south';
  return Math.abs(look[0]) > Math.abs(look[2]) ? (look[0] > 0 ? 'east' : 'west') : (look[2] > 0 ? 'south' : 'north');
}

function nearDir(look) {
  if (!look) return 'south';
  const [x, y, z] = look;
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  if (ay >= ax && ay >= az) return y < 0 ? 'down' : 'up';
  return ax > az ? (x > 0 ? 'east' : 'west') : (z > 0 ? 'south' : 'north');
}

export function placementProps(world, pos, blockName, hit, look = null) {
  const nm = blockName.replace(/^minecraft:/, '');
  const face = faceName(hit?.face);
  const frac = (hit?.y != null ? hit.y : pos[1] + 0.5) - pos[1];
  const lowHalf = face !== 'down' && (face === 'up' || frac <= 0.5);
  if (nm === 'wall_torch' || nm === 'redstone_wall_torch' || nm === 'soul_wall_torch') {
    return { facing: face === 'up' || face === 'down' ? OPP[hdir(look)] : face };
  }
  if (nm === 'ladder') return { facing: face === 'up' || face === 'down' ? OPP[hdir(look)] : face };
  if (/_stairs$/.test(nm)) {
    const facing = hdir(look);
    const half = lowHalf ? 'bottom' : 'top';
    return { facing, half, shape: stairShapeAt(world, pos, facing, half) };
  }
  if (/_slab$/.test(nm)) {
    const cur = world?.blockNameAtWorld ? world.blockNameAtWorld(...pos) : null;
    const cp = world?.propsAtWorld ? world.propsAtWorld(...pos) : null;
    if (cur === blockName && cp && cp.type !== 'double') return { type: 'double' };
    return { type: lowHalf ? 'bottom' : 'top' };
  }
  if (/(_log|_wood|_stem|_hyphae)$/.test(nm) || nm === 'bamboo_block') {
    return { axis: face === 'up' || face === 'down' ? 'y' : (face === 'east' || face === 'west' ? 'x' : 'z') };
  }
  if (/_trapdoor$/.test(nm)) {
    return {
      facing: face !== 'up' && face !== 'down' && !hit?.replace ? face : OPP[hdir(look)],
      half: face === 'up' ? 'bottom' : face === 'down' ? 'top' : (frac > 0.5 ? 'top' : 'bottom'),
    };
  }
  if (HORIZ_FACING.has(nm.replace(/^.*:/, ''))) return { facing: OPP[hdir(look)] };
  if (ANY_FACING.has(nm)) return { facing: OPP[nearDir(look)] };
  return null;
}

/* 放一个方块：成功返回 true（调用方负责扣物品/重烘/播动作） */
export function placeBlock(scene, world, playerPos, hit, itemId, { sneaking = false, look = null } = {}) {
  let blockName = blockOfItem(itemId);
  if (!blockName) return null;
  /* 火把点到侧面 → 变成墙上的 wall_torch（BlockItem 里 getStateForPlacement 的分支） */
  const faceN = faceName(hit?.face);
  if (blockName === 'minecraft:torch' && faceN !== 'up' && faceN !== 'down') blockName = 'minecraft:wall_torch';
  if (blockName === 'minecraft:redstone_torch' && faceN !== 'up' && faceN !== 'down') blockName = 'minecraft:redstone_wall_torch';
  const spot = placementFor(world, hit, blockName);
  if (!spot) return null;
  if (!canPlace(world, spot.pos, playerPos, sneaking, spot.replace ? blockName : null)) return null;
  /* 床是两格：脚在放置格、头在 facing 方向一格（AbstractBedBlock.getStateForPlacement + setPlacedBy） */
  if (/_bed$/.test(blockName.replace(/^minecraft:/, ''))) {
    const facing = hdir(look);
    const foot = spot.pos;
    const v = VEC[facing];
    const head = [foot[0] + v[0], foot[1] + v[1], foot[2] + v[2]];
    if (!canPlace(world, foot, playerPos, sneaking)) return null;
    if (!canPlace(world, head, playerPos, sneaking)) return null;
    const base = { facing, occupied: 'false' };
    const set = (p, props) => (scene.setBlock ? scene.setBlock(p[0], p[1], p[2], blockName, props)
      : world.setBlock(p[0], p[1], p[2], blockName, props));
    if (!set(foot, { ...base, part: 'foot' })) return null;
    if (!set(head, { ...base, part: 'head' })) {
      world.setBlock(foot[0], foot[1], foot[2], 'minecraft:air');
      return null;
    }
    refreshStairsAround(world, foot);
    scene.rebuildAround(...foot);
    return foot;
  }

  /* 门是两格：下层 getStateForPlacement，上层 setPlacedBy 复制状态只改 half（DoorBlock） */
  if (/_door$/.test(blockName.replace(/^minecraft:/, ''))) {
    const lower = spot.pos;
    const upper = [lower[0], lower[1] + 1, lower[2]];
    if (!world.occludesAt(lower[0], lower[1] - 1, lower[2])) return null;
    if (!canPlace(world, lower, playerPos, sneaking)) return null;
    if (!canPlace(world, upper, playerPos, sneaking)) return null;
    const facing = hdir(look);
    const hinge = doorHinge(world, lower, facing, hit);
    const base = { facing, hinge, open: 'false', powered: 'false' };
    const set = (p, props) => (scene.setBlock ? scene.setBlock(p[0], p[1], p[2], blockName, props)
      : world.setBlock(p[0], p[1], p[2], blockName, props));
    if (!set(lower, { ...base, half: 'lower' })) return null;
    if (!set(upper, { ...base, half: 'upper' })) {
      world.setBlock(lower[0], lower[1], lower[2], 'minecraft:air');
      return null;
    }
    refreshStairsAround(world, lower);
    scene.rebuildAround(...lower);
    return lower;
  }

  const props = placementProps(world, spot.pos, blockName, hit, look);
  if (!canSurvive(world, spot.pos, blockName, props)) return null;
  const ok = scene.setBlock ? scene.setBlock(spot.pos[0], spot.pos[1], spot.pos[2], blockName, props)
    : world.setBlock(spot.pos[0], spot.pos[1], spot.pos[2], blockName, props);
  if (!ok) return null;
  refreshStairsAround(world, spot.pos);
  scene.rebuildAround(...spot.pos);
  return spot.pos;
}

/* 射线-盒子（slab 法）。返回进入距离 t，没打中返回 Infinity。 */
export function rayBox(origin, dir, box) {
  let tmin = 0, tmax = Infinity;
  for (let a = 0; a < 3; a++) {
    const d = dir[a];
    if (Math.abs(d) < 1e-9) {
      if (origin[a] < box[a] || origin[a] > box[a + 3]) return Infinity;
      continue;
    }
    let t1 = (box[a] - origin[a]) / d;
    let t2 = (box[a + 3] - origin[a]) / d;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}

/* 生物碰撞盒：存档里 mob 的 x/y/z 是脚底，宽高按 kind 取常见值。
 * 26.4 里猪 0.9、牛 0.9、羊 0.9、鸡 0.4——僵尸/骷髅 0.6。 */
const MOB_SIZE = {
  pig: [0.9, 0.9], cow: [0.9, 1.4], sheep: [0.9, 1.3], chicken: [0.4, 0.7],
  zombie: [0.6, 1.95], skeleton: [0.6, 1.99], creeper: [0.6, 1.7],
  villager: [0.6, 1.95], armor_stand: [0.5, 1.975],
};

export function mobBox(m) {
  const [w, h] = MOB_SIZE[m.kind] || [0.6, 1.8];
  return [m.x - w / 2, m.y, m.z - w / 2, m.x + w / 2, m.y + h, m.z + w / 2];
}

/* 视线内的实体：取最近的一只；`blockDist` 之内的方块会挡住攻击。 */
export function pickEntity(mobs, origin, dir, { reach = REACH_ENTITY, blockDist = Infinity } = {}) {
  let best = null, bestT = Infinity;
  for (let i = 0; i < (mobs?.length || 0); i++) {
    const m = mobs[i];
    if (!m || m.gone) continue;
    const t = rayBox(origin, dir, mobBox(m));
    if (t === Infinity || t > reach) continue;
    if (t >= blockDist) continue;            /* 被方块挡住 */
    if (t < bestT) { bestT = t; best = { index: i, mob: m, t }; }
  }
  return best;
}

/* 蓄力：`getAttackStrengthScale(0.5)` —— ticker 从 0 涨到 cooldown */
export function attackStrength(ticker, cooldownTicks) {
  if (cooldownTicks <= 0) return 1;
  return Math.max(0, Math.min(1, ticker / cooldownTicks));
}

/* 这一下打多少：基础伤害 × (0.2 + 0.8 × scale²) */
export function attackAmount(base, scale) {
  return base * (0.2 + 0.8 * scale * scale);
}

/* 击退方向：从玩家指向目标，水平归一。返回 [dx,dy,dz]（速度增量，单位格/tick） */
export function knockbackVector(from, to) {
  const dx = to[0] - from[0], dz = to[2] - from[2];
  const len = Math.hypot(dx, dz) || 1;
  return [(dx / len) * KNOCKBACK, KNOCKBACK, (dz / len) * KNOCKBACK];
}

/* 挖掘掉落：26.4 `Block.getDrops` 的常用几档（没有精准采集附魔）。
 * 草方块掉泥土、石头掉圆石、树叶掉树苗/苹果的概率表不在这一层做。 */
const DROPS = {
  'minecraft:grass_block': 'dirt',
  'minecraft:stone': 'stone',
  'minecraft:cobblestone': 'stone',
  'minecraft:oak_log': 'oak_log',
  'minecraft:oak_planks': 'oak_planks',
  'minecraft:dirt': 'dirt',
  'minecraft:sand': 'sandstone',
  'minecraft:glass': null,
  'minecraft:torch': 'torch',
  'minecraft:crafting_table': 'crafting_table',
  'minecraft:furnace': 'furnace',
  'minecraft:obsidian': 'obsidian',
  'minecraft:bricks': 'bricks',
  'minecraft:tnt': 'tnt',
};

export function dropOfBlock(name) {
  if (!name) return null;
  if (name in DROPS) return DROPS[name];
  const bare = name.replace('minecraft:', '');
  return bare;                              /* 默认：同名物品 */
}
