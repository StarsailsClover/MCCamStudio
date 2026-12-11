/* 世界资产回归：blocks.json 里每个方块都要能被材质表解析，玻璃这批别再丢
 * 用法：node scripts/world-assets-test.mjs
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';
import { makePalette, TRANSPARENT } from '../src/world/blocks.js';

const defs = decodeBlocks(JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8')));
const p = makePalette(defs);
const bad = [];

const names = Object.keys(defs.blocks);
for (const n of names) {
  const i = p.of(n);
  if (i < 0) { bad.push('材质表解析不出：' + n); continue; }
  const m = p.mats[i];
  if (!m.faces && !m.cross) bad.push('既没有面也没有十字：' + n);
  for (const f of m.faces || []) {
    if (!defs.uv[f.tex]) bad.push(`uv 缺失：${n} → ${f.tex}`);
  }
  if (m.cross && !defs.uv[m.tex]) bad.push(`uv 缺失（cross）：${n} → ${m.tex}`);
}

/* 玻璃家族：26.x 用对象式 textures，烘焙器漏过一次，这里钉住 */
const glass = ['minecraft:glass', 'minecraft:glass_pane', 'minecraft:white_stained_glass', 'minecraft:red_stained_glass_pane'];
for (const g of glass) {
  if (!defs.blocks[g]) { bad.push('玻璃缺失：' + g); continue; }
  const m = p.mats[p.of(g)];
  if (!m.transparent) bad.push('玻璃没被标成透明：' + g);
}
if (!TRANSPARENT.test('minecraft:glass')) bad.push('TRANSPARENT 规则不认 glass');

const texCount = Object.keys(defs.uv).length;
console.log(`blocks ${names.length} · textures ${texCount} · atlas ${defs.atlasW}×${defs.atlasH}`);
console.log(bad.length ? 'FAIL:\n  ' + [...new Set(bad)].slice(0, 12).join('\n  ') : 'OK：全部方块可解析');
process.exit(bad.length ? 1 : 0);
