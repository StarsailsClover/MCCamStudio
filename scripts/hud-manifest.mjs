/* 从 src/hud/catalog.js 生成 public/hud/curated.json。
 * 全量清单由 scripts/bake-hud.mjs 生成 assets.json；这里只导出 29 条人工命名，
 * 路径与尺寸从全量清单回填，避免 catalog 与 jar 抽出的真值分叉。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { HUD_ASSETS, HUD_CATS } from '../src/hud/catalog.js';

const full = JSON.parse(await readFile('public/hud/assets.json', 'utf8'));
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const bySource = new Map(full.assets.map((a) => [a.source.replace(/^assets\/minecraft\//, ''), a]));

const assets = HUD_ASSETS.map((a) => {
  const key = a.source.replace(/（.*$/, '');
  const hit = bySource.get(key);
  if (!hit) throw new Error(`curated asset not in manifest: ${key}`);
  return {
    id: a.id,
    category: a.cat,
    name: a.name,
    assetId: hit.id,
    path: hit.path,
    size: hit.size,
    defaultScale: a.scale,
    source: hit.source,
    note: a.note,
  };
});

const out = {
  version: 1,
  baseline: pkg.version,
  source: `${full.client} client.jar · ${full.source}`,
  schema: full.schema,
  count: assets.length,
  categories: HUD_CATS.map((c) => ({ id: c.id, name: c.name })),
  assets,
};
await writeFile('public/hud/curated.json', `${JSON.stringify(out, null, 2)}\n`);
console.log(`public/hud/curated.json · ${out.count} assets`);
