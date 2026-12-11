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

/* kind → jar 里的贴图 + 图集里落在第几格（显式写，别靠顺序猜：
 * 一格贴错，整只生物的 UV 都错位，而这种错很难一眼看出来）。
 * 26.4 的猪/牛/鸡按气候分贴图，存档里 `variant` 缺省是 temperate。 */
export const KINDS = {
  zombie: ['assets/minecraft/textures/entity/zombie/zombie.png', 0, 0],
  skeleton: ['assets/minecraft/textures/entity/skeleton/skeleton.png', 1, 0],
  husk: ['assets/minecraft/textures/entity/zombie/husk.png', 2, 0],
  drowned: ['assets/minecraft/textures/entity/zombie/drowned.png', 3, 0],
  creeper: ['assets/minecraft/textures/entity/creeper/creeper.png', 0, 1],
  armor_stand: ['assets/minecraft/textures/entity/armorstand/armorstand.png', 1, 1],
  pig: ['assets/minecraft/textures/entity/pig/pig_temperate.png', 2, 1],
  cow: ['assets/minecraft/textures/entity/cow/cow_temperate.png', 3, 1],
  sheep: ['assets/minecraft/textures/entity/sheep/sheep.png', 0, 2],
  sheep_wool: ['assets/minecraft/textures/entity/sheep/sheep_wool.png', 1, 2],
  chicken: ['assets/minecraft/textures/entity/chicken/chicken_temperate.png', 2, 2],
};

const CELL = 64;
const COLS = 4;
const ROWS = 3;
const W = CELL * COLS, H = CELL * ROWS;

const atlas = new PNG({ width: W, height: H });
atlas.data.fill(0);

const kinds = {};
let i = 0;
for (const [kind, [entry, gx, gy]] of Object.entries(KINDS)) {
  const tmp = `/tmp/mob-${kind}.png`;
  execFileSync('unzip', ['-p', JAR, entry], { stdio: ['ignore', fs.openSync(tmp, 'w'), 'ignore'] });
  const img = PNG.sync.read(fs.readFileSync(tmp));
  if (img.width !== CELL || (img.height !== CELL && img.height !== 32)) {
    throw new Error(`${kind}: ${img.width}×${img.height}，只支持 64×64 与 64×32`);
  }
  /* 老材质只有 64×32（骷髅、鸡就是）：按像素原样贴在格子左上角，不缩放。
     UV 一律按 64 归一，v 落在 0..32 的面自然只用到格子上半部分。 */
  const cx = gx * CELL, cy = gy * CELL;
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
