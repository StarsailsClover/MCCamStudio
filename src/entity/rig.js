/* 骨架 → 可渲染的面（E0 最后一块：静态站姿）
 * 只做两件事：按 pivot 摆放盒子、按 boxUV 给六个面贴 UV。
 * 不做蒙皮、不做动画——那是 E1 的事。
 */
//    GitHub@StarsailsClover
import { boxUV, DIRS } from './boxUV.js';

const FACES = {
  up: (x, y, z, w, h, d) => [[x, y, z], [x, y, z + d], [x + w, y, z + d], [x + w, y, z]],
  down: (x, y, z, w, h, d) => [[x, y + h, z + d], [x, y + h, z], [x + w, y + h, z], [x + w, y + h, z + d]],
  north: (x, y, z, w, h, d) => [[x + w, y, z], [x + w, y + h, z], [x, y + h, z], [x, y, z]],
  south: (x, y, z, w, h, d) => [[x, y, z + d], [x, y + h, z + d], [x + w, y + h, z + d], [x + w, y, z + d]],
  west: (x, y, z, w, h, d) => [[x, y, z], [x, y + h, z], [x, y + h, z + d], [x, y, z + d]],
  east: (x, y, z, w, h, d) => [[x + w, y, z + d], [x + w, y + h, z + d], [x + w, y + h, z], [x + w, y, z]],
};

/* 根变换（LivingEntityRenderer）：先 translate(0, 1.5, 0)、再 scale(0.9375/16)。
 * 模型空间里 y 向下为正，头顶 -8、脚底 +24，共 32 个单位 = 1.8 格高。 */
export const RIG_ROOT = { translate: [0, 1.5, 0], scale: 0.9375 / 16 };

/* parts: [{ tex:[u,v], box:[x,y,z,w,h,d], pose:[px,py,pz] }] → 面列表 */
export function buildRig(parts) {
  const out = [];
  for (const p of parts) {
    const [u, v] = p.tex;
    const [x, y, z, w, h, d] = p.box;
    const [px, py, pz] = p.pose;
    const uv = boxUV({ u, v, w, h, d });
    for (const dir of DIRS) {
      const corners = FACES[dir](x, y, z, w, h, d).map(([cx, cy, cz]) => [cx + px, cy + py, cz + pz]);
      out.push({ part: p.name, dir, corners, uv: uv[dir] });
    }
  }
  return out;
}
