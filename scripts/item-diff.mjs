/* 图标对拍：ItemStudio 出的 16×16 图标 vs 原版贴图，逐 texel 比中心像素
 * node scripts/item-diff.mjs out/item-icon.png <texture.png> [texels=16]
 */
import fs from 'node:fs';
import { PNG } from 'pngjs';

const [, , iconPath, texPath, nStr] = process.argv;
const icon = PNG.sync.read(fs.readFileSync(iconPath));
const tex = PNG.sync.read(fs.readFileSync(texPath));
const N = Number(nStr || 16);
const cell = icon.width / N;

let sum = 0, worst = 0, worstAt = null, counted = 0, opaque = 0;
for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) {
  const s = ((ty * tex.width + tx) * 4);
  const a = tex.data[s + 3];
  if (a < 128) continue;
  opaque++;
  const px = Math.floor(tx * cell + cell / 2), py = Math.floor(ty * cell + cell / 2);
  const d = ((py * icon.width + px) * 4);
  const dr = Math.abs(icon.data[d] - tex.data[s]);
  const dg = Math.abs(icon.data[d + 1] - tex.data[s + 1]);
  const db = Math.abs(icon.data[d + 2] - tex.data[s + 2]);
  const da = Math.abs(icon.data[d + 3] - 255);
  const e = Math.max(dr, dg, db) + da;
  sum += e; counted++;
  if (e > worst) { worst = e; worstAt = [tx, ty, [icon.data[d], icon.data[d + 1], icon.data[d + 2]], [tex.data[s], tex.data[s + 1], tex.data[s + 2]]]; }
}
console.log(`不透明 texel ${opaque} / ${N * N}`);
console.log(`平均误差 ${(sum / counted).toFixed(1)}（0–255+alpha）`);
console.log(`最大误差 ${worst} @ ${JSON.stringify(worstAt)}`);
