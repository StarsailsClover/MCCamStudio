// 告示牌背面文字：正面/背面各写一句，转 180° 看背面
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = process.cwd() + '/dist';
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  const f = fs.existsSync(p) && fs.statSync(p).isDirectory() ? p + '/index.html' : p;
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end('x'); }
  const M = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
  r.writeHead(200, { 'content-type': M[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(4201);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 1000, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4201/cube.html?block=oak_sign', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3000));
await pg.evaluate(() => document.fonts.ready);
await pg.evaluate(() => { window.__signText('正面 FRONT'); window.__signColor('white'); window.__signBackText('背面 BACK'); window.__signBackColor('black'); });
await new Promise((r) => setTimeout(r, 1200));
const cv = await pg.$('canvas');
const box = await cv.boundingBox();
await pg.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
await pg.mouse.down();
await pg.mouse.move(box.x + box.width * 0.5 + 420, box.y + box.height * 0.5, { steps: 20 });
await pg.mouse.up();
await new Promise((r) => setTimeout(r, 800));
await pg.screenshot({ path: process.argv[2] || 'out/sign-back.png' });
console.log(JSON.stringify({ errs }));
await b.close(); srv.close();
