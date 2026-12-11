// 附魔光效：同一件道具开/关、两帧对比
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
}).listen(4205);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1000, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4205/item.html?id=minecraft:diamond_sword', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3000));
await pg.evaluate(() => document.fonts.ready);
await pg.screenshot({ path: 'out/glint-off.png' });
await pg.evaluate(() => window.__itemGlint(true));
await new Promise((r) => setTimeout(r, 400));
await pg.screenshot({ path: 'out/glint-a.png' });
await new Promise((r) => setTimeout(r, 350));
await pg.screenshot({ path: 'out/glint-b.png' });
console.log(JSON.stringify({ errs }));
await b.close(); srv.close();
