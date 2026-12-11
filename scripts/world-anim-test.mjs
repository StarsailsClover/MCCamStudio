/* L4/L5 回归：帧动画取帧、自发光满亮、附魔台书/符文几何
 * 用法：node scripts/world-anim-test.mjs
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';
import { makePalette } from '../src/assets/blocks.js';
import { isEmissive } from '../src/world/emissive.js';
import { animFrame } from '../src/world/animtex.js';
import { buildBookData, buildGlyphData } from '../src/world/bookmesh.js';

globalThis.location = { search: '', href: 'http://local/' };
const { meshChunk } = await import('../src/world/mesher.js');

const defs = decodeBlocks(JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8')));
const palette = makePalette(defs);
let fail = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) fail++; };

/* 一格的假世界：空中放一个方块，方便看它自己的顶点 */
function oneBlock(name) {
  const p = { pal: ['minecraft:air', name], ids: new Uint8Array(4096), nonAir: 1, props: [null, null] };
  p.ids[0] = 1;
  const world = {
    palette, biomes: null,
    blockNameAt(pp, lx, wy, lz) { return pp.ids[(wy & 15) * 256 + lz * 16 + lx] ? pp.pal[pp.ids[(wy & 15) * 256 + lz * 16 + lx]] : null; },
    blockNameAtWorld() { return null; },
    propsAtWorld() { return null; },
    occludes() { return false; },
    occludesAt() { return false; },
    solid() { return 0; },
    lightPacked() { return 0; },
  };
  return meshChunk({ cx: 0, cz: 0, secs: new Map([[0, p]]) }, world).data;
}

/* 自发光：glowstone 每个顶点 light=1000、shade=1 */
{
  const d = oneBlock('minecraft:glowstone');
  let n = 0, bad = 0;
  for (let i = 0; i < d.length; i += 11) { n++; if (d[i + 10] !== 1000 || d[i + 5] !== 1) bad++; }
  ok(n === 36, `glowstone 六面 36 顶点（${n}）`);
  ok(bad === 0, `glowstone 全部满亮且不吃面明暗（bad=${bad}）`);
}
/* 非自发光：dirt 仍是烘焙光，侧面 shade < 1 */
{
  const d = oneBlock('minecraft:dirt');
  let lit = 0, dark = 0;
  for (let i = 0; i < d.length; i += 11) { if (d[i + 10] >= 1000) lit++; if (d[i + 5] < 0.99) dark++; }
  ok(lit === 0, `dirt 不带满亮标记（${lit}）`);
  ok(dark > 0, `dirt 保留面明暗（${dark} 个顶点 <1）`);
}
ok(isEmissive('minecraft:furnace', { lit: 'true' }), 'lit furnace 自发光');
ok(!isEmissive('minecraft:furnace', { lit: 'false' }), '未点燃 furnace 不自发光');
ok(isEmissive('minecraft:respawn_anchor', { charges: '2' }), '充能重生锚自发光');

/* 帧动画：lava_still 20 帧、frametime 2，动画条文件存在 */
const lava = defs.anim['block/lava_still'];
ok(!!lava, 'lava_still 有动画元数据');
ok(lava && lava.count === 20, `lava_still 20 帧（${lava && lava.count}）`);
ok(lava && fs.existsSync(new URL(`../public/world/${lava.file}`, import.meta.url)), 'lava_still 动画条已导出');
ok(lava && lava.x + lava.w <= defs.atlasW && lava.y + lava.h <= defs.atlasH, '动画 tile 在图集范围内');
if (lava) {
  const f0 = animFrame(lava, 0);
  const f2 = animFrame(lava, 0.11); // 2 tick
  ok(f0 !== f2, `时间推进后帧变化（${f0} → ${f2}）`);
  const seq = [0, 1, 2, 3].map((k) => animFrame(lava, k * 0.1));
  ok(seq.every((v) => v >= 0 && v < 20), `取帧都在 0..19（${seq.join(',')}）`);
  ok(animFrame(lava, 2.0) === 18, `ping-pong 后半段可达（t=2.0 → ${animFrame(lava, 2.0)}，期望 18）`);
  ok(animFrame(lava, 3.8) === 0, `38 步一循环（t=3.8 → ${animFrame(lava, 3.8)}，期望 0）`);
}

/* 附魔台：书 + 符文几何 */
{
  const uv = (n) => (n === 'entity/enchantment/enchanting_table_book' ? [0, 0, 1, 1, 64, 32] : [0.7, 0.9, 0.73, 0.93, 16, 16]);
  const book = buildBookData([{ x: 0, y: 64, z: 0 }], 5, uv);
  ok(book.length / 11 === 216, `书本 5 个盒子 × 36 顶点（${book.length / 11}）`);
  ok([...book].every(Number.isFinite), '书本顶点全部有限');
  const glyph = buildGlyphData([{ x: 0, y: 64, z: 0 }], 5, uv, [3, 66, 3]);
  ok(glyph.length / 11 === 120, `20 个符文 × 6 顶点（${glyph.length / 11}）`);
  ok([...glyph].every(Number.isFinite), '符文顶点全部有限');
}

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
