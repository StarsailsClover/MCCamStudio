/* 区块 → 顶点数组：六面剔除 + 每角点 AO + 面朝向明暗
 * 顶点布局 10 float：pos.xyz, uv.xy, shade, alpha, tint.rgb */
//    GitHub@StarsailsClover
import { TRANSPARENT, OPAQUE_SKIP, CROSS } from './blocks.js';

const DIRS = [
  { n: [0, 1, 0], shade: 1.00 },
  { n: [0, -1, 0], shade: 0.50 },
  { n: [0, 0, -1], shade: 0.80 },
  { n: [0, 0, 1], shade: 0.80 },
  { n: [-1, 0, 0], shade: 0.62 },
  { n: [1, 0, 0], shade: 0.62 },
];
const NEI = ['up', 'down', 'north', 'south', 'west', 'east'];

/* 调试开关：?hide=cross 不画十字植被，用来定位场景里可疑的几何体 */
const HIDE = new Set((new URLSearchParams(location.search).get('hide') || '').split(',').filter(Boolean));

/* 远端把水和岩浆拆到单独的透明 pass（wout + wquads），本分支的 scene 还没接第二条缓冲。
   新资产里这两种方块是有定义的，不挡住就会被当成整块立方体画出来（水面变蓝墙、岩浆盖住地面）。
   在接上远端 mesher 之前先跳过，保持和旧 blocks.json 一样的观感。 */
const FLUID_SKIP = new Set(['minecraft:water', 'minecraft:lava']);

/* 一个区块（16×16×全部 section）的可见面 */
export function meshChunk(chunk, world) {
  const { cx, cz, secs } = chunk;
  const out = [];
  let quads = 0;
  const bx = cx * 16, bz = cz * 16;

  for (const [Y, p] of secs) {
    for (let ly = 0; ly < 16; ly++) {
      const wy = Y * 16 + ly;
      for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
          const nm = world.blockNameAt(p, lx, wy, lz);
          if (!nm || OPAQUE_SKIP.has(nm) || FLUID_SKIP.has(nm)) continue;
          const mi = world.palette.of(nm);
          if (mi < 0) continue;
          const mat = world.palette.mats[mi];
          const wx = bx + lx, wz = bz + lz;

          /* 十字植被：两张对角面，双面可见（没有开面剔除） */
          if (mat.cross) {
            if (HIDE.has('cross') || HIDE.has(mat.name)) continue;
            const [u0, v0, u1, v1] = world.palette.uv(mat.tex);
            const tint = mat.tint ? mat.tint.all : [1, 1, 1];
            const P = [
              [[0, 0, 0], [1, 0, 1], [1, 1, 1], [0, 1, 0]],
              [[1, 0, 0], [0, 0, 1], [0, 1, 1], [1, 1, 0]],
            ];
            const T = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
            for (const quad of P) {
              for (const k of [0, 1, 2, 0, 2, 3]) {
                const q = quad[k];
                out.push(wx + q[0], wy + q[1], wz + q[2], T[k][0], T[k][1], 0.92, 1, tint[0], tint[1], tint[2]);
              }
              quads++;
            }
            continue;
          }

          for (let f = 0; f < 6; f++) {
            const d = DIRS[f];
            const nb = world.blockNameAtWorld(wx + d.n[0], wy + d.n[1], wz + d.n[2]);
            if (nb && !TRANSPARENT.test(nb)) continue;
            if (nb === nm) continue;
            const face = mat.faces.find((x) => x.dir === NEI[f]);
            if (!face) continue;

            const [u0, v0, u1, v1] = world.palette.uv(face.tex);
            const uvs = face.uv;
            const cuv = (u, v) => [u0 + (u / 16) * (u1 - u0), v0 + (v / 16) * (v1 - v0)];
            const cs = face.corners.map((q) => [wx + q[0] / 16, wy + q[1] / 16, wz + q[2] / 16]);
            const tuv = [cuv(uvs[0], uvs[3]), cuv(uvs[0], uvs[1]), cuv(uvs[2], uvs[1]), cuv(uvs[2], uvs[3])];

            const alpha = mat.transparent ? 0.85 : 1;
            const tint = mat.tint
              ? (mat.tint.top ? (NEI[f] === 'up' ? mat.tint.top : [1, 1, 1]) : mat.tint.all)
              : [1, 1, 1];

            const na = d.n[0] ? 0 : (d.n[1] ? 1 : 2);
            const ax = [0, 1, 2].filter((a) => a !== na);
            const aoOf = (q) => {
              const s1 = (q[ax[0]] / 16 >= 0.5 ? 1 : -1);
              const s2 = (q[ax[1]] / 16 >= 0.5 ? 1 : -1);
              const b1 = [wx + d.n[0], wy + d.n[1], wz + d.n[2]]; b1[ax[0]] += s1;
              const b2 = [wx + d.n[0], wy + d.n[1], wz + d.n[2]]; b2[ax[1]] += s2;
              const bc = [wx + d.n[0], wy + d.n[1], wz + d.n[2]]; bc[ax[0]] += s1; bc[ax[1]] += s2;
              const A = world.solid(world.blockNameAtWorld(b1[0], b1[1], b1[2]));
              const B = world.solid(world.blockNameAtWorld(b2[0], b2[1], b2[2]));
              const C = world.solid(world.blockNameAtWorld(bc[0], bc[1], bc[2]));
              const occ = (A && B) ? 0 : 3 - (A + B + C);
              return 0.55 + 0.45 * (occ / 3);
            };
            const ao = [aoOf(face.corners[0]), aoOf(face.corners[1]), aoOf(face.corners[2]), aoOf(face.corners[3])];

            for (const k of [0, 1, 2, 0, 2, 3]) {
              out.push(cs[k][0], cs[k][1], cs[k][2], tuv[k][0], tuv[k][1], d.shade * ao[k], alpha, tint[0], tint[1], tint[2]);
            }
            quads++;
          }
        }
      }
    }
  }
  return { data: new Float32Array(out), quads };
}
