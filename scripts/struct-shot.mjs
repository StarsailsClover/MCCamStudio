/* 无头取图：StructureStudio 渲染一个原版结构，落成 PNG
 * 用法：node scripts/struct-shot.mjs <sampleId> <out.png> [--yaw=0.7] [--pitch=0.42] [--dist=40] [--ui=0]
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
const ID = rest[0] || 'plains_house';
const OUT = rest[1] || 'out/struct.png';
const W = +(flags.w || 1560), H = +(flags.h || 900);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.nbt': 'application/octet-stream', '.woff2': 'font/woff2' };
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
await pg.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
pg.on('pageerror', (e) => console.log('PAGEERR:', e.message));
pg.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE:', m.text()); });

await pg.goto(`http://127.0.0.1:${port}/struct.html`, { waitUntil: 'load' });
await pg.waitForFunction('window.__struct && window.__struct.ready', { timeout: 30000 });
const st = await pg.evaluate(async (id, cam) => {
  const s = id.startsWith('gen:')
    ? window.__struct.grow(id.slice(4), cam.seed || 20261211)
    : await window.__struct.load(id);
  window.__struct.shot(cam);
  return s;
}, ID, {
  yaw: +(flags.yaw ?? 0.72), pitch: +(flags.pitch ?? 0.42),
  ...(flags.seed ? { seed: +flags.seed } : {}),
  ...(flags.dist ? { dist: +flags.dist } : {}),
});
await new Promise((r) => setTimeout(r, 300));
if (flags.ui === '0') {
  const el = await pg.$('.st-stage canvas');
  await el.screenshot({ path: OUT });
} else {
  await pg.screenshot({ path: OUT });
}
console.log(JSON.stringify(st));
await browser.close();
srv.close();
