/* 面部 rig：从 base 皮肤逐帧烘一帧「表情贴图」
 *
 * 定过两条路线后选的这条：参考片里的眼部面板根本是**皮肤纹理的裁切放大**，
 * 瞳孔移动不是几何位移，而是在裁切窗口里平移纹理（见 _devdocs 的眼动研究）。
 * 所以 3D 世界里也照这个做——每帧改 64×64 那张贴图，再传回 GPU。
 * 好处是天然和皮肤完全一致，没有额外几何、没有和脸共面的 z-fight。
 *
 * 注意这里没有用 skin.js 的 autoDetect：那套判据是给「蓝/黑/红虹膜」写的，
 * 而 MCCamStudio 的默认皮肤（Dissociate）眼睛是暗粉 8a5d70、只有 1 texel 高，
 * 三条规则一条都不命中，整张白脸反而被当成眼白框了进去。
 * 所以改成按「脸区逐行数暗像素」来找眼睛行——MC 皮肤的眼睛位置本来就标准化，
 * 这个判据对白脸、黑眼、彩色瞳都成立。
 */
//    GitHub@StarsailsClover
const S = 64;
const px = (x, y) => (y * S + x) * 4;
const lum = (r, g, b) => (r + g + b) / 3;

/* MC 脸部 8×8 在 UV (8,8)-(16,16)；眼睛几乎总画在 x 9..14、y 10..14 这一带，
 * 最外两列常被画成鬓角阴影，扫进去会干扰计数。 */
const FX0 = 9, FX1 = 14;
const FY0 = 9, FY1 = 15;
const DARK = 155;

function put(buf, x, y, r, g, b, a = 255) {
  const d = px(x, y);
  buf[d] = r; buf[d + 1] = g; buf[d + 2] = b; buf[d + 3] = a;
}
const lerp = (a, b, k) => a + (b - a) * k;

/* 找眼睛所在的行：暗像素最多的那行；平手时取更靠上的（眼睛在嘴上面） */
function findEyeRow(base) {
  let best = null;
  for (let y = FY0; y <= FY1; y++) {
    let dark = 0;
    for (let x = FX0; x <= FX1; x++) {
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      if (lum(base[i], base[i + 1], base[i + 2]) < DARK) dark++;
    }
    if (dark >= 2 && (!best || dark > best.dark)) best = { y, dark };
  }
  return best ? best.y : 11;
}

/* 眼睛那一行里暗像素的横向范围 → 虹膜块 */
function findIrisSpan(base, row) {
  let x0 = 99, x1 = -1;
  for (let x = FX0; x <= FX1; x++) {
    const i = px(x, row);
    if (base[i + 3] < 24) continue;
    if (lum(base[i], base[i + 1], base[i + 2]) < DARK) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
    }
  }
  if (x1 < 0) return { x: 9, y: row, w: 6, h: 1 };
  return { x: x0, y: row, w: x1 - x0 + 1, h: 1 };
}

/* 眼白：眼睛行里最亮的那个像素 */
function findSclera(base, row) {
  let best = null, bl = -1;
  for (let x = 8; x < 16; x++) {
    const i = px(x, row);
    if (base[i + 3] < 24) continue;
    const l = lum(base[i], base[i + 1], base[i + 2]);
    if (l > bl) { bl = l; best = [base[i] / 255, base[i + 1] / 255, base[i + 2] / 255]; }
  }
  return best || [1, 1, 1];
}

/* 眼皮色：取眼睛下面那一行（脸颊）里**最亮的一半**像素的均值。
 * 直接取整行均值会被鬓角阴影拉暗——实测那样闭眼后眼睛变成灰粉，
 * 和周围白脸对比太明显，看着像眼窝没闭上。 */
function findLid(base, row) {
  const scan = (y) => {
    const px4 = [];
    for (let x = 8; x < 16; x++) {
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      px4.push([base[i], base[i + 1], base[i + 2]]);
    }
    if (px4.length < 4) return null;
    px4.sort((a, b) => lum(b[0], b[1], b[2]) - lum(a[0], a[1], a[2]));
    const keep = px4.slice(0, Math.max(2, Math.ceil(px4.length / 2)));
    let r = 0, g = 0, b = 0;
    for (const c of keep) { r += c[0]; g += c[1]; b += c[2]; }
    const n = keep.length;
    return [r / n / 255, g / n / 255, b / n / 255];
  };
  return scan(Math.min(15, row + 1)) || scan(Math.max(8, row - 1)) || [0.85, 0.72, 0.68];
}

export function createFaceRig(base) {
  const row = findEyeRow(base);
  const iris = findIrisSpan(base, row);
  /* 眼框上下各留一行，给虹膜纵向位移留空间；眨眼只作用于眼睛行本身 */
  const y0 = Math.max(8, row - 1);
  const eye = { x: 8, y: y0, w: 8, h: Math.min(16, row + 2) - y0 };
  const midX = iris.x + Math.floor(iris.w / 2);
  return {
    base: new Uint8Array(base),
    buf: new Uint8Array(base.length),
    row,
    eye,
    iris,
    midX,
    lid: findLid(base, row),
    sclera: findSclera(base, row),
    eyes: [
      { x: iris.x, y: row, w: midX - iris.x, h: 1 },
      { x: midX, y: row, w: iris.x + iris.w - midX, h: 1 },
    ],
  };
}

/* 虹膜按各自 (dx, dy) texel 平移：先把眼睛行补成眼白，再把虹膜块画回去。
 * 位移取整是故意的——MC 皮肤只有 2~3 texel 的虹膜，双线性会把它糊成一团。
 */
function shiftIris(src, buf, rig, dxL, dyL, dxR, dyR) {
  const { row, iris, eyes, sclera, eye } = rig;

  /* 只把虹膜块原来占的那几列补成眼白——整条眼框都刷会漂白脸边缘 */
  for (let x = iris.x; x < iris.x + iris.w; x++) {
    put(buf, x, row, Math.round(sclera[0] * 255), Math.round(sclera[1] * 255), Math.round(sclera[2] * 255));
  }

  const blocks = [
    { e: eyes[0], x0: iris.x, w: eyes[0].w, dx: dxL, dy: dyL },
    { e: eyes[1], x0: mid_of(eyes), w: eyes[1].w, dx: dxR, dy: dyR },
  ];
  for (const b of blocks) {
    const tx0 = b.x0 + b.dx;
    for (let x = 0; x < b.w; x++) {
      const sx = b.x0 + x, tx = tx0 + x, ty = row + b.dy;
      if (tx < eye.x || tx >= eye.x + eye.w || ty < eye.y || ty >= eye.y + eye.h) continue;
      const s = px(sx, row), t = px(tx, ty);
      buf[t] = src[s]; buf[t + 1] = src[s + 1]; buf[t + 2] = src[s + 2]; buf[t + 3] = src[s + 3];
    }
  }
}
const mid_of = (eyes) => eyes[1].x;

/* 眨眼：把眼睛行里的「眼珠像素」按闭合量混向眼皮色。
 * 不用「盖住几行」那套——这张皮肤的眼睛只有 1 texel 高，按行盖只能是全有或全无；
 * 混色才能做出半闭的过渡。
 */
function blinkEyes(buf, rig, base, row, pL, pR) {
  if (pL <= 0.01 && pR <= 0.01) return;
  const { eye, midX, lid } = rig;
  for (let x = eye.x; x < eye.x + eye.w; x++) {
    const i = px(x, row);
    if (base[i + 3] < 24) continue;
    if (lum(base[i], base[i + 1], base[i + 2]) >= DARK) continue;
    const p = x < midX ? pL : pR;
    if (p <= 0.01) continue;
    buf[i] = Math.round(lerp(buf[i], lid[0] * 255, p));
    buf[i + 1] = Math.round(lerp(buf[i + 1], lid[1] * 255, p));
    buf[i + 2] = Math.round(lerp(buf[i + 2], lid[2] * 255, p));
  }
}

/**
 * 生成一帧表情贴图。
 * @param {object} rig   createFaceRig 的产物
 * @param {{x:number,y:number,L?:object,R?:object}|null} gaze  texel 位移
 * @param {number} blinkL 左眼闭合量 0..1
 * @param {number} blinkR 右眼闭合量 0..1
 * @returns {Uint8Array} 复用的缓冲，内容为这一帧的 64×64 RGBA
 */
export function paintFace(rig, gaze, blinkL, blinkR) {
  const { base, buf, row } = rig;
  buf.set(base);

  /* 单行虹膜没有纵向余量：往上/下搬一格就会把眼珠画到额头或脸颊上，
   * 原位还会留一条白线。实测 Dissociate 皮肤的眼睛只有 1 texel 高，
   * 这种情况下只保留眨眼——真正的眼球位移得靠眼部贴片把分辨率抬上去。 */
  if (gaze && rig.iris.h >= 2) {
    const gl = gaze.L || { x: 0, y: 0 };
    const gr = gaze.R || { x: 0, y: 0 };
    const dxL = Math.round(gaze.x + (gl.x || 0));
    const dyL = Math.round(gaze.y + (gl.y || 0));
    const dxR = Math.round(gaze.x + (gr.x || 0));
    const dyR = Math.round(gaze.y + (gr.y || 0));
    if (dxL || dyL || dxR || dyR) shiftIris(base, buf, rig, dxL, dyL, dxR, dyR);
  }

  blinkEyes(buf, rig, base, row, blinkL, blinkR);
  return buf;
}
