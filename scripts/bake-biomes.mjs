/* 生物群系表 + 着色贴图（从 26.4 client.jar 里取，不手抄）
 *
 * 用法：CLIENT_JAR=../mcworld/dl/client.jar node scripts/bake-biomes.mjs [输出目录]
 * 输出：public/world/biomes.min.json、public/world/colormap/{grass,foliage,dry_foliage}.png
 *
 * 取的东西（都有出处，别改格式）：
 *  - data/minecraft/worldgen/biome/*.json：temperature / downfall / effects.{water,grass,foliage,dry_foliage}_color
 *    / effects.grass_color_modifier / attributes["minecraft:visual/{sky,fog,water_fog}_color"]
 *  - data/minecraft/dimension_type/overworld.json：主世界的 sky/fog 底色（群系没覆盖时用它）
 *  - assets/minecraft/textures/colormap/*.png：草/叶/枯叶色图（256×256，温度×湿度）
 *
 * 26.4 的群系 JSON 换了形态：颜色写成 "#rrggbb" 字符串，天空/雾走 attributes，
 * 旧版本那种 "effects": {"sky_color": 7907327} 的整数已经没有了。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const JAR = process.env.CLIENT_JAR || process.argv[3] || '../mcworld/dl/client.jar';
const OUT = process.argv[2] || 'public/world';

if (!fs.existsSync(JAR)) {
  console.error('找不到 client.jar:', JAR);
  process.exit(1);
}

const entry = (name) => execFileSync('unzip', ['-p', JAR, name], { maxBuffer: 64 << 20 });
const list = (glob) => execFileSync('unzip', ['-Z1', JAR, glob], { encoding: 'utf8' })
  .split('\n').map((s) => s.trim()).filter((s) => s.endsWith('.json'));

/* "#rrggbb" / "#aarrggbb" → 0xAARRGGBB；整数原样 */
function color(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v >>> 0;
  const s = String(v).replace(/^#/, '');
  if (s.length === 6) return (0xff000000 | parseInt(s, 16)) >>> 0;
  if (s.length === 8) return parseInt(s, 16) >>> 0;
  throw new Error('bad color ' + v);
}

const visual = (attrs, key) => {
  const a = attrs && attrs[`minecraft:visual/${key}`];
  if (a == null) return null;
  if (typeof a === 'object') return color(a.argument);   // 带 modifier 的先取参数值
  return color(a);
};

const overworld = JSON.parse(entry('data/minecraft/dimension_type/overworld.json'));
const defaults = {
  sky: visual(overworld.attributes, 'sky_color'),
  fog: visual(overworld.attributes, 'fog_color'),
  waterFog: 0xff050505 & 0xffffffff,                      // EnvironmentAttributes.WATER_FOG_COLOR = -16448205
};
defaults.waterFog = (-16448205) >>> 0;

const biomes = {};
for (const f of list('data/minecraft/worldgen/biome/*.json')) {
  const id = 'minecraft:' + path.basename(f, '.json');
  const j = JSON.parse(entry(f));
  const eff = j.effects || {};
  biomes[id] = {
    t: j.temperature,
    d: j.downfall,
    /* 天气（weather.js）要的两项：有没有降水、温度修正器。
     * 缺了这两项，雪线只能按「温度 < 0.15」猜，恶地也会下雨 */
    hp: j.has_precipitation !== false,
    tm: j.temperature_modifier || null,
    w: color(eff.water_color),
    g: color(eff.grass_color),
    f: color(eff.foliage_color),
    df: color(eff.dry_foliage_color),
    m: eff.grass_color_modifier || null,
    sky: visual(j.attributes, 'sky_color'),
    fog: visual(j.attributes, 'fog_color'),
    wf: visual(j.attributes, 'water_fog_color'),
  };
}

/* 色图原样搬过去：运行时按 (temp, rain) 取像素，任何重采样都会偏色 */
fs.mkdirSync(`${OUT}/colormap`, { recursive: true });
for (const n of ['grass', 'foliage', 'dry_foliage']) {
  const p = `assets/minecraft/textures/colormap/${n}.png`;
  fs.writeFileSync(`${OUT}/colormap/${n}.png`, entry(p));
}

/* blend 用 Options.biomeBlendRadius 的默认值（26.4：IntRange(0,7)、默认 2 → 5×5） */
const out = { v: 1, blend: 2, defaults, biomes };
fs.writeFileSync(`${OUT}/biomes.min.json`, JSON.stringify(out));
const n = Object.keys(biomes).length;
console.log('biomes.min.json', (fs.statSync(`${OUT}/biomes.min.json`).size / 1024).toFixed(1) + 'KB', n, '个群系');
console.log('overworld 默认 sky', defaults.sky.toString(16), 'fog', defaults.fog.toString(16),
  'waterFog', defaults.waterFog.toString(16));
