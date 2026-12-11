/* 结构批量出图：每个样本 384px，拼成 3 列一张 PNG
 *
 * 和界面里那个下载按钮同一条路径（__struct.sheet），只是把结果落盘，
 * 方便进文档、做样本对照，或者塞进 CI 产物。
 *
 * 用法：node scripts/struct-sheet.mjs out/struct-sheet.png [每格像素]
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUT = process.argv[2] || 'out/struct-sheet.png';
const CELL = Number(process.argv[3] || 384);
const root = path.resolve('dist');
const MIME = {
  '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json',
  '.mca': 'application/octet-stream', '.nbt': 'application/octet-stream', '.woff2': 'font/woff2',
};
const srv = http.createServer((q, r) => {
  const rel = q.url.split('?')[0];
  const p = path.join(root, rel === '/' ? '/index.html' : rel);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'text/html' });
    r.end(b);
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
await page.setViewport({ width: 1440, height: 900 });
await page.goto(`http://127.0.0.1:${srv.address().port}/world.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready && window.__ready()', { timeout: 240000 });
await page.evaluate(() => window.__ws('结构'));
await page.waitForFunction('window.__struct && window.__struct.ready', { timeout: 180000 });
const t0 = Date.now();
const url = await page.evaluate((c) => window.__struct.sheet(c), CELL);
const b64 = url.split(',')[1];
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(b64, 'base64'));
const dim = await page.evaluate((u) => new Promise((res) => {
  const i = new Image();
  i.onload = () => res([i.width, i.height]);
  i.src = u;
}), url);
console.log('saved', OUT, dim.join('×'), `${((Date.now() - t0) / 1000).toFixed(1)}s`, `${(b64.length * 0.75 / 1024).toFixed(0)} KB`);
await browser.close();
srv.close();
