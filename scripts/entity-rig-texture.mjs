/* E1：带贴图的前视渲染（只画朝向相机的 south 面，按深度从远到近）
 * 用法：node scripts/entity-rig-texture.mjs <zombie.png> [out.png]
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { HUMANOID } from '../src/entity/parts.js';
import { buildRig, RIG_ROOT } from '../src/entity/rig.js';

const TEX = process.argv[2] || process.env.MC_ZOMBIE || '';
const OUT = process.argv[3] || 'out/zombie-textured.png';
if (!TEX) { console.error('用法: node scripts/entity-rig-texture.mjs <zombie.png> [out.png]'); process.exit(2); }

const tex = PNG.sync.read(fs.readFileSync(TEX));
const S = 120, W = 420, H = 560;
const img = new PNG({ width: W, height: H });
for (let i = 0; i < img.data.length; i += 4) { img.data[i] = 18; img.data[i + 1] = 22; img.data[i + 2] = 30; img.data[i + 3] = 255; }

const s = RIG_ROOT.scale, [, ty] = RIG_ROOT.translate;
/* 模型朝向是 -z：能看到正面的是 north 面（脸就在 (8,8)-(16,16)） */
const faces = buildRig(HUMANOID).filter((f) => f.dir === 'north');

/* 从远到近：south 面在 +z，z 越大越靠近相机 → 先画小的 */
faces.sort((a, b) => b.corners[0][2] - a.corners[0][2]);   // 远的先画

for (const f of faces) {
  const [u0, v0, u1, v1] = f.uv;
  const xs = f.corners.map((c) => (c[0] * s + 0.5) * S + W / 2 - 20);
  /* 模型空间 y 向下为正，世界 y 向上：取 ty - y*s */
  const ys = f.corners.map((c) => H - 30 - (ty - c[1] * s) * S);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
    for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const su = Math.floor(u0 + (u1 - u0) * (x - x0) / Math.max(1, x1 - x0 - 1));
      const sv = Math.floor(v0 + (v1 - v0) * (y - y0) / Math.max(1, y1 - y0 - 1));
      if (su < 0 || sv < 0 || su >= tex.width || sv >= tex.height) continue;
      const sp = (sv * tex.width + su) * 4;
      if (tex.data[sp + 3] < 16) continue;                 // 镂空
      const dp = (y * W + x) * 4;
      img.data[dp] = tex.data[sp]; img.data[dp + 1] = tex.data[sp + 1]; img.data[dp + 2] = tex.data[sp + 2];
    }
  }
}
fs.writeFileSync(OUT, PNG.sync.write(img));
console.log(JSON.stringify({ out: OUT, faces: faces.length }));
