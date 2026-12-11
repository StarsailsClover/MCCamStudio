/* 26.4 方块实体的头颅模型：SkullModel / DragonHeadModel
 *
 * 这里只做静态几何；头颅的朝向由方块状态/方块实体在渲染时旋转，
 * ItemStudio 先按原版模型正面朝 +Z 摆正，后续接方块实体状态时再套旋转。
 * 贴图来自 26.4 jar，不是图集里裁出来的 16×16 小图。
 */
//    GitHub@StarsailsClover
import { buildRig } from '../entity/rig.js';

const NAMESPACE = /^minecraft:/;

/* SkullModel.createHeadModel(): 8×8×8，texOffs(0,0) */
const SKULL_HEAD = [{
  name: 'head',
  pose: [0, 0, 0],
  boxes: [{ tex: [0, 0], box: [-4, -8, -4, 8, 8, 8] }],
}];

/* DragonHeadModel.createHeadLayer()：模型自带 0.75 缩放。
 * buildRig 不做 PartPose.scale，所以盒子几何先乘 0.75；uv 仍按未缩放尺寸展开。
 * 下颚是 head 的子节点，静态时把子节点枢轴烘进盒子，再挂到 head 上。 */
const S = 0.75;
const sbox = ([x, y, z, w, h, d], pivot = [0, 0, 0]) => [
  (x + pivot[0]) * S, (y + pivot[1]) * S, (z + pivot[2]) * S,
  w * S, h * S, d * S,
];
const uv = (w, h, d) => ({ w, h, d });
const dragonBox = (tex, box, pivot) => ({ tex, box: sbox(box, pivot), uv: uv(box[3], box[4], box[5]) });

const JAW_PIVOT = [0, 4, -8];
const DRAGON_HEAD = [{
  name: 'head',
  pose: [0, -7.986666, 0],
  boxes: [
    dragonBox([176, 44], [-6, -1, -24, 12, 5, 16]),       // upper_lip
    { ...dragonBox([112, 30], [-8, -8, -10, 16, 16, 16]), mirror: true }, // upper_head
    dragonBox([0, 0], [-5, -12, -4, 2, 4, 6]),           // scale（左）
    dragonBox([112, 0], [-5, -3, -22, 2, 2, 4]),         // nostril（左）
    dragonBox([0, 0], [3, -12, -4, 2, 4, 6]),            // scale（右）
    dragonBox([112, 0], [3, -3, -22, 2, 2, 4]),          // nostril（右）
    /* jaw：子节点 pivot (0,4,-8)，盒子 (-6,0,-16,12,4,16) */
    dragonBox([176, 65], [-6, 0, -16, 12, 4, 16], JAW_PIVOT),
  ],
}];

const MODELS = {
  skeleton_skull: { model: SKULL_HEAD, tex: 'entity/skull/skeleton', file: 'skull_skeleton.png', fit: false },
  skeleton_wall_skull: { model: SKULL_HEAD, tex: 'entity/skull/skeleton', file: 'skull_skeleton.png', fit: false },
  dragon_head: { model: DRAGON_HEAD, tex: 'entity/skull/dragon', file: 'skull_dragon.png', fit: true },
  dragon_wall_head: { model: DRAGON_HEAD, tex: 'entity/skull/dragon', file: 'skull_dragon.png', fit: true },
};

const translate = (faces, [x, y, z]) => faces.map((f) => ({
  ...f,
  corners: f.corners.map(([cx, cy, cz]) => [cx + x, cy + y, cz + z]),
}));

/* 实体模型是 y 向下、正面朝 -Z；ItemStudio 是 y 向上、正面相机在 +Z。
 * 绕 X 轴转 180°（x 不变，y/z 取反）同时完成这两件事：头顶回到上方，正面朝向镜头。
 * 这是正常旋转（det=+1），贴图不会左右反，也不需要再单独翻面。 */
const faceFront = (faces) => faces.map((f) => ({
  ...f,
  corners: f.corners.map(([x, y, z]) => [x, -y, -z]),
}));

/* 将模型的包围盒等比缩放到 16³ 内，x/z 居中、底面落在 y=0。
 * 龙首原模型约 22.5 texel 深，不缩放会伸出方块外。 */
function fitToBlock(faces, size = 16) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const f of faces) for (const c of f.corners) {
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], c[k]); hi[k] = Math.max(hi[k], c[k]); }
  }
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  const s = size / span;
  const cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2;
  return faces.map((f) => ({
    ...f,
    corners: f.corners.map(([x, y, z]) => [
      (x - cx) * s + size / 2,
      (y - lo[1]) * s,
      (z - cz) * s + size / 2,
    ]),
  }));
}

/* 返回 { tex, file, faces }，faces 是 0..16 的方块模型空间。 */
export function skullFor(id) {
  const key = String(id || '').replace(NAMESPACE, '');
  const d = MODELS[key];
  if (!d) return null;
  let faces = buildRig(d.model);
  faces = faceFront(faces);
  faces = d.fit ? fitToBlock(faces) : translate(faces, [8, 0, 8]);
  return { tex: d.tex, file: d.file, faces };
}

export const SKULL_IDS = Object.keys(MODELS);
