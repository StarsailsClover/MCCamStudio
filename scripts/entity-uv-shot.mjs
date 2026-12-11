/* E0 可视化：把 boxUV 的六面画到僵尸贴图上，确认每面真的落在对应部位
 * 用法：node scripts/entity-uv-shot.mjs [贴图] [输出]
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { boxUV, DIRS } from '../src/entity/boxUV.js';

/* 贴图路径从 client.jar 里取：
 *   unzip -o client.jar "assets/minecraft/textures/entity/zombie/*" -d /tmp/mcent */
const TEX = process.argv[2] || process.env.MC_ZOMBIE || '';
const OUT = process.argv[3] || 'out/entity-uv.png';
const SCALE = 8;

if (!TEX) { console.error('用法: node scripts/entity-uv-shot.mjs <zombie.png> [out.png]'); process.exit(2); }
const src = PNG.sync.read(fs.readFileSync(TEX));
const img = new PNG({ width: src.width * SCALE, height: src.height * SCALE });
for (let y = 0; y < img.height; y++) {
  for (let x = 0; x < img.width; x++) {
    const s = ((y / SCALE | 0) * src.width + (x / SCALE | 0)) * 4;
    const d = (y * img.width + x) * 4;
    img.data[d] = src.data[s]; img.data[d + 1] = src.data[s + 1];
    img.data[d + 2] = src.data[s + 2]; img.data[d + 3] = 255;
  }
}

const COLORS = {
  up: [255, 80, 80], down: [80, 160, 255], west: [255, 220, 60],
  north: [80, 255, 120], east: [220, 90, 255], south: [255, 150, 60],
};
/* 僵尸的几个主要盒子（u,v,w,h,d） */
const BOXES = [
  { u: 0, v: 0, w: 8, h: 8, d: 8, tag: 'head' },
  { u: 16, v: 16, w: 8, h: 12, d: 4, tag: 'body' },
  { u: 40, v: 16, w: 4, h: 12, d: 4, tag: 'arm' },
];

function px(x, y, c) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const d = (y * img.width + x) * 4;
  img.data[d] = c[0]; img.data[d + 1] = c[1]; img.data[d + 2] = c[2]; img.data[d + 3] = 255;
}

for (const b of BOXES) {
  const r = boxUV(b);
  for (const dir of DIRS) {
    const [u0, v0, u1, v1] = r[dir];
    const c = COLORS[dir];
    for (let x = u0 * SCALE; x < u1 * SCALE; x++) { px(x, v0 * SCALE, c); px(x, v1 * SCALE - 1, c); }
    for (let y = v0 * SCALE; y < v1 * SCALE; y++) { px(u0 * SCALE, y, c); px(u1 * SCALE - 1, y, c); }
  }
  console.log(b.tag, JSON.stringify(r.north));
}
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync(OUT, PNG.sync.write(img));
console.log('→', OUT, img.width + 'x' + img.height);
