/* 面部 rig：底图剥掉虹膜，虹膜当独立图层逐帧重绘
 *
 * 为什么一定要剥：底图留着原虹膜的话，「位移」只能靠「先补白再画」打补丁，
 * 半闭时新旧两个位置会同时露出来，看着像重影；位移越界还会留下白块。
 * 所以和 skin.js 里 eraseIris 的意图一致——**皮肤上不存虹膜**，
 * 每一帧都从原始像素重新画一遍，画在哪由 gaze 决定。
 *
 * 定过两条路线后选的这条：参考片里的眼部面板根本是**皮肤纹理的裁切放大**，
 * 瞳孔移动不是几何位移，而是在裁切窗口里平移纹理（见 _devdocs 的眼动研究）。
 * 所以 3D 世界里也照这个做——每帧改 64×64 那张贴图，再传回 GPU。
 * 好处是天然和皮肤完全一致，没有额外几何、没有和脸共面的 z-fight。
 *
 * 检测也没用 skin.js 的 autoDetect：那套判据是给「蓝/黑/红虹膜」写的，
 * 而默认皮肤（Dissociate）的眼睛是暗粉 8a5d70、只有 1 texel 高，
 * 三条规则一条都不命中，整张白脸反而被当成眼白框了进去。
 * 改成按「脸区逐行数暗像素」找眼睛行——MC 皮肤的眼睛位置本来就标准化。
 */
//    GitHub@StarsailsClover
const S = 64;
const px = (x, y) => (y * S + x) * 4;
const lum = (r, g, b) => (r + g + b) / 3;
const lerp = (a, b, k) => a + (b - a) * k;

/* MC 脸部 8×8 在 UV (8,8)-(16,16)；眼睛几乎总画在 x 9..14、y 10..14 这一带，
 * 最外两列常被画成鬓角阴影，扫进去会干扰计数。 */
const FX0 = 9, FX1 = 14;
const FY0 = 9, FY1 = 15;
const DARK = 155;
/* 眼睛只可能落在脸的这个行段里；位移不许越出去，否则就成了额头长眼睛 */
const FACE_Y0 = 8, FACE_Y1 = 15;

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
    if (l > bl) { bl = l; best = [base[i], base[i + 1], base[i + 2]]; }
  }
  return best || [255, 255, 255];
}

/* 眼皮色：取眼睛下面那一行（脸颊）里**最亮的一半**像素的均值。
 * 直接取整行均值会被鬓角阴影拉暗——实测那样闭眼后眼睛变成灰粉，
 * 和周围白脸对比太明显，看着像眼窝没闭上。 */
function findLid(base, row) {
  const scan = (y) => {
    const cells = [];
    for (let x = 8; x < 16; x++) {
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      cells.push([base[i], base[i + 1], base[i + 2]]);
    }
    if (cells.length < 4) return null;
    cells.sort((a, b) => lum(b[0], b[1], b[2]) - lum(a[0], a[1], a[2]));
    const keep = cells.slice(0, Math.max(2, Math.ceil(cells.length / 2)));
    let r = 0, g = 0, b = 0;
    for (const c of keep) { r += c[0]; g += c[1]; b += c[2]; }
    const n = keep.length;
    return [r / n, g / n, b / n];
  };
  return scan(Math.min(15, row + 1)) || scan(Math.max(8, row - 1)) || [217, 184, 173];
}

export function createFaceRig(base) {
  const row = findEyeRow(base);
  const iris = findIrisSpan(base, row);
  const sclera = findSclera(base, row);
  const lid = findLid(base, row);
  const midX = iris.x + Math.floor(iris.w / 2);

  /* 眼珠像素清单：色值从原始皮肤取，绘制时按 gaze 搬到别处 */
  const irises = [];
  for (let y = iris.y; y < iris.y + iris.h; y++) {
    for (let x = iris.x; x < iris.x + iris.w; x++) {
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      if (lum(base[i], base[i + 1], base[i + 2]) >= DARK) continue;
      irises.push({ x, y, r: base[i], g: base[i + 1], b: base[i + 2] });
    }
  }

  /* 剥掉虹膜的底图：眼珠像素换成眼白，其余原样。
   * 这张图没有任何一帧会含虹膜，虹膜永远是画上去的。 */
  const blank = new Uint8Array(base);
  for (const c of irises) {
    const i = px(c.x, c.y);
    blank[i] = sclera[0]; blank[i + 1] = sclera[1]; blank[i + 2] = sclera[2];
  }

  /* 嘴的颜色从皮肤自己身上取：脸区最暗的那个不透明像素（这张皮肤是 8a5d70，
   * 既是虹膜也是描边色）。硬编码一个「嘴色」在换皮肤时会立刻露馅。 */
  let mouthLine = [138, 93, 112];
  let best = 1e9;
  for (let y = FACE_Y0; y <= FACE_Y1; y++) {
    for (let x = 8; x <= 15; x++) {
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      const l = lum(base[i], base[i + 1], base[i + 2]);
      if (l < best) { best = l; mouthLine = [base[i], base[i + 1], base[i + 2]]; }
    }
  }
  /* 口腔内部：同一条色相压暗，别用纯黑（纯黑在浅色脸上像挖了个洞） */
  const mouthFill = mouthLine.map((v) => Math.round(v * 0.45));

  const y0 = Math.max(FACE_Y0, row - 1);
  const y1 = Math.min(FACE_Y1, row + 1);

  /* 左右眼各自的真实横向范围。不能按 midX 硬切——这张皮肤两只眼之间有
   * 两格鼻梁（x11,x12），硬切会把鼻梁算进左眼，闭左眼时鼻梁跟着变窄。 */
  const lx = [], rx = [];
  for (const c of irises) (c.x < midX ? lx : rx).push(c.x);
  const spanL = lx.length ? [Math.min(...lx), Math.max(...lx)] : [iris.x, midX - 1];
  const spanR = rx.length ? [Math.min(...rx), Math.max(...rx)] : [midX, iris.x + iris.w - 1];

  /* 眉毛的颜色：按眉毛那一行的平均肤色压暗，再混一点描边色。
   * 不能直接用 mouthLine —— 有的皮肤描边是纯黑，两根黑条压在额头上像贴了胶布；
   * 也不能用原皮肤那一格的颜色 —— 那正是我们要盖掉的「没有眉毛」。 */
  /* 眉毛和眼睛之间留一行皮：贴着眼球画的两道条会看成「眼窝」，不是眉毛。
   * 眼睛本身占 iris.h 行，再留 1 行间隙 */
  const browRow = Math.max(FACE_Y0, row - (iris.h || 1) - 1);
  let acc = [0, 0, 0], n = 0;
  for (let x = 8; x <= 15; x++) {
    const i = px(x, browRow);
    if (base[i + 3] < 24) continue;
    acc = [acc[0] + base[i], acc[1] + base[i + 1], acc[2] + base[i + 2]]; n++;
  }
  const skinAvg = n ? acc.map((v) => v / n) : [200, 200, 200];
  /* 15% 肤色 + 85% 描边色再压暗两成：既要压得住额头，又不能是纯黑的两条杠。
   * 只用肤色会「看不见」，只抄描边色在红/蓝描边的皮肤上会像贴了胶带 */
  const browColor = skinAvg.map((v, i) => Math.round(v * 0.15 + mouthLine[i] * 0.8 * 0.85));

  return {
    base: new Uint8Array(base),
    blank,
    browColor,
    browRow,
    buf: new Uint8Array(base.length),
    row,
    eye: { x: 8, y: y0, w: 8, h: y1 - y0 + 1 },
    iris,
    irises,
    midX,
    spanL,
    spanR,
    lid,
    sclera,
    mouthLine,
    mouthFill,
    /* 单行虹膜没有纵向余量：往上/下搬一格就把眼珠画到额头或脸颊上。
     * 横向是安全的（眼窝两侧本来就是眼白），所以只禁纵向。 */
    canShiftY: iris.h >= 2,
  };
}

/**
 * 生成一帧表情贴图。
 * @param {object} rig   createFaceRig 的产物
 * @param {{x:number,y:number,L?:object,R?:object}|null} gaze  texel 位移
 * @param {number} blinkL 左眼闭合量 0..1
 * @param {number} blinkR 右眼闭合量 0..1
 * @returns {Uint8Array} 复用的缓冲，内容为这一帧的 64×64 RGBA
 */
/**
 * 把嘴画进一张 64×64 的脸贴图（原地改，返回同一个 buf）。
 *
 * 为什么不做成「几套贴图」：表情要能在关键帧之间插值，离散贴图只能硬切、
 * 切的时候整张脸闪一下。这里收两个连续量，插值出来自然就是「从笑到不笑」。
 * 8 px 的脸没有亚像素可言，所以按 0.25 / 0.5 取整 —— 三档，够用。
 *
 * @param {Uint8Array} buf   64×64 RGBA
 * @param {object} rig
 * @param {number} mouth -1 噘嘴/难过 · 0 平 · 1 笑
 * @param {number} open   0 闭嘴 · 1 张嘴（再叠 mouth 就是「笑着张嘴」）
 */
export function paintMouthInto(buf, rig, mouth = 0, open = 0) {
  const m = Math.max(-1, Math.min(1, Number(mouth) || 0));
  const o = Math.max(0, Math.min(1, Number(open) || 0));
  const smile = m >= 0.25;
  const sad = m <= -0.25;
  if (!smile && !sad && o < 0.25) return buf;
  const line = rig.mouthLine;
  const fill = rig.mouthFill;
  const put = (x, y, c) => {
    if (x < 8 || x > 15 || y < 8 || y > 15) return;
    const i = px(x, y);
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
  };
  /* 嘴在脸的第 13/14 行、中间四列（x10..13）。
   * 为什么不是最下两行（14/15）：第 15 行在脖子上，MC 的脖子/衣领会正好盖住它 ——
   * 实测画在那儿，整张嘴只剩最上面一像素露出来，像下巴上一道阴影。 */
  const UP = 13, LOW = 14;
  if (o >= 0.25) {
    /* 张嘴：中间两列挖成口腔，张得越大越高 */
    const y0 = o >= 0.6 ? UP : LOW;
    for (let y = y0; y <= LOW; y++) for (let x = 11; x <= 12; x++) put(x, y, fill);
    if (smile) { put(10, UP, line); put(13, UP, line); }
    if (sad) { put(10, LOW, line); put(13, LOW, line); }
    return buf;
  }
  if (smile) {
    /* 微笑：嘴角抬到上一行，中间留在下一行 —— 一个 U */
    put(10, UP, line); put(13, UP, line);
    put(11, LOW, line); put(12, LOW, line);
  } else {
    /* 难过：中间抬起来，嘴角垂下去 —— 一个 ∩ */
    put(11, UP, line); put(12, UP, line);
    put(10, LOW, line); put(13, LOW, line);
  }
  return buf;
}

export function paintFace(rig, gaze, blinkL, blinkR, mouth = 0, open = 0, brow = 0, browH = 0) {
  const { blank, buf, row, irises, midX, lid } = rig;
  buf.set(blank);   /* 底图本来就不含虹膜，不用再补白 */

  const g = gaze || { x: 0, y: 0 };
  const gl = g.L || { x: 0, y: 0 };
  const gr = g.R || { x: 0, y: 0 };
  const dxL = Math.round(g.x + (gl.x || 0));
  const dxR = Math.round(g.x + (gr.x || 0));
  let dyL = Math.round(g.y + (gl.y || 0));
  let dyR = Math.round(g.y + (gr.y || 0));
  if (!rig.canShiftY) { dyL = 0; dyR = 0; }

  /* 1. 画虹膜：按各自眼的可见度落色，闭得越多画得越淡 */
  for (const c of irises) {
    const left = c.x < midX;
    const p = left ? blinkL : blinkR;
    const vis = 1 - p;
    if (vis <= 0.02) continue;
    const tx = c.x + (left ? dxL : dxR);
    const ty = c.y + (left ? dyL : dyR);
    if (tx < 8 || tx > 15 || ty < FACE_Y0 || ty > FACE_Y1) continue;
    const i = px(tx, ty);
    buf[i] = Math.round(lerp(buf[i], c.r, vis));
    buf[i + 1] = Math.round(lerp(buf[i + 1], c.g, vis));
    buf[i + 2] = Math.round(lerp(buf[i + 2], c.b, vis));
  }

  /* 2. 眨眼：只盖这只眼球真正落过的列（含位移），鼻梁不动。
   *    闭到底时那一截颜色就完全成了眼皮色，眼睛「没了」但脸型不变。 */
  const sweep = (x0, x1, dx, p) => {
    if (p <= 0.02) return;
    const a = Math.max(8, Math.min(x0, x0 + dx));
    const b = Math.min(15, Math.max(x1, x1 + dx));
    for (let x = a; x <= b; x++) {
      const i = px(x, row);
      buf[i] = Math.round(lerp(buf[i], lid[0], p));
      buf[i + 1] = Math.round(lerp(buf[i + 1], lid[1], p));
      buf[i + 2] = Math.round(lerp(buf[i + 2], lid[2], p));
    }
  };
  sweep(rig.spanL[0], rig.spanL[1], dxL, blinkL);
  sweep(rig.spanR[0], rig.spanR[1], dxR, blinkR);

  /* 3. 嘴：最后画，盖在眼皮/虹膜之上都对（它们不在一行上） */
  paintMouthInto(buf, rig, mouth, open);

  paintBrowsInto(buf, rig, brow, browH);
  return buf;
}

/**
 * 把眉毛画进一张 64×64 的脸贴图（原地改，返回同一个 buf）。
 *
 * 为什么值得单独做：8×8 的脸只有眼睛和嘴两个信息源，嘴角一动就是「笑/哭」，
 * 但「生气」和「难过」在嘴角上是同一条弧 —— 只有眉毛能把它们分开。
 * 两个连续量：
 * @param {number} brow  -1 生气（内端压低、外端抬高）· 0 平 · 1 担心（内端抬高）
 * @param {number} browH  0 正常 · 1 抬眉（惊讶）。抬到第二行就够，再高进了发际线
 *
 * 画在眼睛上面那一行（rig.browRow）。默认 0/0 时**一格都不动** ——
 * 原版皮肤上已经有眉毛的人不该被我们重画一遍。
 */
export function paintBrowsInto(buf, rig, brow = 0, browH = 0) {
  const b = Math.max(-1, Math.min(1, Number(brow) || 0));
  const h = Math.max(0, Math.min(1, Number(browH) || 0));
  if (Math.abs(b) < 0.25 && h < 0.25) return buf;
  const lift = h >= 0.25 ? 1 : 0;
  const baseY = rig.browRow - lift;
  const c = rig.browColor;
  const put = (x, y) => {
    if (x < 8 || x > 15 || y < 8 || y > 15) return;
    const i = px(x, y);
    if (buf[i + 3] < 24) return;   /* 脸外面的透明格子不画 */
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
  };
  const spanOf = (sp) => {
    const [a0, a1] = sp;
    /* 单像素的眼睛给外扩一格，否则眉毛只有一个点，读不出角度 */
    return a1 - a0 >= 1 ? [a0, a1] : [Math.max(8, a0 - 1), Math.min(15, a1 + 1)];
  };
  const draw = (x0, x1, innerLeft) => {
    const inner = innerLeft ? x1 : x0;
    const outer = innerLeft ? x0 : x1;
    const mid = Math.round((x0 + x1) / 2);
    /* 生气：内端低一行、外端高一行；担心反过来。中间那格跟着内端走 */
    const low = b <= -0.25 ? inner : b >= 0.25 ? outer : mid;
    const high = b <= -0.25 ? outer : b >= 0.25 ? inner : mid;
    /* 眉毛永远只占 browRow 和它上面那一行：往下就是眼睛了，一格都不能踩。
     * 平的眉毛不许出现斜边 —— 只有真的在生气/担心时才分高低两行 */
    const angled = Math.abs(b) >= 0.25;
    for (let x = x0; x <= x1; x++) {
      const y = angled && x === high ? baseY - 1 : baseY;
      put(x, y);
    }
  };
  draw(...spanOf(rig.spanL), true);
  draw(...spanOf(rig.spanR), false);
  return buf;
}

