/* 26.4 方块实体的头颅模型：SkullModel / DragonHeadModel
 *
 * 这里做静态几何与方块状态变换：地面头颅的 0..15 旋转、墙挂头颅的四个朝向。
 * 变换顺序按 26.4 SkullBlockRenderer：T · R · scale(-1,-1,1)；
 * 本文件把 scale(-1,-1,1) 先烘进 faceFront，再套 T/R。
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

/* PiglinHeadModel.createHeadModel -> PiglinModel.addHead：
 * 头 10×8×8（tex 0,0），猪鼻 4×4×1（31,1），两颗獠牙（2,4 / 2,0）。
 * 耳朵是 head 的子节点：局部 pivot ±4.5,-6,0，静态绕 Z ±30°；用 preRot/prePivot
 * 把子骨变换烘进盒子，之后仍随 head 一起做地面/墙挂旋转。 */
const PIGLIN_HEAD = [{
  name: 'head',
  pose: [0, 0, 0],
  boxes: [
    { tex: [0, 0], box: [-5, -8, -4, 10, 8, 8] },
    { tex: [31, 1], box: [-2, -4, -5, 4, 4, 1] },
    { tex: [2, 4], box: [2, -2, -5, 1, 2, 1] },
    { tex: [2, 0], box: [-3, -2, -5, 1, 2, 1] },
    { tex: [51, 6], box: [0, 0, -2, 1, 5, 4], preRot: [0, 0, -30], prePivot: [4.5, -6, 0] },
    { tex: [39, 6], box: [-1, 0, -2, 1, 5, 4], preRot: [0, 0, 30], prePivot: [-4.5, -6, 0] },
  ],
}];

const MODELS = {
  skeleton_skull: { model: SKULL_HEAD, tex: 'entity/skeleton/skeleton', file: 'skull_skeleton.png', fit: false },
  skeleton_wall_skull: { model: SKULL_HEAD, tex: 'entity/skeleton/skeleton', file: 'skull_skeleton.png', fit: false, wall: true },
  wither_skeleton_skull: { model: SKULL_HEAD, tex: 'entity/skeleton/wither_skeleton', file: 'wither_skeleton.png', fit: false },
  wither_skeleton_wall_skull: { model: SKULL_HEAD, tex: 'entity/skeleton/wither_skeleton', file: 'wither_skeleton.png', fit: false, wall: true },
  zombie_head: { model: SKULL_HEAD, tex: 'entity/zombie/zombie', file: 'zombie.png', fit: false },
  zombie_wall_head: { model: SKULL_HEAD, tex: 'entity/zombie/zombie', file: 'zombie.png', fit: false, wall: true },
  creeper_head: { model: SKULL_HEAD, tex: 'entity/creeper/creeper', file: 'creeper.png', fit: false },
  creeper_wall_head: { model: SKULL_HEAD, tex: 'entity/creeper/creeper', file: 'creeper.png', fit: false, wall: true },
  piglin_head: { model: PIGLIN_HEAD, tex: 'entity/piglin/piglin', file: 'piglin.png', fit: false },
  piglin_wall_head: { model: PIGLIN_HEAD, tex: 'entity/piglin/piglin', file: 'piglin.png', fit: false, wall: true },
  player_head: { model: SKULL_HEAD, tex: 'entity/player/wide/steve', file: 'player_steve.png', fit: false },
  player_wall_head: { model: SKULL_HEAD, tex: 'entity/player/wide/steve', file: 'player_steve.png', fit: false, wall: true },
  dragon_head: { model: DRAGON_HEAD, tex: 'entity/enderdragon/dragon', file: 'skull_dragon.png', fit: true },
  dragon_wall_head: { model: DRAGON_HEAD, tex: 'entity/enderdragon/dragon', file: 'skull_dragon.png', fit: true, wall: true },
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

/* 将模型的包围盒等比缩放到 16³ 内，x/z 以原点为中心、底面落在 y=0。
 * 龙首原模型约 22.5 texel 深，不缩放会伸出方块外；平移留给方块状态变换。 */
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
      (x - cx) * s,
      (y - lo[1]) * s,
      (z - cz) * s,
    ]),
  }));
}

/* 绕 Y 轴旋转（度）。JOML/Y 轴正向：x' = x cos + z sin，z' = -x sin + z cos。 */
function rotateY(faces, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return faces.map((f) => ({
    ...f,
    corners: f.corners.map(([x, y, z]) => [x * c + z * s, y, -x * s + z * c]),
  }));
}

/* 26.4 WallAndGroundTransformations：
 *   地面：T(0.5, 0, 0.5) · R(-rotationSegment*22.5°) · S(-1,-1,1)
 *   墙挂：T(0.5 - stepX*0.25, 0.25, 0.5 - stepZ*0.25) · R(-opposite.toYRot()) · S(-1,-1,1)
 * 模型坐标是 1/16 方块，所以 0.5/0.25 要乘 16；scale(-1,-1,1) 已由 faceFront 完成。
 * facing 的步进方向与 MC Direction 一致：north (0,-1) / south (0,1) / west (-1,0) / east (1,0)。
 */
const STEP = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] };
const Y_ROT = { south: 0, west: 90, north: 180, east: 270 };
const OPPOSITE = { north: 'south', south: 'north', west: 'east', east: 'west' };

function groundTransform(faces, rotation = 0) {
  const seg = ((Number(rotation) || 0) % 16 + 16) % 16;
  const turned = rotateY(faces, -seg * 22.5);
  return translate(turned, [8, 0, 8]);
}

function wallTransform(faces, facing = 'north') {
  const dir = STEP[facing] || STEP.north;
  const turned = rotateY(faces, -(Y_ROT[OPPOSITE[facing] || 'south']));
  return translate(turned, [8 - dir[0] * 4, 4, 8 - dir[1] * 4]);
}

/* 返回 { tex, file, faces }，faces 是 0..16 的方块模型空间。
 * opts.rotation 是地面头颅 0..15 的 RotationSegment；opts.facing 是墙挂朝向。 */
export function skullFor(id, opts = {}) {
  const key = String(id || '').replace(NAMESPACE, '');
  const d = MODELS[key];
  if (!d) return null;
  const wall = opts.wall != null ? !!opts.wall : !!d.wall;
  let faces = buildRig(d.model);
  faces = faceFront(faces);
  faces = d.fit ? fitToBlock(faces) : faces;
  faces = wall
    ? wallTransform(faces, opts.facing || 'north')
    : groundTransform(faces, opts.rotation || 0);
  return { tex: d.tex, file: d.file, wall, faces };
}

export const SKULL_IDS = Object.keys(MODELS);
