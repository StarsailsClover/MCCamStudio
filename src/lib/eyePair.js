/* 可选实验：独立 3D 眼屏（**不是主脸路径**，2026-12-11 已从 scene 移除）
 *
 * 为什么需要这一层：皮肤一张脸只有 8×8 texel，眼睛只有 1~2 texel 高，
 * 在贴图里挪一格就是把眼珠画到额头上。TNPmeme 的做法是先把皮肤上的虹膜
 * 擦掉（eraseIris），再挂一对独立的 3D 眼屏（buildEyePair），虹膜作为
 * 单独网格前后左右平移——那样才有真正的全向眼动。这里照搬这个结构。
 *
 * 关键修正（2026-12-11）：Dissociate 的 y=12 是**睫毛/眼线**，不是虹膜；
 * TNPmeme 的默认规格是 eye=(8,13,8,2)、iris=(10,13,1,2)。眼屏必须落在
 * 13..14 这两行上，睫毛行原样留在皮肤上，否则就会像「把眉毛换成手画眼」。
 *
 * 为什么不进主脸：TNPmeme 的主脸是贴图层（eraseIris + paintFace/irisQuads），
 * 这套 buildEyePair 只是它独立小场景的演示网格；8×8 脸上放大后会变成
 * 两颗黑瞳孔，正是用户说的「手画眼」。保留此文件只给未来的近景实验，
 * scene.js 不再调用它。
 *
 * 坐标：头的模型空间，脸在 z = +4（charGeom 的 front 面），
 * x -4..4，y 24..32。皮肤 UV (u,v) 到这里的映射是
 * x = u - 12，y = 32 - (v - 8)。
 */
//    GitHub@StarsailsClover

const FACE_Z = 4.0;
const Z0 = FACE_Z + 0.10;   /* 前移 0.1：再近就和脸面共面打架（实测 0.02 会被整片吃掉） */
const CELL_D = 0.10;
const EYE_W = 2.0;          /* 每只眼固定 2 texel 宽（TNPmeme 的 eyesOf） */

const uToX = (u) => u - 12;
const vToY = (v) => 32 - (v - 8);

/* 顶点：pos3 + normal3 + color3，和 TNPmeme 的 MeshBuilder 同一套语义 */
class Buf {
  constructor() { this.d = []; }
  v(p, n, c) { this.d.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2]); }
  quad(a, b, c, d, n, col) {
    this.v(a, n, col); this.v(b, n, col); this.v(c, n, col);
    this.v(a, n, col); this.v(c, n, col); this.v(d, n, col);
  }
  /* 盒子；shade 模拟原版方块的分面明暗，免得六个面一样平 */
  box(cx, cy, cz, sx, sy, sz, col, shade = 1) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2;
    const y0 = cy - sy / 2, y1 = cy + sy / 2;
    const z0 = cz - sz / 2, z1 = cz + sz / 2;
    const C = (k) => [col[0] * k, col[1] * k, col[2] * k];
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], C(1.00 * shade));
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], [0, -1, 0], C(0.55 * shade));
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1], [0, 0, 1], C(1.00 * shade));
    this.quad([x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0], [0, 0, -1], C(0.72 * shade));
    this.quad([x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [1, 0, 0], C(0.86 * shade));
    this.quad([x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0], [-1, 0, 0], C(0.70 * shade));
  }
  out() { return new Float32Array(this.d); }
}

const n255 = (v) => (v > 1.0001 ? v / 255 : v);   /* 采样可能给 0-255 或 0-1 */
const rgb = (c) => [n255(c[0]), n255(c[1]), n255(c[2])];
const dim = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/**
 * @param {{
 *   sclera:number[], lid:number[], iris:number[],
 *   eyeRect?:{x:number,y:number,w:number,h:number},
 *   irisRect?:{x:number,y:number,w:number,h:number},
 * }} pal 从皮肤采到的颜色与眼位
 * @returns {{socket:Float32Array, iris:Float32Array, shutter:Float32Array,
 *   swing:{x:number,y:number}, centers:number[], eyeY:number, cell:{w:number,h:number}}}
 */
export function buildEyePair(pal) {
  const sclera = dim(rgb(pal.sclera), 0.86);
  const lid = dim(rgb(pal.lid), 0.97);
  const irisTop = rgb(pal.irisTop || pal.iris || [0.75, 0.55, 0.62]);
  const irisBottom = rgb(pal.irisBottom || pal.iris || [0.82, 0.65, 0.72]);

  const ir = pal.irisRect || { x: 10, y: 13, w: 1, h: 2 };
  const cellH = Math.max(1, Math.min(2, ir.h));
  const eyeY = vToY(ir.y + cellH / 2);
  const cxL = uToX(9.5);
  const cxR = uToX(13.5);
  const centers = [cxL, cxR];
  /* 虹膜静止位对齐皮肤上真正的那一列（Dissociate 是 u10 / u13），
   * 不强行挪到眼窝正中——否则静帧就比原皮肤偏半格。 */
  const icL = uToX(ir.x + 0.5);
  const icR = uToX((23 - ir.x) + 0.5);
  const irisCenters = [icL, icR];

  /* 虹膜尺寸直接取皮肤上的 irisRect：Dissociate 是 1 texel 宽、2 texel 高。
   * 不再“画”一个更大的虹膜/黑瞳孔——静帧要和原皮肤逐像素对齐，
   * 动起来只是把这 1×2 的真实像素块整体平移。TNPmeme 的主脸也是这么做的
   * （虹膜 mesh 采样皮肤像素，而不是另画一颗眼珠）。 */
  const irisW = Math.max(0.8, ir.w);
  const irisH = Math.max(1.2, ir.h - 0.04);
  const swing = {
    x: Math.max(0.02, (EYE_W - irisW) / 2 - 0.02),
    y: Math.max(0.005, (cellH - irisH) / 2 - 0.005),
  };

  /* 眼窝：不铺纯色“眼白”，背景交给皮肤上已经擦成眼白的列。 */
  const s = new Buf();

  /* 虹膜：上下两段用皮肤真实的两行颜色，保留原图的渐变；没有黑瞳孔、
   * 没有手画高光。只有和原皮一致的 1×2 像素块。 */
  const i = new Buf();
  const zi = Z0 + CELL_D + 0.06;
  const hTop = irisH * 0.5;
  i.box(0, hTop / 2, zi, irisW, hTop, 0.06, irisTop, 1);
  i.box(0, -hTop / 2, zi, irisW, hTop, 0.06, irisBottom, 1);

  /* 眼睑快门：只做一只，原点放在眼睛中心的正上方。
   * 高度 1、纵向 -1..0，绘制时按 blink 缩放 y 再压到位，左右各画一次。 */
  const sh = new Buf();
  sh.box(0, -0.5, Z0 + CELL_D + 0.12, EYE_W + 0.04, 1, 0.12, lid, 1);
  sh.box(0, -0.46, Z0 + CELL_D + 0.14, EYE_W + 0.04, 0.1, 0.12, dim(lid, 0.62), 1);

  return {
    socket: s.out(),
    iris: i.out(),
    shutter: sh.out(),
    centers,
    irisCenters,
    eyeY,
    swing,
    cell: { w: EYE_W, h: cellH },
    /* 快门的基准 y：闭到底时要压到眼窝下边缘 */
    shutterTop: eyeY + cellH / 2,
  };
}

/** gaze（texel）→ 眼屏上的平移量，clamp 到眼窝内 */
export function irisOffset(pair, gx, gy) {
  const cx = Math.max(-pair.swing.x, Math.min(pair.swing.x, (gx || 0) * 1.0));
  const cy = Math.max(-pair.swing.y, Math.min(pair.swing.y, (gy || 0) * 1.0));
  return { x: cx, y: cy };
}
