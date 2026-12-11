/* 区块 → 顶点数组：六面剔除 + 每角点 AO + 面朝向明暗
 * 顶点布局 11 float：pos.xyz, uv.xy, shade, alpha, tint.rgb, light(sky*16+blk) */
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

/* 水单独走透明 pass：水面半透明，和地形共用一张图集，但最后画、不写深度。
   岩浆仍留在不透明 pass，否则会透出底下的洞穴。 */

/* 一个区块（16×16×全部 section）的可见面 */
export function meshChunk(chunk, world) {
  const { cx, cz, secs } = chunk;
  const out = [];
  const wout = [];
  let quads = 0, wquads = 0;
  const bx = cx * 16, bz = cz * 16;

  for (const [Y, p] of secs) {
    for (let ly = 0; ly < 16; ly++) {
      const wy = Y * 16 + ly;
      for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
          const nm = world.blockNameAt(p, lx, wy, lz);
          if (!nm || OPAQUE_SKIP.has(nm)) continue;
          if (nm.endsWith(':lava')) continue;   /* 地表岩浆池会盖掉整片草地，先保持旧观感 */
          const isWater = nm.endsWith(':water');
          const arr = isWater ? wout : out;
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
            const lit = world.lightPacked(wx, wy, wz);
            for (const quad of P) {
              for (const k of [0, 1, 2, 0, 2, 3]) {
                const q = quad[k];
                arr.push(wx + q[0], wy + q[1], wz + q[2], T[k][0], T[k][1], 0.92, 1, tint[0], tint[1], tint[2], lit);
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
            const tuv = isWater
              ? [[-1, -1], [-1, -1], [-1, -1], [-1, -1]]
              : [cuv(uvs[0], uvs[3]), cuv(uvs[0], uvs[1]), cuv(uvs[2], uvs[1]), cuv(uvs[2], uvs[3])];

            const alpha = isWater ? 0.78 : (mat.transparent ? 0.85 : 1);
            const tint = isWater
              ? [0.25, 0.46, 0.89]
              : (mat.tint ? (mat.tint.top ? (NEI[f] === 'up' ? mat.tint.top : [1, 1, 1]) : mat.tint.all) : [1, 1, 1]);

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

            const lit = world.lightPacked(wx + d.n[0], wy + d.n[1], wz + d.n[2]);
            for (const k of [0, 1, 2, 0, 2, 3]) {
              arr.push(cs[k][0], cs[k][1], cs[k][2], tuv[k][0], tuv[k][1], d.shade * ao[k], alpha, tint[0], tint[1], tint[2], lit);
            }
            quads++;
            if (isWater) wquads++;
          }
        }
      }
    }
  }
  return { data: new Float32Array(out), water: new Float32Array(wout), quads, wquads };
}
