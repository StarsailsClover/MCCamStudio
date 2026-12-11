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
 * 而默认皮肤（Dissociate）的虹膜是暗粉、只有 1 texel 宽、2 texel 高，
 * 三条规则一条都不命中，整张白脸反而被当成眼白框了进去。
 *
 * 另一个更隐蔽的坑：Dissociate 的 y=12 比虹膜更暗，它是**睫毛/眼线**。
 * 早先按「暗像素最多的行」找眼睛，正好把睫毛行当虹膜擦掉，屏幕上只剩
 * 两根黑条——看起来就像把眉毛换成了手画的眼睛。现在先找眼带（有眼白的
 * 行），再单独找虹膜列；TNPmeme 的默认规格是 eye=(8,13,8,2)、iris=(10,13,1,2)。
 */
//    GitHub@StarsailsClover
const S = 64;
const px = (x, y) => (y * S + x) * 4;
const lum = (r, g, b) => (r + g + b) / 3;
const lerp = (a, b, k) => a + (b - a) * k;

/* MC 脸部 8×8 在 UV (8,8)-(16,16)；眼睛通常画在 x 9..14、y 11..14 这一带。
 * 注意：Dissociate 这类皮肤在眼睛上面还有一条**睫毛/眼线**行（y=12），
 * 它比虹膜更暗。把这一行当虹膜，就会把睫毛擦掉、再画一对“手画眼”——
 * 这里先找眼带，再单独找虹膜列（TNPmeme 的默认 Dissociate 规格是
 * eye=(8,13,8,2)、iris=(10,13,1,2)）。 */
const FX0 = 9, FX1 = 14;
const FY0 = 9, FY1 = 15;
const DARK = 155;
const BRIGHT = 185;
/* 眼睛只可能落在脸的这个行段里；位移不许越出去，否则就成了额头长眼睛 */
const FACE_Y0 = 8, FACE_Y1 = 15;

const isBright = (r, g, b) => r > BRIGHT && g > BRIGHT && b > BRIGHT;
const isDark = (r, g, b) => lum(r, g, b) < DARK;

/* 只统计两只眼各自的两列（x9..10 / x13..14），中间的鼻梁/脸不参与。
 * 否则 Dissociate 的睫毛行会因为鼻梁是白的而被当成“有眼白”。 */
function rowStats(base, y) {
  let dark = 0, bright = 0;
  for (const x of [9, 10, 13, 14]) {
    const i = px(x, y);
    if (base[i + 3] < 24) continue;
    if (isDark(base[i], base[i + 1], base[i + 2])) dark++;
    else if (isBright(base[i], base[i + 1], base[i + 2])) bright++;
  }
  return { dark, bright };
}

/* 找眼带（虹膜 + 眼白所在的行）：
 * - 一条“只有暗、没有亮”的行，且下一行有亮像素 → 它是睫毛/眼线，眼带从下一行开始；
 * - 否则暗像素最多的那一行就是眼带（Steve / 合成用例）。
 * 高度最多 2 行：TNPmeme 的 Dissociate 就是 13..14 两行。 */
function findEyeBand(base) {
  let lash = null;
  for (let y = FY0; y <= FY1 - 1; y++) {
    const s = rowStats(base, y);
    if (s.dark >= 2 && s.bright === 0) lash = y;
  }
  let y0 = null;
  if (lash != null) {
    const below = rowStats(base, lash + 1);
    /* 下面一行有眼白/深色 → 它是睫毛线；下面全是皮肤 → 这条“暗行”本身就是眼，
     * 不能当成睫毛（Steve / 合成用例都是这种单行眼）。 */
    y0 = (below.bright >= 1 || below.dark >= 2) ? lash + 1 : lash;
  }
  if (y0 == null) {
    let best = -1;
    for (let y = 11; y <= FY1; y++) {
      const s = rowStats(base, y);
      if (s.dark >= 2 && s.dark > best) { best = s.dark; y0 = y; }
    }
  }
  if (y0 == null) y0 = 12;
  let h = 1;
  if (y0 + 1 <= FY1) {
    const s = rowStats(base, y0 + 1);
    if (s.bright >= 1) h = 2;
  }
  return { y: y0, h, lash };
}

/* 每只眼取两列（内列优先）；虹膜列 = 与肤色差得最远的那一列。
 * 这样 Dissociate 的 x10 / x13（暗粉虹膜）会被选中，x9 / x14 的亮眼白不会。 */
function pickIrisCols(base, band) {
  let skin = [0, 0, 0], n = 0;
  for (let y = FACE_Y0; y <= FACE_Y1; y++) {
    for (let x = 8; x <= 15; x++) {
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      if (lum(base[i], base[i + 1], base[i + 2]) > 230) { skin[0] += base[i]; skin[1] += base[i + 1]; skin[2] += base[i + 2]; n++; }
    }
  }
  if (n) skin = skin.map((v) => v / n);
  else skin = [220, 210, 205];
  const pick = (x0, x1, inner) => {
    let best = null, bestScore = -1;
    for (let x = x0; x <= x1; x++) {
      let score = 0;
      for (let y = band.y; y < band.y + band.h; y++) {
        const i = px(x, y);
        if (base[i + 3] < 24) continue;
        const d = Math.hypot(base[i] - skin[0], base[i + 1] - skin[1], base[i + 2] - skin[2]);
        /* 越靠内列给一点加权：MC 皮肤的虹膜通常贴内眼角 */
        score += d + (x === inner ? 1 : 0);
      }
      if (score > bestScore) { bestScore = score; best = x; }
    }
    return best ?? inner;
  };
  const left = pick(9, 10, 10);
  const right = pick(13, 14, 13);
  /* 真正要擦掉的列：眼带里平均亮度偏暗的都算虹膜（Steve 的两列深色、
   * Dissociate 的内侧一列）；亮的眼白/高光留下。 */
  const colsOf = (x0, x1, must) => {
    const out = [];
    for (let x = x0; x <= x1; x++) {
      let sum = 0, n = 0;
      for (let y = band.y; y < band.y + band.h; y++) {
        const i = px(x, y);
        if (base[i + 3] < 24) continue;
        sum += lum(base[i], base[i + 1], base[i + 2]); n++;
      }
      if (n && sum / n < 235) out.push(x);
    }
    return out.length ? out : [must];
  };
  return { left, right, leftCols: colsOf(9, 10, left), rightCols: colsOf(13, 14, right) };
}

/* 眼白：眼带里、虹膜两列之外最亮的像素 */
function findSclera(base, band, irisX) {
  let best = null, bl = -1;
  for (let y = band.y; y < band.y + band.h; y++) {
    for (let x = 8; x < 16; x++) {
      if (irisX.includes(x)) continue;
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      const l = lum(base[i], base[i + 1], base[i + 2]);
      if (l > bl) { bl = l; best = [base[i], base[i + 1], base[i + 2]]; }
    }
  }
  return best || [255, 255, 255];
}

/* 眼皮色：取眼睛下方两行里**偏暗的一半**像素均值。
 * 不能取最亮的一半：Dissociate 脸颊高光接近纯白，闭眼会变成两块白板。
 * 也不能取整行均值：会被鬓角/刘海拉成灰粉。偏暗的一半更接近眼窝阴影。 */
function findLid(base, band) {
  const rows = [];
  for (let y = band.y + band.h; y <= Math.min(FACE_Y1, band.y + band.h + 1); y++) {
    const cells = [];
    for (let x = 8; x < 16; x++) {
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      cells.push([base[i], base[i + 1], base[i + 2]]);
    }
    if (cells.length >= 4) rows.push(...cells);
  }
  if (rows.length) {
    rows.sort((a, b) => lum(a[0], a[1], a[2]) - lum(b[0], b[1], b[2]));
    const keep = rows.slice(0, Math.max(3, Math.ceil(rows.length * 0.55)));
    let r = 0, g = 0, b = 0;
    for (const c of keep) { r += c[0]; g += c[1]; b += c[2]; }
    const n = keep.length;
    const out = [r / n, g / n, b / n];
    /* 再压一下高光，避免浅色皮肤闭眼时仍然发白 */
    const l = lum(out[0], out[1], out[2]);
    if (l > 226) {
      const k = 226 / l;
      return out.map((v) => v * k);
    }
    return out;
  }
  return [232, 205, 186];
}

export function createFaceRig(base) {
  const band = findEyeBand(base);
  const cols = pickIrisCols(base, band);
  const row = band.y;
  const iris = { x: cols.left, y: band.y, w: 1, h: band.h };
  const midX = 11.5;
  const sclera = findSclera(base, band, [cols.left, cols.right]);
  const lid = findLid(base, band);

  /* 眼珠像素清单：左右两侧所有暗列，色值从原始皮肤取，绘制时按 gaze 搬到别处 */
  const irises = [];
  for (const x of [...cols.leftCols, ...cols.rightCols]) {
    for (let y = band.y; y < band.y + band.h; y++) {
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      irises.push({ x, y, r: base[i], g: base[i + 1], b: base[i + 2] });
    }
  }

  /* 剥掉虹膜的底图：只擦这两列，睫毛/眼线行（band.y - 1）原样保留。
   * 这张图没有任何一帧会含虹膜，虹膜永远是画上去的。 */
  const blank = new Uint8Array(base);
  for (const c of irises) {
    const i = px(c.x, c.y);
    blank[i] = sclera[0]; blank[i + 1] = sclera[1]; blank[i + 2] = sclera[2];
  }

  /* 嘴的颜色从皮肤自己身上取：脸区最暗的那个不透明像素（这张皮肤是 8a5d70，
   * 既是睫毛线也是描边色）。硬编码一个「嘴色」在换皮肤时会立刻露馅。 */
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

  /* 左右眼各自的真实横向范围：每只眼固定 2 texel 宽（TNPmeme 的 eyesOf）。
   * 不能按 midX 硬切——这张皮肤两只眼之间还夹着鼻梁。 */
  const spanL = [Math.min(...cols.leftCols), Math.max(...cols.leftCols)];
  const spanR = [Math.min(...cols.rightCols), Math.max(...cols.rightCols)];

  /* 眉毛的颜色：按眉毛那一行的平均肤色压暗，再混一点描边色。
   * 默认 0/0 时 paintBrowsInto 不动；只有真的做表情时才画。
   * 眉位就是眼带上面那一行：Dissociate 的 y=12 本来就是睫毛/眼线，
   * 做表情时替换它；单行眼的皮肤（Steve）则是额头上那一行。 */
  const browRow = Math.max(FACE_Y0, row - 1);
  let acc = [0, 0, 0], n = 0;
  for (let x = 8; x <= 15; x++) {
    const i = px(x, browRow);
    if (base[i + 3] < 24) continue;
    acc = [acc[0] + base[i], acc[1] + base[i + 1], acc[2] + base[i + 2]]; n++;
  }
  const skinAvg = n ? acc.map((v) => v / n) : [200, 200, 200];
  const browColor = skinAvg.map((v, i) => Math.round(v * 0.15 + mouthLine[i] * 0.8 * 0.85));

  return {
    base: new Uint8Array(base),
    blank,
    browColor,
    browRow,
    buf: new Uint8Array(base.length),
    row,
    eye: { x: 8, y: band.y, w: 8, h: band.h },
    iris,
    irises,
    midX,
    spanL,
    spanR,
    lid,
    sclera,
    mouthLine,
    mouthFill,
    /* 眼带有两行才允许纵向位移；单行皮肤只能横向扫视 */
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

/**
 * 不画虹膜/眨眼的底脸：只把嘴和眉毛烘进贴图。
 * 眼动和眨眼交给 faceLayers 的独立 quad（TNPmeme 的主脸做法），
 * 底图保持「虹膜已擦、睫毛原样」，不会和新图层打架。
 */
export function paintFaceBase(rig, mouth = 0, open = 0, brow = 0, browH = 0, opts = {}) {
  const { blank, buf } = rig;
  buf.set(blank);
  paintMouthInto(buf, rig, mouth, open);
  paintBrowsInto(buf, rig, brow, browH);
  /* 三层脸：把脸皮的眼窝挖成 alpha=0，后面的眼白/虹膜 decal 才露出来。
   * 孔按 TNPmeme 的 eyesOf 算：眼窝至少比虹膜宽 1 texel，右孔按脸中线镜像。
   * 默认 Dissociate 是 2×2；AtlasPicker 把虹膜拖宽时孔也跟着变宽。 */
  if (opts.holeEyes && rig.iris) {
    const irisW = Math.max(1, rig.iris.w || 1);
    const ew = Math.max(irisW + 1, 2);
    const centerX = (rig.eye?.x ?? 8) + (rig.eye?.w ?? 8) / 2 - 0.5;
    const x0 = Math.max(8, Math.min(15, rig.iris.x + irisW - ew));
    const x1 = Math.max(8, Math.min(15, 2 * centerX - (x0 + ew - 1)));
    const y0 = rig.iris.y;
    const y1 = y0 + rig.iris.h;
    for (const x of [x0, x1]) {
      for (let y = y0; y < y1; y++) {
        for (let dx = 0; dx < ew; dx++) {
          const i = ((y * 64) + x + dx) * 4;
          buf[i + 3] = 0;
        }
      }
    }
  }
  return buf;
}

export function paintFace(rig, gaze, blinkL, blinkR, mouth = 0, open = 0, brow = 0, browH = 0, opts = {}) {
  const { blank, buf, row, eye, irises, midX, lid } = rig;
  buf.set(blank);   /* 底图本来就不含虹膜，不用再补白 */

  const g = gaze || { x: 0, y: 0 };
  const mirrorIris = opts.irisMode === 'mirror';
  const irisDark = Math.max(0, Math.min(1, Number(opts.irisDark) || 0));
  const irisK = 1 - 0.45 * irisDark;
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
    /* 镜像模式：右眼取同一行左眼的虹膜色，位置仍按右眼自己的眼窝夹。 */
    const src = (!left && mirrorIris)
      ? irises.find((q) => q.x < midX && q.y === c.y) || c
      : c;
    const cr = src.r * irisK, cg = src.g * irisK, cb = src.b * irisK;
    /* 每只眼只有 2 texel 宽（u9..10 / u13..14）；不夹的话右眼往左看会把
     * 虹膜画到鼻梁 u12 上，看起来像第三只眼。TNPmeme 的 irisOffsets 也是
     * 按 eyes.w - iris.w 夹在眼窝里。 */
    const box = left ? [9, 10] : [13, 14];
    const tx = Math.max(box[0], Math.min(box[1], c.x + (left ? dxL : dxR)));
    /* 纵向也只许待在眼带里：两行眼带没有余量，整格位移会把下半行推到
     * 脸颊 y15 上，看起来像眼下多了一颗痣。夹住后上下看只会压成一行。 */
    const ty = Math.max(eye.y, Math.min(eye.y + eye.h - 1, c.y + (left ? dyL : dyR)));
    if (tx < 8 || tx > 15 || ty < FACE_Y0 || ty > FACE_Y1) continue;
    const i = px(tx, ty);
    buf[i] = Math.round(lerp(buf[i], cr, vis));
    buf[i + 1] = Math.round(lerp(buf[i + 1], cg, vis));
    buf[i + 2] = Math.round(lerp(buf[i + 2], cb, vis));
  }

  /* 2. 眨眼：只盖这只眼球真正落过的列（含位移），鼻梁不动。
   *    闭到底时那一截颜色就完全成了眼皮色，眼睛「没了」但脸型不变。 */
  const sweep = (x0, x1, dx, p) => {
    if (p <= 0.02) return;
    const a = Math.max(8, Math.min(x0, x0 + dx));
    const b = Math.min(15, Math.max(x1, x1 + dx));
    /* 眼带可能是 2 行（Dissociate 13..14）：只盖 row 会留下下面一行的虹膜，
     * 闭眼时看起来像“眼睛还在”。整段眼带一起盖。 */
    for (let y = row; y < row + Math.max(1, eye.h); y++) {
      for (let x = a; x <= b; x++) {
        const i = px(x, y);
        buf[i] = Math.round(lerp(buf[i], lid[0], p));
        buf[i + 1] = Math.round(lerp(buf[i + 1], lid[1], p));
        buf[i + 2] = Math.round(lerp(buf[i + 2], lid[2], p));
      }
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

