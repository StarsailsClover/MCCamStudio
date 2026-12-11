/* 无头取图：ItemStudio 渲染一个道具，落成 PNG
 * 用法：node scripts/item-shot.mjs <itemId> <out.png> [--icon=256] [--cam=front|iso] [--edit]
 * 例：  node scripts/item-shot.mjs minecraft:apple out/item-apple.png --icon=256
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const flags = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v === undefined ? true : v];
}));
const rest = argv.filter((a) => !a.startsWith('--'));
const ITEM = rest[0] || 'minecraft:apple';
const OUT = rest[1] || 'out/item.png';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const root = path.resolve('dist');
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(b);
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;

const exe = process.env.CHROME || ['/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
if (!exe) throw new Error('找不到浏览器，设置 CHROME=<path>');
const browser = await puppeteer.launch({
  executablePath: exe,
  headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage', '--font-render-hinting=none'],
});
const pg = await browser.newPage();
await pg.setViewport({ width: 1560, height: 900, deviceScaleFactor: 1 });
pg.on('pageerror', (e) => console.log('PAGEERR:', e.message));
pg.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE:', m.text()); });

await pg.goto(`http://127.0.0.1:${port}/item.html`, { waitUntil: 'load' });
await pg.waitForFunction('window.__item && window.__catalog', { timeout: 20000 }).catch(() => {});
const ok = await pg.evaluate(async (id) => {
  if (!window.__catalog) return { err: 'catalog 未就绪' };
  const g = await window.__item.load(id);
  return g ? { w: g.w, h: g.h, d: g.d, stats: window.__item.stats() } : { err: '无法体素化' };
}, ITEM);
console.log('load:', JSON.stringify(ok));

const cam = String(flags.cam || 'front');
await pg.evaluate((c) => {
  if (c === 'iso') window.__item.cam(0.6, 0.35, 46, false);
  else window.__item.cam(0, 0, 60, true);
}, cam);
await new Promise((r) => setTimeout(r, 300));

if (flags.icon) {
  const url = await pg.evaluate((s) => window.__item.icon(Number(s)), flags.icon);
  const b64 = String(url).split(',')[1];
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, Buffer.from(b64, 'base64'));
  console.log('icon ->', OUT);
} else {
  const el = await pg.$('.is-view canvas');
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  await el.screenshot({ path: OUT });
  console.log('shot ->', OUT);
}

/* 顺手验一下编辑链路：加厚一层、上一个色、撤销 */
if (flags.edit) {
  const r = await pg.evaluate(() => {
    const before = window.__item.stats();
    window.__item.color('#ff3366');
    window.__item.paint(8, 8, 0);
    window.__item.thicken();
    const after = window.__item.stats();
    window.__item.undo();
    const undone = window.__item.stats();
    return { before, after, undone };
  });
  console.log('edit:', JSON.stringify(r));
}

await browser.close();
srv.close();
