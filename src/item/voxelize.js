/* 体素化：原版贴图 / 方块面表 → TexelGrid
 *   - 平板道具：一层贴图 = 一层体素（z 方向按 layer 叠）
 *   - 方块：16³ 网格上的壳，逐面上色（草方块顶面草、侧面土）
 */
//    GitHub@StarsailsClover
import { Grid, FACE_BY_NAME } from './grid.js';

/* 平板道具：一张 16×16 贴图 = 16×16×1 的体素壳 */
export function voxelizeItem(item, sampler) {
  const layers = item.t || [];
  if (!layers.length) return null;
  const first = sampler.get(layers[0]);
  if (!first) return null;
  const w = first.uv[4] || 16, h = first.uv[5] || 16;
  const g = new Grid(w, h, layers.length);
  layers.forEach((tex, li) => {
    const s = sampler.get(tex);
    if (!s) return;
    const tw = s.uv[4] || w, th = s.uv[5] || h;
    for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
      const rgba = sampler.texel(s, tx, ty, tw, th);
      if (rgba[3] < 128) continue;
      g.set(tx, th - 1 - ty, li, rgba);       // 贴图第 0 行是顶，网格 y=0 是底
    }
  });
  return g;
}

const AXIS = { east: 'x', west: 'x', up: 'y', down: 'y', south: 'z', north: 'z' };

/* 纸片资产：面表按贴图分组转成三角形，uv 用「贴图内部 0..1」。
 * 每组配一张裁出来的独立图，画的时候不用再算图集偏移。 */
const FACE_SHADE = { up: 1, down: 0.5, north: 0.8, south: 0.8, east: 0.6, west: 0.6 };
export function quadsFromFaces(faces, sampler) {
  const groups = new Map();
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const f of faces) {
    const [tw, th] = sampler.sizeOf ? sampler.sizeOf(f.tex) : [16, 16];
    const [u0, v0, u1, v1] = f.uv;
    /* 纹理上传时做了 UNPACK_FLIP_Y，这里把 v 反过来对回去。
     * 实体骨架会给出逐角点的 uvs（每个面朝向/镜像不同），不能只按矩形均分。 */
    const uvs = f.uvs
      ? f.uvs.map(([u, v]) => [u / tw, 1 - v / th])
      : [[u0 / tw, 1 - v1 / th], [u0 / tw, 1 - v0 / th], [u1 / tw, 1 - v0 / th], [u1 / tw, 1 - v1 / th]];
    const sh = FACE_SHADE[f.dir] ?? 1;
    let g = groups.get(f.tex);
    if (!g) { g = []; groups.set(f.tex, g); }
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = f.corners[i];
      g.push(p[0], p[1], p[2], uvs[i][0], uvs[i][1], sh);
    }
    for (const p of f.corners) {
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    }
  }
  const center = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) + 1;
  const layers = [...groups.entries()].map(([tex, arr]) => ({ tex, data: new Float32Array(arr) }));
  return { data: layers[0]?.data || new Float32Array(0), layers, center, span };
}

/* 方块：把面表栅格化到 16³ 网格，每个面上色
 * 草方块这类贴图是灰度的（原版靠生物群系染色），这里用 blocks.js 的 tint 规则补色；
 * `_overlay` 面按 alpha 合成到已有颜色上，别把整面糊掉。 */
export function voxelizeBlock(name, faces, sampler, tint = null) {
  if (!faces || !faces.length) return null;
  const g = new Grid(16, 16, 16);
  for (const face of faces) {
    const axis = AXIS[face.dir];
    const f = FACE_BY_NAME[face.dir];
    const s = sampler.get(face.tex);
    if (!s || axis === undefined) continue;

    const c = face.corners;
    const plane = c[0][axis === 'x' ? 0 : axis === 'y' ? 1 : 2];
    /* 切线轴 */
    const [ai, bi] = axis === 'x' ? [1, 2] : axis === 'y' ? [0, 2] : [0, 1];
    const av = c.map((p) => p[ai]); const bv = c.map((p) => p[bi]);
    const a0 = Math.min(...av), a1 = Math.max(...av);
    const b0 = Math.min(...bv), b1 = Math.max(...bv);
    if (a1 - a0 <= 0 || b1 - b0 <= 0) continue;

    const [u0, v0, u1, v1] = face.uv;
    /* c0→c1 走 v1→v0，c0→c3 走 u0→u1（与 mesher 的 tuv 顺序一致） */
    const e1 = [c[1][0] - c[0][0], c[1][1] - c[0][1], c[1][2] - c[0][2]];
    const e3 = [c[3][0] - c[0][0], c[3][1] - c[0][1], c[3][2] - c[0][2]];
    const l1 = e1[0] ** 2 + e1[1] ** 2 + e1[2] ** 2 || 1;
    const l3 = e3[0] ** 2 + e3[1] ** 2 + e3[2] ** 2 || 1;

    for (let A = Math.floor(a0); A < Math.ceil(a1); A++) {
      for (let B = Math.floor(b0); B < Math.ceil(b1); B++) {
        /* 世界点（模型空间 0..16） */
        const p = [0, 0, 0];
        p[axis === 'x' ? 0 : axis === 'y' ? 1 : 2] = plane;
        p[ai] = A + 0.5; p[bi] = B + 0.5;
        const d1 = [p[0] - c[0][0], p[1] - c[0][1], p[2] - c[0][2]];
        const a = (d1[0] * e1[0] + d1[1] * e1[1] + d1[2] * e1[2]) / l1;
        const b = (d1[0] * e3[0] + d1[1] * e3[1] + d1[2] * e3[2]) / l3;
        const u = u0 + b * (u1 - u0);
        const v = v1 - a * (v1 - v0);
        /* uv 用的是贴图自身的像素坐标（16 的贴图就正好 0..16），
         * 所以上界要按贴图真实尺寸来——旗帜布面在 64×64 上，uv 到 41。 */
        const [tw, th] = sampler.sizeOf ? sampler.sizeOf(s) : [16, 16];
        const rgba = sampler.at(s, Math.min(tw - 0.01, Math.max(0, u)), Math.min(th - 0.01, Math.max(0, v)));

        /* 染色：顶面只吃 top，其余吃 all；overlay 面跟着顶面走 */
        const overlay = /_overlay$/.test(face.tex);
        let t = null;
        if (tint) {
          if (tint.top && (f === FACE_BY_NAME.up || overlay)) t = tint.top;
          else if (tint.all) t = tint.all;
        }
        const col = [rgba[0], rgba[1], rgba[2], 255];
        if (t) { col[0] *= t[0]; col[1] *= t[1]; col[2] *= t[2]; }

        const cell = [0, 0, 0];
        cell[ai] = A; cell[bi] = B;
        cell[axis === 'x' ? 0 : axis === 'y' ? 1 : 2] = Math.min(15, Math.max(0, Math.round(plane)));
        const [x, y, z] = cell;
        if (rgba[3] < 8) continue;
        if (!g.solid(x, y, z)) g.set(x, y, z, col);
        if (overlay && rgba[3] < 250) {
          /* 半透明 overlay：和当前面颜色按 alpha 混 */
          const base = g.solid(x, y, z) ? g.faceColor(x, y, z, f) : col;
          const a = rgba[3] / 255;
          g.setFace(x, y, z, f, [
            base[0] * (1 - a) + col[0] * a,
            base[1] * (1 - a) + col[1] * a,
            base[2] * (1 - a) + col[2] * a,
            255,
          ]);
        } else {
          g.setFace(x, y, z, f, col);
        }
      }
    }
  }
  fillInterior(g);
  return g;
}

/* 方块体素化只栅格化得到一层壳，内部是空的：
 * 空腔会凭空多出内表面（渲染和导出都白画一堆），所以从外面灌一遍把内部填实。
 * 多源 BFS：每格继承灌进来的那格颜色，内部自然带一点渐层。 */
export function fillInterior(g) {
  const { w, h, d } = g;
  const seen = new Uint8Array(w * h * d);
  const q = [];
  const push = (x, y, z) => {
    if (!g.inBounds(x, y, z)) return;
    const p = g.idx(x, y, z);
    if (seen[p] || g.solid(x, y, z)) return;
    seen[p] = 1;
    q.push([x, y, z]);
  };
  for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x === 0 || y === 0 || z === 0 || x === w - 1 || y === h - 1 || z === d - 1) push(x, y, z);
  }
  let head = 0;
  while (head < q.length) {
    const [x, y, z] = q[head++];
    push(x + 1, y, z); push(x - 1, y, z);
    push(x, y + 1, z); push(x, y - 1, z);
    push(x, y, z + 1); push(x, y, z - 1);
  }
  /* 没被外部灌到的空腔 = 内部，用邻居颜色一层层填进去 */
  let filled = 0;
  let frontier = [];
  for (let z = 0; z < d; z++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = g.idx(x, y, z);
    if (seen[p] || g.solid(x, y, z)) continue;
    frontier.push([x, y, z]);
  }
  while (frontier.length) {
    const next = [];
    for (const [x, y, z] of frontier) {
      const p = g.idx(x, y, z);
      if (g.solid(x, y, z)) continue;
      let c = null;
      const nb = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      for (const [a, b, e] of nb) {
        const v = g.get(x + a, y + b, z + e);
        if (v) { c = v; break; }
      }
      if (!c) { next.push([x, y, z]); continue; }
      g.color[p * 4] = c[0]; g.color[p * 4 + 1] = c[1]; g.color[p * 4 + 2] = c[2]; g.color[p * 4 + 3] = 255;
      filled++;
    }
    if (!next.length) break;
    frontier = next;
  }
  return filled;
}
