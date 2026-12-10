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
export function boxUV({ u, v, w, h, d, mirror = false, texW = 64, texH = 64 }) {
  const rects = {
    up: [u + d, v, u + d + w, v + d],
    down: [u + d + w, v, u + d + w + w, v + d],
    west: [u, v + d, u + d, v + d + h],
    north: [u + d, v + d, u + d + w, v + d + h],
    east: [u + d + w, v + d, u + d + w + d, v + d + h],
    south: [u + d + w + d, v + d, u + d + w + d + w, v + d + h],
  };
  /* mirror 是左右翻：把每一面沿自身中线镜像，等价于交换 u 两端 */
  if (mirror) {
    for (const k of DIRS) {
      const r = rects[k];
      rects[k] = [texW - r[2], r[1], texW - r[0], r[3]];
    }
  }
  return rects;
}

/* 盒子在模型空间里的八个角（单位 1/16 方块，原点在盒子 pivot 处，y 向下为正） */
export function boxCorners({ x, y, z, w, h, d }) {
  return [
    [x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z],
    [x, y, z + d], [x + w, y, z + d], [x + w, y + h, z + d], [x, y + h, z + d],
  ];
}
