/* 实体贴图 → 一张图集（public/entity/atlas.png）
 *
 * 原版每种生物一张 64×64 的贴图；世界后端只想要「一次绑定、多个生物」，
 * 所以把它们排成方格图集，顶点里的 UV 直接加上格子偏移。
 *
 * 用法：node scripts/bake-entity.mjs [public/entity]
 * 来源：MC_CLIENT（默认 …/mcworld/dl/client.jar），只读不写。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';

const OUT = path.resolve(process.argv[2] || 'public/entity');
const JAR = process.env.MC_CLIENT || '/home/user/Doubao/chats/38459484614393602/mcworld/dl/client.jar';

/* kind → jar 里的贴图。顺序就是图集格子顺序（从左到右、从上到下）。 */
export const KINDS = {
  zombie: 'assets/minecraft/textures/entity/zombie/zombie.png',
  skeleton: 'assets/minecraft/textures/entity/skeleton/skeleton.png',
  husk: 'assets/minecraft/textures/entity/zombie/husk.png',
  drowned: 'assets/minecraft/textures/entity/zombie/drowned.png',
  creeper: 'assets/minecraft/textures/entity/creeper/creeper.png',
  armorstand: 'assets/minecraft/textures/entity/armorstand/armorstand.png',
};

const CELL = 64;
const COLS = 2;
const rows = Math.ceil(Object.keys(KINDS).length / COLS);
const W = CELL * COLS, H = CELL * rows;

const atlas = new PNG({ width: W, height: H });
atlas.data.fill(0);

const kinds = {};
let i = 0;
for (const [kind, entry] of Object.entries(KINDS)) {
  const tmp = `/tmp/mob-${kind}.png`;
  execFileSync('unzip', ['-p', JAR, entry], { stdio: ['ignore', fs.openSync(tmp, 'w'), 'ignore'] });
  const img = PNG.sync.read(fs.readFileSync(tmp));
  if (img.width !== CELL || (img.height !== CELL && img.height !== 32)) {
    throw new Error(`${kind}: ${img.width}×${img.height}，只支持 64×64 与 64×32`);
  }
  /* 老材质只有 64×32（骷髅就是）：按像素原样贴在格子左上角，不缩放。
     UV 一律按 64 归一，v 落在 0..32 的面自然只用到格子上半部分。 */
  const cx = (i % COLS) * CELL, cy = Math.floor(i / COLS) * CELL;
  PNG.bitblt(img, atlas, 0, 0, img.width, img.height, cx, cy);
  kinds[kind] = { cell: [cx, cy], size: [CELL, CELL], src: [img.width, img.height] };
  i++;
}

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'atlas.png'), PNG.sync.write(atlas));
fs.writeFileSync(path.join(OUT, 'atlas.json'), JSON.stringify({
  width: W, height: H, cell: CELL, cols: COLS, kinds,
}, null, 2) + '\n');
console.log(`atlas ${W}×${H} · ${Object.keys(KINDS).length} kinds → ${path.join(OUT, 'atlas.png')}`);
