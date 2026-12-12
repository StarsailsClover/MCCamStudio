/* 第三人称摄像机碰撞：Camera.getMaxZoom 的移植。
 *
 * 原版不是从眼睛打一条射线，而是拿近裁剪面的「左上角向量长度」当抖动半径，
 * 在相机位置周围取 8 个角点各打一条到目标的射线，取最近的命中距离。
 * 这样贴着墙时镜头不会从墙缝里穿过去，也会跟着墙角缩到肩膀后面。
 *
 * 出处：net.minecraft.client.Camera#getMaxZoom
 *   float jitterScale = Math.max(0.1F, nearPlane.getTopLeft().length());
 *   for (i in 0..7) { offset = (±1, ±1, ±1) * jitterScale;
 *                     clip(position + offset, position + offset - forwards * dist);
 *                     if (hit) dist = min(dist, sqrt(hitDistSq)); }
 */
//    GitHub@StarsailsClover
import { pickRaw } from './raycast.js';

/* 近裁剪面左上角到相机的距离：sqrt(near² + halfH² + halfW²) */
export function nearPlaneCorner({ fov = 0.9, aspect = 16 / 9, near = 0.08 } = {}) {
  const halfH = near * Math.tan(fov / 2);
  const halfW = halfH * aspect;
  return Math.hypot(near, halfH, halfW);
}

/**
 * @param world 需要有 occludesAt(x,y,z)
 * @param look  目标点（角色头部）
 * @param dir   从目标指向相机的单位向量（= [sin(az)cos(el), sin(el), cos(az)cos(el)]）
 * @param dist  期望距离
 * @returns { dist, clipped }
 */
export function clipCamera(world, look, dir, dist, opts = {}) {
  if (!world || !world.occludesAt || !(dist > 0)) return { dist, clipped: false };
  const jitter = Math.max(0.1, nearPlaneCorner(opts));
  let best = dist;
  for (let i = 0; i < 8; i++) {
    const ox = ((i & 1) * 2 - 1) * jitter;
    const oy = (((i >> 1) & 1) * 2 - 1) * jitter;
    const oz = (((i >> 2) & 1) * 2 - 1) * jitter;
    const from = [look[0] + ox, look[1] + oy, look[2] + oz];
    const hit = pickRaw(world, from, dir, best);
    if (hit && hit.t < best) best = hit.t;
  }
  /* 贴到 0 会让 view 矩阵退化；原版允许贴脸，这里留 5 cm */
  return { dist: Math.max(0.05, best), clipped: best < dist };
}
