/* 存档里的四足动物：模型盒子逐条抄自 26.4 的 `client/model/animal/*`
 *
 * 坐标就是 `CubeListBuilder.addBox(x,y,z,w,h,d)` 的原样：模型空间 y 向下、1/16 格。
 * `pose` 是 `PartPose.offset`，`rot` 是 `PartPose.rotation`（度，绕枢轴 Z→Y→X）。
 * `boxes` 里一个条目对应一次 `texOffs(u,v).addBox(...)`——同一个部位挂多个盒子
 * （牛的头+吻+两只角）时按顺序堆叠，UV 各自算。
 *
 * 变体（temperate/cold/warm）只换贴图，不动盒子；这里只写 temperate 那套几何，
 * 因为三种气候的 `createBodyLayer` 里盒子尺寸相同，差别在 `*_cold` / `*_warm` 的渲染层
 * 多一件外套——存档实体这一轮先不接那层。
 */
//    GitHub@StarsailsClover

/* QuadrupedModel.createLegs：四条腿共用一组盒子，左右镜像由 mirror 决定。
 * 猪是 createBodyMesh(6, true, false)（左腿镜像），羊是 (12, false, true)（右腿镜像），
 * 牛自己写了一份不镜像的 12 单位腿。 */
const leg = (size, texOff, mirror) => ({ tex: texOff, box: [-2, 0, -2, 4, size, 4], mirror });

const quadLegs = (size, texOff, { mirrorLeft, mirrorRight }, y, hindZ, frontZ, x) => [
  { name: 'right_hind_leg', boxes: [leg(size, texOff, mirrorRight)], pose: [-x, y, hindZ] },
  { name: 'left_hind_leg', boxes: [leg(size, texOff, mirrorLeft)], pose: [x, y, hindZ] },
  { name: 'right_front_leg', boxes: [leg(size, texOff, mirrorRight)], pose: [-x, y, frontZ] },
  { name: 'left_front_leg', boxes: [leg(size, texOff, mirrorLeft)], pose: [x, y, frontZ] },
];

const HALF_PI = 90;

/* 猪：QuadrupedModel.createBodyMesh(6, mirrorLeft=true, mirrorRight=false)
 *     + PigModel 覆写的头（8³）与鼻子 */
export const PIG_PARTS = [
  {
    name: 'head',
    pose: [0, 12, -6],
    boxes: [
      { tex: [0, 0], box: [-4, -4, -8, 8, 8, 8] },
      { tex: [16, 16], box: [-2, 0, -9, 4, 3, 1] },
    ],
  },
  { name: 'body', pose: [0, 11, 2], rot: [HALF_PI, 0, 0], boxes: [{ tex: [28, 8], box: [-5, -10, -7, 10, 16, 8] }] },
  ...quadLegs(6, [0, 16], { mirrorLeft: true, mirrorRight: false }, 18, 7, -5, 3),
];

/* 牛：CowModel.createBaseCowModel —— 头带吻与两只角，身上还有一小块乳房 */
export const COW_PARTS = [
  {
    name: 'head',
    pose: [0, 4, -8],
    boxes: [
      { tex: [0, 0], box: [-4, -4, -6, 8, 8, 6] },
      { tex: [1, 33], box: [-3, 1, -7, 6, 3, 1] },
      { tex: [22, 0], box: [-5, -5, -5, 1, 3, 1] },
      { tex: [22, 0], box: [4, -5, -5, 1, 3, 1] },
    ],
  },
  {
    name: 'body',
    pose: [0, 5, 2],
    rot: [HALF_PI, 0, 0],
    boxes: [
      { tex: [18, 4], box: [-6, -10, -7, 12, 18, 10] },
      { tex: [52, 0], box: [-2, 2, -8, 4, 6, 1] },
    ],
  },
  ...quadLegs(12, [0, 16], { mirrorLeft: false, mirrorRight: false }, 12, 7, -5, 4),
];

/* 羊：SheepModel（头 6×6×8、身 8×16×6、12 单位腿，右腿镜像）
 *     + SheepFurModel 的毛层（每面外扩，盒子 6×6×6 / 8×16×6 / 4×6×4）。
 *     毛层单独占图集里的一格，靠 cellKind 切过去。 */
export const SHEEP_PARTS = [
  { name: 'head', pose: [0, 6, -8], boxes: [{ tex: [0, 0], box: [-3, -4, -6, 6, 6, 8] }] },
  { name: 'body', pose: [0, 5, 2], rot: [HALF_PI, 0, 0], boxes: [{ tex: [28, 8], box: [-4, -10, -7, 8, 16, 6] }] },
  ...quadLegs(12, [0, 16], { mirrorLeft: false, mirrorRight: true }, 12, 7, -5, 3),
];

export const SHEEP_WOOL_PARTS = [
  {
    name: 'wool_head',
    cellKind: 'sheep_wool',
    pose: [0, 6, -8],
    boxes: [{ tex: [0, 0], box: [-3.6, -4.6, -4.6, 7.2, 7.2, 7.2], uv: { w: 6, h: 6, d: 6 } }],
  },
  {
    name: 'wool_body',
    cellKind: 'sheep_wool',
    pose: [0, 5, 2],
    rot: [HALF_PI, 0, 0],
    boxes: [{ tex: [28, 8], box: [-5.75, -11.75, -8.75, 11.5, 19.5, 9.5], uv: { w: 8, h: 16, d: 6 } }],
  },
  /* 毛层的四条腿只有 6 单位高、不镜像（SheepFurModel 里四腿共用同一个 CubeListBuilder） */
  ...quadLegs(12, [0, 16], { mirrorLeft: false, mirrorRight: false }, 12, 7, -5, 3).map((p) => ({
    ...p,
    name: 'wool_' + p.name,
    cellKind: 'sheep_wool',
    boxes: [{ tex: [0, 16], box: [-2.5, -0.5, -2.5, 5, 6, 5], uv: { w: 4, h: 6, d: 4 } }],
  })),
];

/* 鸡：AdultChickenModel —— 喙与肉垂是头的子骨（父骨旋转为 0，直接并进 pose） */
export const CHICKEN_PARTS = [
  {
    name: 'head',
    pose: [0, 15, -4],
    boxes: [
      { tex: [0, 0], box: [-2, -6, -2, 4, 6, 3] },
      { tex: [14, 0], box: [-2, -4, -4, 4, 2, 2] },
      { tex: [14, 4], box: [-1, -2, -3, 2, 2, 2] },
    ],
  },
  { name: 'body', pose: [0, 16, 0], rot: [HALF_PI, 0, 0], boxes: [{ tex: [0, 9], box: [-3, -4, -3, 6, 8, 6] }] },
  { name: 'right_leg', pose: [-2, 19, 1], boxes: [{ tex: [26, 0], box: [-1, 0, -3, 3, 5, 3] }] },
  { name: 'left_leg', pose: [1, 19, 1], boxes: [{ tex: [26, 0], box: [-1, 0, -3, 3, 5, 3] }] },
  { name: 'right_wing', pose: [-4, 13, 0], boxes: [{ tex: [24, 13], box: [0, 0, -3, 1, 4, 6] }] },
  { name: 'left_wing', pose: [4, 13, 0], boxes: [{ tex: [24, 13], box: [-1, 0, -3, 1, 4, 6] }] },
];

/* 马：AbstractEquineModel.createBodyMesh —— 26.4 的 `animal/equine`。
 * 身体自身固定 0.05 texel 外扩；头、鬃、腿、尾、耳的 CubeDeformation 由参数传入：
 *   HORSE        -> 0（普通马）
 *   HORSE_ARMOR  -> 0.1（马铠层，LayerDefinitions 里同一份 mesh 换 deformation）
 * 因此马铠不是第二套盒子，而是同一组盒子按 0.1 外扩；UV 仍用未膨胀的尺寸。
 * 头部（head / mane / upper_mouth / 耳）都挂在 head_parts 下，head_parts 绕 X 30°；
 * 尾巴挂在 body 下，原版局部 pivot (0,-5,2) + 30°；这里把 body 的 pivot 烘进尾巴，
 * 静态姿态与子骨骼关系保持等价。 */
const horseBox = (box, tex, grow = 0, extra = {}) => ({
  tex,
  box: [box[0] - grow, box[1] - grow, box[2] - grow, box[3] + grow * 2, box[4] + grow * 2, box[5] + grow * 2],
  uv: { w: box[3], h: box[4], d: box[5] },
  ...extra,
});

function makeHorseParts(armor) {
  const g = armor ? 0.1 : 0;
  return [
    {
      name: 'body',
      pose: [0, 11, 5],
      boxes: [horseBox([-5, -8, -17, 10, 10, 22], [0, 32], 0.05)],
    },
    {
      name: 'head_parts',
      pose: [0, 4, -12],
      rot: [30, 0, 0],
      boxes: [
        horseBox([-2.05, -6, -2, 4, 12, 7], [0, 35], g),
        horseBox([-3, -11, -2, 6, 5, 7], [0, 13], g),
        horseBox([-1, -11, 5.01, 2, 16, 2], [56, 36], g),
        horseBox([-2, -11, -7, 4, 5, 5], [0, 25], g),
        horseBox([0.55, -13, 4, 2, 3, 1], [19, 16], -0.001),
        horseBox([-2.55, -13, 4, 2, 3, 1], [19, 16], -0.001),
      ],
    },
    {
      name: 'left_hind_leg',
      pose: [4, 14, 7],
      boxes: [horseBox([-3, -1.01, -1, 4, 11, 4], [48, 21], g, { mirror: true })],
    },
    {
      name: 'right_hind_leg',
      pose: [-4, 14, 7],
      boxes: [horseBox([-1, -1.01, -1, 4, 11, 4], [48, 21], g)],
    },
    {
      name: 'left_front_leg',
      pose: [4, 14, -10],
      boxes: [horseBox([-3, -1.01, -1.9, 4, 11, 4], [48, 21], g, { mirror: true })],
    },
    {
      name: 'right_front_leg',
      pose: [-4, 14, -10],
      boxes: [horseBox([-1, -1.01, -1.9, 4, 11, 4], [48, 21], g)],
    },
    {
      name: 'tail',
      pose: [0, 6, 7],
      rot: [30, 0, 0],
      boxes: [horseBox([-1.5, 0, 0, 3, 14, 4], [42, 36], g)],
    },
  ];
}

export const HORSE_PARTS = makeHorseParts(false);
export const HORSE_ARMOR_PARTS = makeHorseParts(true);

/* 盔甲架用 src/entity/parts.js 的 ARMOR_STAND（和 EntityStudio 同一份），这里只登记图集格子 */
export const ANIMAL_PARTS = {
  pig: PIG_PARTS,
  cow: COW_PARTS,
  sheep: SHEEP_PARTS,
  chicken: CHICKEN_PARTS,
  horse: HORSE_PARTS,
};
