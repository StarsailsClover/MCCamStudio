/* E1：走路的四帧贴图预览（正视图，按 poseAt 摆姿势）
 * 用法：node scripts/entity-rig-walk.mjs <zombie.png> [out.png]
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { HUMANOID } from '../src/entity/parts.js';
import { buildRig, RIG_ROOT } from '../src/entity/rig.js';
import { poseAt } from '../src/entity/anim.js';
import { CLIPS } from '../src/entity/clips.js';

const TEX = process.argv[2] || process.env.MC_ZOMBIE || '';
const OUT = process.argv[3] || 'out/zombie-walk.png';
const CLIP = process.env.CLIP || process.argv[4] || 'walk';
const WALK = CLIPS[CLIP] || CLIPS.walk;
if (!TEX) { console.error('用法: node scripts/entity-rig-walk.mjs <zombie.png> [out.png] [walk|run|wave|idle]'); process.exit(2); }

const tex = PNG.sync.read(fs.readFileSync(TEX));
const S = 90, FW = 150, H = 380, N = 4;
const img = new PNG({ width: FW * N, height: H });
for (let i = 0; i < img.data.length; i += 4) { img.data[i] = 18; img.data[i + 1] = 22; img.data[i + 2] = 30; img.data[i + 3] = 255; }

const s = RIG_ROOT.scale, [, ty] = RIG_ROOT.translate;

for (let f = 0; f < N; f++) {
  const t = (WALK.length * f) / N;
  const pose = poseAt(WALK, t);
  const faces = buildRig(HUMANOID, pose).filter((x) => x.dir === 'north')
    .sort((a, b) => b.corners[0][2] - a.corners[0][2]);
  const ox = f * FW;
  for (const face of faces) {
    const [u0, v0, u1, v1] = face.uv;
    const xs = face.corners.map((c) => (c[0] * s + 0.5) * S + ox + FW / 2);
    const ys = face.corners.map((c) => H - 20 - (ty - c[1] * s) * S);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
      for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
        if (x < ox || y < 0 || x >= ox + FW || y >= H) continue;
        const uu = Math.floor(u0 + (u1 - u0) * (x - x0) / Math.max(1, x1 - x0 - 1));
        const vv = Math.floor(v0 + (v1 - v0) * (y - y0) / Math.max(1, y1 - y0 - 1));
        if (uu < 0 || vv < 0 || uu >= tex.width || vv >= tex.height) continue;
        const sp = (vv * tex.width + uu) * 4;
        if (tex.data[sp + 3] < 16) continue;
        const dp = (y * img.width + x) * 4;
        img.data[dp] = tex.data[sp]; img.data[dp + 1] = tex.data[sp + 1]; img.data[dp + 2] = tex.data[sp + 2];
      }
    }
  }
}
fs.writeFileSync(OUT, PNG.sync.write(img));
console.log(JSON.stringify({ out: OUT, clip: CLIP, frames: N, size: [img.width, img.height] }));
