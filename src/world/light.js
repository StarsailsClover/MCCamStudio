/* 光照烘焙：天光（高度图 → BFS）+ 方块光（自发光方块 BFS）
 * 结果按世界坐标存两张 Uint8（0..15），网格化时按面取一次，乘进顶点明暗。
 * 不做原版的 16 级完整传播细节，只保证：露天全亮、洞穴与屋檐下衰减、火把有光晕。
 */
//    GitHub@StarsailsClover
import { TRANSPARENT } from '../assets/blocks.js';

/* 自发光方块 → 亮度（原版量级，够近似就行） */
const EMIT = {
  'minecraft:torch': 14, 'minecraft:wall_torch': 14, 'minecraft:soul_torch': 10,
  'minecraft:lantern': 15, 'minecraft:soul_lantern': 10, 'minecraft:glowstone': 15,
  'minecraft:sea_lantern': 15, 'minecraft:shroomlight': 15, 'minecraft:jack_o_lantern': 15,
  'minecraft:campfire': 15, 'minecraft:soul_campfire': 10, 'minecraft:lava': 15,
  'minecraft:magma_block': 3, 'minecraft:beacon': 15, 'minecraft:end_rod': 14,
  'minecraft:redstone_lamp': 15, 'minecraft:crying_obsidian': 10,
  'minecraft:amethyst_cluster': 5, 'minecraft:glow_lichen': 7, 'minecraft:froglight': 15,
};
/* 会挡住光但本身半透明的：水/树叶，多衰减一点，免得水下全亮 */
const DAMP = /water|leaves|ice/;

/* 0..15 → 亮度系数。原版 15 级接近线性，这里压一点暗部对比 */
export function lightFactor(l) {
  return 0.16 + 0.84 * Math.pow(l / 15, 1.8);
}

export function buildLight(world) {
  const t0 = performance.now();
  const [x0, z0, x1, z1] = world.bounds;
  const W = x1 - x0, D = z1 - z0;
  let y0 = Infinity, y1 = -Infinity;
  for (const c of world.chunks.values()) {
    for (const Y of c.secs.keys()) { y0 = Math.min(y0, Y * 16); y1 = Math.max(y1, Y * 16 + 16); }
  }
  const H = y1 - y0;
  const N = W * D * H;
  const at = (x, y, z) => ((y - y0) * D + (z - z0)) * W + (x - x0);

  const sky = new Uint8Array(N);
  const blk = new Uint8Array(N);
  const kind = new Uint8Array(N);           // 0 空气 / 1 实心 / 2 半透（水、叶）
  const top = new Int16Array(W * D).fill(y0 - 1);

  /* 一遍扫描：填遮挡类型、光源种子、每列最高实心方块 */
  for (const c of world.chunks.values()) {
    const cx = c.cx * 16, cz = c.cz * 16;
    for (const [Y, p] of c.secs) {
      for (let ly = 0; ly < 16; ly++) {
        const wy = Y * 16 + ly;
        for (let lz = 0; lz < 16; lz++) {
          const wz = cz + lz;
          const col = (wz - z0) * W + (cx - x0);
          for (let lx = 0; lx < 16; lx++) {
            const nm = world.blockNameAt(p, lx, wy, lz);
            if (!nm) continue;
            const i = at(cx + lx, wy, wz);
            const damp = DAMP.test(nm);
            const mi = world.palette ? world.palette.of(nm) : -1;
            const solidCube = mi >= 0 && world.palette.mats[mi].occ;
            kind[i] = damp ? 2 : (solidCube ? 1 : 0);
            const e = EMIT[nm];
            if (e) blk[i] = e;
            if (kind[i] === 1) {
              const k = col + lx;
              if (wy > top[k]) top[k] = wy;
            }
          }
        }
      }
    }
  }

  /* 天光：地面以上整列 15，交给 BFS 从「贴地那一格」向洞穴、屋檐、水下扩散 */
  const q = new Int32Array(N * 3);
  let qh = 0, qt = 0;
  for (let z = 0; z < D; z++) {
    for (let x = 0; x < W; x++) {
      const t = top[z * W + x];
      for (let y = Math.max(t + 1, y0); y < y1; y++) sky[at(x + x0, y, z + z0)] = 15;
      /* 贴地的第一格空气进队（若在范围内） */
      const y = t + 1;
      if (y >= y0 && y < y1) q[qt++] = at(x + x0, y, z + z0);
    }
  }
  spread(sky, q, qh, qt, W, D, H, kind, at);

  /* 方块光：把所有自发光格子当种子 */
  qh = 0; qt = 0;
  for (let i = 0; i < N; i++) if (blk[i] > 0) q[qt++] = i;
  spread(blk, q, qh, qt, W, D, H, kind, at);

  world.light = { sky, blk, at, x0, z0, x1, z1, y0, y1, W, D, H, ms: performance.now() - t0 };
  return world.light;
}

/* 六向 BFS：每格亮度 = 源 − (半透?2:1)，只会变亮时重推 */
function spread(map, q, qh, qt, W, D, H, kind, at) {
  while (qh < qt) {
    const i = q[qh++];
    const v = map[i];
    if (v <= 1) continue;
    const x = i % W;
    const t1 = (i / W) | 0;
    const z = t1 % D;
    const y = (t1 / D) | 0;
    for (let d = 0; d < 6; d++) {
      const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0);
      const nz = z + (d === 2 ? 1 : d === 3 ? -1 : 0);
      const ny = y + (d === 4 ? 1 : d === 5 ? -1 : 0);
      if (nx < 0 || nx >= W || nz < 0 || nz >= D || ny < 0 || ny >= H) continue;
      const j = (ny * D + nz) * W + nx;
      const k = kind[j];
      if (k === 1) continue;                      // 实心不传
      const nv = v - (k === 2 ? 2 : 1);
      if (nv > map[j]) {
        map[j] = nv;
        if (qt < q.length) q[qt++] = j;
      }
    }
  }
}

/* 天光 / 方块光打包进一个 float：p = sky*16 + blk（0..255，float32 精确）
 * 顶点里只多一个 float，着色器解包后分别走两条亮度曲线，方块光再带暖色调。
 */
export function packLight(sky, blk) {
  return sky * 16 + blk;
}

export function lightBothAtWorld(world, x, y, z) {
  const L = world.light;
  if (!L || world.noLight) return 15 * 16;
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
  if (x < L.x0 || x >= L.x1 || z < L.z0 || z >= L.z1 || y < L.y0 || y >= L.y1) return 15 * 16;
  const i = L.at(x, y, z);
  return L.sky[i] * 16 + L.blk[i];
}

/* 世界坐标取亮度 0..15；出了载入范围当露天（15），免得边缘发黑 */
export function lightAtWorld(world, x, y, z) {
  const L = world.light;
  if (!L || world.noLight) return 15;
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
  if (x < L.x0 || x >= L.x1 || z < L.z0 || z >= L.z1 || y < L.y0 || y >= L.y1) return 15;
  const i = L.at(x, y, z);
  return L.sky[i] > L.blk[i] ? L.sky[i] : L.blk[i];
}
