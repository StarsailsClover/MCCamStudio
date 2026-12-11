/* 把骨架导出成 OBJ（带 UV），方便在 Blender 里对站姿 / 后续动画
 * 用法：node scripts/entity-rig-export.mjs [out/zombie-rig.obj]
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { HUMANOID } from '../src/entity/parts.js';
import { buildRig, RIG_ROOT } from '../src/entity/rig.js';

const OUT = process.argv[2] || 'out/zombie-rig.obj';
const faces = buildRig(HUMANOID);
const s = RIG_ROOT.scale;
const [tx, ty, tz] = RIG_ROOT.translate;

const lines = ['# MCCamStudio EntityAsset · humanoid static pose', `o zombie`];
const vmap = new Map();
let vi = 1;
for (const f of faces) {
  const idx = f.corners.map((c) => {
    const key = c.join(',');
    if (vmap.has(key)) return vmap.get(key);
    const [x, y, z] = c;
    lines.push(`v ${(x * s + tx).toFixed(5)} ${(y * s + ty).toFixed(5)} ${(z * s + tz).toFixed(5)}`);
    vmap.set(key, vi);
    return vi++;
  });
  const [u0, v0, u1, v1] = f.uv.map((n, i) => (i % 2 ? 1 - n / 64 : n / 64));
  lines.push('vt ' + [u0, v0, u1, v0, u1, v1, u0, v1].map((n) => n.toFixed(5)).join(' '));
  const t0 = (vi - 1) + 1; // 每个面独占一组 vt
  lines.push(`f ${idx.map((i, k) => `${i}/${t0 + k}`).join(' ')}`);
}
fs.mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
fs.writeFileSync(OUT, lines.join('\n') + '\n');

const vs = lines.filter((l) => l.startsWith('v ')).length;
const fs_ = lines.filter((l) => l.startsWith('f ')).length;
console.log(JSON.stringify({ out: OUT, quads: fs_, vertices: vs, bytes: fs.statSync(OUT).size }));
if (fs_ !== 42) { console.error('期望 42 个面'); process.exit(1); }
