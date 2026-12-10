/* 道具目录覆盖验收：1686 个道具里有多少真的能长出几何
 * 目录分层（generated/handheld/block）本来就都能画；special 以前一律打不开，
 * 现在只要 blocks.json 里有同名 faces 就能按方块走——这条断言防止它退化。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';

const it = JSON.parse(fs.readFileSync(new URL('../public/item/items.json', import.meta.url), 'utf8')).items;
const bl = decodeBlocks(JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8'))).blocks;

let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };

const all = Object.entries(it);
const editable = all.filter(([, r]) => ['generated', 'handheld', 'block'].includes(r.k));
const special = all.filter(([, r]) => r.k === 'special');
const resolved = special.filter(([id]) => bl[id] && bl[id].faces);
const missing = special.filter(([id]) => !(bl[id] && bl[id].faces)).map(([id]) => id.replace('minecraft:', ''));

console.log(`  目录 ${all.length} · 可编辑 ${editable.length} · special ${special.length}（有几何 ${resolved.length}）`);
ok(all.length >= 1680, `道具总数 ${all.length} 不低于 1680`);
ok(editable.length >= 1500, `可编辑道具 ${editable.length} 不低于 1500`);
ok(resolved.length >= 51, `可打开的 special ${resolved.length} 不低于 51（全部）`);
ok(missing.length === special.length - resolved.length, `未解析清单 ${missing.length} 条自洽`);
if (missing.length) console.log('  仍未解析:', missing.join(', '));

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
