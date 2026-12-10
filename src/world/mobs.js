/* 世界里的生物（人类的僵尸 / 骷髅 / 尸壳 / 溺尸）
 *
 * 顶点格式与角色完全一致（pos3 uv2 shade bone overlay），所以后端不用新管线，
 * 只是换一份几何、换一张图集、按骨矩阵摆一次。
 *
 * 模型空间是原版 ModelPart 的坐标系：y 向下、单位 1/16 格、脚在 y=24。
 * 因此骨矩阵里带着「翻转 + 0.9375 缩放 + 抬高 1.5」，顶点直接存原版角点，
 * 和 src/entity/rig.js 的角点一一对应，列主序与 src/lib/mat4.js 相同。
 */
//    GitHub@StarsailsClover
import { buildRig } from '../entity/rig.js';
import { rigFor } from '../entity/parts.js';
import { BONE_INDEX } from '../lib/charGeom.js';
import { mat } from '../lib/mat4.js';

/* 每种生物：骨架表、手臂静止角（僵尸/尸壳/溺尸手臂平举 -90°，骷髅几乎垂下）。
 * 贴图格子由 public/entity/atlas.json 给出，几何 UV 在这里加上格子偏移。 */
export const MOB_KINDS = {
  zombie: { rig: 'zombie', arms: -90 },
  husk: { rig: 'zombie', arms: -90 },
  drowned: { rig: 'zombie', arms: -90 },
  skeleton: { rig: 'skeleton', arms: -5 },
};

const BONE_OF = {
  head: BONE_INDEX.head, hat: BONE_INDEX.head,
  body: BONE_INDEX.body,
  right_arm: BONE_INDEX.rarm, left_arm: BONE_INDEX.larm,
  right_leg: BONE_INDEX.rleg, left_leg: BONE_INDEX.lleg,
};

/* 面朝向 → 明暗：和角色几何用同一组常数（顶 1、底 0.5、前后 0.8、左右 0.62） */
const SHADE = { up: 1.0, down: 0.5, north: 0.8, south: 0.8, east: 0.62, west: 0.62 };

/* rig.js 的 buildRig 已经把 pivot 加进角点了，这里只把「面」拆成三角形 */
export function buildMobGeometry(kind, meta) {
  const spec = MOB_KINDS[kind];
  if (!spec) throw new Error(`未知生物：${kind}`);
  const cell = meta?.kinds?.[kind]?.cell || [0, 0];
  const AW = meta?.width || 64, AH = meta?.height || 64, CELL = meta?.cell || 64;
  const rig = buildRig(rigFor(spec.rig));
  /* 手臂的静止角（僵尸平举）直接烘进角点：绕肩枢轴转一次，骨矩阵里就不再带这个角。
   * 这样手臂的朝向完全由这里的 CPU 数学决定，不再依赖骨矩阵在 GPU 上的解释。 */
  const armA = spec.arms * Math.PI / 180;
  const ca = Math.cos(armA), sa = Math.sin(armA);
  const swing = (c, pv) => {
    const dy = c[1] - pv[1], dz = c[2] - pv[2];
    return [c[0], pv[1] + dy * ca - dz * sa, pv[2] + dy * sa + dz * ca];
  };
  const out = new Float32Array(rig.length * 6 * 8);
  let o = 0;
  for (const f of rig) {
    const [u0, v0, u1, v1] = f.uv;
    const ua = (u0 + cell[0]) / AW, ub = (u1 + cell[0]) / AW;
    const va = (v0 + cell[1]) / AH, vb = (v1 + cell[1]) / AH;
    const uv = [[ua, va], [ub, va], [ub, vb], [ua, vb]];
    const bone = BONE_OF[f.part] ?? BONE_INDEX.body;
    const sh = SHADE[f.dir] ?? 0.8;
    for (const k of [0, 1, 2, 0, 2, 3]) {
      let c = f.corners[k];
      if (f.part === 'right_arm') c = swing(c, ARM_PIVOT.rarm);
      else if (f.part === 'left_arm') c = swing(c, ARM_PIVOT.larm);
      out[o++] = c[0]; out[o++] = c[1]; out[o++] = c[2];
      out[o++] = uv[k][0]; out[o++] = uv[k][1];
      out[o++] = sh; out[o++] = bone; out[o++] = 0;
    }
  }
  return out.subarray(0, o);
}

/* 骨矩阵：六根骨各 16 float。piv 用原版 pivot，角用「度」。
 * A 在模型空间（y 向下）里绕枢轴转；B 再把它翻成世界方向：T(0,1.5,0)·P·A。 */
const S = 0.9375 / 16;
const P = new Float32Array([S, 0, 0, 0, 0, -S, 0, 0, 0, 0, S, 0, 0, 0, 0, 1]);
const LIFT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.5, 0, 1]);

export const ARM_PIVOT = { rarm: [-5, 2, 0], larm: [5, 2, 0] };

const PIVOT = {
  head: [0, 0, 0], body: [0, 0, 0],
  rarm: [-5, 2, 0], larm: [5, 2, 0],
  rleg: [-1.9, 12, 0], lleg: [1.9, 12, 0],
};

const D = Math.PI / 180;

/* pose: { head:[rx,ry,rz], rarm:[...], ... }，单位度；缺省用该生物的手臂静止角 */
export function mobBones(kind, pose = {}) {
  const spec = MOB_KINDS[kind] || MOB_KINDS.zombie;
  /* 角度统一用「度」：pose 里传进来的也是度，最后一步才乘 D */
  const ang = {
    head: pose.head || [0, 0, 0],
    body: pose.body || [0, 0, 0],
    /* 手臂静止角已经烘进几何了，这里默认给 0，pose 里的角度就是相对静止姿态的增量 */
    rarm: pose.rarm || [0, 0, 0],
    larm: pose.larm || [0, 0, 0],
    rleg: pose.rleg || [0, 0, 0],
    lleg: pose.lleg || [0, 0, 0],
  };
  const out = new Float32Array(6 * 16);
  for (const [name, idx] of Object.entries(BONE_INDEX)) {
    const [rx, ry, rz] = ang[name] || [0, 0, 0];
    const A = mat.pivotTrs(PIVOT[name] || [0, 0, 0], rx * D, ry * D, rz * D);
    out.set(mat.mul(mat.mul(LIFT, P), A), idx * 16);
  }
  return out;
}
