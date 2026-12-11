/* 云贴图：从 client.jar 取出 `textures/environment/clouds.png`，只留「这格是不是云」。
 *
 * 26.4 的 CloudRenderer.prepare 只做一件事：把 256×256 的贴图按像素读成格子，
 *   isCellEmpty(color) = ARGB.alpha(color) < 10
 * 空的记 0，非空的记「颜色 + 四邻是否为空」的位域。着色器从不采这张贴图，它只吃
 * CloudFaces 里的格子索引，颜色一律来自 CloudColor uniform —— 所以这里也只需要一张位图。
 *
 * 位图按行优先打包成 1 bit/格，其余交给 src/world/clouds.js 还原。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';

const CLIENT_JAR = process.env.CLIENT_JAR || '../mcworld/dl/client.jar';
const OUT = 'public/world/clouds.min.json';

/* CloudRenderer.isCellEmpty：alpha < 10 视为空 */
const MIN_ALPHA = 10;

const buf = execFileSync('unzip', ['-p', CLIENT_JAR, 'assets/minecraft/textures/environment/clouds.png'], { maxBuffer: 1 << 24 });
const img = PNG.sync.read(buf);
const { width: w, height: h, data } = img;

const occupied = new Uint8Array(w * h);
let filled = 0;
for (let i = 0; i < w * h; i++) {
  if (data[i * 4 + 3] >= MIN_ALPHA) { occupied[i] = 1; filled++; }
}

const bits = Buffer.alloc(Math.ceil((w * h) / 8));
for (let i = 0; i < w * h; i++) {
  if (occupied[i]) bits[i >> 3] |= 1 << (i & 7);
}

const out = {
  /* 贴图尺寸：一格 = 12×12 格方块，所以这张 256×256 的图平铺周期是 3072 格 */
  w, h,
  /* CloudRenderer.isCellEmpty 的阈值，抄进数据里，免得以后改常量两边对不上 */
  minAlpha: MIN_ALPHA,
  filled,
  /* 1 bit/格，行优先，低位在前 */
  bits: bits.toString('base64'),
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`${OUT}: ${w}×${h}, ${filled} cells (${((filled / (w * h)) * 100).toFixed(1)}%), ${bits.length} B payload`);
