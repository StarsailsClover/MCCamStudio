/* L4/L5 回归：帧动画取帧、自发光满亮、附魔台书/符文几何
 * 用法：node scripts/world-anim-test.mjs
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';
import { makePalette } from '../src/assets/blocks.js';
import { isEmissive } from '../src/world/emissive.js';
import { animFrame } from '../src/world/animtex.js';
import { buildBookData, buildGlyphData, BOOK_PAGE_RECTS } from '../src/world/bookmesh.js';

globalThis.location = { search: '', href: 'http://local/' };
const { meshChunk } = await import('../src/world/mesher.js');

const defs = decodeBlocks(JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8')));
const palette = makePalette(defs);
let fail = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : '  FAIL') + ' ' + m); if (!c) fail++; };

/* 图集 UV 不允许任何两个材质矩形重叠：这是「材质重合」最直接的检查 */
{
  const rects = Object.entries(defs.uv).map(([n, u]) => ({ n, x0: u[0] * defs.atlasW, y0: u[1] * defs.atlasH, x1: u[2] * defs.atlasW, y1: u[3] * defs.atlasH }));
  let overlap = 0;
  for (let i = 0; i < rects.length; i++) {
    for (let k = i + 1; k < rects.length; k++) {
      const a = rects[i], b = rects[k];
      if (a.x0 < b.x1 - 0.01 && a.x1 > b.x0 + 0.01 && a.y0 < b.y1 - 0.01 && a.y1 > b.y0 + 0.01) overlap++;
    }
  }
  ok(overlap === 0, `图集 ${rects.length} 个 UV 矩形无重叠（${overlap}）`);
}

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
  ok(book.length / 11 === 252, `书本 7 个盒子 × 36 顶点（${book.length / 11}）`);
  ok([...book].every(Number.isFinite), '书本顶点全部有限');
  let lo = 1e9, hi = -1e9, wx0 = 1e9, wx1 = -1e9;
  const zs = [];
  for (let i = 0; i < book.length; i += 11) { lo = Math.min(lo, book[i + 1]); hi = Math.max(hi, book[i + 1]); wx0 = Math.min(wx0, book[i]); wx1 = Math.max(wx1, book[i]); }
  for (let b = 0; b < 7; b++) {
    let z0 = 1e9, z1 = -1e9;
    for (let i = b * 36 * 11; i < (b + 1) * 36 * 11; i += 11) { z0 = Math.min(z0, book[i + 2]); z1 = Math.max(z1, book[i + 2]); }
    zs.push([z0, z1]);
  }
  ok(hi - lo > 0.35 && hi - lo < 0.55, `书立起来后高度 ${(hi - lo).toFixed(3)} 在 0.35..0.55 格`);
  ok(wx1 - wx0 > 0.85 && wx1 - wx0 < 1.15, `书横向占用 ${(wx1 - wx0).toFixed(3)} 在 0.85..1.15 格`);
  /* 封面、页、翻页纸在 Z 上必须分开；原版 7 盒姿态不是平摊共面 */
  ok(zs[3][1] < zs[5][0] || zs[5][1] < zs[3][0] || Math.abs(zs[3][0] - zs[5][0]) > 0.02, '页面与翻页纸不在同一 Z 层');
  /* 页面可见的纸叠顶/底边 UV 不能采到 y19 以下的黑色 */
  const pageTops = [BOOK_PAGE_RECTS.PAGE_L, BOOK_PAGE_RECTS.PAGE_R, BOOK_PAGE_RECTS.FLIP]
    .flatMap((r) => [r.up, r.down]);
  ok(pageTops.every((r) => Math.max(r[1], r[3]) <= 13), '页面顶/底 UV 停在纸面区域，不采黑色留白');
  const glyph = buildGlyphData([{ x: 0, y: 64, z: 0 }], 5, uv, [3, 66, 3]);
  ok(glyph.length > 0 && glyph.length % 66 === 0, `银河符文按 6 顶点/片成批生成（${glyph.length / 11} 顶点）`);
  ok([...glyph].every(Number.isFinite), '符文顶点全部有限');
}

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
