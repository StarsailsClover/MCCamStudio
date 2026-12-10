/* 眼屏：贴在脸上的独立 3D 眼睛，虹膜是单独一块、靠矩阵平移
 *
 * 为什么需要这一层：皮肤一张脸只有 8×8 texel，眼睛只有 1 texel 高，
 * 在贴图里挪一格就是把眼珠画到额头上。TNPmeme 的做法是先把皮肤上的虹膜
 * 擦掉（eraseIris），再挂一对独立的 3D 眼屏（buildEyePair），虹膜作为
 * 单独网格前后左右平移——那样才有真正的全向眼动。这里照搬这个结构。
 *
 * 和 TNPmeme 的差别：它那套是独立的小场景（自己的 gl.js / MeshBuilder /
 * 透视相机），本项目是双后端共用深度缓冲，所以这里只产出顶点数组，
 * 交给 gl2 / webgpu 各自画一条线。顶点带法线和颜色（9 float），
 * 不用贴图——眼白、眼睑、虹膜都是纯色，从皮肤采样得来。
 *
 * 坐标：头的模型空间，脸在 z = +4（charGeom 的 front 面），
 * x -4..4，y 24..32。皮肤 UV (u,v) 到这里的映射是
 * x = u - 12，y = 32 - (v - 8)。
 */
//    GitHub@StarsailsClover

/* 脸中心 UV 是 12，皮肤上两只眼分别落在 x9..10 和 x13..14，
 * 中心 9.5 / 13.5 —— 相对脸中心偏了半格。这里取对称的 ±2，
 * 让两只眼屏离脸边一样远；皮肤上的原虹膜已经被擦掉，不会错位。 */
const EYE_X = 2.0;
const EYE_Y = 28.0;      /* 皮肤眼睛行 v=12 → 32 - 4 */
const FACE_Z = 4.0;
const CELL_W = 2.05;
const CELL_H = 1.62;
const CELL_D = 0.10;
const Z0 = FACE_Z + 0.10;   /* 前移 0.1：再近就和脸面共面打架（实测 0.02 会被整片吃掉） */          /* 眼屏比脸前移一点，避免共面 z-fight */
const IRIS_W = 1.34;
const IRIS_H = 1.30;
const SWING_X = (CELL_W - IRIS_W) / 2 - 0.05;   /* ±0.5，留一点边不贴死 */
const SWING_Y = (CELL_H - IRIS_H) / 2 - 0.05;

/* 顶点：pos3 + normal3 + color3，和 eyepair 的 MeshBuilder 同一套语义 */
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
 * @param {{sclera:number[], lid:number[], iris:number[]}} pal 从皮肤采到的颜色
 * @returns {{socket:Float32Array, iris:Float32Array, shutter:Float32Array, swing:{x:number,y:number}, eyeX:number}}
 */
export function buildEyePair(pal) {
  const sclera = dim(rgb(pal.sclera), 0.86);
  const lid = dim(rgb(pal.lid), 0.97);
  const iris = rgb(pal.iris);
  const pupil = dim(iris, 0.22);
  const hilite = [0.95, 0.96, 0.97];

  /* ── 眼窝（静态）：眼白面 + 上睑 + 下睑 ── */
  const s = new Buf();
  for (const x of [-EYE_X, EYE_X]) {
    s.box(x, EYE_Y, Z0 + CELL_D / 2, CELL_W, CELL_H, CELL_D, sclera, 1);
    /* 上睑压住上边缘；下睑只压一条窄边，让眼白显出来 */
    s.box(x, EYE_Y + CELL_H / 2 - 0.15, Z0 + CELL_D + 0.02, CELL_W + 0.06, 0.30, 0.08, lid, 0.95);
    s.box(x, EYE_Y - CELL_H / 2 + 0.09, Z0 + CELL_D + 0.02, CELL_W + 0.06, 0.18, 0.08, dim(lid, 0.82), 0.95);
  }

  /* ── 虹膜（一份几何，画两次，各自平移）── */
  const i = new Buf();
  const zi = Z0 + CELL_D + 0.06;
  i.box(0, 0, zi, IRIS_W, IRIS_H, 0.06, iris, 1);
  i.box(0, 0, zi + 0.035, IRIS_W * 0.42, IRIS_H * 0.46, 0.03, pupil, 1);
  i.box(-IRIS_W * 0.27, IRIS_H * 0.25, zi + 0.055, IRIS_W * 0.13, IRIS_H * 0.13, 0.02, hilite, 1);

  /* ── 眼睑快门：只做一只，原点放在眼睛中心的正上方。
   * 高度 1、纵向 -1..0，绘制时按 blink 缩放 y 再压到位，左右各画一次。 ── */
  const sh = new Buf();
  sh.box(0, -0.5, Z0 + CELL_D + 0.12, CELL_W + 0.08, 1, 0.12, lid, 1);
  sh.box(0, -0.46, Z0 + CELL_D + 0.14, CELL_W + 0.08, 0.1, 0.12, dim(lid, 0.62), 1);

  return {
    socket: s.out(),
    iris: i.out(),
    shutter: sh.out(),
    eyeX: EYE_X,
    eyeY: EYE_Y,
    swing: { x: SWING_X, y: SWING_Y },
    cell: { w: CELL_W, h: CELL_H },
    /* 快门的基准 y：闭到底时要从 CELL_H/2 压到 -CELL_H/2 */
    shutterTop: EYE_Y + CELL_H / 2,
  };
}

/** gaze（texel）→ 眼屏上的平移量，clamp 到眼窝内 */
export function irisOffset(pair, gx, gy) {
  const cx = Math.max(-pair.swing.x, Math.min(pair.swing.x, (gx || 0) * 1.0));
  const cy = Math.max(-pair.swing.y, Math.min(pair.swing.y, (gy || 0) * 1.0));
  return { x: cx, y: cy };
}
