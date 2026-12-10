/* 人形骨架常量 —— 从 client.jar 的 HumanoidModel.createMesh 里读出来的
 * （javap -p -c net/minecraft/client/model/HumanoidModel.class）
 *
 * 单位都是 1/16 方块，y 向下为正；pose 是 part 的 pivot。
 * 僵尸 / 骷髅 / 村民的静态站姿都从这张表起步，只差贴图与个别尺寸。
 */
//    GitHub@StarsailsClover

export const HUMANOID = [
  { name: 'head',       tex: [0, 0],    box: [-4, -8, -4, 8, 8, 8],  pose: [0, 0, 0],    parent: null },
  { name: 'hat',        tex: [32, 0],   box: [-4, -8, -4, 8, 8, 8],  pose: [0, 0, 0],    parent: 'head', grow: 0.5 },
  { name: 'body',       tex: [16, 16],  box: [-4, 0, -2, 8, 12, 4],  pose: [0, 0, 0],    parent: null },
  { name: 'right_arm',  tex: [40, 16],  box: [-3, -2, -2, 4, 12, 4], pose: [-5, 2, 0],   parent: 'body' },
  { name: 'left_arm',   tex: [40, 16],  box: [-1, -2, -2, 4, 12, 4], pose: [5, 2, 0],    parent: 'body', mirrorLike: true },
  { name: 'right_leg',  tex: [0, 16],   box: [-2, 0, -2, 4, 12, 4],  pose: [-1.9, 12, 0], parent: null },
  { name: 'left_leg',   tex: [0, 16],   box: [-2, 0, -2, 4, 12, 4],  pose: [1.9, 12, 0],  parent: null, mirrorLike: true },
];

/* 盒子在 part 局部坐标里的 (x,y,z,w,h,d) */
export function boxOf(part) {
  const [x, y, z, w, h, d] = part.box;
  return { x, y, z, w, h, d };
}

/* 贴图 UV 偏移 */
export const texOf = (part) => ({ u: part.tex[0], v: part.tex[1] });
