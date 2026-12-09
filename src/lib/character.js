/* 方块角色：内层立方体 + 外层逐像素挤出的体素壳 */
import { M, makeTexMesh, projectPoint, CANVAS_SIZE } from './gl.js';

const PARTS = [
  { n: 'head', box: [-4, 4, 24, 32, -4, 4], faces: {
      top: [8, 0, 8, 8], bottom: [16, 0, 8, 8], right: [0, 8, 8, 8], front: [8, 8, 8, 8], left: [16, 8, 8, 8], back: [24, 8, 8, 8] },
    ov: { top: [40, 0, 8, 8], bottom: [48, 0, 8, 8], right: [32, 8, 8, 8], front: [40, 8, 8, 8], left: [48, 8, 8, 8], back: [56, 8, 8, 8] } },
  { n: 'body', box: [-4, 4, 12, 24, -2, 2], faces: {
      top: [20, 16, 8, 4], bottom: [28, 16, 8, 4], right: [16, 20, 4, 12], front: [20, 20, 8, 12], left: [28, 20, 4, 12], back: [32, 20, 8, 12] },
    ov: { top: [20, 32, 8, 4], bottom: [28, 32, 8, 4], right: [16, 36, 4, 12], front: [20, 36, 8, 12], left: [28, 36, 4, 12], back: [32, 36, 8, 12] } },
  { n: 'rarm', box: [-8, -4, 12, 24, -2, 2], faces: {
      top: [44, 16, 4, 4], bottom: [48, 16, 4, 4], right: [40, 20, 4, 12], front: [44, 20, 4, 12], left: [48, 20, 4, 12], back: [52, 20, 4, 12] },
    ov: { top: [44, 32, 4, 4], bottom: [48, 32, 4, 4], right: [40, 36, 4, 12], front: [44, 36, 4, 12], left: [48, 36, 4, 12], back: [52, 36, 4, 12] } },
  { n: 'larm', box: [4, 8, 12, 24, -2, 2], faces: {
      top: [36, 48, 4, 4], bottom: [40, 48, 4, 4], right: [32, 52, 4, 12], front: [36, 52, 4, 12], left: [40, 52, 4, 12], back: [44, 52, 4, 12] },
    ov: { top: [52, 48, 4, 4], bottom: [56, 48, 4, 4], right: [48, 52, 4, 12], front: [52, 52, 4, 12], left: [56, 52, 4, 12], back: [60, 52, 4, 12] } },
  { n: 'rleg', box: [-4, 0, 0, 12, -2, 2], faces: {
      top: [4, 16, 4, 4], bottom: [8, 16, 4, 4], right: [0, 20, 4, 12], front: [4, 20, 4, 12], left: [8, 20, 4, 12], back: [12, 20, 4, 12] },
    ov: { top: [4, 32, 4, 4], bottom: [8, 32, 4, 4], right: [0, 36, 4, 12], front: [4, 36, 4, 12], left: [8, 36, 4, 12], back: [12, 36, 4, 12] } },
  { n: 'lleg', box: [0, 4, 0, 12, -2, 2], faces: {
      top: [20, 48, 4, 4], bottom: [24, 48, 4, 4], right: [16, 52, 4, 12], front: [20, 52, 4, 12], left: [24, 52, 4, 12], back: [28, 52, 4, 12] },
    ov: { top: [4, 48, 4, 4], bottom: [8, 48, 4, 4], right: [0, 52, 4, 12], front: [4, 52, 4, 12], left: [8, 52, 4, 12], back: [12, 52, 4, 12] } },
];

const FACE = {
  top:    { du: [1, 0, 0], dv: [0, 0, 1],  n: [0, 1, 0],  sh: 1.00, w: 'w', h: 'd' },
  bottom: { du: [1, 0, 0], dv: [0, 0, -1], n: [0, -1, 0], sh: 0.50, w: 'w', h: 'd' },
  front:  { du: [1, 0, 0], dv: [0, -1, 0], n: [0, 0, 1],  sh: 0.80, w: 'w', h: 'h' },
  back:   { du: [-1, 0, 0], dv: [0, -1, 0], n: [0, 0, -1], sh: 0.80, w: 'w', h: 'h' },
  right:  { du: [0, 0, -1], dv: [0, -1, 0], n: [1, 0, 0],  sh: 0.62, w: 'd', h: 'h' },
  left:   { du: [0, 0, 1], dv: [0, -1, 0], n: [-1, 0, 0], sh: 0.62, w: 'd', h: 'h' },
};

const V = [];
function push(p, u, v, fu, fv, sh, part, ov) {
  V.push(p[0], p[1], p[2], u, v, sh, part, ov);
}
function quad(p0, p1, p2, p3, u0, v0, u1, v1, sh, part, ov) {
  const pts = [p0, p1, p2, p3];
  const uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
    for (const k of [a, b, c]) push(pts[k], uv[k][0], uv[k][1], k === 1 || k === 2 ? 1 : 0, k === 2 || k === 3 ? 1 : 0, sh, part, ov);
  }
}

function faceFrame(part, key, e) {
//  GitHub@StarsailsClover
  const [x0, x1, y0, y1, z0, z1] = part.box;
  const b = [x0 - e, x1 + e, y0 - e, y1 + e, z0 - e, z1 + e];
  const w = b[1] - b[0], h = b[3] - b[2], d = b[5] - b[4];
  const f = FACE[key];
  let o;
  if (key === 'top') o = [b[0], b[3], b[4]];
  if (key === 'bottom') o = [b[0], b[2], b[5]];
  if (key === 'front') o = [b[0], b[3], b[5]];
  if (key === 'back') o = [b[1], b[3], b[4]];
  if (key === 'right') o = [b[1], b[3], b[5]];
  if (key === 'left') o = [b[0], b[3], b[4]];
  const sw = f.w === 'w' ? w : (f.w === 'd' ? d : h);
  const sh = f.h === 'h' ? h : (f.h === 'w' ? w : d);
  return { o, du: f.du, dv: f.dv, n: f.n, sw, sh, shade: f.sh };
}

export function buildCharGeometry(base, thick, only = null) {
  V.length = 0;
  const alphaAt = (x, y) => (x < 0 || y < 0 || x > 63 || y > 63) ? 0 : base[(y * 64 + x) * 4 + 3];

  for (const part of PARTS) {
    if (only && !only.includes(part.n)) continue;
    const flag = part.n === 'head' ? 1 : 0;
//  GitHub@StarsailsClover
    for (const key in FACE) {
      const fr = faceFrame(part, key, 0);
      const [u0, v0, pw, ph] = part.faces[key];
      const P = (a, b) => [fr.o[0] + fr.du[0] * a * fr.sw + fr.dv[0] * b * fr.sh,
                           fr.o[1] + fr.du[1] * a * fr.sw + fr.dv[1] * b * fr.sh,
                           fr.o[2] + fr.du[2] * a * fr.sw + fr.dv[2] * b * fr.sh];
      quad(P(0, 0), P(1, 0), P(1, 1), P(0, 1), u0 / 64, v0 / 64, (u0 + pw) / 64, (v0 + ph) / 64, fr.shade, flag, 0);
    }
    if (!thick) continue;
    const inf = 0.5, t = thick;
    for (const key in FACE) {
      const fr = faceFrame(part, key, inf);
      const [u0, v0, pw, ph] = part.ov[key];
      const sx = fr.sw / pw, sy = fr.sh / ph;
      const pt = (i, j, out) => {
        const b = [fr.o[0] + fr.du[0] * i * sx + fr.dv[0] * j * sy,
                   fr.o[1] + fr.du[1] * i * sx + fr.dv[1] * j * sy,
                   fr.o[2] + fr.du[2] * i * sx + fr.dv[2] * j * sy];
        return out ? [b[0] + fr.n[0] * t, b[1] + fr.n[1] * t, b[2] + fr.n[2] * t] : b;
      };
      for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) {
        if (alphaAt(u0 + i, v0 + j) < 12) continue;
        const U0 = (u0 + i) / 64, V0 = (v0 + j) / 64, U1 = U0 + 1 / 64, V1 = V0 + 1 / 64;
        quad(pt(i, j, 1), pt(i + 1, j, 1), pt(i + 1, j + 1, 1), pt(i, j + 1, 1), U0, V0, U1, V1, fr.shade, flag, 1);
        const side = fr.shade * 0.72;
        const uc = (U0 + U1) / 2, vc = (V0 + V1) / 2;
        const bq = (a, b, c, d) => quad(a, b, c, d, uc, vc, uc, vc, side, flag, 1);
        if (alphaAt(u0 + i + 1, v0 + j) < 12) bq(pt(i + 1, j, 1), pt(i + 1, j, 0), pt(i + 1, j + 1, 0), pt(i + 1, j + 1, 1));
        if (alphaAt(u0 + i - 1, v0 + j) < 12) bq(pt(i, j, 1), pt(i, j + 1, 1), pt(i, j + 1, 0), pt(i, j, 0));
        if (alphaAt(u0 + i, v0 + j + 1) < 12) bq(pt(i, j + 1, 1), pt(i + 1, j + 1, 1), pt(i + 1, j + 1, 0), pt(i, j + 1, 0));
        if (alphaAt(u0 + i, v0 + j - 1) < 12) bq(pt(i, j, 1), pt(i, j, 0), pt(i + 1, j, 0), pt(i + 1, j, 1));
      }
    }
  }
  return new Float32Array(V);
}

export function charCamera(pose) {
//  GitHub@StarsailsClover
  const { roll = 0, pitch = 0, yaw = -0.35, dist = 74, ty = 15.6 } = pose;
  const eye = [Math.sin(yaw) * dist, ty + 6.2, Math.cos(yaw) * dist];
  return {
    proj: M.persp(31 * Math.PI / 180, 1, 1, 400),
    view: M.look(eye, [0, ty, 0], [0, 1, 0]),
    head: M.head(roll, pitch),
  };
}

export function charBBox(cam) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const part of PARTS) {
    const [ax, bx, ay, by, az, bz] = part.box;
    const m = part.n === 'head' ? cam.head : null;
    for (const X of [ax, bx]) for (const Y of [ay, by]) for (const Z of [az, bz]) {
      const p = projectPoint(cam.proj, cam.view, m, [X, Y, Z]);
      if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    }
  }
  const pad = 10;
  return [Math.max(0, x0 - pad), Math.max(0, y0 - pad), Math.min(1920, x1 + pad), Math.min(1920, y1 + pad)];
}

export function makeCharacter(base, thick, only = null, forceHead = false) {
  const d = buildCharGeometry(base, thick, only);
  if (forceHead) for (let i = 6; i < d.length; i += 8) d[i] = 1;   // 四肢：整块交给 uHead 矩阵
  return makeTexMesh(d);
}

/* 绕任意枢轴的 rz/rx 旋转（小角度摆动用） */
export function pivotRot(pv, rz, rx) {
  const cz = Math.cos(rz), sz = Math.sin(rz), cx = Math.cos(rx), sx = Math.sin(rx);
  const A = new Float32Array([cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const B = new Float32Array([1, 0, 0, 0, 0, cx, -sx, 0, 0, sx, cx, 0, 0, 0, 0, 1]);
  const R = M.mul(A, B);
  R[12] = pv[0] - (R[0] * pv[0] + R[4] * pv[1] + R[8] * pv[2]);
  R[13] = pv[1] - (R[1] * pv[0] + R[5] * pv[1] + R[9] * pv[2]);
  R[14] = pv[2] - (R[2] * pv[0] + R[6] * pv[1] + R[10] * pv[2]);
  return R;
}
