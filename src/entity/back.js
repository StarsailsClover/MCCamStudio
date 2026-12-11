/* 玩家背部装备：披风与鞘翅。
 *
 * 几何来自 26.4 client.jar：
 *   PlayerCapeModel.createCapeLayer()：64×64 层，cape 盒 [-5,0,-1,10,16,1] @ (0,0,2)，
 *   初始绕 Y 180°；setupAnim 再叠 6°（capeLean/capeFlap）的 X 倾斜。
 *   ElytraModel.createLayer()：64×32 层，左右翼 [-10,0,0,10,20,2]（CubeDeformation 1），
 *   pivot ±5，静止时 xRot=15°、yRot=∓15°；滑翔时 yRot 收到 ±90°。
 *
 * 这两件是独立装备资产，不改玩家基础骨架、皮肤或专用 UV。
 */
//    GitHub@StarsailsClover
import { buildRig } from './rig.js';

export const CAPE_STYLES = [
  { id: 'migrator', name: 'Migrator', src: '/entity/cape_migrator.png' },
  { id: 'vanilla', name: 'One Vanilla', src: '/entity/cape_vanilla.png' },
  { id: 'mojang', name: 'Mojang Office', src: '/entity/cape_mojang.png' },
  { id: 'birthday', name: 'Birthday', src: '/entity/cape_birthday.png' },
];

export const BACK_ITEMS = [
  { id: 'cape', name: '披风', tw: 64, th: 32 },
  { id: 'elytra', name: '鞘翅', tw: 64, th: 32, src: '/entity/elytra.png' },
];

const CAPE_STYLE = new Map(CAPE_STYLES.map((s) => [s.id, s]));

export function backTexture(kind, capeStyle = 'migrator') {
  if (kind === 'elytra') return '/entity/elytra.png';
  if (kind === 'cape') return (CAPE_STYLE.get(capeStyle) || CAPE_STYLES[0]).src;
  return null;
}

/* 鞘翅两片翼：CubeDeformation(1) 让几何外扩 1 texel，UV 仍按 10×20×2 展开。
 * 静止/滑翔两个姿态都按 ElytraAnimationState.tick() 的默认目标值给。 */
function elytraParts({ bodyPose, open = false } = {}) {
  const y = open ? 90 : 15;
  const x = open ? 20 : 15;
  const parentRot = bodyPose && (bodyPose[0] || bodyPose[1] || bodyPose[2]) ? bodyPose : null;
  return [
    {
      name: 'left_wing', pose: [5, 0, 2], rot: [x, -y, 0],
      parentPivot: [0, 0, 0], parentRot,
      boxes: [{ tex: [22, 0], box: [-11, -1, -1, 12, 22, 4], uv: { w: 10, h: 20, d: 2 } }],
    },
    {
      name: 'right_wing', pose: [-5, 0, 2], rot: [x, y, 0],
      parentPivot: [0, 0, 0], parentRot,
      boxes: [{ tex: [22, 0], box: [-1, -1, -1, 12, 22, 4], uv: { w: 10, h: 20, d: 2 }, mirror: true }],
    },
  ];
}

/* 披风：挂在 body 的 (0,0,2) 子节点；静态 Y 180°，X 6° 是原版 setupAnim 的默认倾斜。
 * 走路/奔跑时 body 会绕 (0,0,0) 摆，父级旋转放在 buildRig 的 parentRot 里。 */
function capeParts({ bodyPose, time = 0 } = {}) {
  const flap = Math.sin(time * 2.1) * 1.6 + Math.sin(time * 0.73) * 0.7;
  const parentRot = bodyPose && (bodyPose[0] || bodyPose[1] || bodyPose[2]) ? bodyPose : null;
  return [{
    name: 'cape', pose: [0, 0, 2], rot: [6 + flap, 180, 0],
    parentPivot: [0, 0, 0], parentRot,
    boxes: [{ tex: [0, 0], box: [-5, 0, -1, 10, 16, 1] }],
  }];
}

export function backRig(kind, { bodyPose, time = 0, open = false } = {}) {
  if (kind === 'cape') return { faces: buildRig(capeParts({ bodyPose, time })), tw: 64, th: 32 };
  if (kind === 'elytra') return { faces: buildRig(elytraParts({ bodyPose, open })), tw: 64, th: 32 };
  return null;
}

export const isPlayer = (kind) => kind === 'player' || kind === 'player_slim';
