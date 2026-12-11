/* 天体贴图：从 client.jar 里取出 sun.png 与 8 张月相，拼成运行时用的两张小图。
 *
 * 26.4 的 `celestials` 图集是从 `textures/environment/celestial/` 这个目录自动收的
 * （assets/minecraft/atlases/celestials.json 里 prefix 为空、source 就是那个目录），
 * 所以单张 sun.png / moon/*.png 就是原版素材本身，不需要再模拟图集打包。
 *
 * 月相顺序照 MoonPhase 枚举的 index：full, waning_gibbous, third_quarter, waning_crescent,
 * new, waxing_crescent, first_quarter, waxing_gibbous —— buildMoonPhases 也是按 values() 顺序
 * 依次塞进同一个 VBO，再用 index*4 当 baseVertex 取的。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';

const CLIENT_JAR = process.env.CLIENT_JAR || '../mcworld/dl/client.jar';
const OUT = 'public/world/env';
fs.mkdirSync(OUT, { recursive: true });

const PHASES = [
  'full_moon', 'waning_gibbous', 'third_quarter', 'waning_crescent',
  'new_moon', 'waxing_crescent', 'first_quarter', 'waxing_gibbous',
];

const read = (entry) => {
  const buf = execFileSync('unzip', ['-p', CLIENT_JAR, entry], { maxBuffer: 1 << 24 });
  return PNG.sync.read(buf);
};

fs.writeFileSync(`${OUT}/sun.png`, PNG.sync.write(read('assets/minecraft/textures/environment/celestial/sun.png')));

const first = read(`assets/minecraft/textures/environment/celestial/moon/${PHASES[0]}.png`);
const w = first.width, h = first.height;
/* 4 列 × 2 行：索引 i 落在 (i%4, i/4) */
const sheet = new PNG({ width: w * 4, height: h * 2 });
for (let i = 0; i < PHASES.length; i++) {
  const img = i === 0 ? first : read(`assets/minecraft/textures/environment/celestial/moon/${PHASES[i]}.png`);
  if (img.width !== w || img.height !== h) throw new Error(`moon phase size mismatch: ${PHASES[i]}`);
  const ox = (i % 4) * w, oy = Math.floor(i / 4) * h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, d = ((oy + y) * sheet.width + ox + x) * 4;
      for (let c = 0; c < 4; c++) sheet.data[d + c] = img.data[s + c];
    }
  }
}
fs.writeFileSync(`${OUT}/moon_phases.png`, PNG.sync.write(sheet));
console.log(`sun ${w}×${h}, moon sheet ${sheet.width}×${sheet.height} (${PHASES.length} phases)`);

/* 天气：雨/雪的竖条贴图，原样搬（64×256，不做任何缩放、不重编码） */
for (const n of ['rain', 'snow']) {
  const entry = `assets/minecraft/textures/environment/${n}.png`;
  const buf = execFileSync('unzip', ['-p', CLIENT_JAR, entry], { maxBuffer: 1 << 24 });
  fs.writeFileSync(`${OUT}/${n}.png`, buf);
  const im = PNG.sync.read(buf);
  console.log(`weather ${n} ${im.width}×${im.height}`);
}
