/* 资产层 · 方块：blocks.json（烘焙自 26.4 原版资源）+ 图集 UV + 几何口径
 *
 * 这里回答的是「这个方块是什么」，不是「怎么画」：
 *   - 贴图/UV/面表（给网格用）
 *   - isFullCube / occ：会不会挡邻面、挡不挡光（世界、结构、光照共用）
 * 渲染器只消费，不再用名字正则自己猜。
 */
//    GitHub@StarsailsClover
import { fetchBlocks } from './decode.js';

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

/* 原版里由生物群系着色的方块 —— 逐条照抄 BlockColors.createDefault()（26.4）。
 * 注意这里只记「哪一层吃什么色」，颜色本身在运行时按群系算（world/biome.js）。
 * 名字正则不可靠：grass_block 的顶面和侧面 overlay 是同一层，但泥土面完全不吃色。 */
const TINT_LAYERS = {
  'minecraft:large_fern': ['doubleTallGrass'],
  'minecraft:tall_grass': ['doubleTallGrass'],
  'minecraft:fern': ['grass'],
  'minecraft:short_grass': ['grass'],
  'minecraft:potted_fern': ['grass'],
  'minecraft:bush': ['grass'],
  'minecraft:grass_block': ['grass'],
  'minecraft:pink_petals': ['blank', 'grass'],
  'minecraft:wildflowers': ['blank', 'grass'],
  'minecraft:spruce_leaves': [-10380959],
  'minecraft:birch_leaves': [-8345771],
  'minecraft:oak_leaves': ['foliage'],
  'minecraft:jungle_leaves': ['foliage'],
  'minecraft:acacia_leaves': ['foliage'],
  'minecraft:dark_oak_leaves': ['foliage'],
  'minecraft:mangrove_leaves': ['foliage'],
  'minecraft:vine': ['foliage'],
  'minecraft:leaf_litter': ['dryFoliage'],
  'minecraft:water_cauldron': ['water'],
  'minecraft:bubble_column': ['water'],
  'minecraft:redstone_wire': ['redstone'],
  'minecraft:sugar_cane': ['sugarCane'],
  'minecraft:attached_melon_stem': [-2046180],
  'minecraft:attached_pumpkin_stem': [-2046180],
  'minecraft:melon_stem': ['stem'],
  'minecraft:pumpkin_stem': ['stem'],
  'minecraft:lily_pad': [-14647248],
};

export function tintLayers(name) {
  return TINT_LAYERS[name] || null;
}

/* 预览侧（物品图标、结构缩略图）要的是一个固定色，仍然给固定近似值：
 * 那边没有群系数据，用原版默认草色 0x91bd59 系的口径近似。 */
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

/* 一整格实心立方体：六个朝向都有、且每个面都铺满 0..16。
   允许重复面——草方块/菌丝这类「底色 + 侧面 overlay」会烘出 10 个面。
   这是「会不会挡住邻面 / 挡不挡光」的唯一判据，不能用方块名字猜：
   pink_petals、wildflowers、litter 这些花草不是整块，按名字永远列不全。 */
export function isFullCube(d) {
  if (!d || d.cross || !Array.isArray(d.faces) || !d.faces.length) return false;
  const seen = new Set();
  for (const f of d.faces) {
    seen.add(f.dir);
    const ax = f.dir === 'up' || f.dir === 'down' ? [0, 2]
      : f.dir === 'north' || f.dir === 'south' ? [0, 1] : [1, 2];
    for (const a of ax) {
      const vals = new Set(f.corners.map((c) => c[a]));
      if (vals.size !== 2 || !vals.has(0) || !vals.has(16)) return false;
    }
  }
  return seen.size === 6;
}

export function makePalette(defs) {
  const mats = [];
  const index = new Map();
  const stateIndex = new Map();
  return {
    mats,
    /* 返回材质下标；未知方块（模组、新版本）返回 -1 */
    of(name) {
      if (index.has(name)) return index.get(name);
      const d = defs.blocks[name];
      if (!d) { index.set(name, -1); return -1; }
      const i = mats.length;
      /* d.t 是烘焙时标出来的 force_translucent（26.x 的对象式贴图），名字匹配不到时靠它兜底 */
      /* `lantern` 这条正则会把 sea_lantern / jack_o_lantern 一并吞进来。
       * 这两块是完整不透明立方体，不是灯罩；否则会开混合、丢面剔除，海晶灯发灰还露背面。 */
      const lanternCube = /^(minecraft:)?(sea_lantern|jack_o_lantern)$/.test(name);
      const transparent = (TRANSPARENT.test(name) && !lanternCube) || !!d.t;
      mats.push({
        faces: d.faces, shapes: d.shapes, parts: d.parts, cross: !!d.cross, crossTint: d.crossTint ?? -1, tex: d.tex, transparent,
        occ: isFullCube(d) && !transparent,
        name, tint: tintOf(name), tints: tintLayers(name),
      });
      index.set(name, i);
      return i;
    },
    /* 带属性的状态：楼梯朝向、门上下半只在 palette 的 Properties 里，
     * 同一个名字可能对应多份面表，所以按 name|props 单独缓存。
     * 匹配规则和结构侧一致：键值对全命中且命中最多。 */
    ofState(name, props) {
      if (!props) return this.of(name);
      const key = name + '|' + Object.keys(props).sort().map((k) => `${k}=${props[k]}`).join(',');
      if (stateIndex.has(key)) return stateIndex.get(key);
      const base = this.of(name);
      if (base < 0) { stateIndex.set(key, -1); return -1; }
      const d = defs.blocks[name];
      let faces = d.faces;
      if (d.shapes) {
        let best = null, bestN = -1;
        for (const sk of Object.keys(d.shapes)) {
          const pairs = sk ? sk.split(',') : [];
          let hit = true;
          for (const p of pairs) {
            const eq = p.indexOf('=');
            if (String(props[p.slice(0, eq)]) !== p.slice(eq + 1)) { hit = false; break; }
          }
          if (hit && pairs.length > bestN) { best = sk; bestN = pairs.length; }
        }
        if (best !== null) faces = d.shapes[best];
      }
      /* facing 不是独立模型，而是整体绕 y 转 90° 的整数倍（east 为基准） */
      const k = SPIN[props.facing] || 0;
      /* 十字/多部件模型（梯子、藤）没有 faces，只有 cross/parts：别拿 undefined 去转 */
      if (k && faces) faces = spinFaces(faces, k);
      /* 立牌 / 旗帜的 rotation 是 22.5° 一档；之前世界端只改文字不改模型，
       * 旋转过的木板和字会错位。 */
      const rot = Number(props.rotation);
      if (Number.isFinite(rot) && rot) faces = spinDeg(faces, rot * 22.5);
      const i = mats.length;
      const b = mats[base];
      mats.push({ ...b, faces, occ: false, name: key });
      stateIndex.set(key, i);
      return i;
    },
    uv(tex) { return defs.uv[tex] || [0, 0, 1, 1]; },
  };
}

/* 这个方块会不会把邻面挡住（实心整块才挡） */
/* 把一组面绕方块中心（8,*,8）转 k 次 90°；世界与 CubeStudio 共用 */
export function spinFaces(faces, k) {
  const n = ((k % 4) + 4) % 4;
  if (!n) return faces;
  const rot = ([x, y, z]) => {
    let X = x - 8, Z = z - 8;
    for (let i = 0; i < n; i++) { const nx = -Z, nz = X; X = nx; Z = nz; }
    return [X + 8, y, Z + 8];
  };
  return faces.map((f) => ({ ...f, corners: f.corners.map(rot) }));
}

/* 任意角度绕方块中心（8,*,8），告示牌/旗帜的 22.5° 状态用。 */
export function spinDeg(faces, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return faces.map((f) => ({
    ...f,
    corners: f.corners.map(([x, y, z]) => {
      const X = x - 8, Z = z - 8;
      return [X * c - Z * s + 8, y, X * s + Z * c + 8];
    }),
  }));
}

export const SPIN = { east: 0, south: 1, west: 2, north: 3 };

export function occludes(palette, name) {
  if (!name) return false;
  const i = palette.of(name);
  return i >= 0 && palette.mats[i].occ;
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
    fetchBlocks(`${base}/blocks.min.json`),
    loadImage(`${base}/atlas.png`),
  ]);
  return { defs, atlas, palette: makePalette(defs) };
}
