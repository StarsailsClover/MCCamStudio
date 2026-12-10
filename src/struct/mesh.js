/* 结构网格：方块网格 → 顶点（pos3 uv2 shade alpha tint3 = 10 float）
 *
 * 和世界那套 mesher 同一份剔除/AO/十字逻辑，差别只有三点：
 *  - 没有光照贴图，明暗只用面朝向 + 逐角 AO；
 *  - blocks.json 里没有的方块画成洋红占位，并在统计里点名（不静默丢）；
 *  - 水/岩浆是流体，单独按纯色面处理。
 */
//    GitHub@StarsailsClover
import { CROSS } from '../assets/blocks.js';
import { variantOf, spinOf } from './variant.js';

const DIRS = [
  { dir: 'up', n: [0, 1, 0], shade: 1.00 },
  { dir: 'down', n: [0, -1, 0], shade: 0.50 },
  { dir: 'north', n: [0, 0, -1], shade: 0.80 },
  { dir: 'south', n: [0, 0, 1], shade: 0.80 },
  { dir: 'west', n: [-1, 0, 0], shade: 0.62 },
  { dir: 'east', n: [1, 0, 0], shade: 0.62 },
];

const WATER = 'minecraft:water';
const LAVA = 'minecraft:lava';
const WATER_TINT = [0.25, 0.46, 0.89];
const LAVA_TINT = [0.94, 0.44, 0.12];
const FLUID_TOP = 0.875;
const FLUID_FACES = [
  { n: [0, 1, 0], shade: 1.00 },
  { n: [0, 0, -1], shade: 0.82 },
  { n: [0, 0, 1], shade: 0.82 },
  { n: [-1, 0, 0], shade: 0.70 },
  { n: [1, 0, 0], shade: 0.70 },
];
/* 占位方块：洋红，方便一眼看出「这张图里有东西没烘出来」 */
const MISSING_COL = [1, 0, 0.85];
/* 结构里的技术方块：原版世界里看不见（连接点 / 占位），预览里也跳过 */
const HIDDEN = /(^|:)(jigsaw|structure_block|structure_void|barrier|light)$/;
/* 只有这些真的需要混合；树叶、蜘蛛网是镂空贴图，按 alpha 裁剪就行，混起来反而发灰 */
const BLEND = /glass|ice|slime|honey/;

export function buildStructMesh(struct, palette, { ao = true } = {}) {
  const [sx, sy, sz] = struct.size;
  const { blocks, palette: pal } = struct;
  const out = [];
  let quads = 0, cells = 0;
  const missing = new Map();

  const entAt = (x, y, z) => {
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return null;
    const v = blocks[(y * sz + z) * sx + x];
    return v ? pal[v - 1] : null;
  };
  const nameAt = (x, y, z) => {
    const e = entAt(x, y, z);
    return e ? e.name : null;
  };
  const solid = (x, y, z) => {
    const nm = nameAt(x, y, z);
    if (!nm || nm === WATER || nm === LAVA) return false;
    const i = palette.of(nm);
    return i >= 0 && palette.mats[i].occ;
  };
  const push = (x, y, z, u, v, sh, a, t) => out.push(x, y, z, u, v, sh, a, t[0], t[1], t[2]);

  for (let y = 0; y < sy; y++) {
    for (let z = 0; z < sz; z++) {
      for (let x = 0; x < sx; x++) {
        const ent = entAt(x, y, z);
        if (!ent) continue;
        const nm = ent.name;
        if (HIDDEN.test(nm)) continue;
        const props = ent.props;
        cells++;

        /* ── 流体 ── */
        if (nm === WATER || nm === LAVA) {
          const isWater = nm === WATER;
          const tint = isWater ? WATER_TINT : LAVA_TINT;
          const alpha = isWater ? 0.78 : 1;
          const sameAbove = nameAt(x, y + 1, z) === nm;
          for (const f of FLUID_FACES) {
            if (f.n[1] && sameAbove) continue;
            if (nameAt(x + f.n[0], y + f.n[1], z + f.n[2]) === nm) continue;
            const y1 = y + (sameAbove ? 1 : FLUID_TOP);
            const [x0, x1, z0, z1] = [x, x + 1, z, z + 1];
            let q;
            if (f.n[1]) q = [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
            else if (f.n[2] < 0) q = [[x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0]];
            else if (f.n[2] > 0) q = [[x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1]];
            else if (f.n[0] < 0) q = [[x0, y, z1], [x0, y, z0], [x0, y1, z0], [x0, y1, z1]];
            else q = [[x1, y, z0], [x1, y, z1], [x1, y1, z1], [x1, y1, z0]];
            for (const k of [0, 1, 2, 0, 2, 3]) {
              const c = q[k];
              push(c[0], c[1], c[2], -1, -1, f.shade, alpha, tint);
            }
            quads++;
          }
          continue;
        }

        const mi = palette.of(nm);
        /* ── 没烘出来的方块：洋红占位 ── */
        if (mi < 0) {
          const m = missing.get(nm) || 0;
          missing.set(nm, m + 1);
          for (const d of DIRS) {
            const ax = d.n[0] ? 0 : (d.n[1] ? 1 : 2);
            const ud = [0, 1, 2].filter((a) => a !== ax);
            const q = [];
            for (const [du, dv] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
              const p = [x + 0.5, y + 0.5, z + 0.5];
              p[ax] += d.n[ax] * 0.5;
              p[ud[0]] += du - 0.5;
              p[ud[1]] += dv - 0.5;
              q.push(p);
            }
            for (const k of [0, 1, 2, 0, 2, 3]) push(...q[k], -1, -1, d.shade, 0.9, MISSING_COL);
            quads++;
          }
          continue;
        }

        const mat = palette.mats[mi];

        /* ── 十字植被：两张对角面，双面可见 ── */
        if (mat.cross || CROSS.test(nm)) {
          const [u0, v0, u1, v1] = palette.uv(mat?.tex);
          const tint = mat?.tint ? mat.tint.all : [1, 1, 1];
          /* 原版 block/cross：面宽 14.4（0.8–15.2），绕中心 y 转 45° 且 rescale，
           * 投影下来正好是 0.05–0.95 的对角线。画成 0–1 会让蜘蛛网一类的十字模型胖 11%，
           * 角还会戳出方块边界。 */
          const A0 = 0.05, B1 = 0.95;
          const P = [
            [[A0, 0, A0], [B1, 0, B1], [B1, 1, B1], [A0, 1, A0]],
            [[B1, 0, A0], [A0, 0, B1], [A0, 1, B1], [B1, 1, A0]],
          ];
          const T = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
          for (const quad of P) {
            for (const k of [0, 1, 2, 0, 2, 3]) {
              const c = quad[k];
              push(x + c[0], y + c[1], z + c[2], T[k][0], T[k][1], 0.92, 1, tint);
            }
            quads++;
          }
          continue;
        }

        const vf = variantOf(palette, mi, spinOf(nm, props), props);

        for (const face of vf.faces) {
          const d = DIRS.find((o) => o.dir === face.dir);
          if (!d) continue;
          if (solid(x + d.n[0], y + d.n[1], z + d.n[2])) continue;
          if (nameAt(x + d.n[0], y + d.n[1], z + d.n[2]) === nm) continue;

          const [u0, v0, u1, v1] = palette.uv(face.tex);
          const [fu0, fv0, fu1, fv1] = face.uv;
          const cuv = (u, v) => [u0 + (u / 16) * (u1 - u0), v0 + (v / 16) * (v1 - v0)];
          const tuv = [cuv(fu0, fv1), cuv(fu0, fv0), cuv(fu1, fv0), cuv(fu1, fv1)];

          const na = d.n[0] ? 0 : (d.n[1] ? 1 : 2);
          const ax = [0, 1, 2].filter((a) => a !== na);
          const aoOf = (q) => {
            if (!ao) return 1;
            const s1 = (q[ax[0]] / 16 >= 0.5 ? 1 : -1);
            const s2 = (q[ax[1]] / 16 >= 0.5 ? 1 : -1);
            const b = [x + d.n[0], y + d.n[1], z + d.n[2]];
            const p1 = [...b]; p1[ax[0]] += s1;
            const p2 = [...b]; p2[ax[1]] += s2;
            const pc = [...b]; pc[ax[0]] += s1; pc[ax[1]] += s2;
            const A = solid(...p1), B = solid(...p2), C = solid(...pc);
            const occ = (A && B) ? 0 : (A + B + C);
            return 0.55 + 0.45 * (occ / 3);
          };
          const aov = face.corners.map(aoOf);

          const tint = mat.tint
            ? (mat.tint.top ? (face.dir === 'up' ? mat.tint.top : [1, 1, 1]) : mat.tint.all)
            : [1, 1, 1];
          const alpha = BLEND.test(nm) ? 0.85 : 1;

          for (const k of [0, 1, 2, 0, 2, 3]) {
            const c = face.corners[k];
            push(x + c[0] / 16, y + c[1] / 16, z + c[2] / 16,
              tuv[k][0], tuv[k][1], d.shade * aov[k], alpha, tint);
          }
          quads++;
        }
      }
    }
  }

  const miss = [...missing.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  return { data: new Float32Array(out), quads, cells, missing: miss };
}
