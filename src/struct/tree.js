/* 树生成器：把 worldgen 的 trunk / foliage placer 落成方块网格
 *
 * 原版 `worldgen/feature/oak.json` 就是参数：straight_trunk_placer(base 4, rand 2) +
 * blob_foliage_placer(height 3, radius 2) + oak_log / oak_leaves。
 * 这里按同一套参数生成，v1 支持 oak / birch / spruce；同一个种子结果完全一致。
 *
 * 与 Naive 放法的两处取舍（都是为了看相）：
 *  1. 树干止于冠底，冠心填叶 —— 否则白桦的亮树干会从叶子的镂空里透出来；
 *  2. 树冠用欧氏半径，四角按概率削掉，轮廓比切比雪夫方块更接近原版。
 *
 * 返回结构和 NBT 读出来的同构：{ size, palette:[{name,props}], blocks:Uint16Array, meta }
 */
//    GitHub@StarsailsClover

export const SPECIES = {
  oak: {
    label: '橡木', log: 'minecraft:oak_log', leaves: 'minecraft:oak_leaves',
    base: 5, rand: 3, foliage: 'blob', radius: 2, layers: 4,
  },
  birch: {
    label: '白桦', log: 'minecraft:birch_log', leaves: 'minecraft:birch_leaves',
    base: 5, rand: 2, foliage: 'blob', radius: 2, layers: 4,
  },
  spruce: {
    label: '云杉', log: 'minecraft:spruce_log', leaves: 'minecraft:spruce_leaves',
    base: 8, rand: 4, foliage: 'spruce', radius: 3,
  },
};

/* 固定种子的 PRNG（mulberry32），保证同一颗种子长同一棵树 */
function rngOf(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* 一格树冠：欧氏半径收角 + 边缘按概率削掉（原版树冠也是这么缺角的） */
function blob(cells, y, r, rng, trim) {
  if (r <= 0) { cells.push([0, y, 0]); return; }
  for (let dx = -r; dx <= r; dx++) {
    for (let dz = -r; dz <= r; dz++) {
      if (dx * dx + dz * dz > r * r + 1) continue;
      const edge = Math.abs(dx) === r || Math.abs(dz) === r;
      if (edge && rng() < trim) continue;
      cells.push([dx, y, dz]);
    }
  }
}

export function growTree({ species = 'oak', seed = 1, height = 0 } = {}) {
  const sp = SPECIES[species] || SPECIES.oak;
  const rng = rngOf(seed);
  const h = Math.max(4, height > 0 ? height : sp.base + Math.floor(rng() * (sp.rand + 1)));
  const top = h;                    // 最高一格树冠的 y
  const cells = [];
  const logs = new Set();

  /* 冠底：blob 按层数定，云杉按比例定，树干就止在这里 */
  const crownFloor = sp.foliage === 'spruce'
    ? Math.max(2, Math.round(h * 0.35))
    : Math.max(1, h - (sp.layers - 1));

  for (let y = 0; y < crownFloor; y++) {
    cells.push([0, y, 0]);
    logs.add(`0,${y},0`);
  }

  if (sp.foliage === 'blob') {
    /* radii 从冠底到冠顶：窄-宽-宽-窄，顶上再收一个十字 */
    for (let y = crownFloor; y <= top; y++) {
      const k = y - crownFloor;               // 0 = 冠底
      const r = k === 0 || k === top - crownFloor ? Math.min(1, sp.radius) : sp.radius;
      blob(cells, y, r, rng, k === 0 ? 0.45 : 0.3);
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) cells.push([dx, top, dz]);
    cells.push([0, top, 0]);
  } else {
    /* 云杉：一圈圈往上收，隔层换半径 */
    for (let y = crownFloor; y <= top; y++) {
      const k = top - y;                        // 0 = 树尖
      const r = Math.min(sp.radius, Math.floor(k * 0.65));
      blob(cells, y, r, rng, 0.35);
    }
  }

  /* 去重；树干格优先（同格既有干又有叶时保干） */
  const seen = new Map();
  for (const [x, y, z] of cells) {
    if (logs.has(`${x},${y},${z}`)) continue;
    seen.set(`${x},${y},${z}`, [x, y, z]);
  }
  const all = [...logs].map((k) => k.split(',').map(Number)).concat([...seen.values()]);

  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y1 = 0;
  for (const [x, y, z] of all) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    y1 = Math.max(y1, y);
  }
  const sx = x1 - x0 + 1, sz = z1 - z0 + 1;
  const palette = [
    { name: sp.log, props: { axis: 'y' } },
    { name: sp.leaves, props: null },
  ];
  const blocks = new Uint16Array(sx * (y1 + 1) * sz);
  let nLog = 0, nLeaf = 0;
  for (const [x, y, z] of all) {
    const i = (y * sz + (z - z0)) * sx + (x - x0);
    const isLog = logs.has(`${x},${y},${z}`);
    blocks[i] = isLog ? 1 : 2;
    if (isLog) nLog++; else nLeaf++;
  }

  return {
    size: [sx, y1 + 1, sz],
    palette,
    blocks,
    meta: { source: 'tree', species, seed, height: h, trunk: nLog, leaves: nLeaf },
  };
}
