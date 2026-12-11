/* 区块 → 顶点数组：六面剔除 + 每角点 AO + 面朝向明暗
 * 顶点布局 11 float：pos.xyz, uv.xy, shade, alpha, tint.rgb, light(sky*16+blk) */
//    GitHub@StarsailsClover
import { OPAQUE_SKIP, CROSS } from '../assets/blocks.js';
import { resolveTint } from './biome.js';
import { isEmissive } from './emissive.js';

const DIRS = [
  { n: [0, 1, 0], shade: 1.00 },
  { n: [0, -1, 0], shade: 0.50 },
  { n: [0, 0, -1], shade: 0.80 },
  { n: [0, 0, 1], shade: 0.80 },
  /* FaceBakery 的四个朝向系数：上 1.0 / 下 0.5 / 南北 0.8 / 东西 0.6（原来 ±X 手挑成 0.62） */
  { n: [-1, 0, 0], shade: 0.60 },
  { n: [1, 0, 0], shade: 0.60 },
];
const NEI = ['up', 'down', 'north', 'south', 'west', 'east'];

/* 调试开关：?hide=cross 不画十字植被，用来定位场景里可疑的几何体 */
const HIDE = new Set((new URLSearchParams(location.search).get('hide') || '').split(',').filter(Boolean));
const NOAO = new URLSearchParams(location.search).has('noao');

/* 水：存档里的水方块在 blocks.json 里没有模型，这里按流体单独处理。
   顶点 uv 设成 (-1, -1)，着色器见到就当「纯色 + tint」，不去采样图集。 */
const WATER = 'minecraft:water';
const WATER_TINT = [0.25, 0.46, 0.89];
const WATER_TOP = 0.875;
const WATER_FACES = [
  { n: [0, 1, 0], shade: 1.00 },   // 顶面（离满格差 2 像素，原版观感）
  { n: [0, 0, -1], shade: 0.82 },
  { n: [0, 0, 1], shade: 0.82 },
  { n: [-1, 0, 0], shade: 0.70 },
  { n: [1, 0, 0], shade: 0.70 },
];
const WATER_ALPHA = 0.78;

/* 一个区块（16×16×全部 section）的可见面 */
export function meshChunk(chunk, world) {
  const { cx, cz, secs } = chunk;
  const out = [];
  const wout = [];
  let quads = 0;
  let wquads = 0;
  const bx = cx * 16, bz = cz * 16;

  for (const [Y, p] of secs) {
    for (let ly = 0; ly < 16; ly++) {
      const wy = Y * 16 + ly;
      for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
          const nm = world.blockNameAt(p, lx, wy, lz);
          if (!nm || OPAQUE_SKIP.has(nm)) continue;
          const wx = bx + lx, wz = bz + lz;
          const pr = world.propsAtWorld ? world.propsAtWorld(wx, wy, wz) : null;
          const em = isEmissive(nm, pr);

          /* ── 水 ── */
          if (nm === WATER) {
            if (HIDE.has(nm)) continue;
            /* 水的颜色 = BiomeColors.getAverageWaterColor（5×5 群系平均），不是常数 */
            const wcol = world.biomes ? resolveTint('water', world, wx, wy, wz) : WATER_TINT;
            const hasWaterAbove = world.blockNameAtWorld(wx, wy + 1, wz) === WATER;
            for (const f of WATER_FACES) {
              if (f.n[1] && hasWaterAbove) continue;         // 顶上还有水就不用画
              const nb = world.blockNameAtWorld(wx + f.n[0], wy + f.n[1], wz + f.n[2]);
              if (nb === WATER) continue;                     // 水体内部
              if (nb && (world.occludesAt ? world.occludesAt(wx + f.n[0], wy + f.n[1], wz + f.n[2]) : world.occludes(nb))) continue;         // 被实心方块挡住
              /* 水面高度看 level：0 是源头（差 2 像素），1..7 逐级更低，8 以上贴地 */
              let top = WATER_TOP;
              if (world.propsAtWorld) {
                if (pr && pr.level != null) {
                  const lv = Number(pr.level);
                  top = lv <= 0 ? WATER_TOP : Math.max(0.05, (8 - lv) / 9);
                }
              }
              const y1 = wy + (hasWaterAbove ? 1 : top);
              const x0 = wx, x1 = wx + 1, z0 = wz, z1 = wz + 1, y0 = wy;
              let q;
              if (f.n[1]) q = [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
              else if (f.n[2] < 0) q = [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]];
              else if (f.n[2] > 0) q = [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
              else if (f.n[0] < 0) q = [[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]];
              else q = [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]];
              const lit = world.lightPacked(wx + f.n[0], wy + f.n[1], wz + f.n[2]);
              for (const k of [0, 1, 2, 0, 2, 3]) {
                const c = q[k];
                wout.push(c[0], c[1], c[2], -1, -1, f.shade, WATER_ALPHA, wcol[0], wcol[1], wcol[2], lit);
              }
              wquads++;
            }
            continue;
          }

          const mi = world.palette.ofState(nm, pr);
          if (mi < 0) continue;
          const mat = world.palette.mats[mi];

          /* 十字植被：两张对角面，双面可见（没有开面剔除） */
          if (mat.cross) {
            if (HIDE.has('cross') || HIDE.has(mat.name)) continue;
            const [u0, v0, u1, v1] = world.palette.uv(mat.tex);
            /* 十字方块没有面表，层号只能从烘模型时记的 tintindex 来（mat.crossTint） */
            const cs = mat.tints && mat.tints[mat.crossTint ?? 0];
            const tint = cs != null && world.biomes
              ? resolveTint(cs, world, wx, wy, wz, world.propsAtWorld ? world.propsAtWorld(wx, wy, wz) : null)
              : (mat.tint ? mat.tint.all : [1, 1, 1]);
            const lit = em ? 1000 : world.lightPacked(wx, wy, wz);
            /* 和原版 block/cross 对齐：0.05–0.95 的对角线（面宽 14.4 + 45° rescale） */
            const A0 = 0.05, B1 = 0.95;
            const P = [
              [[A0, 0, A0], [B1, 0, B1], [B1, 1, B1], [A0, 1, A0]],
              [[B1, 0, A0], [A0, 0, B1], [A0, 1, B1], [B1, 1, A0]],
            ];
            const T = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
            for (const quad of P) {
              for (const k of [0, 1, 2, 0, 2, 3]) {
                const q = quad[k];
                out.push(wx + q[0], wy + q[1], wz + q[2], T[k][0], T[k][1], em ? 1 : 0.92, 1, tint[0], tint[1], tint[2], lit);
              }
              quads++;
            }
            continue;
          }

          /* 一个方块的所有面共用同一套 tint：按层算一次，别每面重算 5×5 群系平均 */
          let btint = null;
          if (mat.tints && world.biomes) {
            btint = mat.tints.map((src) => (src == null ? null : resolveTint(src, world, wx, wy, wz, pr)));
          }

          for (let f = 0; f < 6; f++) {
            const d = DIRS[f];
            const nb = world.blockNameAtWorld(wx + d.n[0], wy + d.n[1], wz + d.n[2]);
            /* 只有实心整块才挡邻面：花草、栅栏、楼梯都不是 */
            if (nb && (world.occludesAt ? world.occludesAt(wx + d.n[0], wy + d.n[1], wz + d.n[2]) : world.occludes(nb))) continue;
            if (nb === nm) continue;
            /* 一个方向可能有多片：营火的 5 根木头 + 2 张火苗都落在同样的 dir 上。
             * 以前 find() 只取第一片，营火永远只剩一块板。 */
            const dirFaces = mat.faces.filter((x) => x.dir === NEI[f]);
            for (const face of dirFaces) {
              const [u0, v0, u1, v1, tw = 16, th = 16] = world.palette.uv(face.tex);
              const uvs = face.uv;
              const cuv = (u, v) => [u0 + (u / tw) * (u1 - u0), v0 + (v / th) * (v1 - v0)];
              const cs = face.corners.map((q) => [wx + q[0] / 16, wy + q[1] / 16, wz + q[2] / 16]);
              let tuv = [cuv(uvs[0], uvs[3]), cuv(uvs[0], uvs[1]), cuv(uvs[2], uvs[1]), cuv(uvs[2], uvs[3])];
              const rr = face.rot | 0;
              if (rr) tuv = tuv.map((_, i) => tuv[(i + rr) % 4]);

              const alpha = mat.transparent ? 0.85 : 1;
              /* 面吃哪一层的色由 tintindex 决定；没有 tintindex 的面不着色 */
              const bt = btint && face.ti >= 0 ? btint[face.ti] : null;
              const tint = bt || (mat.tint && NEI[f] === 'up' && mat.tint.top ? mat.tint.top : [1, 1, 1]);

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
              const ao = NOAO ? [1, 1, 1, 1] : [aoOf(face.corners[0]), aoOf(face.corners[1]), aoOf(face.corners[2]), aoOf(face.corners[3])];
              /* 光照按「面朝的那格」取一次；AO 仍然逐角，两者相乘就是烘焙结果 */
              const lit = em ? 1000 : world.lightPacked(wx + d.n[0], wy + d.n[1], wz + d.n[2]);

              for (const k of [0, 1, 2, 0, 2, 3]) {
                out.push(cs[k][0], cs[k][1], cs[k][2], tuv[k][0], tuv[k][1], em ? 1 : d.shade * ao[k], alpha, tint[0], tint[1], tint[2], lit);
              }
              quads++;
            }
          }
        }
      }
    }
  }
  return { data: new Float32Array(out), quads, water: new Float32Array(wout), wquads };
}
