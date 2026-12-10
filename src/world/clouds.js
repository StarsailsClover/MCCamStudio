/* 云层贴图：可平铺的块状噪声，128×128 一张，重复单位 1536 格（每格 12 格，跟原版云块同量级）
 * 只生成一次，交给后端当 REPEAT 纹理用；云本身在片元里按「视线打到 y=192 平面」求交，不建几何。
 */
//    GitHub@StarsailsClover

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* 可平铺的随机格点场 */
function lattice(cells, seed) {
  const rnd = mulberry32(seed);
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  return g;
}

function sampleLattice(g, cells, u, v) {
  const x = u * cells, y = v * cells;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  /* smoothstep 权重，块状但边界不硬 */
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const at = (i, j) => g[((j % cells) + cells) % cells * cells + ((i % cells) + cells) % cells];
  const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

export function makeCloudTexture({ size = 128, seed = 1337, threshold = 0.52 } = {}) {
  const octaves = [
    { cells: 6, amp: 0.58 },
    { cells: 12, amp: 0.28 },
    { cells: 24, amp: 0.14 },
  ];
  const fields = octaves.map((o, k) => lattice(o.cells, seed + k * 37));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      let n = 0;
      for (let k = 0; k < octaves.length; k++) n += octaves[k].amp * sampleLattice(fields[k], octaves[k].cells, u, v);
      const i = (y * size + x) * 4;
      data[i] = 255; data[i + 1] = 255; data[i + 2] = 255;
      data[i + 3] = n > threshold ? 255 : 0;
    }
  }
  return { data, size };
}
