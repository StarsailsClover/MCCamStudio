/* 体素 DDA 视线拾取：从眼睛沿单位方向走，返回第一个命中的方块。
 * 旧页 `__pickLook` 用；新外壳的拾取在各自舞台里，不依赖这个文件。
 */
//    GitHub@StarsailsClover

export function pick(world, origin, dir, reach = 4.5) {
  if (!world || !origin || !dir) return null;
  const [ox, oy, oz] = origin;
  const [dx, dy, dz] = dir;
  if (![dx, dy, dz].every(Number.isFinite) || (dx === 0 && dy === 0 && dz === 0)) return null;
  if (!(reach > 0)) return null;

  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const stepX = Math.sign(dx), stepY = Math.sign(dy), stepZ = Math.sign(dz);
  const tDeltaX = stepX ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = stepZ ? Math.abs(1 / dz) : Infinity;
  const bound = (o, step) => step > 0 ? Math.floor(o) + 1 : Math.floor(o);
  let tMaxX = stepX ? (bound(ox, stepX) - ox) / dx : Infinity;
  let tMaxY = stepY ? (bound(oy, stepY) - oy) / dy : Infinity;
  let tMaxZ = stepZ ? (bound(oz, stepZ) - oz) / dz : Infinity;
  let normal = [0, 0, 0];
  let dist = 0;

  for (let i = 0; i < 256 && dist <= reach; i++) {
    const name = world.blockNameAtWorld?.(x, y, z);
    const solid = typeof world.occludesAt === 'function' ? world.occludesAt(x, y, z) : !!name;
    if (name && solid) {
      const face = normal[0] ? (normal[0] > 0 ? 'east' : 'west')
        : normal[1] ? (normal[1] > 0 ? 'up' : 'down')
          : normal[2] ? (normal[2] > 0 ? 'south' : 'north') : null;
      return {
        x, y, z, name, block: name, pos: [x, y, z],
        normal, face, dist, distance: dist,
      };
    }
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      if (tMaxX > reach) break;
      x += stepX; dist = tMaxX; tMaxX += tDeltaX; normal = [-stepX, 0, 0];
    } else if (tMaxY < tMaxZ) {
      if (tMaxY > reach) break;
      y += stepY; dist = tMaxY; tMaxY += tDeltaY; normal = [0, -stepY, 0];
    } else {
      if (tMaxZ > reach) break;
      z += stepZ; dist = tMaxZ; tMaxZ += tDeltaZ; normal = [0, 0, -stepZ];
    }
  }
  return null;
}
