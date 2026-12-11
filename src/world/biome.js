/* 生物群系：存档里的群系数据 + 群系表 + 原版着色算法
 *
 * 颜色出处（都在 26.4 反编译里核过，别用「观感差不多」的近似）：
 *  - GrassColor/FoliageColor/DryFoliageColor：ColorMapColorUtil.get(temp, rain, 色图, 兜底色)
 *      rain *= temp; x = (int)((1-temp)*255); y = (int)((1-rain)*255); 取值 pixels[y<<8|x]
 *  - Biome.getGrassColor：先取色图色，再按 specialEffects.grassColorModifier 改
 *      dark_forest: ((c & 0xFEFEFE) + 0x28393A) >> 1 再置不透明
 *      swamp: BIOME_INFO_NOISE(x*0.0225, z*0.0225) < -0.1 ? 0xFF4C655C : 0xFF6A7039
 *  - 平均色：ClientLevel.calculateBlockTint —— 以 (2r+1)² 的窗口取群系再平均，
 *      r = Options.biomeBlendRadius 默认 2（5×5），不是「按区块插值」
 */
//    GitHub@StarsailsClover
import { BIOME_INFO_NOISE } from './noise.js';

const OPAQUE = 0xff000000;

/* Math.clamp 的浮点版（原版用的是 Math.clamp(float,0,1)） */
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/* ColorMapColorUtil.get */
function mapGet(temp, rain, pixels, fallback) {
  const t = clamp01(temp);
  const r = clamp01(rain) * t;
  const x = Math.trunc((1 - t) * 255);
  const y = Math.trunc((1 - r) * 255);
  const i = (y << 8) | x;
  return i >= pixels.length ? fallback : pixels[i];
}

async function loadPixels(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const cv = new OffscreenCanvas(img.width, img.height);
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, img.width, img.height).data;
  const out = new Uint32Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) {
    const o = i * 4;
    out[i] = ((0xff << 24) | (d[o] << 16) | (d[o + 1] << 8) | d[o + 2]) >>> 0;
  }
  return { w: img.width, h: img.height, px: out };
}

export class BiomeTable {
  constructor(json, maps) {
    this.json = json;
    this.biomes = json.biomes;
    this.blend = json.blend | 0;
    this.defaults = json.defaults;
    this.maps = maps;
    /* 网格化时同一个格子会被顶面 + 4 个侧面重复问；一次网格 60 多个区块也就十几万条，
       缓存到会话级，别每次重建。 */
    this.cache = new Map();
  }

  get(id) { return this.biomes[id] || this.biomes['minecraft:plains']; }

  /* Biome.getGrassColor(x, z)：色图 → 群系覆盖 → 修饰器 */
  grassColor(id, x, z) {
    const b = this.get(id);
    const base = b.g != null ? b.g : mapGet(b.t, b.d, this.maps.grass.px, 0xffff00ff);
    switch (b.m) {
      case 'dark_forest':
        return (OPAQUE | ((((base & 0xfefefe) + 0x28393a) >> 1) & 0xffffff)) >>> 0;
      case 'swamp': {
        const n = BIOME_INFO_NOISE.get(x * 0.0225, z * 0.0225);
        return (n < -0.1 ? 0xff4c655c : 0xff6a7039) >>> 0;
      }
      default:
        return base >>> 0;
    }
  }

  foliageColor(id) {
    const b = this.get(id);
    return (b.f != null ? b.f : mapGet(b.t, b.d, this.maps.foliage.px, 0xff574520)) >>> 0;
  }

  dryFoliageColor(id) {
    const b = this.get(id);
    return (b.df != null ? b.df : mapGet(b.t, b.d, this.maps.dryFoliage.px, 0xff574520)) >>> 0;
  }

  waterColor(id) {
    const b = this.get(id);
    return (b.w != null ? b.w : 0xff3f76e4) >>> 0;
  }

  skyColor(id) { return (this.get(id).sky ?? this.defaults.sky) >>> 0; }
  fogColor(id) { return (this.get(id).fog ?? this.defaults.fog) >>> 0; }
  waterFogColor(id) { return (this.get(id).wf ?? this.defaults.waterFog) >>> 0; }

  /* 单点取色：kind = grass|foliage|dryFoliage|water */
  color(kind, id, x, z) {
    switch (kind) {
      case 'grass': return this.grassColor(id, x, z);
      case 'foliage': return this.foliageColor(id);
      case 'dryFoliage': return this.dryFoliageColor(id);
      case 'water': return this.waterColor(id);
      default: throw new Error('tint kind ' + kind);
    }
  }

  /* ClientLevel.calculateBlockTint：窗口内逐列取群系、再平均 RGB */
  avg(kind, world, x, y, z) {
    const ck = kind + '|' + x + '|' + y + '|' + z;
    const hit = this.cache.get(ck);
    if (hit !== undefined) return hit;
    const v = this.avgUncached(kind, world, x, y, z);
    if (this.cache.size > 400000) this.cache.clear();
    this.cache.set(ck, v);
    return v;
  }

  avgUncached(kind, world, x, y, z) {
    const r = this.blend;
    if (!r) return this.color(kind, world.biomeAtWorld(x, y, z), x, z);
    const n = (r * 2 + 1) * (r * 2 + 1);
    let R = 0, G = 0, B = 0;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const c = this.color(kind, world.biomeAtWorld(x + dx, y, z + dz), x + dx, z + dz);
        R += (c >> 16) & 255; G += (c >> 8) & 255; B += c & 255;
      }
    }
    return ((0xff << 24) | ((R / n) << 16) | ((G / n) << 8) | (B / n)) >>> 0;
  }
}

export async function loadBiomes(base = 'world') {
  const [json, grass, foliage, dryFoliage] = await Promise.all([
    fetch(`${base}/biomes.min.json`).then((r) => r.json()),
    loadPixels(`${base}/colormap/grass.png`),
    loadPixels(`${base}/colormap/foliage.png`),
    loadPixels(`${base}/colormap/dry_foliage.png`),
  ]);
  return new BiomeTable(json, { grass, foliage, dryFoliage });
}

/* 一层 tint 的解析：src 来自 blocks.js 的 TINT_LAYERS
 *   'grass' / 'foliage' / 'dryFoliage' / 'water' → 按群系算
 *   'blank' → 原版 constant(-1)，即不着色
 *   数字   → 原版 constant(int)，例如云杉叶 0xFF619961
 *   'stem' / 'redstone' → 看方块状态（age / power） */
export function resolveTint(src, world, x, y, z, props) {
  if (typeof src === 'number') return toRGB(src >>> 0);
  switch (src) {
    case 'blank': return [1, 1, 1];
    case 'grass':
    case 'grassBlock':
    case 'sugarCane':
      return toRGB(world.biomes.avg('grass', world, x, y, z));
    case 'doubleTallGrass':
      /* 上半格取脚下方块的群系色（BlockTintSources.doubleTallGrass） */
      return toRGB(world.biomes.avg('grass', world, x, props && props.half === 'upper' ? y - 1 : y, z));
    case 'foliage':
      return toRGB(world.biomes.avg('foliage', world, x, y, z));
    case 'dryFoliage':
      return toRGB(world.biomes.avg('dryFoliage', world, x, y, z));
    case 'water':
      return toRGB(world.biomes.avg('water', world, x, y, z));
    case 'stem': {
      /* StemBlock：ARGB.color(age*32, 255-age*8, age*4)，age 0..7 */
      const age = Math.max(0, Math.min(7, Number(props && props.age) || 0));
      return [(age * 32) / 255, (255 - age * 8) / 255, (age * 4) / 255];
    }
    case 'redstone': {
      /* RedstoneWireBlock.getColorForPower：0..15 的固定刻度 */
      return toRGB(redstoneColor(Math.max(0, Math.min(15, Number(props && props.power) || 0))));
    }
    default:
      throw new Error('tint source ' + src);
  }
}

/* RedstoneWireBlock.getColorForPower：与 26.4 源码同表的 16 档（0 最暗 → 15 最亮） */
function redstoneColor(power) {
  const f = power / 15;
  const r = f * 0.6 + (f > 0 ? 0.4 : 0.3);
  const g = Math.max(0, Math.min(1, f * f * 0.7 - 0.5));
  const b = Math.max(0, Math.min(1, f * f * 0.6 - 0.7));
  return ((0xff << 24) | (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255)) >>> 0;
}

/* ARGB → [r,g,b]（0..1），着色器用的是乘法 tint */
export const toRGB = (c) => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
