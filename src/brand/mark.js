/* MCCS 标志 —— BlockConnect 六边形结的数学复刻
 *
 * 原标志不是「描摹」出来的：它是一组直线求交的结果。整个图形只有两种方向，
 * 竖直（V）与斜率 ±5/8 的等轴测线（P/M）。外轮廓是一个六边形环，环上有三处
 * 切口（顶端竖直缝、左上斜切口、右侧棱形豁口），环内挂着两条内翻的舌片。
 *
 * 坐标系：原点 = 六边形中心，y 向下（SVG 习惯）。全部长度都以「原图像素」为
 * 单位（原图 460×460，标志本体 249×286），渲染时只做等比缩放。
 *
 * 参数之间是互相锁定的：
 *   R  半宽      124.5
 *   H  半高      143
 *   S  斜率      5/8 = 0.625      → 顶点落差 = R·S = 77.8125
 *   w  壁厚      34.2（垂直方向）  → 内缘竖线 = -(R - 34) ；内缘斜线 = H - w·√(1+S²)
 *
 * 复刻校验（460×460 位图逐像素）：IoU 0.9797，差异只剩 1px 抗锯齿边。
 * 见 scripts/brand-check.mjs。
 */

export const MARK = {
  R: 124.5,          // 半宽
  H: 143,            // 半高
  S: 5 / 8,          // 等轴测斜率
  wall: 34.2,        // 壁厚（垂直于边）
  innerX: -90.5,     // 左内缘竖线
  innerC: 102.5,     // 内缘斜线截距
  flapA: 7.5,        // 舌片下缘截距
  flapB: 48.5,       // 舌片上缘截距
  cutL: -29,         // 左上舌片切口
  cutR: 36,          // 右侧豁口背墙
  tip: -1.75,        // 顶端缝尖（留出 ~1.75 的缝宽，别把白道夹死）
};

/* 三种线的求交：V(x) / P(c) = y = S·x + c / M(c) = y = -S·x + c */
const S = MARK.S;
const V = (x) => ({ k: 'V', x });
const P = (c) => ({ k: 'P', c });
const M = (c) => ({ k: 'M', c });

function meet(a, b) {
  if (a.k === 'V' && b.k === 'V') throw new Error('two verticals never meet');
  if (a.k === 'V') return [a.x, b.k === 'P' ? S * a.x + b.c : -S * a.x + b.c];
  if (b.k === 'V') return [b.x, a.k === 'P' ? S * b.x + a.c : -S * b.x + a.c];
  const sa = a.k === 'P' ? S : -S;
  const sb = b.k === 'P' ? S : -S;
  const x = (b.c - a.c) / (sa - sb);
  return [x, sa * x + a.c];
}

/* 21 个顶点，按顺时针（屏幕上）绕一圈 */
const OUTLINE = [
  [V(0), P(-MARK.H)],              // 0  顶点（缝右壁起）
  [V(0), M(-MARK.innerC)],         // 1  缝底：顶面内缘汇于点
  [P(-MARK.innerC), M(MARK.flapA)],// 2  顶面内菱形的右角
  [V(0), M(MARK.flapA)],           // 3
  [V(0), P(MARK.innerC)],          // 4  中柱底
  [V(MARK.innerX), P(MARK.innerC)],// 5  左下内缘
  [V(MARK.innerX), P(MARK.flapB)], // 6
  [V(MARK.cutL), P(MARK.flapB)],   // 7  左舌片切口（下）
  [V(MARK.cutL), P(MARK.flapA)],   // 8  左舌片切口（上）
  [P(MARK.flapA), M(-MARK.innerC)],// 9
  [V(MARK.tip), M(-MARK.innerC)],  // 10 缝左壁尖
  [V(MARK.cutL), M(-MARK.H)],      // 11 左上斜切口外端
  [V(-MARK.R), M(-MARK.H)],        // 12 左顶点
  [V(-MARK.R), P(MARK.H)],         // 13 左下顶点
  [V(0), P(MARK.H)],               // 14 下顶点
  [V(MARK.R), M(MARK.H)],          // 15 右下顶点
  [V(MARK.R), M(MARK.innerC)],     // 16 右侧豁口下唇
  [V(MARK.cutR), M(MARK.innerC)],  // 17 豁口背墙底
  [V(MARK.cutR), M(MARK.flapB)],   // 18 豁口背墙顶
  [V(MARK.R), M(MARK.flapB)],      // 19 豁口上唇
  [V(MARK.R), P(-MARK.H)],         // 20 右上顶点
];

export const MARK_VERTS = OUTLINE.map(([a, b]) => meet(a, b));

/* 保留两位小数：0.01 个「原图像素」= 460px 画布的 1/46000，远超需要 */
const r2 = (v) => Math.round(v * 100) / 100;

export const MARK_PATH = MARK_VERTS
  .map(([x, y], i) => `${i ? 'L' : 'M'}${r2(x)} ${r2(y)}`)
  .join('') + 'Z';

/* viewBox：按标志本体加一点点留白，任何尺寸下都居中 */
export const MARK_BOX = { x: -MARK.R - 1, y: -MARK.H - 1, w: MARK.R * 2 + 2, h: MARK.H * 2 + 2 };
export const MARK_VIEWBOX = `${MARK_BOX.x} ${MARK_BOX.y} ${MARK_BOX.w} ${MARK_BOX.h}`;

/* 面积（鞋带公式），用来做件数守恒检查 */
export const MARK_AREA = Math.abs(MARK_VERTS.reduce((s, [x, y], i) => {
  const [nx, ny] = MARK_VERTS[(i + 1) % MARK_VERTS.length];
  return s + x * ny - nx * y;
}, 0)) / 2;

/* 独立 SVG 文本（public/brand/mccs-mark.svg 就是它的产物） */
export function markSvg({ size = 512, color = 'currentColor', bg = 'none' } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEWBOX}" width="${size}" height="${size}" role="img" aria-label="BlockConnect">
  <rect x="${MARK_BOX.x}" y="${MARK_BOX.y}" width="${MARK_BOX.w}" height="${MARK_BOX.h}" fill="${bg}"/>
  <path d="${MARK_PATH}" fill="${color}"/>
</svg>`;
}
