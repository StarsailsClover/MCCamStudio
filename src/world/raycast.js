/* 体素 DDA 拾取：从眼睛沿归一化 dir 走，返回第一个非空方块。
 * `world.blockNameAtWorld` 是唯一的方块查询入口；空气返回空串/undefined。
 * 返回值给 `WorldScene.pickFrom` / `__pickLook` 用，至少带方块坐标和名字。
 */
export function pick(world, origin, dir, reach = 4.5) {
  if (!world || !origin || !dir) return null;
  const [ox, oy, oz] = origin;
  const [dx, dy, dz] = dir;
  if (![dx, dy, dz].every(Number.isFinite) || (dx === 0 && dy === 0 && dz === 0)) return null;

  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const stepX = Math.sign(dx), stepY = Math.sign(dy), stepZ = Math.sign(dz);
  const tDeltaX = stepX ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = stepZ ? Math.abs(1 / dz) : Infinity;
  const nextBound = (o, step) => step > 0 ? Math.floor(o) + 1 : Math.floor(o);
  let tMaxX = stepX ? (nextBound(ox, stepX) - ox) / dx : Infinity;
  let tMaxY = stepY ? (nextBound(oy, stepY) - oy) / dy : Infinity;
  let tMaxZ = stepZ ? (nextBound(oz, stepZ) - oz) / dz : Infinity;
  let normal = [0, 0, 0];
  let dist = 0;

  for (let i = 0; i < 256 && dist <= reach; i++) {
    const name = world.blockNameAtWorld?.(x, y, z);
    if (name) return { x, y, z, name, block: name, normal, dist, pos: [x, y, z] };
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX; dist = tMaxX; tMaxX += tDeltaX; normal = [-stepX, 0, 0];
    } else if (tMaxY < tMaxZ) {
      y += stepY; dist = tMaxY; tMaxY += tDeltaY; normal = [0, -stepY, 0];
    } else {
      z += stepZ; dist = tMaxZ; tMaxZ += tDeltaZ; normal = [0, 0, -stepZ];
    }
  }
  return null;
}
