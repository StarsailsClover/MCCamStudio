/* E1 预览：正交前视图 + 侧视图的线框，确认站姿比例（先不采样贴图）
 * 用法：node scripts/entity-rig-shot.mjs [out/zombie-rig.png]
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { HUMANOID } from '../src/entity/parts.js';
import { buildRig, RIG_ROOT } from '../src/entity/rig.js';

const OUT = process.argv[2] || 'out/zombie-rig.png';
const S = 120;                                  // 每格像素
const W = 520, H = 560;
const img = new PNG({ width: W, height: H });
img.data.fill(18); for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;

const faces = buildRig(HUMANOID);
const s = RIG_ROOT.scale, [, ty] = RIG_ROOT.translate;
const proj = (c, view) => {
  const X = c[0] * s, Y = c[1] * s + ty, Z = c[2] * s;
  return view === 'front' ? [(X + 0.5) * S + W / 4, H - 30 - Y * S] : [(Z + 0.5) * S + W * 3 / 4, H - 30 - Y * S];
};

function px(x, y, r, g, b) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const d = (y * W + x) * 4;
  img.data[d] = r; img.data[d + 1] = g; img.data[d + 2] = b; img.data[d + 3] = 255;
}
function line(a, b, col) {
  const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])));
  for (let i = 0; i <= n; i++) px(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, ...col);
}

const COL = { head: [120, 220, 140], hat: [90, 170, 110], body: [110, 170, 240], right_arm: [240, 170, 110], left_arm: [240, 210, 120], right_leg: [200, 130, 200], left_leg: [170, 120, 230] };
for (const view of ['front', 'side']) {
  for (const f of faces) {
    const p = f.corners.map((c) => proj(c, view));
    for (let i = 0; i < 4; i++) line(p[i], p[(i + 1) % 4], COL[f.part] || [200, 200, 200]);
  }
}
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync(OUT, PNG.sync.write(img));
console.log(JSON.stringify({ out: OUT, faces: faces.length, size: [W, H] }));
