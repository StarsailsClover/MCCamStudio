/* 楼梯四向形状：照 26.4 `StairBlock.getStairsShape` 移植。
 *   behind = pos + facing；那格是「同半、不同轴」的楼梯，且它背后那格能取形状 → outer
 *   front  = pos − facing；那格是「同半、不同轴」的楼梯，且它正面那格能取形状 → inner
 *   LEFT/RIGHT 看邻梯 FACING 是否等于本梯 FACING 的逆时针方向。
 */
//    GitHub@StarsailsClover

export const VEC = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] };
export const OPP = { north: 'south', south: 'north', east: 'west', west: 'east', up: 'down', down: 'up' };
/* 俯视逆时针：north → west → south → east */
export const CCW = { north: 'west', west: 'south', south: 'east', east: 'north' };
const AXIS = { north: 'z', south: 'z', east: 'x', west: 'x' };
const HORIZ = ['north', 'south', 'east', 'west'];

export function offset(pos, dir, n = 1) {
  const v = VEC[dir];
  return [pos[0] + v[0] * n, pos[1] + v[1] * n, pos[2] + v[2] * n];
}

/* 楼梯信息：不是楼梯返回 null，否则 { facing, half } */
export function stairAt(world, pos) {
  const nm = world?.blockNameAtWorld ? world.blockNameAtWorld(...pos) : null;
  if (!nm || !/_stairs$/.test(nm)) return null;
  const pr = world?.propsAtWorld ? world.propsAtWorld(...pos) : null;
  return { facing: pr?.facing || 'north', half: pr?.half || 'bottom' };
}

/* StairBlock.canTakeShape：邻居不是楼梯，或者楼梯的朝向/半格不同 → 能取形状 */
function canTakeShape(world, pos, facing, half) {
  const st = stairAt(world, pos);
  return !st || st.facing !== facing || st.half !== half;
}

export function stairShapeAt(world, pos, facing, half) {
  const behind = offset(pos, facing);
  const bs = stairAt(world, behind);
  if (bs && bs.half === half && AXIS[bs.facing] !== AXIS[facing]
    && canTakeShape(world, offset(behind, OPP[bs.facing]), facing, half)) {
    return bs.facing === CCW[facing] ? 'outer_left' : 'outer_right';
  }
  const front = offset(pos, OPP[facing]);
  const fs = stairAt(world, front);
  if (fs && fs.half === half && AXIS[fs.facing] !== AXIS[facing]
    && canTakeShape(world, offset(front, fs.facing), facing, half)) {
    return fs.facing === CCW[facing] ? 'inner_left' : 'inner_right';
  }
  return 'straight';
}

/* 方块变化后，四个水平邻居里的楼梯要重算形状（StairBlock.updateShape 只认水平方向） */
export function refreshStairsAround(world, pos) {
  if (!world?.setBlock) return 0;
  let n = 0;
  for (const dir of HORIZ) {
    const p = offset(pos, dir);
    const st = stairAt(world, p);
    if (!st) continue;
    const nm = world.blockNameAtWorld(...p);
    const shape = stairShapeAt(world, p, st.facing, st.half);
    const cur = world.propsAtWorld ? world.propsAtWorld(...p) : null;
    if (cur && cur.shape === shape) continue;
    world.setBlock(p[0], p[1], p[2], nm, { ...(cur || {}), facing: st.facing, half: st.half, shape });
    n++;
  }
  return n;
}
