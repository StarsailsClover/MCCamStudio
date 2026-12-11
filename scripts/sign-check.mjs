// 告示牌文字层：写入文字后应出现像素字（前后截图不同）
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = process.cwd() + '/dist';
const block = process.argv[3] || 'oak_sign';
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  const f = fs.existsSync(p) && fs.statSync(p).isDirectory() ? p + '/index.html' : p;
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end('x'); }
  const M = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
  r.writeHead(200, { 'content-type': M[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(4199);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 1000, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4199/cube.html?block=' + block + '', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3000));
await pg.evaluate(() => document.fonts.ready);
await pg.screenshot({ path: 'out/sign-plain.png' });
await pg.evaluate(() => { window.__signText('你好 MC\nItem Studio'); window.__signColor('white'); return 0; });
await new Promise((r) => setTimeout(r, 1500));
await pg.screenshot({ path: process.argv[2] || 'out/sign-text.png' });
const same = fs.readFileSync('out/sign-plain.png').equals(fs.readFileSync(process.argv[2] || 'out/sign-text.png'));
console.log(JSON.stringify({ same, errs }));
await b.close(); srv.close();
