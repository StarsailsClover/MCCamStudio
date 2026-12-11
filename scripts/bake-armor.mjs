/* 实体盔甲贴图 → public/entity/{armor,trim}
 * 26.4 的盔甲不再走 textures/models/armor，而是 equipment 资产：
 *   textures/entity/equipment/humanoid/<material>.png        （头盔/胸甲/靴）
 *   textures/entity/equipment/humanoid_leggings/<material>.png（护腿）
 *   textures/trims/entity/humanoid/<pattern>.png             （纹饰蒙版）
 *   textures/trims/entity/humanoid_leggings/<pattern>.png
 * 用法：node scripts/bake-armor.mjs [--jar client.jar] [--out public/entity]
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const JAR = path.resolve(arg('--jar', process.env.MC_JAR || '/home/user/Doubao/chats/38459484614393602/mcworld/dl/client.jar'));
const OUT = path.resolve(arg('--out', 'public/entity'));

const read = (p) => execFileSync('unzip', ['-p', JAR, p], { maxBuffer: 64 << 20 });
const list = (p) => execFileSync('unzip', ['-Z1', JAR, p], { encoding: 'utf8' }).trim().split('\n').filter((s) => s.endsWith('.png'));

const put = (rel, buf) => {
  const f = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, buf);
};

let n = 0;
for (const src of list('assets/minecraft/textures/entity/equipment/humanoid/*.png')) {
  const name = path.basename(src);                       // leather / leather_overlay / iron ...
  put(`armor/${name}`, read(src)); n++;
}
for (const src of list('assets/minecraft/textures/entity/equipment/humanoid_leggings/*.png')) {
  put(`armor/${path.basename(src).replace(/\.png$/, '_leggings.png')}`, read(src)); n++;
}
for (const src of list('assets/minecraft/textures/trims/entity/humanoid/*.png')) {
  put(`trim/${path.basename(src)}`, read(src)); n++;
}
for (const src of list('assets/minecraft/textures/trims/entity/humanoid_leggings/*.png')) {
  put(`trim/${path.basename(src).replace(/\.png$/, '_leggings.png')}`, read(src)); n++;
}
console.log(`armor/trim → ${OUT}: ${n} files`);
