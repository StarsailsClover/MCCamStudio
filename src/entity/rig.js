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

/* 根变换（LivingEntityRenderer）：先 translate(0, 1.5, 0)、再 scale(1/16)。
 * 模型空间里 y 向下为正，头顶 -8、脚底 +24，共 32 个单位 = 2 格高。
 * 26.4 里 0.9375 只在玩家的 AvatarRenderer.scale() 里，怪物模型不缩，
 * 而且 LIFT 的 1.5 正好等于 24/16——两者一起才让脚底落在 0。 */
export const RIG_ROOT = { translate: [0, 1.5, 0], scale: 1 / 16 };

/* 绕 pivot 转欧拉角（度，顺序 z→y→x，和原版 ModelPart 一致），返回新角点 */
export function rotateAboutPivot(c, pivot, [rx, ry, rz]) {
  let x = c[0] - pivot[0], y = c[1] - pivot[1], z = c[2] - pivot[2];
  const d = Math.PI / 180;
  if (rz) { const a = rz * d, cs = Math.cos(a), sn = Math.sin(a); [x, y] = [x * cs - y * sn, x * sn + y * cs]; }
  if (ry) { const a = ry * d, cs = Math.cos(a), sn = Math.sin(a); [x, z] = [x * cs + z * sn, -x * sn + z * cs]; }
  if (rx) { const a = rx * d, cs = Math.cos(a), sn = Math.sin(a); [y, z] = [y * cs - z * sn, y * sn + z * cs]; }
  return [x + pivot[0], y + pivot[1], z + pivot[2]];
}

/* parts: [{ tex:[u,v], box:[x,y,z,w,h,d], pose:[px,py,pz] }] → 面列表
 * pose（可选）：{ partName: [rx,ry,rz] }，按 pivot 旋转 */
export function buildRig(parts, angles = {}) {
  const out = [];
  for (const p of parts) {
    const [u, v] = p.tex;
    const [x, y, z, w, h, d] = p.box;
    const [px, py, pz] = p.pose;
    /* 盔甲盒子只放大几何、不改 UV：uvBox 保留原始 8×12×4 的展开尺寸 */
    const uv = boxUV({ u, v, w, h, d, ...(p.uvBox || {}) });
    for (const dir of DIRS) {
      const rot = angles[p.name];
      const corners = FACES[dir](x, y, z, w, h, d).map(([cx, cy, cz]) => {
        const wc = [cx + px, cy + py, cz + pz];
        return rot ? rotateAboutPivot(wc, [px, py, pz], rot) : wc;
      });
      out.push({ part: p.name, dir, corners, uv: uv[dir] });
    }
  }
  return out;
}
