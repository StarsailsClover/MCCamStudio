/* 动作里的弯折：走路屈膝、蹲、挥手屈肘
 * 用法：node scripts/bend-actions.mjs [outdir]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUTDIR = process.argv[2] || 'out/bend-act';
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

await page.evaluate(() => { window.__cam(-1.15, 0.02, 3.3); window.__face(0); window.__freeze(0); });
await wait(800);
const canvasEl = await page.$('canvas');

const shot = async (name, action, t) => {
  await page.evaluate((a, tt) => { window.__action(a); window.__freeze(tt); }, action, t);
  await wait(620);
  await canvasEl.screenshot({ path: path.join(OUTDIR, name + '.png') });
  console.log('  shot', name, action, t);
};

await shot('0-idle', 'idle', 0);
await shot('1-strut-a', 'strut', 0.30);
await shot('2-strut-b', 'strut', 0.90);
await shot('3-jump-down', 'jump', 0.30);
await shot('4-jump-air', 'jump', 0.78);
await shot('5-wave', 'wave', 0.80);

await browser.close();
server.close();
console.log('done');
