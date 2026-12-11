/* 从 src/hud/catalog.js 生成 public/hud/assets.json。
 * catalog.js 是人工核对过的唯一来源；assets.json 只是给其他线消费的稳定清单。
 */
import { writeFile } from 'node:fs/promises';
import { HUD_ASSETS, HUD_CATS } from '../src/hud/catalog.js';

const out = {
  version: 1,
  baseline: '26.2.0-alpha.49',
  source: '26.4 client.jar · assets/minecraft/textures/gui/**',
  categories: HUD_CATS.map((c) => ({ id: c.id, name: c.name })),
  assets: HUD_ASSETS.map((a) => ({
    id: a.id,
    category: a.cat,
    name: a.name,
    path: a.file,
    size: [a.w, a.h],
    defaultScale: a.scale,
    source: a.source,
    note: a.note,
  })),
};
await writeFile('public/hud/assets.json', `${JSON.stringify(out, null, 2)}\n`);
console.log(`public/hud/assets.json · ${out.assets.length} assets`);
