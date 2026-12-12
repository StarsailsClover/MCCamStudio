/* 背包屏的玩家预览：把真实皮肤像素排成正面小人。
 *
 * 原版 InventoryScreen 在 (x+26, y+8, 50, 72) 里渲染 3D 实体预览（会跟着鼠标转）。
 * 我们这条线还没有离屏实体渲染管线，所以先用同一张皮肤的正面 UV 拼一个 2D 小人
 * 填住那块黑色区域——用的是玩家自己的皮肤，不是画一个假 Steve。
 * 等 EntityPreview 的离屏渲染接上后，这个模块整体替换成 3D 版本。
 */
//    GitHub@StarsailsClover
const RECTS = [
  /* [u, v, w, h, dx, dy] —— dx/dy 是拼装后相对 16×32 身体盒的 texel 坐标 */
  [4, 20, 4, 12, 4, 20],    // 右腿
  [4, 36, 4, 12, 4, 20],    // 右腿外层
  [20, 52, 4, 12, 8, 20],   // 左腿
  [4, 52, 4, 12, 8, 20],    // 左腿外层
  [20, 20, 8, 12, 4, 8],    // 身体
  [20, 36, 8, 12, 4, 8],    // 上衣外层
  [44, 20, 4, 12, 0, 8],    // 右臂
  [44, 36, 4, 12, 0, 8],    // 右臂外层
  [36, 52, 4, 12, 12, 8],   // 左臂
  [52, 52, 4, 12, 12, 8],   // 左臂外层
  [8, 8, 8, 8, 4, 0],       // 头
  [40, 8, 8, 8, 4, 0],      // 帽子/头发外层
];

let sheetCache = null, sheetKey = '';

function sheetOf(pixels) {
  const key = pixels.byteLength + ':' + pixels[0] + ':' + pixels[64 * 4 + 1];
  if (sheetCache && sheetKey === key) return sheetCache;
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 64;
  const ctx = cv.getContext('2d');
  const img = new ImageData(new Uint8ClampedArray(pixels.buffer || pixels), 64, 64);
  ctx.putImageData(img, 0, 0);
  sheetCache = cv; sheetKey = key;
  return cv;
}

/** 返回 50×72 的小人 canvas；pixels 为 decodeSkin 的 64×64 RGBA。 */
export function skinDoll(pixels, w = 50, h = 72) {
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  if (!pixels) return out;
  const sheet = sheetOf(pixels);
  const scale = 2;
  const ox = Math.round((w - 16 * scale) / 2);
  const oy = Math.round((h - 32 * scale) / 2);
  for (const [u, v, rw, rh, dx, dy] of RECTS) {
    const sx = u, sy = v;
    /* 外层贴图整块透明就跳过，避免盖住里层 */
    const data = pixels;
    let any = false;
    for (let y = sy; y < sy + rh && !any; y++) {
      for (let x = sx; x < sx + rw; x++) {
        if (data[(y * 64 + x) * 4 + 3] > 8) { any = true; break; }
      }
    }
    if (!any && rw <= 4) continue;
    ctx.drawImage(sheet, sx, sy, rw, rh, ox + dx * scale, oy + dy * scale, rw * scale, rh * scale);
  }
  return out;
}
