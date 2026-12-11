/* TNPmeme 主脸的眼睛层：虹膜 / 眼睑 / 睫毛都是独立的贴图 quad。
 *
 * 为什么不再只改 64×64 贴图：8×8 的脸只有整 texel，gaze 一帧跳一格；
 * TNPmeme 的主脸把虹膜留成一张 1×2 的小面板，靠几何做亚像素位移，
 * 眨眼则是「眼皮从上往下压 + 睫毛整条下滑」而不是把像素涂掉。
 *
 * 顶点格式与 charGeom 完全一致（8 float：pos.xyz, uv.xy, shade, bone, overlay），
 * 所以两个后端都能直接复用角色管线，只需要换一张 decal 贴图。
 */
import { BONE_INDEX } from './charGeom.js';

const S = 64;
const HEAD = BONE_INDEX.head;
const SHADE = 0.8;
/* 脸皮孔后面的三层：眼白最低、虹膜居中、眼皮/睫毛再往前。
 * 全部在头壳内部（头正面 4，头发外壳 4.52），所以刘海/头发会真实遮挡眼皮，
 * 不会出现「眼皮压在刘海上」。脸皮本身在 paintFaceBase 里挖成 alpha=0 的孔，
 * 孔由眼白 quad 补上——这就是 TNPmeme 的三层顺序。
 *
 * 睫毛有两种模式：
 *   brow   —— 睫毛就是眉毛那一行；下滑时眼皮必须盖住原行，否则会剩一条旧眉。
 *   merged —— 睫毛从眼窝顶起算；原眉不动，只压眼窝。
 * 睁眼 p=0 时两种模式的眼皮高度都为 0。 */
const Z_SCLERA = 4.010;
const Z_IRIS = 4.020;
const Z_LID = 4.030;
const Z_LASH = 4.040;
/* decal 贴图 (0,0) 这一格被写成眼皮色；所有眼皮 quad 都采样它。 */
export const LID_U = 0.5 / S;
export const LID_V = 0.5 / S;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const Y = (v) => 40 - v;

function quad(out, x0, x1, vTop, vBot, z, u0, u1, v0, v1, shade = SHADE) {
  /* 0.02 texel 的外扩 + UV 内缩：相邻 texel 的最近邻采样在边界上会漏出
   * 底图的眼白，屏幕上就是一条 1px 白缝。外扩遮住几何缝，UV 内缩保证
   * 边缘仍然采到目标 texel，不会把隔壁的眼白/头发拉进来。 */
  const P = 0.06;
  const y0 = Y(vTop - P), y1 = Y(vBot + P);
  /* 脸正面 u8..16 映射到模型 x -4..4：texel 列 x 的模型坐标是 x-12。
   * 这里只做坐标换算，UV 仍用 texel 列 / 64。 */
  const X0 = x0 - 12 - P, X1 = x1 - 12 + P;
  const A = [X0, y0, z], B = [X1, y0, z], C = [X1, y1, z], D = [X0, y1, z];
  const q = P / S;
  const uu0 = u0 + q, uu1 = u1 - q, vv0 = v0 + q, vv1 = v1 - q;
  const uv = [[uu0, vv0], [uu1, vv0], [uu1, vv1], [uu0, vv1]];
  for (const [a, b, c] of [[0, 2, 1], [0, 3, 2]]) {
    for (const k of [a, b, c]) {
      const p = [A, B, C, D][k];
      out.push(p[0], p[1], p[2], uv[k][0], uv[k][1], shade, HEAD, 0);
    }
  }
}

/* 眼皮：一整块纯色；uv 固定到 decal 贴图的 (0,0) 格 */
function lidQuad(out, x0, x1, vTop, vBot) {
  if (vBot - vTop < 1e-4) return;
  quad(out, x0, x1, vTop, vBot, Z_LID, LID_U, LID_U, LID_V, LID_V);
}

/**
 * 生成一帧的眼睛层几何。
 * @param {object} rig   createFaceRig 的产物
 * @param {{x:number,y:number,L?:object,R?:object}|null} gaze
 * @param {number} blinkL
 * @param {number} blinkR
 * @param {{mode?:'brow'|'merged', irisMode?:'skin'|'mirror', irisDark?:number}} opts
 * @returns {Float32Array}
 */
export function buildFaceLayers(rig, gaze, blinkL = 0, blinkR = 0, opts = {}) {
  if (!rig) return new Float32Array(0);
  const mirrorIris = opts.irisMode === 'mirror';
  const irisDark = clamp(Number(opts.irisDark) || 0, 0, 1);
  const irisShade = SHADE * (1 - 0.45 * irisDark);
  const out = [];
  const g = gaze || { x: 0, y: 0 };
  const eyeY = rig.iris.y;
  const eyeH = rig.iris.h;
  const irisW = Math.max(1, rig.iris.w || 1);
  const leftIrisX = rig.iris.x;
  /* TNPmeme 的 eyesOf：先按整条眼带 eyeRect 求脸中线，再由虹膜框推出左右眼窝。
   * 眼窝至少比虹膜宽 1 texel；Dissociate 的 u10 在左眼窝右半边，u13 在右眼窝左半边，
   * 两颗都朝鼻梁。之前的 eyeW/2 让两颗各往外偏 0.5 texel，看起来像各看各的。 */
  const eyeW = Math.max(irisW + 1, 2);
  const centerX = (rig.eye?.x ?? 8) + (rig.eye?.w ?? 8) / 2 - 0.5;
  const leftEyeX = clamp(leftIrisX + irisW - eyeW, 8, 15);
  const rightEyeX = clamp(2 * centerX - (leftEyeX + eyeW - 1), 8, 15);
  const offL = leftIrisX - leftEyeX;
  const offR = eyeW - irisW - offL;
  const rightIrisX = rightEyeX + offR;
  /* 间距锁定 = 保持皮肤原间距；解锁后虹膜各向外让 gap/2 texel。
   * 眼窝/脸皮孔不动，只有虹膜在眼眶里移动。 */
  const gapWant = clamp(Number(opts.irisGap) || 0, 0, 2);
  const gap = opts.irisLock === false ? gapWant : 0;
  const lashY = clamp(rig.row - 1, 8, 15);
  const lashH = 1;
  /* TNPmeme 的 brow 模式把睫毛行（眉毛行）当起点：p>0 时眼皮从
   * lashY 压到新睫毛位，正好盖掉留在原位的旧眉；p=0 时高度为 0。
   * merged 模式才从眼窝顶起算，原眉保持不动。 */
  const mode = opts.mode === 'merged' ? 'merged' : 'brow';
  const home = mode === 'brow' ? lashY : eyeY;
  const vEnd = eyeY + eyeH - lashH;

  /* 眼白：贴在脸皮孔后面、虹膜下面。脸皮在 paintFaceBase 里把眼窝挖成
   * alpha=0，所以这层才是「最底层眼白」；头发壳仍在 4.52，能挡住眼皮。 */
  const scleraU = (leftEyeX + 0.5) / S;
  const scleraV = ((rig.eye?.y ?? eyeY) + 0.5) / S;
  for (const sx of [leftEyeX, rightEyeX]) {
    quad(out, sx, sx + eyeW, eyeY, eyeY + eyeH, Z_SCLERA,
      scleraU, scleraU, scleraV, scleraV);
  }

  /* 虹膜：base 落在原始虹膜列中心（左 u10.5、右 u13.5），±0.5 texel
   * 亚像素平移。贴图仍从原始皮肤的 u10/u13 取 1×2，不重画、不放大。 */
  const dxL = clamp((g.x || 0) + (g.L?.x || 0), -0.5, 0.5);
  const dxR = clamp((g.x || 0) + (g.R?.x || 0), -0.5, 0.5);
  const dyL = clamp(((g.y || 0) + (g.L?.y || 0)) * 0.5, -0.275, 0.275);
  const dyR = clamp(((g.y || 0) + (g.R?.y || 0)) * 0.5, -0.275, 0.275);
  const uL = leftIrisX / S;
  /* 镜像模式：右眼采样左眼那一列，并且水平翻转 UV——不翻的话虹膜内部的
   * 高光/明暗会反着指，两只眼会像各看各的。默认仍是原皮肤各采各的。 */
  const uR0 = (mirrorIris ? leftIrisX + irisW : rightIrisX) / S;
  const uR1 = (mirrorIris ? leftIrisX : rightIrisX + irisW) / S;
  const v0 = eyeY / S, v1 = (eyeY + eyeH) / S;
  /* base 必须落在原始虹膜 u10/u13 上，不是眼窝中心：
   * 左眼虹膜占 [10,11]，静止时 quad 就是 [10,11]；±0.5 时到 [9.5,10.5]/[10.5,11.5]，
   * 和旧贴图路线的 [9,10]/[10,11] 极限一致。 */
  const align = clamp(Number(opts.irisAlign) || 0, -0.5, 0.5);
  const leftBase = leftEyeX + offL + irisW / 2 + align + dxL - gap / 2;
  const rightBase = rightEyeX + offR + irisW / 2 + align + dxR + gap / 2;
  quad(out,
    leftBase - irisW / 2, leftBase + irisW / 2,
    eyeY + dyL, eyeY + dyL + eyeH,
    Z_IRIS, uL, uL + irisW / S, v0, v1, irisShade);
  quad(out,
    rightBase - irisW / 2, rightBase + irisW / 2,
    eyeY + dyR, eyeY + dyR + eyeH,
    Z_IRIS, uR0, uR1, v0, v1, irisShade);

  const sides = [
    { x: leftEyeX, p: clamp(blinkL, 0, 1), dx: dxL, dy: dyL, u: uL },
    { x: rightEyeX, p: clamp(blinkR, 0, 1), dx: dxR, dy: dyR, u: rightIrisX / S },
  ];
  for (const s of sides) {
    const lashTop = home + (vEnd - home) * s.p;
    /* 眼皮盖住「睫毛原位 → 当前睫毛位置」之间的一切 */
    lidQuad(out, s.x, s.x + eyeW, home, lashTop);
    /* 闭眼时才有必要搬睫毛；睁眼时底图上已经有原睫毛（也保留眉毛表情） */
    if (s.p > 0.001) {
      quad(out, s.x, s.x + eyeW, lashTop, lashTop + lashH, Z_LASH,
        s.x / S, (s.x + eyeW) / S, lashY / S, (lashY + lashH) / S);
    }
  }
  return new Float32Array(out);
}

