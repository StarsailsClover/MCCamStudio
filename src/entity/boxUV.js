/* 实体盒子的 UV 展开 —— 和原版 EntityModel 的 Cube 同一张表
 *
 * 原版一个盒子 (u,v,w,h,d) 在 64×64 贴图上的六面布局（单位 texel）：
 *
 *        ┌──────┬──────┐
 *   v    │  up  │ down │
 *   v+d  │ west │north │ east │ south │
 *        └──────┴──────┘
 *        u     u+d   u+d+w  u+2d+w   u+2d+2w
 *
 * 这里只做「盒子 → 六面 UV 矩形」，不碰骨骼、不碰动画。
 */
//    GitHub@StarsailsClover

export const DIRS = ['up', 'down', 'west', 'north', 'east', 'south'];

/* 返回 { up:[u0,v0,u1,v1], down:[...], ... }，坐标是 texel，原点左上 */
export function boxUV({ u, v, w, h, d, texW = 64, texH = 64 }) {
  const rects = {
    up: [u + d, v, u + d + w, v + d],
    down: [u + d + w, v, u + d + w + w, v + d],
    west: [u, v + d, u + d, v + d + h],
    north: [u + d, v + d, u + d + w, v + d + h],
    east: [u + d + w, v + d, u + d + w + d, v + d + h],
    south: [u + d + w + d, v + d, u + d + w + d + w, v + d + h],
  };
  /* 注意：原版 CubeListBuilder.mirror() 不是把整段 UV 翻到对面。
   * 它保持六个面的贴图带不变，只把顶点顺序/左右方向翻过来：
   * west/east 两侧互换，north/south/up/down 在各自矩形内水平翻。
   * 这些在 faceUV() 里做；这里只负责原版展开表。 */
  return rects;
}

/* 四个角点该取贴图上的哪一点（texel，原点左上）。
 * 不能按角点顺序硬套 UV——那样每张面都会转 90°。这里按「原版 Cube 的贴图往哪边走」
 * 逐面投影：正面 u 向左、v 向下，背面 u 向右，东面 u 向 +z，西面 u 向 -z，
 * 上表面 u 向 +x、v 向 +z，下表面 v 向 -z。 */
export function faceUV(dir, corners, [u0, v0, u1, v1], mirror = false) {
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]), zs = corners.map((c) => c[2]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const z0 = Math.min(...zs), z1 = Math.max(...zs);
  return corners.map((c) => {
    let fu, fv;
    if (dir === 'north') { fu = (x1 - c[0]) / (x1 - x0 || 1); fv = (c[1] - y0) / (y1 - y0 || 1); }
    else if (dir === 'south') { fu = (c[0] - x0) / (x1 - x0 || 1); fv = (c[1] - y0) / (y1 - y0 || 1); }
    else if (dir === 'east') { fu = (c[2] - z0) / (z1 - z0 || 1); fv = (c[1] - y0) / (y1 - y0 || 1); }
    else if (dir === 'west') { fu = (z1 - c[2]) / (z1 - z0 || 1); fv = (c[1] - y0) / (y1 - y0 || 1); }
    else if (dir === 'up') { fu = (c[0] - x0) / (x1 - x0 || 1); fv = (c[2] - z0) / (z1 - z0 || 1); }
    else { fu = (c[0] - x0) / (x1 - x0 || 1); fv = (z1 - c[2]) / (z1 - z0 || 1); }
    /* 原版 mirror 是每个面在自己的 u 矩形里水平翻，west/east 两张带互换；
     * 不能把 u 翻到另一条展开带（那会把正面贴成背面）。 */
    if (mirror) fu = 1 - fu;
    return [u0 + (u1 - u0) * fu, v0 + (v1 - v0) * fv];
  });
}

/* 盒子在模型空间里的八个角（单位 1/16 方块，原点在盒子 pivot 处，y 向下为正） */
export function boxCorners({ x, y, z, w, h, d }) {
  return [
    [x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z],
    [x, y, z + d], [x + w, y, z + d], [x + w, y + h, z + d], [x, y + h, z + d],
  ];
}
