/* 十字方块几何回归：原版 block/cross 面宽 14.4（0.8–15.2）+ 45° rescale
 * → 投影必须落在 0.05–0.95 的对角线上。蜘蛛网、花、草共用这条路。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';
import { makePalette } from '../src/assets/blocks.js';
import { buildStructMesh } from '../src/struct/mesh.js';

const defs = decodeBlocks(JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8')));
const palette = makePalette(defs);
let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;

for (const name of ['minecraft:cobweb', 'minecraft:oxeye_daisy', 'minecraft:short_grass']) {
  const one = { size: [1, 1, 1], palette: [{ name, props: null }], blocks: new Uint16Array([1]) };
  const m = buildStructMesh(one, palette, { ao: false });
  let x0 = 9, x1 = -9, z0 = 9, z1 = -9;
  for (let i = 0; i < m.data.length; i += 10) {
    x0 = Math.min(x0, m.data[i]); x1 = Math.max(x1, m.data[i]);
    z0 = Math.min(z0, m.data[i + 2]); z1 = Math.max(z1, m.data[i + 2]);
  }
  ok(near(x0, 0.05) && near(x1, 0.95) && near(z0, 0.05) && near(z1, 0.95),
    `${name}: x ${x0.toFixed(2)}–${x1.toFixed(2)} / z ${z0.toFixed(2)}–${z1.toFixed(2)}`);
}
console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
