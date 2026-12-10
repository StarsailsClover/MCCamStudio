/* 方块材质表：blocks.json（烘焙自 26.4 原版资源）+ 图集 UV */
//    GitHub@StarsailsClover

export const OPAQUE_SKIP = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']);

/* 透明/半透明方块：不遮挡邻面，画的时候要开混合。
   注意别把 grass_block 这种整块方块写进名单 —— 早先 |grass| 把草方块也吞了。 */
export const TRANSPARENT = new RegExp([
  'water', 'glass', 'ice', 'leaves',
  '_door', '_trapdoor', '_pane', 'carpet',
  'short_grass', 'tall_grass', 'fern', 'seagrass', 'kelp',
  'sapling', 'torch', 'lantern', 'vine', 'ladder', 'rail',
  '_sign', 'banner', 'cobweb', 'sugar_cane', 'coral', 'mushroom',
  'button', 'lever', 'pressure_plate', '_slab',
  'dandelion', 'poppy', 'orchid', 'tulip', 'allium', 'bluet', 'cornflower', 'lily', 'sunflower',
  'azalea', 'bush', 'moss_carpet',
].join('|'));

/* 十字形植被：不是一个立方体，要按两张对角面画 */
export const CROSS = new RegExp([
  'short_grass', 'tall_grass', 'fern', 'dead_bush', 'bush',
  'dandelion', 'poppy', 'orchid', 'tulip', 'allium', 'bluet', 'cornflower', 'lily_of_the_valley',
  'oxeye_daisy', 'azure_bluet', 'sapling', 'wheat', 'carrots', 'potatoes', 'beetroots',
  'sugar_cane', 'seagrass', 'kelp', 'torchflower', 'pink_petals',
].join('|'));

/* 原版里由生物群系着色的方块，这里用固定近似色（没有 biome 数据） */
/* 草方块只有顶面吃草色，侧面还是土色 —— 所以分「顶面着色」和「整体着色」两类 */
const TOP_TINT = /(^|:)(grass_block|mycelium|podzol)/;
const ALL_TINT = [
  [/short_grass|tall_grass|fern|bush|azalea|moss_/, [0.57, 0.74, 0.35]],
  [/leaves|vine|lily_pad|sugar_cane/, [0.42, 0.66, 0.22]],
  [/water/, [0.25, 0.46, 0.89]],
];
const GRASS = [0.57, 0.74, 0.35];
export function tintOf(name) {
  if (TOP_TINT.test(name)) return { top: GRASS };
  for (const [re, c] of ALL_TINT) if (re.test(name)) return { all: c };
  return null;
}

export function makePalette(defs) {
  const mats = [];
  const index = new Map();
  return {
    mats,
    /* 返回材质下标；未知方块（模组、新版本）返回 -1 */
    of(name) {
      if (index.has(name)) return index.get(name);
      const d = defs.blocks[name];
      if (!d) { index.set(name, -1); return -1; }
      const i = mats.length;
      /* d.t 是烘焙时标出来的 force_translucent（26.x 的对象式贴图），名字匹配不到时靠它兜底 */
      mats.push({ faces: d.faces, cross: !!d.cross, tex: d.tex, transparent: TRANSPARENT.test(name) || !!d.t, name, tint: tintOf(name) });
      index.set(name, i);
      return i;
    },
    uv(tex) { return defs.uv[tex] || [0, 0, 1, 1]; },
  };
}

export function loadImage(url) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('image ' + url));
    i.src = url;
  });
}

export async function loadAssets(base = 'world') {
  const [defs, atlas] = await Promise.all([
    fetch(`${base}/blocks.json`).then((r) => r.json()),
    loadImage(`${base}/atlas.png`),
  ]);
  return { defs, atlas, palette: makePalette(defs) };
}
