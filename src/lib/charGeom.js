/* 方块角色几何（无 GL 依赖）：内层立方体 + 外层逐像素挤出的体素壳
 * 顶点 8 float：pos.xyz, uv.xy, shade, part(1=跟随头部矩阵), overlay */
//    GitHub@StarsailsClover
const PARTS = [
  { n: 'head', box: [-4, 4, 24, 32, -4, 4], faces: {
      top: [8, 0, 8, 8], bottom: [16, 0, 8, 8], right: [0, 8, 8, 8], front: [8, 8, 8, 8], left: [16, 8, 8, 8], back: [24, 8, 8, 8] },
    ov: { top: [40, 0, 8, 8], bottom: [48, 0, 8, 8], right: [32, 8, 8, 8], front: [40, 8, 8, 8], left: [48, 8, 8, 8], back: [56, 8, 8, 8] } },
  { n: 'body', box: [-4, 4, 12, 24, -2, 2], faces: {
      top: [20, 16, 8, 4], bottom: [28, 16, 8, 4], right: [16, 20, 4, 12], front: [20, 20, 8, 12], left: [28, 20, 4, 12], back: [32, 20, 8, 12] },
    ov: { top: [20, 32, 8, 4], bottom: [28, 32, 8, 4], right: [16, 36, 4, 12], front: [20, 36, 8, 12], left: [28, 36, 4, 12], back: [32, 36, 8, 12] } },
  { n: 'rarm', box: [-7, -3, 12, 24, -2, 2], faces: {
      top: [44, 16, 4, 4], bottom: [48, 16, 4, 4], right: [40, 20, 4, 12], front: [44, 20, 4, 12], left: [48, 20, 4, 12], back: [52, 20, 4, 12] },
    ov: { top: [44, 32, 4, 4], bottom: [48, 32, 4, 4], right: [40, 36, 4, 12], front: [44, 36, 4, 12], left: [48, 36, 4, 12], back: [52, 36, 4, 12] } },
  { n: 'larm', box: [3, 7, 12, 24, -2, 2], faces: {
      top: [36, 48, 4, 4], bottom: [40, 48, 4, 4], right: [32, 52, 4, 12], front: [36, 52, 4, 12], left: [40, 52, 4, 12], back: [44, 52, 4, 12] },
    ov: { top: [52, 48, 4, 4], bottom: [56, 48, 4, 4], right: [48, 52, 4, 12], front: [52, 52, 4, 12], left: [56, 52, 4, 12], back: [60, 52, 4, 12] } },
  { n: 'rleg', box: [-4, 0.1, 0, 12, -2, 2], faces: {
      top: [4, 16, 4, 4], bottom: [8, 16, 4, 4], right: [0, 20, 4, 12], front: [4, 20, 4, 12], left: [8, 20, 4, 12], back: [12, 20, 4, 12] },
    ov: { top: [4, 32, 4, 4], bottom: [8, 32, 4, 4], right: [0, 36, 4, 12], front: [4, 36, 4, 12], left: [8, 36, 4, 12], back: [12, 36, 4, 12] } },
  { n: 'lleg', box: [-0.1, 4, 0, 12, -2, 2], faces: {
      top: [20, 48, 4, 4], bottom: [24, 48, 4, 4], right: [16, 52, 4, 12], front: [20, 52, 4, 12], left: [24, 52, 4, 12], back: [28, 52, 4, 12] },
    ov: { top: [4, 48, 4, 4], bottom: [8, 48, 4, 4], right: [0, 52, 4, 12], front: [4, 52, 4, 12], left: [8, 52, 4, 12], back: [12, 52, 4, 12] } },
  /* 右手掌：挂在右臂末端的一节，只为「手上有东西」——握持物的挂点。
   * 原版皮肤没有手，所以它整块复用右臂贴图最下面 3 行（袖口/皮肤的终结处），
   * 接缝看不出来；顶面藏在臂里不画阴影差，底面就是掌心。
   * 不加左手：原版人形左右臂是镜像的，先只给右手，免得两边的通道各自维护。 */
  { n: 'rhand', box: [-7, -3, 9, 12, -2, 2], faces: {
      top: [44, 29, 4, 3], bottom: [48, 16, 4, 4], right: [44, 29, 4, 3], front: [44, 29, 4, 3], left: [44, 29, 4, 3], back: [44, 29, 4, 3] },
    ov: { top: [44, 45, 4, 3], bottom: [48, 32, 4, 4], right: [44, 45, 4, 3], front: [44, 45, 4, 3], left: [44, 45, 4, 3], back: [44, 45, 4, 3] } },
];

/* 第一层（皮肤本体）在贴图上占的所有矩形。skin.js 用它把「漏画成透明」的格子
 * 从邻近格子补上颜色——原版皮肤第一层没有半透明，漏画就是洞。 */
/* 去重：手掌整块复用右臂腕口的贴图，不去重的话补洞统计会把同一块数两遍 */
export const BASE_RECTS = [...new Map(PARTS.flatMap((p) => Object.values(p.faces)).map((r) => [r.join(','), r])).values()];

/* 骨名表：索引即顶点第 7 个分量里的骨号；pose.js 的骨架按同一顺序定义 */
export const BONES = PARTS.map((p) => p.n);
export const BONE_COUNT = BONES.length;
export const BONE_INDEX = Object.fromEntries(BONES.map((n, i) => [n, i]));

/* 弯折点（模型空间 y）：bend 绕它转。臂 22→10、腿 12→0，都取中点。
 * 顶点着色器拿它判断「这个顶点属于肢体的下半段吗」，只在四肢上有意义。 */
export const BEND_POINT = { arm: 16, leg: 6 };

/* 哪根骨在哪个高度折（只有四肢）。charGeom 用它补断面，shader 用它判上下半段。 */
const BEND_ON = { rarm: BEND_POINT.arm, larm: BEND_POINT.arm, rleg: BEND_POINT.leg, lleg: BEND_POINT.leg };

const FACE = {
  top:    { du: [1, 0, 0], dv: [0, 0, 1],  n: [0, 1, 0],  sh: 1.00, w: 'w', h: 'd' },
  bottom: { du: [1, 0, 0], dv: [0, 0, -1], n: [0, -1, 0], sh: 0.50, w: 'w', h: 'd' },
  front:  { du: [1, 0, 0], dv: [0, -1, 0], n: [0, 0, 1],  sh: 0.80, w: 'w', h: 'h' },
  back:   { du: [-1, 0, 0], dv: [0, -1, 0], n: [0, 0, -1], sh: 0.80, w: 'w', h: 'h' },
  right:  { du: [0, 0, -1], dv: [0, -1, 0], n: [1, 0, 0],  sh: 0.62, w: 'd', h: 'h' },
  left:   { du: [0, 0, 1], dv: [0, -1, 0], n: [-1, 0, 0], sh: 0.62, w: 'd', h: 'h' },
};

const V = [];
export function push(p, u, v, fu, fv, sh, part, ov) {
  V.push(p[0], p[1], p[2], u, v, sh, part, ov);
}
export function quad(p0, p1, p2, p3, u0, v0, u1, v1, sh, part, ov) {
  const pts = [p0, p1, p2, p3];
  const uv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
    for (const k of [a, b, c]) push(pts[k], uv[k][0], uv[k][1], k === 1 || k === 2 ? 1 : 0, k === 2 || k === 3 ? 1 : 0, sh, part, ov);
  }
}

export function faceFrame(part, key, e) {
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

  for (let bi = 0; bi < PARTS.length; bi++) {
    const part = PARTS[bi];
    if (only && !only.includes(part.n)) continue;
    /* 顶点第 7 个分量的语义：骨索引（pose.js 的 BONES 与此同序） */
    const flag = bi;
//  GitHub@StarsailsClover
    /* 折点断面：四肢是一整个盒子，中间没有面。bend 折开后会从折点看到空腔，
     * 所以在折点高度补两对 quad——上半段的一对固定在折点上方，下半段的一对
     * 放在折点下方（y 略小，顶点着色器就把它算进下半段，跟着一起转）。 */
    const by = BEND_ON[part.n];
    if (by) {
      const [x0, x1, , y1, z0, z1] = part.box;
      const [fu, fv, fpw] = part.faces.front;
      const tu = (fu + (fpw >> 1) + 0.5) / 64;
      const tv = (fv + (y1 - by) + 0.5) / 64;
      const up = (y, sh) => quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], tu, tv, tu, tv, sh, flag, 0);
      const dn = (y, sh) => quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], tu, tv, tu, tv, sh, flag, 0);
      const E = 0.02;
      up(by + E, 0.55); dn(by + E, 0.44);
      up(by - E, 0.55); dn(by - E, 0.44);
    }
    for (const key in FACE) {
      const fr = faceFrame(part, key, 0);
      const [u0, v0, pw, ph] = part.faces[key];
      const P = (a, b) => [fr.o[0] + fr.du[0] * a * fr.sw + fr.dv[0] * b * fr.sh,
                           fr.o[1] + fr.du[1] * a * fr.sw + fr.dv[1] * b * fr.sh,
                           fr.o[2] + fr.du[2] * a * fr.sw + fr.dv[2] * b * fr.sh];
      quad(P(0, 0), P(1, 0), P(1, 1), P(0, 1), u0 / 64, v0 / 64, (u0 + pw) / 64, (v0 + ph) / 64, fr.shade, flag, 0);
    }
    if (!thick) continue;
    /* 第二层每个像素的外胀量。头留 0.5，头发才不是紧贴皮肤的纸片；
     * 躯干/四肢几乎不胀（0.02 只为防接缝）——一胀，躯干最外一列就跨过肩线、
     * 贴到手臂前后，变成一道浮在手臂上的碎条。 */
    const inf = part.n === 'head' ? 0.5 : 0.02, t = thick;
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

