/* 肢体弯折：顶点着色器里那段逻辑的 JS 版
 *   两个后端的 shader 都照这里写，单测也测这份，保证「离线算的」和「GPU 画的」是同一件事。
 * 语义：肢体只有一根骨，下半段（局部 y < 折点）绕折点折一个角，上半段不动。
 *   绕 X 轴，所以 x 分量不变；正角把下半段往后（-z）送。膝盖只能后弯 → 腿恒为正；
 *   肘既可前也可后，手臂用正负区分。
 */
import { BONE_INDEX, BEND_POINT } from './charGeom.js';

/* 骨索引 → [bend 分量的名字, 折点高度]，与 shader 里的分支一一对应 */
export const BEND_SLOT = {
  [BONE_INDEX.rarm]: { axis: 'x', point: BEND_POINT.arm },
  [BONE_INDEX.larm]: { axis: 'y', point: BEND_POINT.arm },
  [BONE_INDEX.rleg]: { axis: 'z', point: BEND_POINT.leg },
  [BONE_INDEX.lleg]: { axis: 'w', point: BEND_POINT.leg },
};

/* 把一个顶点按它所属骨的 bend 折一下，返回新坐标（模型空间） */
export function bendVertex(x, y, z, bone, bend = {}) {
  const slot = BEND_SLOT[bone];
  if (!slot) return [x, y, z];
  const ang = (bend && bend[slot.axis]) || 0;
  if (!ang || y >= slot.point) return [x, y, z];
  const c = Math.cos(ang), s = Math.sin(ang);
  const dy = y - slot.point, dz = z;
  return [x, dy * c - dz * s + slot.point, dy * s + dz * c];
}

/* 某个骨下有多少顶点会被折（给测试/调试用）。顶点 8 float，骨索引在偏移 6。 */
export function bendAffected(verts, stride, bone, bend) {
  let n = 0;
  for (let i = 0; i < verts.length; i += stride) {
    if (Math.round(verts[i + 6]) !== bone) continue;
    const [x, y, z] = bendVertex(verts[i], verts[i + 1], verts[i + 2], bone, bend);
    if (x !== verts[i] || y !== verts[i + 1] || z !== verts[i + 2]) n++;
  }
  return n;
}
