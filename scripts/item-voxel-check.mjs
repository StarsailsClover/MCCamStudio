/* 物品体素引擎验收：13 个方块各导一张 128px 图标，和旧四边形版做像素对比
 *   node scripts/item-voxel-check.mjs [out/item-voxel.png]
 * 只断言「体素图非空、覆盖率合理」；RMSE 是观测值，不拿它当通过线——
 * 两个引擎本来就不是同一张图，RMSE 只用来发现「整张黑 / 整张透明」这类回归。
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUT = process.argv[2] || 'out/item-voxel.png';
const BLOCKS = ['grass_block', 'stone', 'dirt', 'oak_log', 'oak_planks', 'crafting_table',
  'furnace', 'tnt', 'glass', 'bricks', 'sandstone', 'obsidian'];

const root = path.resolve('dist');
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.html': 'text/html', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
    r.end(b);
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium', headless: true, protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ width: 1440, height: 900 });
await page.goto(`http://127.0.0.1:${srv.address().port}/?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready && window.__ready()', { timeout: 240000 });
await page.evaluate(() => window.__ws('物品'));
await page.waitForFunction('window.__itemHost && window.__itemHost.voxel()', { timeout: 120000 });

const compare = (a, b) => page.evaluate(async ([ua, ub]) => {
  const read = async (url) => {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, 128, 128).data;
  };
  const A = await read(ua), B = await read(ub);
  let se = 0, n = 0, ca = 0, cb = 0, colors = new Set();
  for (let i = 0; i < A.length; i += 4) {
    if (A[i + 3] > 8) { ca++; colors.add(`${A[i]},${A[i + 1]},${A[i + 2]}`); }
    if (B[i + 3] > 8) cb++;
    for (let k = 0; k < 3; k++) { const d = A[i + k] - B[i + k]; se += d * d; n++; }
  }
  return {
    rmse: +Math.sqrt(se / Math.max(1, n)).toFixed(2),
    coverA: +(ca / (128 * 128)).toFixed(3), coverB: +(cb / (128 * 128)).toFixed(3),
    colors: colors.size,
  };
}, [a, b]);

const rows = [];
for (const name of BLOCKS) {
  await page.evaluate((n) => window.__itemHost.show(n), name);
  await page.waitForFunction((n) => window.__itemHost.voxel()?.id?.endsWith(n), { timeout: 60000 }, name);
  await new Promise((r) => setTimeout(r, 220));
  const vox = await page.evaluate(() => window.__itemHost.png(128));
  await page.evaluate(() => window.__op('item.voxel'));
  await new Promise((r) => setTimeout(r, 260));
  const old = await page.evaluate(() => window.__itemHost.png(128));
  await page.evaluate(() => window.__op('item.voxel'));
  const m = await compare(vox, old);
  rows.push({ name, ...m, size: vox.length, vox, old });
  console.log(`  · ${name.padEnd(16)} 体素覆盖 ${m.coverA} · 旧图 ${m.coverB} · RMSE ${m.rmse} · ${m.colors} 色`);
}

/* 拼一张对照图：每格上体素、下旧图，底下一行名字 */
const sheet = await page.evaluate(async (rows) => {
  const cols = 6, cell = 128, pad = 22;
  const c = document.createElement('canvas');
  c.width = cols * cell;
  c.height = Math.ceil(rows.length / cols) * (cell * 2 + pad);
  const g = c.getContext('2d');
  g.fillStyle = '#14171c'; g.fillRect(0, 0, c.width, c.height);
  g.font = '11px ui-monospace, monospace'; g.fillStyle = '#c6ccd4'; g.textBaseline = 'middle';
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], x = (i % cols) * cell, y = Math.floor(i / cols) * (cell * 2 + pad);
    for (const [url, oy] of [[r.vox, 0], [r.old, cell]]) {
      const img = new Image(); img.src = url; await img.decode();
      g.drawImage(img, x, y + oy, cell, cell);
    }
    g.fillText(r.name, x + 6, y + cell * 2 + 10);
  }
  return c.toDataURL('image/png');
}, rows);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(sheet.split(',')[1], 'base64'));

const bad = rows.filter((r) => r.coverA < 0.04 || r.colors < 6);
if (bad.length) console.log('\n✗ 体素图异常：' + bad.map((r) => r.name).join(', '));
else console.log('\n✓ 体素图标全部非空');
if (errs.length) console.log('pageerror: ' + errs.slice(0, 3).join(' | '));
await browser.close();
srv.close();
process.exit(bad.length || errs.length ? 1 : 0);
