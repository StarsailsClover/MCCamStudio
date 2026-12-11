/* 视线拾取：照 Entity.pick + ClipContext 的体素 DDA（Amanatides & Woo 走法）。
 * 原版不是逐段采样，而是逐格推进并比较三轴到下一格边界的 t，取最近命中。
 * 命中判定用 Block.OUTLINE：对方块来说就是「有碰撞形状」，所以这里问 world.occludesAt。 */
//    GitHub@StarsailsClover
export const REACH_SURVIVAL = 4.5;
export const REACH_CREATIVE = 5.0;

const EPS = 1e-7;

/* 返回 { block:[x,y,z], face:[nx,ny,nz], t } 或 null。
 * dir 必须已归一化；maxDist 用方块单位（原版 reach）。 */
export function pickRaw(world, origin, dir, maxDist = REACH_SURVIVAL) {
  let [x, y, z] = origin.map(Math.floor);
  const step = [dir[0] >= 0 ? 1 : -1, dir[1] >= 0 ? 1 : -1, dir[2] >= 0 ? 1 : -1];
  /* 到下一个格线要走的 t：先算 1/|d|，再算第一段 */
  const tDelta = [0, 0, 0];
  const tMax = [Infinity, Infinity, Infinity];
  for (let a = 0; a < 3; a++) {
    const d = dir[a];
    if (Math.abs(d) < EPS) continue;
    tDelta[a] = Math.abs(1 / d);
    const bound = step[a] > 0 ? Math.floor(origin[a]) + 1 : Math.floor(origin[a]);
    tMax[a] = Math.abs((bound - origin[a]) / d);
    if (tMax[a] < EPS) tMax[a] = tDelta[a];
  }
  /* 起点就在方块里：原版会命中这一格（脸朝反方向） */
  if (inside(world, x, y, z)) return { block: [x, y, z], face: [0, 0, 0], t: 0 };
  let face = [0, 0, 0];
  for (let i = 0; i < 512; i++) {
    /* 取三轴里 t 最小的那一步 */
    let a = 0;
    if (tMax[1] < tMax[a]) a = 1;
    if (tMax[2] < tMax[a]) a = 2;
    const t = tMax[a];
    if (t > maxDist) return null;
    if (a === 0) { x += step[0]; face = [-step[0], 0, 0]; }
    else if (a === 1) { y += step[1]; face = [0, -step[1], 0]; }
    else { z += step[2]; face = [0, 0, -step[2]]; }
    tMax[a] += tDelta[a];
    if (inside(world, x, y, z)) return { block: [x, y, z], face, t };
  }
  return null;
}

function inside(world, x, y, z) {
  if (!world) return false;
  if (world.occludesAt) return world.occludesAt(x, y, z);
  const nm = world.blockNameAtWorld(x, y, z);
  return nm ? !!world.occludes(nm) : false;
}

/* 仓库里同时有两种 pick 返回（本线的 {block:[x,y,z], face, t} 与 UI 线补的
 * {x,y,z,name,normal,dist}）。这里统一成超集，两边调用都不用改。 */
export function pick(world, origin, dir, maxDist = REACH_SURVIVAL) {
  const h = pickRaw(world, origin, dir, maxDist);
  if (!h) return null;
  const [x, y, z] = h.block;
  const name = world && world.blockNameAtWorld ? world.blockNameAtWorld(x, y, z) : null;
  return { block: h.block, face: h.face, t: h.t, x, y, z, pos: h.block, name, normal: h.face, dist: h.t };
}
