/* 无头取片：起静态服务 → 载入世界 → 用页内编码器导出 MP4
 * 用法：node scripts/capture.mjs out/world.mp4 [seconds] [still.png] */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUT = process.argv[2] || 'out/world.mp4';
const SECONDS = Number(process.argv[3] || 10);
const STILL = process.argv[4] || null;

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.json': 'application/json', '.mca': 'application/octet-stream',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4',
};
const root = path.resolve('dist');
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/local/bin/chromium',
  protocolTimeout: 900000,
  headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 960 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__world && window.__world().stats', { timeout: 120000 });

if (STILL) await page.screenshot({ path: STILL });

await page.evaluate((s) => window.__sec(s), SECONDS);
const res = await page.evaluate(() => window.__exportB64());
if (!res) throw new Error('export returned null (see page errors)');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(res.b64, 'base64'));
console.log(`${OUT} ${(res.size / 1048576).toFixed(1)}MB encode ${(res.ms / 1000).toFixed(1)}s`);

await browser.close();
server.close();
