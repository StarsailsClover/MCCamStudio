/* 真实 3D 解剖模型：眼球立方 + 上斜肌 + 滑车 + 滑车神经（不是 canvas 示意图） */
import { MeshBuilder } from './geom.js';
import { M, makeLitMesh, drawLitMesh, projectPoint } from './gl.js';

const C = {
  orbit: [0.898, 0.855, 0.816],
  orbitEdge: [0.808, 0.760, 0.718],
  sclera: [0.957, 0.949, 0.933],
  cornea: [0.545, 0.792, 0.906],
  muscle: [0.804, 0.353, 0.318],
  muscleHi: [0.886, 0.470, 0.416],
  pulley: [0.902, 0.898, 0.878],
  nerve: [0.667, 0.792, 0.867],
  dark: [0.055, 0.070, 0.086],
};

const EYE = 11;      // 眼球立方边长
const FACE = EYE / 2;

/* spec = { rgb:[r,g,b], w:皮肤像素宽, h:皮肤像素高 } */
export function buildAnatomy(spec) {
//  GitHub@StarsailsClover
  const b = new MeshBuilder();
  const iris = spec.rgb;

  // 眶内软组织（后侧板 + 顶缘）
  b.box(0, 0.6, -8.4, 19.5, 16.5, 2.4, C.orbit);

  // 眼球
  b.box(0, 0, 0, EYE, EYE, EYE, C.sclera);

  // 角膜 / 虹膜 / 瞳孔（虹膜尺寸取自选区比例）
  const k = 2.55;                       // 每皮肤像素对应的模型单位
  const iw = Math.max(1.6, Math.min(5.6, spec.w * k));
  const ih = Math.max(1.6, Math.min(5.6, spec.h * k));
  b.box(0, 0, FACE + 0.42, iw + 2.6, ih + 2.6, 0.5, C.cornea);
  b.box(0, 0, FACE + 0.60, iw, ih, 0.34, iris);
  b.box(0, 0, FACE + 0.76, iw * 0.45, ih * 0.45, 0.26, C.dark);

  // 滑车（鼻侧滑轮）
  b.box(9.6, 9.4, 12.4, 4.2, 3.8, 3.8, C.pulley);
  b.box(9.6, 9.4, 12.4, 4.6, 1.0, 4.2, [0.66, 0.66, 0.64]);

  // 上斜肌：滑车 → 绕过眼球上方 → 上外侧止点
  const mus = [
    [9.6, 9.4, 12.4], [7.4, 10.2, 10.9], [4.2, 10.4, 9.2],
    [0.8, 9.8, 7.4], [-1.9, 7.6, 6.1], [-3.3, 5.0, 5.3],
  ];
  b.tube(mus, 1.55, 12, C.muscle, 0.74);
  b.tube(mus.map((p, i) => [p[0], p[1] + 0.62, p[2] + 0.28 + i * 0.02]), 0.5, 8, C.muscleHi, 0.55);

  // 滑车神经
  const nv = [[-10.9, 9.0, 12.1], [-14.7, 8.1, 13.5], [-18.6, 7.1, 14.9]];
  b.tube(nv, 0.72, 10, C.nerve, 0.86);
  b.box(-19.2, 7.0, 15.1, 1.8, 1.8, 1.8, C.pulley);

  return makeLitMesh(b.build());
}

export function anatomyCamera() {
  return {
    proj: M.persp(30 * Math.PI / 180, 1, 1, 400),
    view: M.look([-16, 12, 44], [0, 2.5, 3], [0, 1, 0]),
    model: M.identity(),
  };
}

export const ANATOMY_ANCHOR = [0, 0, 0];

//  GitHub@StarsailsClover
export function anatomyExtent(cam) {
  const xs = [-19.8, 16.2], ys = [-9.2, 11.6], zs = [-9.8, 15.4];
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const x of xs) for (const y of ys) for (const z of zs) {
    const p = projectPoint(cam.proj, cam.view, cam.model, [x, y, z]);
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
    y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
  }
  return [x0, y0, x1, y1];
}

export function drawAnatomy(mesh, cam) {
  drawLitMesh(mesh, { ...cam, light: [0.35, 0.72, 0.6] });
}
