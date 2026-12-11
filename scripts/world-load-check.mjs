/* 手动载入是否真的能拉世界：点按钮 → 等 8s → 读状态与 FPS */
//    GitHub@StarsailsClover
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = process.cwd() + '/dist';
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  const f = fs.existsSync(p) && fs.statSync(p).isDirectory() ? p + '/index.html' : p;
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end('x'); }
  const M = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png' };
  r.writeHead(200, { 'content-type': M[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(4189);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 1000, height: 700 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4189/index.html', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 1500));
const before = await pg.evaluate(() => document.body.innerText.match(/就绪[^\n]*/)?.[0] || '');
await pg.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('载入'))?.click());
await new Promise((r) => setTimeout(r, 9000));
await pg.screenshot({ path: process.argv[2] || 'out/world-props.png' });
const after = await pg.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160));
console.log(JSON.stringify({ before, after, errs }));
await b.close(); srv.close();
