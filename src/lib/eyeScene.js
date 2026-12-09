/* 左上角的眼珠 / 肌肉示意：驱动用户写的 MinecraftEye，并把它画进幻灯片 */
import { MinecraftEye } from './eyeModel.js';

const W = 940, H = 720;   // 2× 渲染，缩到版面 470×360 保持锐利
let eye = null;
let canvas = null;

export function getEye() {
  if (eye) return eye;
  canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  eye = new MinecraftEye(canvas, {});
  eye.gl.clearColor(0, 0, 0, 0);          // 透明底，叠在幻灯片白底上
  eye.view = { yaw: -0.58, pitch: 0.20, dist: 6.4 };
  return eye;
}

/* p: 幻灯片状态；返回已经渲染好的 canvas */
const hex = (c) => (typeof c === 'string' ? c
  : '#' + c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join(''));

export function drawEyeScene(p) {
  const e = getEye();
  const s = p || {};
  const t = s.t || 0;
  // 视线：病灶带来的偏斜 + 一点生理性微动
  const gx = Math.max(-1, Math.min(1, (s.gaze || 0) * 0.75 + Math.sin(t * 0.9) * 0.05));
  const gy = Math.max(-1, Math.min(1, Math.cos(t * 0.7) * 0.10 + (s.gazeY || 0)));
  e.setGaze(gx, gy);
  // 肌肉随视线差动拉伸：去看哪边，哪边就绷紧
  e.setMuscleStretch('right', Math.max(0, gx) * (s.stretch || 1));
  e.setMuscleStretch('left', Math.max(0, -gx) * (s.stretch || 1));
  e.setMuscleStretch('top', Math.max(0, gy) * (s.stretch || 1));
  e.setMuscleStretch('bottom', Math.max(0, -gy) * (s.stretch || 1));
  if (s.sclera) e.setScleraColors(hex(s.sclera[0]), hex(s.sclera[1]));
  if (s.halves) {
    e.setIrisSplit(true);
    e.setIrisSplitColors(hex(s.halves.top), hex(s.halves.bottom));
  } else if (s.iris) {
    e.setIrisSplit(false);
    e.setIrisColor(hex(s.iris));
  }
  e.render();
  return { canvas, w: W, h: H, proj: e.lastProj, view: e.lastView };
}

/* 世界坐标 → 幻灯片坐标（列主序矩阵：view 再 proj 再 NDC） */
export function eyeMap(scene, x, y, w, h) {
  const P = scene.proj, V = scene.view;
  const mul = (m, p) => [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12] * p[3],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13] * p[3],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14] * p[3],
    m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15] * p[3],
  ];
  return (pt) => {
    const c = mul(P, mul(V, [pt[0], pt[1], pt[2], 1]));
    const nx = c[0] / c[3], ny = c[1] / c[3];
    return [x + (nx * 0.5 + 0.5) * w, y + (1 - (ny * 0.5 + 0.5)) * h];
  };
}
