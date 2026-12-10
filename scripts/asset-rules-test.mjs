/* 资产口径的回归测试：谁挡光挡面，只能由几何决定，不能靠名字正则
 *
 * 背景：pink_petals / wildflowers / oxeye_daisy / lilac 这些花草不在 TRANSPARENT 名单里，
 * 按名字判断会把草方块的顶面剔掉（看起来像「材质破损」）。
 * 这里锁住判据：整块才遮挡，花草/栅栏/楼梯/玻璃都不遮挡。
 *
 * 用法：node scripts/asset-rules-test.mjs
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';
import { makePalette, isFullCube, occludes } from '../src/world/blocks.js';

const defs = decodeBlocks(JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8')));
const palette = makePalette(defs);

let fail = 0;
const ok = (cond, msg) => {
  console.log((cond ? '  ok  ' : ' FAIL ') + msg);
  if (!cond) fail++;
};

const SHOULD_OCCLUDE = ['minecraft:stone', 'minecraft:dirt', 'minecraft:grass_block', 'minecraft:oak_planks', 'minecraft:oak_log'];
const SHOULD_PASS = [
  'minecraft:pink_petals', 'minecraft:wildflowers', 'minecraft:oxeye_daisy', 'minecraft:lilac', 'minecraft:peony',
  'minecraft:short_grass', 'minecraft:tall_grass', 'minecraft:dandelion', 'minecraft:poppy',
  'minecraft:oak_fence', 'minecraft:oak_stairs', 'minecraft:oak_slab', 'minecraft:glass', 'minecraft:oak_leaves',
  'minecraft:torch', 'minecraft:leaf_litter',
];

for (const n of SHOULD_OCCLUDE) ok(occludes(palette, n), `遮挡：${n}`);
for (const n of SHOULD_PASS) {
  const b = defs.blocks[n];
  ok(b && !occludes(palette, n), `不遮挡：${n}${b ? '' : '（缺方块，检查烘焙）'}`);
}

/* 整块判据自检：草方块必须是真的整块，楼梯必须不是 */
ok(isFullCube(defs.blocks['minecraft:grass_block']), 'grass_block 是整块');
ok(!isFullCube(defs.blocks['minecraft:oak_stairs']), 'oak_stairs 不是整块');
ok(!isFullCube(defs.blocks['minecraft:pink_petals']), 'pink_petals 不是整块');

/* 反例锁：旧名单里没有 pink_petals，这条断言曾经是失败的 */
const oldRe = /water|glass|leaves|short_grass|dandelion/;
ok(!oldRe.test('minecraft:pink_petals') && !occludes(palette, 'minecraft:pink_petals'),
  'pink_petals 不会被名字正则漏掉');

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
