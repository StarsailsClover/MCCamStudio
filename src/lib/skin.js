/* 皮肤解码 / 选区自动检测 / 眼位改造 */
import { BASE_RECTS } from './charGeom.js';

export const SKIN = 64;

export function decodeSkin(img) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  if (img.naturalHeight === 32) {
    x.drawImage(img, 0, 0, 64, 32, 0, 0, 64, 32);
    x.clearRect(0, 16, 56, 16);
    x.drawImage(img, 0, 16, 16, 16, 0, 16, 16, 16);
  } else {
    x.drawImage(img, 0, 0, 64, 64);
  }
  const data = new Uint8Array(x.getImageData(0, 0, 64, 64).data);
  bleedBaseLayer(data);
  return data;
}

/* 第一层漏画的格子（alpha=0）从最近的已画格子补色。
 * 原版皮肤第一层没有透明：漏画就是洞，光会直接穿过去——表现成手臂「镂空」。
 * 皮肤库里常见的就是只画了外侧三面、内侧留空，这里把空面按最近邻颜色填满。 */
export function bleedBaseLayer(data) {
  const inBase = new Uint8Array(64 * 64);
  for (const [u0, v0, w, h] of BASE_RECTS) {
    for (let y = v0; y < v0 + h; y++) for (let x = u0; x < u0 + w; x++) inBase[y * 64 + x] = 1;
  }
  const known = new Uint8Array(64 * 64);
  const queue = [];
  for (let i = 0; i < 64 * 64; i++) {
    if (inBase[i] && data[i * 4 + 3] >= 8) { known[i] = 1; queue.push(i); }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const i = queue[qi], x = i % 64, y = (i / 64) | 0;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx > 63 || ny > 63) continue;
      const j = ny * 64 + nx;
      if (!inBase[j] || known[j]) continue;
      known[j] = 1;
      data[j * 4] = data[i * 4];
      data[j * 4 + 1] = data[i * 4 + 1];
      data[j * 4 + 2] = data[i * 4 + 2];
      data[j * 4 + 3] = 255;
      queue.push(j);
    }
  }
}

/* 第一层矩形里还剩多少透明像素（0 = 一个洞都没有）。验收靠数字，不靠截图。 */
export function holeCount(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer || bytes);
  let n = 0;
  for (const [u0, v0, w, h] of BASE_RECTS) {
    for (let y = v0; y < v0 + h; y++) {
      for (let x = u0; x < u0 + w; x++) if (b[(y * 64 + x) * 4 + 3] === 0) n++;
    }
  }
  return n;
}

const px = (x, y) => (y * 64 + x) * 4;
const rgb = (b, x, y) => [b[px(x, y)], b[px(x, y) + 1], b[px(x, y) + 2], b[px(x, y) + 3]];

export function isIrisPixel(r, g, bl, a) {
  if (a < 24) return false;
  const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
  if (bl - r > 30 && bl > 85 && mx < 245) return true;       // 蓝 / 青
  if (mx < 96 && mx - mn < 36) return true;                  // 近黑眼珠
  if (r > 120 && r - bl > 60 && g < 110) return true;        // 红 / 琥珀色瞳
  return false;
}

export function autoDetect(base) {
  let minX = 99, maxX = -1, minY = 99, maxY = -1;
  let ix0 = 99, ix1 = -1, iy0 = 99, iy1 = -1;
  for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) {
//    GitHub@StarsailsClover
    const [r, g, b, a] = rgb(base, x, y);
    if (a < 24) continue;
    const bright = r > 185 && g > 185 && b > 185;
    const iris = isIrisPixel(r, g, b, a);
    if (bright || iris) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    if (iris) {
      ix0 = Math.min(ix0, x); ix1 = Math.max(ix1, x);
      iy0 = Math.min(iy0, y); iy1 = Math.max(iy1, y);
    }
  }
  if (maxX < 0) {
    return { eye: { x: 8, y: 10, w: 8, h: 4 }, iris: { x: 9, y: 11, w: 6, h: 2 } };
  }
  const eye = { x: Math.max(8, minX), y: Math.max(8, minY), w: maxX - Math.min(15, maxX) + 1, h: maxY - Math.max(8, minY) + 1 };
  eye.w = Math.min(16, maxX + 1) - eye.x;
  eye.h = Math.min(16, maxY + 1) - eye.y;
  let iris;
  if (ix1 < 0) iris = { x: eye.x + 1, y: eye.y + 1, w: Math.max(2, eye.w - 2), h: Math.max(1, eye.h - 1) };
  else iris = { x: ix0, y: iy0, w: ix1 - ix0 + 1, h: iy1 - iy0 + 1 };
  return { eye, iris };
}

export function sampleIris(base, iris) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = iris.y; y < iris.y + iris.h; y++) for (let x = iris.x; x < iris.x + iris.w; x++) {
    const [R, G, B, A] = rgb(base, x, y);
    if (A < 24) continue;
    r += R; g += G; b += B; n++;
  }
  if (!n) return [0.30, 0.45, 0.62];
  return [r / n / 255, g / n / 255, b / n / 255];
}

/* 虹膜上下分层：把虹膜选框按上下各半取样，给「眼珠」模型做分层配色 */
export function sampleIrisHalves(base, iris) {
  const avg = (y0, y1) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = iris.x; x < iris.x + iris.w; x++) {
      const [R, G, B, A] = rgb(base, x, y);
      if (A < 24) continue;
      r += R; g += G; b += B; n++;
    }
    return n ? [r / n / 255, g / n / 255, b / n / 255] : null;
  };
  const mid = iris.y + Math.max(1, Math.round(iris.h / 2));
  return {
    top: avg(iris.y, mid) || [0.30, 0.45, 0.62],
    bottom: avg(mid, iris.y + iris.h) || [0.30, 0.45, 0.62],
  };
}

export function sampleSclera(base, eye, iris) {
  let best = null, bestLum = -1;
  for (let y = eye.y; y < eye.y + eye.h; y++) for (let x = eye.x; x < eye.x + eye.w; x++) {
    if (x >= iris.x && x < iris.x + iris.w && y >= iris.y && y < iris.y + iris.h) continue;
    const [r, g, b, a] = rgb(base, x, y);
    if (a < 24) continue;
    const lum = (r + g + b) / 3;
    if (lum > bestLum) { bestLum = lum; best = [r, g, b]; }
  }
//    GitHub@StarsailsClover
  if (!best || bestLum < 60) return [0.925, 0.925, 0.935];
  // 略提亮，作为「眼白」
  return [Math.min(255, best[0] * 1.04) / 255, Math.min(255, best[1] * 1.04) / 255, Math.min(255, best[2] * 1.04) / 255];
}

/* 按选区搬虹膜；返回新纹理和两只眼的锚点（纹理坐标） */
export function patchSkin(base, eye, iris, step) {
  const tex = new Uint8Array(base);
  const sclera = sampleSclera(base, eye, iris);
  const midX = iris.x + Math.floor(iris.w / 2);
  const inside = (x, y) => x >= iris.x && x < iris.x + iris.w && y >= iris.y && y < iris.y + iris.h;

  const put = (dx, dy, sp) => {
    if (dx < eye.x || dx >= eye.x + eye.w || dy < eye.y || dy >= eye.y + eye.h) return;
    const d = px(dx, dy);
    tex[d] = base[sp]; tex[d + 1] = base[sp + 1]; tex[d + 2] = base[sp + 2]; tex[d + 3] = base[sp + 3];
  };
  const fill = (x, y) => {
    const d = px(x, y);
    tex[d] = Math.round(sclera[0] * 255);
    tex[d + 1] = Math.round(sclera[1] * 255);
    tex[d + 2] = Math.round(sclera[2] * 255);
    tex[d + 3] = Math.max(200, base[d + 3]);
  };

  // 瞳孔（虹膜中心）必须留在眼区里：先把目标位移夹到眼区上下边界内
  const eyeTop = eye.y + 0.5, eyeBot = eye.y + eye.h - 0.5;
  const baseY = iris.y + iris.h / 2;
  const clampUp = (v) => Math.min(eyeBot, Math.max(eyeTop, baseY - v));
  const stepL = baseY - clampUp(step);
  const stepR = stepL;   // 迷因版：双眼同步，不再给右眼多加 1 texel
  const anchors = {
    L: [iris.x + iris.w * 0.25, baseY - stepL],
    R: [iris.x + iris.w * 0.75, baseY - stepR],
  };
  if (!stepL && !stepR) return { tex, anchors };

  // 先把虹膜区整片补成眼白
  for (let y = iris.y; y < iris.y + iris.h; y++) for (let x = iris.x; x < iris.x + iris.w; x++) {
    if (inside(x, y)) fill(x, y);
  }
  // 左半：上移 step；右半（患侧）：上移 step+1
  for (let y = iris.y; y < iris.y + iris.h; y++) for (let x = iris.x; x < midX; x++) {
    if (!inside(x, y)) continue;
    put(x, y - Math.round(stepL), px(x, y));
  }
  for (let y = iris.y; y < iris.y + iris.h; y++) for (let x = midX; x < iris.x + iris.w; x++) {
    if (!inside(x, y)) continue;
    put(x, y - Math.round(stepR), px(x, y));
  }
  return { tex, anchors, stepL, stepR };
}

/* 纹理坐标 → 模型坐标（头部正面 u8..16 / v8..16 映射到 x-4..4 / y32..24） */
export function anchorToWorld([u, v]) {
  return [
    Math.max(-3.9, Math.min(3.9, u - 12)),
    Math.max(24.2, Math.min(31.8, 40 - v)),
    4.12,
  ];
}

/* 闭合眼皮的颜色：取眼带下方那一行（脸颊）的均值，取不到退回上方 */
export function sampleLid(base, eye) {
  const scan = (y) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (let x = eye.x; x < eye.x + eye.w; x++) {
      const i = px(x, y);
      if (base[i + 3] < 24) continue;
      r += base[i]; g += base[i + 1]; b += base[i + 2]; n++;
    }
    return n ? [r / n / 255, g / n / 255, b / n / 255, n] : null;
  };
  const below = scan(Math.min(63, eye.y + eye.h));
  const above = scan(Math.max(8, eye.y - 1));
  const c = (below && below[3] >= eye.w * 0.5) ? below : (above || [0.88, 0.76, 0.66, 1]);
  return [c[0], c[1], c[2]];
}

/* 逐帧把虹膜在眼窝内做整数位移（角色贴图用），两眼各自独立 */
export function shiftIris(base, eyes, iris, dxL, dyL, dxR, dyR) {
  const tex = new Uint8Array(base);
  const sclera = sampleSclera(base, eyes[0], iris);
  const fillW = (e) => {
    for (let y = e.y; y < e.y + e.h; y++) for (let x = e.x; x < e.x + e.w; x++) {
      const d = px(x, y);
      tex[d] = Math.round(sclera[0] * 255); tex[d + 1] = Math.round(sclera[1] * 255);
      tex[d + 2] = Math.round(sclera[2] * 255); tex[d + 3] = Math.max(200, base[d + 3]);
    }
  };
  const put = (srcX, srcY, dstX, dstY, e, mirror) => {
    if (dstX < e.x || dstX >= e.x + e.w || dstY < e.y || dstY >= e.y + e.h) return;
    const s = px(srcX, srcY), d = px(dstX, dstY);
    tex[d] = base[s]; tex[d + 1] = base[s + 1]; tex[d + 2] = base[s + 2]; tex[d + 3] = base[s + 3];
  };
  eyes.forEach((e, i) => fillW(e));
  const offL = iris.x - eyes[0].x;
  const offR = eyes[1].w - iris.w - offL;
  const place = (e, srcX, dx, dy) => {
    for (let y = 0; y < iris.h; y++) for (let x = 0; x < iris.w; x++) {
      put(srcX + x, iris.y + y, e.x + (srcX - e.x) + x + dx, iris.y + y + dy, e);
    }
  };
  place(eyes[0], eyes[0].x + offL, dxL, dyL);
  place(eyes[1], eyes[1].x + offR, dxR, dyR);
  return tex;
}


/* 把虹膜从底图里抹掉（换成眼白），虹膜改由独立的图层 / 3D 面板绘制 */
export function eraseIris(base, eyes, iris) {
  const tex = new Uint8Array(base);
  eyes.forEach((e, i) => {
    const offL = iris.x - eyes[0].x;
    const off = i === 0 ? offL : e.w - iris.w - offL;
    const row0 = iris.y, row1 = iris.y + iris.h - 1;
    for (let y = row0; y <= row1; y++) {
      const srcX = i === 0 ? e.x : e.x + e.w - 1;      // 同一只眼里的白眼那一列
      for (let x = 0; x < iris.w; x++) {
        const px0 = e.x + off + x;
        if (px0 < e.x || px0 >= e.x + e.w) continue;
        const d = px(px0, y), s0 = px(srcX, y);
        tex[d] = base[s0]; tex[d + 1] = base[s0 + 1]; tex[d + 2] = base[s0 + 2]; tex[d + 3] = 255;
      }
    }
  });
  return tex;
}
