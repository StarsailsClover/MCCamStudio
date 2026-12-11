/* 破坏裂纹 10 级贴图：从 client.jar 的 assets/minecraft/textures/block/destroy_stage_*.png
 * 原样抽到 public/world/break/（不解码、不重编码，和 HUD 资产的规矩一致）。
 * 用法：node scripts/bake-break-stages.mjs */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const jar = process.env.CLIENT_JAR || '../mcworld/dl/client.jar';
const out = 'public/world/break';
fs.mkdirSync(out, { recursive: true });
let n = 0;
for (let i = 0; i < 10; i++) {
  const entry = `assets/minecraft/textures/block/destroy_stage_${i}.png`;
  const buf = execFileSync('unzip', ['-p', jar, entry], { maxBuffer: 1 << 22 });
  fs.writeFileSync(path.join(out, `stage_${i}.png`), buf);
  n++;
}
console.log(`break stages: ${n} -> ${out}`);
