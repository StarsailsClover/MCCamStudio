/* 弯折的浏览器端检查：设 bend → 顶点真的折了
 * 用法：node scripts/bend-ui.mjs [outdir]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUTDIR = process.argv[2] || 'out/bend';
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.json': 'application/json', '.mca': 'application/octet-stream', '.mp4': 'video/mp4',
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
  protocolTimeout: 900000, headless: true,
  args: ['--no-first-run', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 900, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 160)); });
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__world && window.__world().stats', { timeout: 180000 });
fs.mkdirSync(OUTDIR, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* 侧面机位：bend 绕 X 轴折，从正侧方看最清楚 */
await page.evaluate(() => {
  window.__pinCam(1);
  window.__cam(0.42, 0.0, 3.3);
  window.__charState && null;
  window.__face(0);
  window.__freeze(0);
});
await wait(900);

const shots = [];
const canvasEl = await page.$('canvas');
const shot = async (name, patch) => {
  await page.evaluate((p) => { window.__bend(p); }, patch);
  await wait(700);
  const f = path.join(OUTDIR, name + '.png');
  await canvasEl.screenshot({ path: f });   /* 只截画布：不用猜 UI 偏移 */
  shots.push(f);
  return f;
};

await shot('0-rest', null);
await shot('1-rleg', { rleg: 1.25 });
await shot('2-rarm', { rarm: -1.25 });
await shot('3-all', { rleg: 1.1, lleg: -0.5, rarm: -1.1, larm: 0.7 });

await browser.close();
server.close();

/* 裁到角色：固定机位 dist 4.3 */
const clip = { x: 800, y: 80, width: 400, height: 860 };
console.log('shots', shots.join(' '));
console.log('clip', JSON.stringify(clip));
