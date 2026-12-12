/* 从 client.jar 的 assets/minecraft/blockstates/*.json 生成 src/assets/blockitems.js。
 * 跑法：node scripts/extract-blockids.mjs /path/to/client.jar
 * 26.x 方块与 BlockItem 同名，这张表就是「物品能不能放成方块」的判据。 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const jar = process.argv[2];
if (!jar) { console.error('usage: node scripts/extract-blockids.mjs <client.jar>'); process.exit(1); }
const out = execFileSync('unzip', ['-l', jar, 'assets/minecraft/blockstates/*.json'], { encoding: 'utf8' });
const ids = [...new Set(out.split('\n').map((l) => (l.match(/blockstates\/(.+)\.json$/) || [])[1]).filter(Boolean))].sort();
if (ids.length < 500) { console.error('only', ids.length, 'blockstates — wrong jar?'); process.exit(1); }
const lines = [];
for (let i = 0; i < ids.length; i += 8) lines.push(' '.repeat(0) + ids.slice(i, i + 8).join(' '));
const js = `/* 26.4 的方块 id 全集（从 client.jar 里 assets/minecraft/blockstates/*.json 的文件名生成）。
 * 26.x 方块与 BlockItem 同名，所以这张表就是「哪些物品能放成方块」的判据；
 * 生成脚本：scripts/extract-blockids.mjs（换版本时重跑，不要手改）。 */
//    GitHub@StarsailsClover

const IDS = \`
${lines.join('\n')}
\`.trim().split(/\\s+/);

export const BLOCK_IDS = new Set(IDS);
`;
writeFileSync(new URL('../src/assets/blockitems.js', import.meta.url), js);
console.log('blockitems:', ids.length);
