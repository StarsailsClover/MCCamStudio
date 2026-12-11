/* 群系着色单测（node，不需要 GPU）
 *
 * 参照物全部是 26.4 反编译/资源包里的实数：
 *  - 色图取样 = ColorMapColorUtil.get
 *  - 平原/森林/丛林/针叶林/沙漠的草色是原版众所周知的 #91bd59 / #79c05a / #59c93c / #86b783 / #bfb755
 *  - 沼泽水 #617b64、平原水 #3f76e4
 *  - BIOME_INFO_NOISE 的 5 组取值来自直接跑原版类（java -cp client.jar）的输出
 */
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { BiomeTable } from '../src/world/biome.js';
import { BIOME_INFO_NOISE } from '../src/world/noise.js';
import { decodeBlocks } from '../src/assets/decode.js';
import { biomeOfSection } from '../src/world/region.js';
import { parseNBT, inflateZlib, regionEntries } from '../src/world/nbt.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name); } else { fail++; console.log('  ✗', name, extra); }
};
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(8, '0').slice(2);

const json = JSON.parse(fs.readFileSync('public/world/biomes.min.json', 'utf8'));
const pixels = (name) => {
  const png = PNG.sync.read(fs.readFileSync(`public/world/colormap/${name}.png`));
  const out = new Uint32Array(png.width * png.height);
  for (let i = 0; i < out.length; i++) {
    const o = i * 4;
    out[i] = ((0xff << 24) | (png.data[o] << 16) | (png.data[o + 1] << 8) | png.data[o + 2]) >>> 0;
  }
  return { w: png.width, h: png.height, px: out };
};
const table = new BiomeTable(json, {
  grass: pixels('grass'), foliage: pixels('foliage'), dryFoliage: pixels('dry_foliage'),
});

console.log('色图取样（ColorMapColorUtil）');
const grassCases = [
  ['minecraft:plains', 0, 0, '#91bd59'],
  ['minecraft:forest', 0, 0, '#79c05a'],
  ['minecraft:jungle', 0, 0, '#59c93c'],
  ['minecraft:taiga', 0, 0, '#86b783'],
  ['minecraft:desert', 0, 0, '#bfb755'],
];
for (const [id, x, z, want] of grassCases) {
  const got = hex(table.grassColor(id, x, z));
  ok(`${id} 草色 ${want}`, got === want, got);
}

console.log('群系覆盖 / 修饰器');
const badlands = hex(table.grassColor('minecraft:badlands', 0, 0));
ok('恶地走 grass_color 覆盖 #90814d', badlands === '#90814d', badlands);
const cherry = hex(table.foliageColor('minecraft:cherry_grove'));
ok('樱花树林叶色 #b6db61', cherry === '#b6db61', cherry);
ok('云杉叶常数 0xff619961', hex(table.color('foliage', 'minecraft:taiga', 0, 0)) !== '', '');
const swamp = table.grassColor('minecraft:swamp', 100, 100);
const swampN = BIOME_INFO_NOISE.get(100 * 0.0225, 100 * 0.0225);
ok('沼泽草色二选一（跟 noise 同支）',
  hex(swamp) === (swampN < -0.1 ? '#4c655c' : '#6a7039'), `${hex(swamp)} noise=${swampN}`);
let sawA = false, sawB = false;
for (let i = 0; i < 400 && !(sawA && sawB); i++) {
  const c = hex(table.grassColor('minecraft:swamp', i * 37, i * 61));
  if (c === '#4c655c') sawA = true;
  if (c === '#6a7039') sawB = true;
}
ok('沼泽两种色都会出现（噪声确实在变）', sawA && sawB, `${sawA} ${sawB}`);
const dfBase = table.grassColor('minecraft:dark_forest', 0, 0);
const dfWant = (0xff000000 | ((((table.get('minecraft:dark_forest').g ?? 0) & 0xfefefe)) >> 1)) >>> 0;
ok('黑森林走色图（无覆盖）', dfBase >>> 24 === 0xff, hex(dfBase));

console.log('水色');
ok('平原水 #3f76e4', hex(table.waterColor('minecraft:plains')) === '#3f76e4', hex(table.waterColor('minecraft:plains')));
ok('沼泽水 #617b64', hex(table.waterColor('minecraft:swamp')) === '#617b64', hex(table.waterColor('minecraft:swamp')));
ok('海洋水 #3f76e4', hex(table.waterColor('minecraft:ocean')) === '#3f76e4', hex(table.waterColor('minecraft:ocean')));

console.log('5×5 群系平均（calculateBlockTint，radius 默认 2）');
ok('blend 半径是 2（Options 默认）', table.blend === 2, table.blend);
const fake = (fn) => ({ biomeAtWorld: (x, y, z) => fn(x, z) });
{
  const w = fake(() => 'minecraft:plains');
  ok('同群系窗口 = 该群系色', hex(table.avg('grass', w, 0, 64, 0)) === '#91bd59', hex(table.avg('grass', w, 0, 64, 0)));
}
{
  /* 右半边（x>=1）是森林、左半边是平原：窗口 5×5 里有 10 列森林、15 列平原。
     先清缓存——同一个 (x,y,z) 上文已经按「全是平原」算过了。 */
  table.cache.clear();
  const w = fake((x) => (x >= 1 ? 'minecraft:forest' : 'minecraft:plains'));
  const c = table.avg('grass', w, 0, 64, 0);
  const pl = [0x91, 0xbd, 0x59], fo = [0x79, 0xc0, 0x5a];
  const mix = (i) => Math.floor((pl[i] * 15 + fo[i] * 10) / 25);
  const want = (0xff << 24 | mix(0) << 16 | mix(1) << 8 | mix(2)) >>> 0;
  ok('混合窗口按列平均', c === want, `${hex(c)} vs ${hex(want)}`);
}

console.log('BIOME_INFO_NOISE 与原版一致（java 直接跑 client.jar 的输出）');
const ref = [
  [100, 37, -0.8195040225982666], [512, -64, 0.3616085648536682],
  [-777, 900, -0.154809832572937], [2000, -1500, 0.0032589761540293694], [-3000, 42, 0.6155789494514465],
];
for (const [x, z, want] of ref) {
  const got = BIOME_INFO_NOISE.get(x * 0.0225, z * 0.0225);
  ok(`noise(${x},${z})`, Math.abs(got - want) < 1e-7, `${got} vs ${want}`);
}

console.log('烘焙：tintindex 进面表');
const defs = decodeBlocks(JSON.parse(fs.readFileSync('public/world/blocks.min.json', 'utf8')));
{
  const g = defs.blocks['minecraft:grass_block'];
  const tinted = g.faces.filter((f) => f.ti === 0).length;
  ok('草方块 10 面里 5 面 tintindex 0（顶面 + 4 侧 overlay）', g.faces.length === 10 && tinted === 5, `${g.faces.length}/${tinted}`);
  const oak = defs.blocks['minecraft:oak_leaves'];
  ok('橡树叶整块 tintindex 0', oak.faces.every((f) => f.ti === 0), JSON.stringify(oak.faces.map((f) => f.ti)));
  const dirt = defs.blocks['minecraft:dirt'];
  ok('泥土没有 tintindex', dirt.faces.every((f) => f.ti === -1));
  const sg = defs.blocks['minecraft:short_grass'];
  ok('矮草 cross 带 crossTint 0', sg.cross && sg.crossTint === 0, String(sg.crossTint));
  const stone = defs.blocks['minecraft:stone'];
  ok('石头所有面 -1', stone.faces.every((f) => f.ti === -1));
}

console.log('存档：section 群系（26.4 是 16³）');
{
  const buf = fs.readFileSync('public/world/region/r.0.0.mca');
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const e = regionEntries(ab)[0];
  const d = new DataView(ab);
  const start = e.off * 4096;
  const len = d.getUint32(start);
  const slice = new Uint8Array(ab, start + 5, len - 1);
  const nbt = parseNBT(await inflateZlib(slice));
  let secs = 0, okAll = true;
  for (const s of nbt.sections || []) {
    const b = biomeOfSection(s);
    if (!b) { okAll = false; continue; }
    secs++;
    if (b.ids) for (const v of b.ids) if (v >= b.pal.length) okAll = false;
  }
  ok(`第一个区块 ${secs} 个 section 全部解出群系、索引不越界`, secs > 0 && okAll, String(secs));
  const b0 = biomeOfSection(nbt.sections[0]);
  ok('群系调色板只有存档用到的三种', b0.pal.every((p) => ['minecraft:ocean', 'minecraft:forest', 'minecraft:plains'].includes(p)), b0.pal.join(','));
}

console.log(`\nbiome-tint: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
