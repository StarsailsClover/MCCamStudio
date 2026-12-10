/* 睫毛模板：从任意一张皮肤里量出「睫毛带」的粗细与浓淡，套到别的皮肤上
 * 适配策略：
 *   - 形状/粗细来自模板（对比最强的两行）
 *   - 落位跟着目标皮肤自己的眼睛走（眼睛上方，与眼同宽）
 *   - 颜色：adapt = 目标皮肤该区域最深的颜色（发色/眉色）；keep = 模板原色 */

const px = (x, y) => (y * 64 + x) * 4;
const lum = (r, g, b) => (r * 0.299 + g * 0.587 + b * 0.114) / 255;

/* 头部正面 8..15 里找最暗的两行作为睫毛带，并给出每列墨浓度 */
export function lashPatternOf(base) {
  let best = null;
  for (let y = 8; y + 1 <= 15; y++) {
    let s = 0;
    for (let yy = y; yy < y + 2; yy++) for (let x = 8; x < 16; x++) {
      const d = px(x, yy); s += lum(base[d], base[d + 1], base[d + 2]);
    }
    if (!best || s < best.s) best = { y, s };
  }
  const rows = [];
  let ink = [0, 0, 0], n = 0;
  for (let j = 0; j < 2; j++) {
    const row = [];
    for (let i = 0; i < 8; i++) {
      const d = px(8 + i, best.y + j);
      const r = base[d], g = base[d + 1], b = base[d + 2];
      const a = Math.max(0, Math.min(1, (0.72 - lum(r, g, b)) / 0.45));
      row.push(a);
      if (a > 0.5) { ink[0] += r; ink[1] += g; ink[2] += b; n++; }
    }
    rows.push(row);
  }
  if (n) ink = ink.map((v) => v / n);
  return { y: best.y, rows, ink };
}

function deepTone(base, eye) {
  let best = null;
  for (let y = Math.max(8, eye.y - 2); y < Math.min(16, eye.y + eye.h + 2); y++) {
    for (let x = Math.max(8, eye.x - 1); x < Math.min(16, eye.x + eye.w + 1); x++) {
      const d = px(x, y);
      const l = lum(base[d], base[d + 1], base[d + 2]);
      if (!best || l < best.l) best = { l, c: [base[d], base[d + 1], base[d + 2]] };
    }
  }
  return best ? best.c : [60, 40, 40];
}

/* 两只眼睛上方各压一条睫毛；眼宽不同就横向缩放到眼宽 */
export function applyLashTemplate(base, eyes, pattern, mode = 'adapt', strength = 0.9) {
  const tex = new Uint8Array(base);
  const tint = mode === 'adapt' ? deepTone(base, eyes[0]) : pattern.ink;
  eyes.forEach((eye) => {
    for (let j = 0; j < 2; j++) {
      const y = eye.y - 2 + j;
      if (y < 8 || y > 15) continue;
      for (let i = 0; i < eye.w; i++) {
        const si = Math.min(7, Math.round((i / Math.max(1, eye.w - 1)) * 7));
        const a = pattern.rows[j][si] * strength;
        if (a <= 0.03) continue;
        const d = px(eye.x + i, y);
        for (let c = 0; c < 3; c++) tex[d + c] = Math.round(base[d + c] * (1 - a) + tint[c] * a);
      }
    }
  });
  return tex;
}
