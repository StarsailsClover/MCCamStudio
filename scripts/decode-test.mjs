/* v2 解码验收：blocks.min.json 展开后必须与 v1 的形状完全一致
 * 这是全局依赖（结构/世界/道具三端都吃它），出问题会整页白，所以独立断言。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';

const raw = JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8'));
const defs = decodeBlocks(raw);
const B = defs.blocks;
const DIRS = ['up', 'down', 'west', 'north', 'east', 'south'];

let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };

ok(raw.v === 2, '文件是 v2 格式');
ok(Object.keys(B).length >= 1280, `方块数 ${Object.keys(B).length} 不低于 1280`);
ok(defs.uv && typeof defs.uv === 'object', 'uv 表随文件下发');

let faces = 0, bad = 0, shapes = 0, parts = 0;
for (const [name, b] of Object.entries(B)) {
  const check = (f) => {
    faces++;
    if (!DIRS.includes(f.dir)) bad++;
    else if (!Array.isArray(f.corners) || f.corners.length !== 4) bad++;
    else if (f.corners.some((c) => c.length !== 3 || c.some((v) => typeof v !== 'number'))) bad++;
    else if (!Array.isArray(f.uv) || f.uv.length !== 4) bad++;
    else if (typeof f.tex !== 'string' || !f.tex) bad++;
    else if (!(f.tex in defs.uv)) bad++;
  };
  (b.faces || []).forEach(check);
  if (b.shapes) { shapes += Object.keys(b.shapes).length; for (const l of Object.values(b.shapes)) l.forEach(check); }
  if (b.parts) { parts += b.parts.length; for (const p of b.parts) p.faces.forEach(check); }
}
ok(bad === 0, `${faces} 个面全部合法（方向/角点/uv/贴图都能解析）`);
ok(shapes > 0 && parts > 0, `shapes ${shapes} 组、parts ${parts} 组也被展开了`);

/* 定值抽查：草方块是整块，楼梯有 shapes，门有多个形状 */
const grass = B['minecraft:grass_block'];
const gy = new Set((grass.faces || []).flatMap((f) => f.corners.map((c) => c[1])));
ok(gy.has(0) && gy.has(16), '草方块覆盖 y=0 与 y=16');
ok(B['minecraft:oak_stairs'] && B['minecraft:oak_stairs'].shapes, '橡木楼梯保留 shapes');
ok(Object.keys(B['minecraft:oak_door'].shapes || {}).length >= 4, '橡木门有至少 4 种形状');

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
