/* 人形骨架常量 —— 从 client.jar 的 HumanoidModel.createMesh 里读出来的
 * （javap -p -c net/minecraft/client/model/HumanoidModel.class）
 *
 * 单位都是 1/16 方块，y 向下为正；pose 是 part 的 pivot。
 * 僵尸 / 骷髅 / 村民的静态站姿都从这张表起步，只差贴图与个别尺寸。
 */
//    GitHub@StarsailsClover
import { ANIMAL_PARTS } from './animalParts.js';

export const HUMANOID = [
  { name: 'head',       tex: [0, 0],    box: [-4, -8, -4, 8, 8, 8],  pose: [0, 0, 0],    parent: null },
  { name: 'hat',        tex: [32, 0],   box: [-4, -8, -4, 8, 8, 8],  pose: [0, 0, 0],    parent: 'head', grow: 0.5 },
  { name: 'body',       tex: [16, 16],  box: [-4, 0, -2, 8, 12, 4],  pose: [0, 0, 0],    parent: null },
  { name: 'right_arm',  tex: [40, 16],  box: [-3, -2, -2, 4, 12, 4], pose: [-5, 2, 0],   parent: 'body' },
  { name: 'left_arm',   tex: [40, 16],  box: [-1, -2, -2, 4, 12, 4], pose: [5, 2, 0],    parent: 'body', mirrorLike: true },
  { name: 'right_leg',  tex: [0, 16],   box: [-2, 0, -2, 4, 12, 4],  pose: [-1.9, 12, 0], parent: null },
  { name: 'left_leg',   tex: [0, 16],   box: [-2, 0, -2, 4, 12, 4],  pose: [1.9, 12, 0],  parent: null, mirrorLike: true },
];

/* 玩家有粗/细两种手臂：classic 4 texel（Steve）、slim 3 texel（Alex）。
 * 原版 PlayerModel(boolean slim) 里只改手臂宽度与内缩 1 texel，其余 part 不变。 */
export function humanoid({ slim = false } = {}) {
  /* 玩家皮肤的左臂 UV 在 32,48，右臂在 40,16；僵尸贴图没有 32,48 这一段，
   * 所以不能把 HUMANOID 全局改掉，只在这里为玩家覆盖。 */
  return HUMANOID.map((p) => {
    if (p.name === 'left_arm') return { ...p, tex: [32, 48], box: slim ? [-1, -2, -2, 3, 12, 4] : p.box };
    if (p.name === 'right_arm' && slim) return { ...p, box: [-2, -2, -2, 3, 12, 4] };
    return p;
  });
}

/* 盒子在 part 局部坐标里的 (x,y,z,w,h,d) */
export function boxOf(part) {
  const [x, y, z, w, h, d] = part.box;
  return { x, y, z, w, h, d };
}

/* 贴图 UV 偏移 */
export const texOf = (part) => ({ u: part.tex[0], v: part.tex[1] });

/* 骷髅：四肢比人形细一圈（2 texel），头和身体沿用 8 宽。
 * 常量来自 javap SkeletonModel：right_arm box(-1,-2,-1, 2,12,2) @(-5,2,0)，leg 同理。 */
export const SKELETON = HUMANOID.filter((p) => p.name !== 'hat').map((p) => {
  if (p.name === 'right_arm') return { ...p, box: [-1, -2, -1, 2, 12, 2] };
  if (p.name === 'left_arm') return { ...p, box: [-1, -2, -1, 2, 12, 2] };
  if (p.name === 'right_leg') return { ...p, box: [-1, 0, -1, 2, 12, 2] };
  if (p.name === 'left_leg') return { ...p, box: [-1, 0, -1, 2, 12, 2] };
  return p;
});

/* 盔甲架：ArmorStandModel.createMesh 的盒子。头和四肢都很细，另有身体木棍、肩棍和底座。
 * 贴图 64×64（entity/armorstand/armorstand.png）。 */
export const ARMOR_STAND = [
  { name: 'head',             tex: [0, 0],   box: [-1, -7, -1, 2, 7, 2],   pose: [0, 1, 0] },
  { name: 'body',             tex: [0, 26],  box: [-6, 0, -1.5, 12, 3, 3],  pose: [0, 0, 0] },
  { name: 'right_arm',        tex: [24, 0],  box: [-2, -2, -1, 2, 12, 2],  pose: [-5, 2, 0] },
  { name: 'left_arm',         tex: [32, 16], box: [0, -2, -1, 2, 12, 2],   pose: [5, 2, 0], mirrorLike: true },
  { name: 'right_leg',        tex: [8, 0],   box: [-1, 0, -1, 2, 11, 2],   pose: [-1.9, 12, 0] },
  { name: 'left_leg',         tex: [40, 16], box: [-1, 0, -1, 2, 11, 2],   pose: [1.9, 12, 0], mirrorLike: true },
  { name: 'right_body_stick', tex: [16, 0],  box: [-3, 3, -1, 2, 7, 2],    pose: [0, 0, 0] },
  { name: 'left_body_stick',  tex: [48, 16], box: [1, 3, -1, 2, 7, 2],     pose: [0, 0, 0] },
  { name: 'shoulder_stick',   tex: [0, 48],  box: [-4, 10, -1, 8, 2, 2],   pose: [0, 0, 0] },
  { name: 'base_plate',       tex: [0, 32],  box: [-6, 11, -6, 12, 1, 12], pose: [0, 12, 0] },
];

/* 村民：不是人形骨架。26.4 VillagerModel.createBodyModel 里鼻/帽檐是 head 的子节点，
 * 两条手臂和交叉臂都挂在同一个 arms 部件上，腿比人形短。贴图 64×64。
 * 常量来自 javap net.minecraft.client.model.npc.VillagerModel。 */
export const VILLAGER = [
  { name: 'head', pose: [0, 0, 0], boxes: [
    { tex: [0, 0], box: [-4, -10, -4, 8, 10, 8] },
    { tex: [32, 0], box: [-4.51, -10.51, -4.51, 9.02, 11.02, 9.02], uv: { w: 8, h: 10, d: 8 } },
  ] },
  { name: 'hat_rim', pose: [0, 0, 0], rot: [-90, 0, 0], boxes: [
    { tex: [30, 47], box: [-8, -8, -6, 16, 16, 1] },
  ] },
  { name: 'nose', pose: [0, -2, 0], boxes: [
    { tex: [24, 0], box: [-1, -1, -6, 2, 4, 2] },
  ] },
  { name: 'body', pose: [0, 0, 0], boxes: [
    { tex: [16, 20], box: [-4, 0, -3, 8, 12, 6] },
    { tex: [0, 38], box: [-4.5, -0.5, -3.5, 9, 21, 7], uv: { w: 8, h: 20, d: 6 } },
  ] },
  { name: 'arms', pose: [0, 3, -1], rot: [-42.9718, 0, 0], boxes: [
    { tex: [44, 22], box: [-8, -2, -2, 4, 8, 4] },
    { tex: [44, 22], box: [4, -2, -2, 4, 8, 4], mirror: true },
    { tex: [40, 38], box: [-4, 2, -2, 8, 4, 4] },
  ] },
  { name: 'right_leg', pose: [-2, 12, 0], boxes: [{ tex: [0, 22], box: [-2, 0, -2, 4, 12, 4] }] },
  { name: 'left_leg', pose: [2, 12, 0], boxes: [{ tex: [0, 22], box: [-2, 0, -2, 4, 12, 4], mirror: true }] },
];

/* 苦力怕：头 8³、身 8×12×4、四条 4×6×4 的腿，贴图 64×32。
 * 常量来自 26.4 CreeperModel.createMesh（世界端 mobs.js 原先也抄了一份）。 */
export const CREEPER = [
  { name: 'head',   tex: [0, 0],   box: [-4, -8, -4, 8, 8, 8], pose: [0, 6, 0],   parent: null },
  { name: 'body',   tex: [16, 16], box: [-4, 0, -2, 8, 12, 4], pose: [0, 6, 0],   parent: null },
  { name: 'leg_fl', tex: [0, 16],  box: [-2, 0, -2, 4, 6, 4],  pose: [-2, 18, -4], parent: null },
  { name: 'leg_fr', tex: [0, 16],  box: [-2, 0, -2, 4, 6, 4],  pose: [2, 18, -4],  parent: null },
  { name: 'leg_bl', tex: [0, 16],  box: [-2, 0, -2, 4, 6, 4],  pose: [-2, 18, 4],  parent: null },
  { name: 'leg_br', tex: [0, 16],  box: [-2, 0, -2, 4, 6, 4],  pose: [2, 18, 4],   parent: null },
];

/* 幼年村民：26.4 BabyVillagerModel.createBodyModel() 的独立模型，
 * 不是把 VillagerModel 整体缩 0.5。手/中间臂是 arms 的子节点，先在子枢轴
 * 旋 -60°，再随 arms 走；头/帽/帽檐/鼻都挂在 head 上，腿 3 texel 高。
 * 贴图是 villager_baby.png，type 层用 baby/<type>.png。 */
export const BABY_VILLAGER = [
  { name: 'arms', pose: [0, 17.5, 0], boxes: [
    { tex: [36, 15], box: [-1, -2.4925, -1.8401, 2, 4, 2], prePivot: [-3, 1.4025, -0.9599], preRot: [-60, 0, 0] },
    { tex: [16, 15], box: [5, -2.4925, -1.8401, 2, 4, 2], prePivot: [-3, 1.4025, -0.9599], preRot: [-60, 0, 0] },
    { tex: [24, 17], box: [-2, -0.9924, -0.9825, 4, 2, 2], prePivot: [0, 0.9024, -1.8175], preRot: [-60, 0, 0] },
  ] },
  { name: 'right_leg', pose: [-1, 21.5, 0], boxes: [{ tex: [8, 23], box: [-1, -0.5, -1, 2, 3, 2] }] },
  { name: 'left_leg', pose: [1, 21.5, 0], boxes: [{ tex: [0, 23], box: [-1, -0.5, -1, 2, 3, 2] }] },
  { name: 'head', pose: [0, 16, 0], boxes: [
    { tex: [0, 0], box: [-4, -8, -3.5, 8, 8, 7], tag: 'head' },
    { tex: [0, 30], box: [-4.3, -8.3, -3.8, 8.6, 8.6, 7.6], uv: { w: 8, h: 8, d: 7 }, tag: 'hat' },
    { tex: [0, 45], box: [-7, -5, -6, 14, 1, 12], tag: 'hat_rim' },
    { tex: [23, 0], box: [-1, -2, -4.5, 2, 2, 1], tag: 'nose' },
  ] },
  { name: 'body', pose: [0, 18.75, 0], boxes: [{ tex: [0, 15], box: [-2, -2.75, -1.5, 4, 5, 3] }] },
  { name: 'bb_main', pose: [0.5, 24, 0], boxes: [{ tex: [16, 21], box: [-2.7, -8.2, -1.7, 4.4, 6.4, 3.4], uv: { w: 4, h: 6, d: 3 } }] },
];

/* 按实体取骨架：僵尸/玩家用 HUMANOID（可 slim），骷髅用 SKELETON，村民用 VILLAGER，
 * 盔甲架用 ARMOR_STAND，苦力怕用 CREEPER；baby 只影响村民。 */
export function rigFor(kind = 'zombie', { baby = false } = {}) {
  if (kind === 'skeleton' || kind === 'stray' || kind === 'wither_skeleton') return SKELETON;
  if (kind === 'armor_stand') return ARMOR_STAND;
  if (kind === 'creeper') return CREEPER;
  if (kind === 'villager') return baby ? BABY_VILLAGER : VILLAGER;
  if (ANIMAL_PARTS[kind]) return ANIMAL_PARTS[kind];
  if (kind === 'player_slim') return humanoid({ slim: true });
  if (kind === 'player') return humanoid({ slim: false });
  return HUMANOID;
}

/* 片段通道名 → 骨架 part 名。苦力怕没有手臂：把四条腿按原版对角相位
 * （前左/后右一组、前右/后左一组）接到 rleg/lleg/rarm/larm 四个通道上。 */
export function mapPose(kind, pose = {}) {
  /* 僵尸/尸壳/溺尸的默认姿势是双臂向前平举；片段里的摆臂叠加在这个 -90° 之上，
   * 否则待机时手臂会像玩家一样垂在身体两侧。数值来自 ZombieModel/AnimationUtils。 */
  if (kind === 'zombie' || kind === 'husk' || kind === 'drowned') {
    const base = -90;
    const add = (a) => [ (a?.[0] || 0) + base, a?.[1] || 0, a?.[2] || 0 ];
    return { ...pose, right_arm: add(pose.right_arm), left_arm: add(pose.left_arm) };
  }
  if (kind !== 'creeper') return pose;
  const rArm = pose.rarm || pose.right_arm;
  const lArm = pose.larm || pose.left_arm;
  const out = {
    head: pose.head,
    body: pose.body,
    leg_fl: pose.rleg || pose.right_leg || [0, 0, 0],
    leg_br: lArm,
    leg_fr: pose.lleg || pose.left_leg || [0, 0, 0],
    leg_bl: rArm,
  };
  if (!out.leg_br) out.leg_br = out.leg_fl;
  if (!out.leg_bl) out.leg_bl = out.leg_fr;
  return out;
}
