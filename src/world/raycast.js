/* 体素 DDA 视线拾取：从眼睛沿单位方向走，返回第一个满方块的格坐标。
 * 旧页 `__pickLook` 用；新外壳的拾取在各自舞台里，不依赖这个文件。
 */
//    GitHub@StarsailsClover

export function pick(world, origin, dir, reach = 4.5) {
  if (!world || !origin || !dir) return null;
  const [ox, oy, oz] = origin;
  const [dx, dy, dz] = dir;
  if (!(reach > 0)) return null;

  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepX ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = stepZ ? Math.abs(1 / dz) : Infinity;
  let tMaxX = stepX > 0 ? (x + 1 - ox) / dx : stepX < 0 ? (x - ox) / dx : Infinity;
  let tMaxY = stepY > 0 ? (y + 1 - oy) / dy : stepY < 0 ? (y - oy) / dy : Infinity;
  let tMaxZ = stepZ > 0 ? (z + 1 - oz) / dz : stepZ < 0 ? (z - oz) / dz : Infinity;

  let face = null;
  for (let i = 0; i < 256; i++) {
    const name = world.blockNameAtWorld(x, y, z);
    if (name && world.occludesAt(x, y, z)) {
      return {
        x, y, z, name,
        distance: Math.hypot(x + 0.5 - ox, y + 0.5 - oy, z + 0.5 - oz),
        face,
      };
    }
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      if (tMaxX > reach) break;
      x += stepX; tMaxX += tDeltaX; face = stepX > 0 ? 'west' : 'east';
    } else if (tMaxY < tMaxZ) {
      if (tMaxY > reach) break;
      y += stepY; tMaxY += tDeltaY; face = stepY > 0 ? 'down' : 'up';
    } else {
      if (tMaxZ > reach) break;
      z += stepZ; tMaxZ += tDeltaZ; face = stepZ > 0 ? 'north' : 'south';
    }
  }
  return null;
}
