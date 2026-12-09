/* 双眼 3D 模型：竖幅眼屏 + 暗色上睑 + 按选区取色/取尺寸的虹膜块 */
import { MeshBuilder } from './geom.js';
import { M, makeLitMesh, drawLitMesh, projectPoint } from './gl.js';

const LID = [0.145, 0.152, 0.184];
const LID_EDGE = [0.235, 0.243, 0.275];
const HILITE = [0.945, 0.965, 0.975];

export const EYE_X = 5.4;
const CELL_W = 8.6, CELL_H = 12.6, CELL_D = 2.4;

export function buildEyePair(spec) {
  const s = new MeshBuilder();
  for (const x of [-EYE_X, EYE_X]) {
    s.box(x, 0, 0, CELL_W, CELL_H, CELL_D, spec.sclera);              // 巩膜面
    s.box(x, CELL_H / 2 - 1.85, CELL_D / 2 + 0.06, CELL_W, 3.7, 0.5, LID);      // 上睑
    s.box(x, CELL_H / 2 - 3.72, CELL_D / 2 + 0.08, CELL_W, 0.34, 0.5, LID_EDGE);
    s.box(x, -CELL_H / 2 + 0.5, CELL_D / 2 + 0.06, CELL_W, 1.0, 0.5, LID_EDGE); // 下睑
  }

  // 快门：单位高度，绘制时按开合度缩放，从上方压下来
  const sh = new MeshBuilder();
  const lidSkin = spec.lid || [0.86, 0.74, 0.62];
  const lidLine = [lidSkin[0] * 0.34, lidSkin[1] * 0.30, lidSkin[2] * 0.32];
  for (const x of [-EYE_X, EYE_X]) {
    sh.box(x, -0.5, CELL_D / 2 + 0.82, CELL_W, 1, 0.30, lidSkin);
    sh.box(x, -0.44, CELL_D / 2 + 0.84, CELL_W, 0.12, 0.30, lidLine);
  }

  const k = Math.max(1.1, Math.min(1.9, 9.4 / Math.max(spec.w, spec.h)));
  const iw = Math.max(1.4, Math.min(6.2, spec.w * k));
  const ih = Math.max(1.4, Math.min(6.2, spec.h * k));
  const i = new MeshBuilder();
  i.box(0, 0, 0, iw, ih, 0.42, spec.rgb);
  i.box(0, 0, 0.24, iw * 0.46, ih * 0.46, 0.3, [0.058, 0.068, 0.082]);
  i.box(-iw * 0.26, ih * 0.22, 0.40, iw * 0.13, ih * 0.13, 0.2, HILITE);
  const shd = sh.build();
  return { socket: makeLitMesh(s.build()), iris: makeLitMesh(i.build()), shutter: makeLitMesh(shd), iw, ih };
}

export function eyeCamera() {
  return {
    proj: M.persp(14 * Math.PI / 180, 1, 1, 500),
    view: M.look([0, 0, 170], [0, 0, 0], [0, 1, 0]),
    model: M.identity(),
  };
}

export const EYE_ANCHOR = [0, 0, CELL_D / 2 + 0.3];

export function eyeExtent(cam) {
  const xs = [-EYE_X - CELL_W / 2 - 0.3, EYE_X + CELL_W / 2 + 0.3];
  const ys = [-CELL_H / 2 - 0.3, CELL_H / 2 + 0.3];
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const x of xs) for (const y of ys) {
    const p = projectPoint(cam.proj, cam.view, cam.model, [x, y, 0]);
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
    y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
  }
  return [x0, y0, x1, y1];
}

export function drawEyePair(pair, cam, offL, offR, lidL = 0, lidR = 0) {
  drawLitMesh(pair.socket, { ...cam, light: [0.32, 0.66, 0.72] });
  const z = CELL_D / 2 + 0.30;
  drawLitMesh(pair.iris, { ...cam, model: M.translate(-EYE_X, offL, z), light: [0.5, 0.5, 0.5] });
  drawLitMesh(pair.iris, { ...cam, model: M.translate(EYE_X, offR, z), light: [0.5, 0.5, 0.5] });
  // 眼睑快门：开合度 0 时高度 0，1 时盖满整格（模型矩阵直接拼，M.mul 是反序的）
  const lid = (x, a) => {
    if (a <= 0.002) return;
    const h = CELL_H * Math.min(1, a);
    const model = new Float32Array([1, 0, 0, 0, 0, h, 0, 0, 0, 0, 1, 0, x, CELL_H / 2, 0, 1]);
    drawLitMesh(pair.shutter, { ...cam, model, light: [0.46, 0.72, 0.62] });
  };
  lid(-EYE_X, lidL);
  lid(EYE_X, lidR);
}
