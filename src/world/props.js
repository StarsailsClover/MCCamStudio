/* 场景道具：往已载入的存档里塞几棵树、几支火把
 * 目的不是「编辑器」，是让烘焙光照有东西可照：树冠会在草地上投影，火把在洞里给暖色光。
 * 必须在 buildLight 之前调用，否则新方块不参与光照烘焙。
 */
//    GitHub@StarsailsClover

const AIR = 'minecraft:air';

/* 直接改区块 section 的调色板索引；没有这一层就现建一个 */
export function setBlock(world, x, y, z, name, props = null) {
  const c = world.chunks.get(`${Math.floor(x / 16)},${Math.floor(z / 16)}`);
  if (!c) return false;
  const Y = y >> 4;
  const lx = ((x % 16) + 16) % 16, lz = ((z % 16) + 16) % 16, ly = y & 15;
  let p = c.secs.get(Y);
  if (!p) {
    p = { pal: [AIR], props: [null], ids: new Uint8Array(4096), nonAir: 0 };
    c.secs.set(Y, p);
  }
  if (!p.props) p.props = [];
  while (p.props.length < p.pal.length) p.props.push(null);
  const want = props ? JSON.stringify(props) : '';
  let idx = p.pal.findIndex((n, i) => n === name && (p.props[i] ? JSON.stringify(p.props[i]) : '') === want);
  if (idx < 0) {
    idx = p.pal.length;
    p.pal.push(name);
    p.props.push(props || null);
  }
  p.ids[(ly * 16 + lz) * 16 + lx] = idx;
  p.nonAir = 1;
  return true;
}

/* 一棵矮橡树：5 格树干 + 两层冠，顶层掐角，避免正好一个方块球 */
function tree(bx, by, bz) {
  const out = [];
  const H = 5;
  for (let i = 0; i < H; i++) out.push(['minecraft:oak_log', bx, by + i, bz]);
  for (let dy = -2; dy <= 1; dy++) {
    const r = dy <= -1 ? 2 : 1;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (dx === 0 && dz === 0 && dy < 1) continue;                 // 树干位置留空
        if (r === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue; // 冠底四角掐掉
        if (r === 1 && dy === 1 && Math.abs(dx) + Math.abs(dz) === 2) continue; // 顶面只留十字
        out.push(['minecraft:oak_leaves', bx + dx, by + H - 1 + dy, bz + dz]);
      }
    }
  }
  return out;
}

/* 在 (x,z) 附近找一格能站火把的地方：下面是实心、上面两格空 */
function torchSpot(world, x, z, yFrom, yTo) {
  for (let y = yFrom; y >= yTo; y--) {
    const below = world.blockNameAtWorld(x, y - 1, z);
    if (!below || world.solid(below) !== 1) continue;
    if (world.blockNameAtWorld(x, y, z)) continue;
    if (world.blockNameAtWorld(x, y + 1, z)) continue;
    return y;
  }
  return null;
}

/* 返回实际放下的方块数 */
export function applyProps(world, { wishTree = true, wishTorch = true } = {}) {
  const spawn = world.findSpawn({ near: [-38, 16], range: 28 });
  if (!spawn) return 0;
  let n = 0;

  /* 树放在出生点侧后方，正好落进默认机位 */
  const tx = spawn.x - 7, tz = spawn.z + 5;
  const ty = wishTree ? world.topSolid(tx, tz) : null;
  if (ty != null) for (const [name, x, y, z] of tree(tx, ty + 1, tz)) if (setBlock(world, x, y, z, name)) n++;

  /* 出生点脚下三支火把，围成一小圈 —— 白天看不出，入夜/进洞才见暖光 */
  for (const [dx, dz] of wishTorch ? [[3, 3], [-3, 3], [4, -2]] : []) {
    const x = spawn.x + dx, z = spawn.z + dz;
    const y = torchSpot(world, x, z, spawn.y + 3, spawn.y - 3);
    if (y != null && setBlock(world, x, y, z, 'minecraft:torch')) n++;
  }

  /* 洞里一支：洞穴机位 (-29,32,55) 的落脚点附近，用来看方块光的暖色衰减 */
  for (const [dx, dz] of wishTorch ? [[2, 1], [-2, -1], [0, 3]] : []) {
    const y = torchSpot(world, -29 + dx, 55 + dz, 38, 24);
    if (y != null && setBlock(world, -29 + dx, y, 55 + dz, 'minecraft:torch')) { n++; break; }
  }
  return n;
}

/* 调试用：在出生点旁边摆一张附魔台和一支营火，用来验证 L4 书/符文与 L5 自发光。
 * 只在 ?animdemo=1 时调用，不污染正常场景。 */
export function placeAnimDemo(world) {
  const spawn = world.findSpawn({ near: [-38, 16], range: 28 });
  if (!spawn) return 0;
  let n = 0;
  const put = (x, y, z, name, props = null) => { if (setBlock(world, x, y, z, name, props)) n++; };
  const at = (dx, dz) => {
    const x = spawn.x + dx, z = spawn.z + dz;
    const y = world.topSolid(x, z);
    if (y == null) return null;
    if (world.blockNameAtWorld(x, y + 1, z) || world.blockNameAtWorld(x, y + 2, z)) return null;
    return [x, y, z];
  };
  const table = at(3, 0);
  if (table) {
    put(table[0], table[1], table[2], 'minecraft:polished_andesite');
    put(table[0], table[1] + 1, table[2], 'minecraft:enchanting_table');
    /* 书架是附魔台符文吸收的触发条件；演示区放两格，否则新逻辑下不会有银河文字。 */
    for (const [dx, dz] of [[-2, 0], [2, 0]]) {
      const sx = table[0] + dx, sz = table[2] + dz;
      put(sx, table[1] + 1, sz, 'minecraft:bookshelf');
      put(table[0] + dx / 2, table[1] + 1, table[2] + dz / 2, 'minecraft:air');
    }
  }
  const fire = at(3, 2);
  if (fire) {
    put(fire[0], fire[1], fire[2], 'minecraft:polished_andesite');
    put(fire[0], fire[1] + 1, fire[2], 'minecraft:campfire', { facing: 'north', lit: 'true' });
  }
  /* 营火四向 + 熄灭对照：只在 animdemo 出现，验证 shapes/facing/lit 三条一起。 */
  const fireSpots = [[1, 2, 'south', 'true'], [5, 2, 'west', 'false'], [3, 4, 'east', 'false']];
  for (const [dx, dz, facing, lit] of fireSpots) {
    const x = spawn.x + dx, z = spawn.z + dz;
    const y = world.topSolid(x, z);
    if (y == null) continue;
    put(x, y + 1, z, 'minecraft:air');
    put(x, y + 2, z, 'minecraft:air');
    put(x, y, z, 'minecraft:polished_andesite');
    put(x, y + 1, z, 'minecraft:campfire', { facing, lit });
  }
  /* 楼梯 shape / half、门上下半、熔炉 lit 的状态对照排：
   * 这些状态在 blocks.min 里各自有面表，摆出来才能肉眼检查，而不是只看单测。 */
  const state = at(8, 4);
  if (state) {
    const [sx, sy, sz] = state;
    for (let dx = 0; dx < 6; dx++) {
      for (let dz = 0; dz < 2; dz++) {
        put(sx + dx, sy, sz + dz, 'minecraft:polished_andesite');
        for (let h = 1; h <= 3; h++) put(sx + dx, sy + h, sz + dz, 'minecraft:air');
      }
    }
    put(sx, sy + 1, sz, 'minecraft:oak_stairs', { facing: 'east', half: 'bottom', shape: 'straight' });
    put(sx + 1, sy + 1, sz, 'minecraft:oak_stairs', { facing: 'east', half: 'bottom', shape: 'inner_left' });
    put(sx + 2, sy + 1, sz, 'minecraft:oak_stairs', { facing: 'east', half: 'top', shape: 'straight' });
    put(sx + 4, sy + 1, sz, 'minecraft:oak_door', { half: 'lower', hinge: 'left', open: 'false', facing: 'east' });
    put(sx + 4, sy + 2, sz, 'minecraft:oak_door', { half: 'upper', hinge: 'left', open: 'false', facing: 'east' });
    put(sx + 5, sy + 1, sz + 1, 'minecraft:furnace', { facing: 'west', lit: 'true' });
    /* 告示牌文字：方块实体数据不在 setBlock 里，直接补一条和存档同形状的记录。
     * 放在附魔台旁边，截图和眼验都能直接看到。 */
    const sx0 = spawn.x + 1, sz0 = spawn.z + 1;
    const sy0 = world.topSolid(sx0, sz0);
    if (sy0 != null) {
      for (let h = 1; h <= 3; h++) put(sx0, sy0 + h, sz0, 'minecraft:air');
      put(sx0, sy0 + 1, sz0, 'minecraft:oak_sign', { rotation: '0', waterlogged: 'false' });
      if (!world.blockEntities) world.blockEntities = [];
      world.blockEntities.push({
        id: 'minecraft:sign', x: sx0, y: sy0 + 1, z: sz0,
        front: { lines: ['MCCS', 'Hello', '世界', '26.4'], color: 'black', glowing: false },
        back: { lines: ['背面', 'Back', '', ''], color: 'black', glowing: false },
      });
    }
  }
  /* L5 自发光对照：沿出生点后方摆一排，白天看材质，夜里看自发光。
   * 只用原生方块，不改 demo 以外的世界。 */
  const l5 = [
    ['minecraft:glowstone', 0],
    ['minecraft:sea_lantern', 1],
    ['minecraft:magma_block', 2],
    ['minecraft:jack_o_lantern', 3, { facing: 'south' }],
    ['minecraft:lantern', 4],
    ['minecraft:soul_lantern', 5],
    ['minecraft:shroomlight', 6],
  ];
  const baseZ = spawn.z - 3;
  for (const [name, i, props = null] of l5) {
    const x = spawn.x + 1 + i;
    /* 对照排固定在同一层，不跟着草坡起伏；否则灵魂灯/菌光体会掉到镜头外。 */
    put(x, spawn.y + 1, baseZ, 'minecraft:air');
    put(x, spawn.y + 2, baseZ, 'minecraft:air');
    put(x, spawn.y, baseZ, 'minecraft:polished_andesite');
    put(x, spawn.y + 1, baseZ, name, props);
  }
  return n;
}
