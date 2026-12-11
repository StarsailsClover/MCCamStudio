/* 告示牌 / 旗帜共用的染料色与文字光栅化。
 * 文字画布和 26.4 的 SignRenderer 保持同一套字宽/行高；
 * 世界端把像素拆成纯色四边形，ItemStudio 端直接当纹理采样。 */

/* 16 种染料色：旗帜图案在原版里是白色蒙版 × 染料色 */
export const BANNER_DYE = {
  white: 0xf9fffe, orange: 0xf07613, magenta: 0xbd44b3, light_blue: 0x3aafd9,
  yellow: 0xf8c627, lime: 0x70b919, pink: 0xed8dac, gray: 0x3e4447,
  light_gray: 0x8e8e86, cyan: 0x158991, purple: 0x792aac, blue: 0x35399d,
  brown: 0x724728, green: 0x546d1b, red: 0xa12722, black: 0x141519,
};

export function signTextPixels(text, hex, glow, W = 90, LH = 10) {
  /* 画布比文字区高 16：Unifont 上伸较高，不留白第一行会被切。
   * 26.4 的中日韩走 TTF（默认 size 11），和位图拉丁的 8px 视觉高度对齐，
   * 不再是旧版 16px 的 Unifont 位图。 */
  const H = LH * 4 + 16, PAD = 8;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.clearRect(0, 0, W, H);
  x.textBaseline = 'alphabetic';
  x.imageSmoothingEnabled = false;
  const col = '#' + hex.toString(16).padStart(6, '0');
  const fontOf = (ch) => (ch.codePointAt(0) > 0x2E80 ? '11px "MC Unifont", monospace' : '16px "MC Bitmap", monospace');
  const advOf = (ch) => {
    if (ch === ' ') return 4;
    x.font = fontOf(ch);
    return Math.round(x.measureText(ch).width);
  };
  text.split('\n').slice(0, 4).forEach((ln, i) => {
    const chars = [...ln];
    const total = chars.reduce((n, ch) => n + advOf(ch), 0);
    let cx = Math.round((W - total) / 2);
    const base = PAD + 7 + i * LH;
    for (const ch of chars) {
      x.font = fontOf(ch);
      x.fillStyle = col;
      if (glow) { x.shadowColor = col; x.shadowBlur = 2; }
      x.fillText(ch, cx, base);
      cx += advOf(ch);
    }
  });
  return { W, H, data: x.getImageData(0, 0, W, H).data };
}

