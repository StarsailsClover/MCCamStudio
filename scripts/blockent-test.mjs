/* 方块实体：用随包的展示存档验解析
 *
 * 数据来自 26.4 服务端自己写的 r.0.0.mca（`setblock` 放箱子/告示牌/熔炉/床 + `front_text`），
 * 所以这里核的是「原版写出来的字段我们读得对不对」，不是我们自己造的结构。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { regionEntries, readChunk } from '../src/world/nbt.js';
import { blockEntitiesOf, componentText, parseBlockEntity } from '../src/world/blockents.js';

let pass = 0; const fails = [];
const ok = (c, m) => { if (c) pass++; else fails.push(m); };

const buf = fs.readFileSync('public/world_srv/region/r.0.0.mca').buffer;
const bes = [];
for (const e of regionEntries(buf)) {
  const c = await readChunk(buf, e);
  bes.push(...blockEntitiesOf(c));
}
const byId = (id) => bes.find((b) => b.id === id);

ok(bes.length >= 2, `展示区块里的方块实体 ≥ 2（实际 ${bes.length}）`);
const sign = byId('minecraft:sign');
ok(!!sign, '读到告示牌');
if (sign) {
  ok(sign.front.lines[0] === 'MCCamStudio', `牌面第一行 MCCamStudio（实际 "${sign.front.lines[0]}"）`);
  ok(sign.front.lines[1] === '26.4', '牌面第二行 26.4');
  ok(sign.front.lines[2] === '' && sign.front.lines[3] === '', '空行保持空');
  ok(sign.front.color === 'black' && sign.front.glowing === false, '颜色/发光标记照 NBT');
  ok(sign.back.lines.every((l) => l === ''), '背面是空的');
  ok(sign.x === 33 && sign.y === 101 && sign.z === 38, '牌子坐标 (33,101,38)');
}
const furnace = byId('minecraft:furnace');
ok(!!furnace, '读到熔炉');
if (furnace) ok(furnace.litTicks === 0 && furnace.cookTicks === 0, '熔炉计时字段是 0（lit 是方块状态，不是这里）');

/* 组件展平 */
ok(componentText('a') === 'a', '字符串组件');
ok(componentText({ text: 'b' }) === 'b', '{text}');
ok(componentText([{ text: 'c' }, 'd']) === 'cd', '列表拼接');
ok(componentText({ translate: 'x.y', fallback: 'X' }) === 'X', 'translate 取 fallback');
ok(componentText({ translate: 'x.y' }) === 'x.y', '没有 fallback 时取键名');
ok(componentText(null) === '', 'null → 空串');

/* 不认识的类型不该崩，也不该被误判成别的 */
const weird = parseBlockEntity({ id: 'minecraft:mob_spawner', x: 0, y: 0, z: 0 });
ok(weird && weird.id === 'minecraft:mob_spawner' && !weird.front, '未知类型原样保留 id');

/* 熔炉 `lit` 走方块状态，mesher 早就按 palette 的属性挑模型了：
 * 这里只核 blocks.min.json 里 lit 变体存在，免得以后有人把 lit 当方块实体处理。 */
const blocks = JSON.parse(fs.readFileSync('public/world/blocks.min.json', 'utf8'));
const f = blocks.blocks['minecraft:furnace'];
ok(!!f && f.s && !!f.s['lit=true'], '熔炉有 lit=true 的方块状态（模型面表在 blocks.blocks[…]）');

console.log(`blockents: ${pass} pass, ${fails.length} fail`);
for (const x of fails) console.log('  ✗ ' + x);
process.exit(fails.length ? 1 : 0);
