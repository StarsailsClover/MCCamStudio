/* 骨架 → 可渲染的面（E0 最后一块：静态站姿）
 * 只做两件事：按 pivot 摆放盒子、按 boxUV 给六个面贴 UV。
 * 不做蒙皮、不做动画——那是 E1 的事。
 */
//    GitHub@StarsailsClover
import { boxUV, faceUV, DIRS } from './boxUV.js';

export const FACES = {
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

/* parts: [{ tex:[u,v], box:[x,y,z,w,h,d], pose:[px,py,pz] }]
 * 或   [{ name, pose, rot?, boxes:[{ tex, box, mirror? }] }] —— 一个部位挂多个盒子
 *      （牛的头上有吻和两只角），每个盒子各自 texOffs；rot 是 PartPose 的静态旋转（度）。
 * pose（可选）：{ partName: [rx,ry,rz] }，按 pivot 旋转，叠在静态 rot 之后。
 * 面的 cellKind 透传出去：羊的毛层在另一格图集里，UV 要按那一格归一。 */
export function buildRig(parts, angles = {}) {
  const out = [];
  for (const p of parts) {
    const [px, py, pz] = p.pose;
    const rot = angles[p.name];
    const stat = p.rot || null;
    const boxes = p.boxes || [{ tex: p.tex, box: p.box }];
    for (const b of boxes) {
      const [u, v] = b.tex;
      const [x, y, z, w, h, d] = b.box;
      /* 盔甲盒子只放大几何、不改 UV：uvBox 保留原始 8×12×4 的展开尺寸 */
      /* CubeDeformation 只放大几何，不改 UV：原版的贴图是按未膨胀的 w/h/d 摊开的
       * （羊的毛层就是靠这个才落在 64×32 的 wool 贴图里）。盒子可以各带一份 uv 尺寸。 */
      const mirror = !!b.mirror;
      const uv = boxUV({ u, v, w, h, d, ...(p.uvBox || {}), ...(b.uv || {}) });
      for (const dir of DIRS) {
        /* UV 必须在盒子局部坐标里算，再跟着角点一起旋转。
         * 如果拿旋转后的世界包围盒重算，前臂转成水平后 u/v 会跟着世界轴走，
         * 竖直的 4×12 手臂贴图就会被横过来。 */
        let local = FACES[dir](x, y, z, w, h, d);
        /* 子部件旋转：宝宝村民的手/中间臂是 arms 的子节点。盒子坐标是子节点
         * 局部坐标，先绕子节点原点转，再平移到子枢轴；等价于 P + R·c。
         * 不能直接绕 P 转，否则子节点的 pivot 平移会丢掉。 */
        if (b.preRot) {
          const pv = b.prePivot || [0, 0, 0];
          local = local.map((c) => {
            const r = rotateAboutPivot(c, [0, 0, 0], b.preRot);
            return [r[0] + pv[0], r[1] + pv[1], r[2] + pv[2]];
          });
        }
        const rect = mirror && dir === 'west' ? uv.east : mirror && dir === 'east' ? uv.west : uv[dir];
        const uvs = faceUV(dir, local, rect, mirror);
        const corners = local.map(([cx, cy, cz]) => {
          let wc = [cx + px, cy + py, cz + pz];
          /* 原版是 Rz·Ry·Rx 依次绕枢轴，静态 rot 先转，动画角再转一次 */
          if (stat) wc = rotateAboutPivot(wc, [px, py, pz], stat);
          if (rot) wc = rotateAboutPivot(wc, [px, py, pz], rot);
          /* 子部件挂在父骨骼上：披风/鞘翅挂在 body，父骨骼摆动要一起带走。 */
          if (p.parentRot) wc = rotateAboutPivot(wc, p.parentPivot || [0, 0, 0], p.parentRot);
          return wc;
        });
        out.push({ part: p.name, dir, corners, uv: rect, uvs, cellKind: p.cellKind || null });
      }
    }
  }
  return out;
}
