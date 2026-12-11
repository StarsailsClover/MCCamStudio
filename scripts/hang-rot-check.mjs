// 悬挂牌 rotation 变体 + 文字跟随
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
}).listen(4203);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1000, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4203/cube.html?block=oak_hanging_sign', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3000));
await pg.evaluate(() => document.fonts.ready);
const want = process.argv[3] || 'attached=false,rotation=4';
const ok = await pg.evaluate((w) => {
  window.__signText('你好 HANG'); window.__signColor('white');
  const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'attached=false,rotation=4'));
  if (!sel) return false;
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(sel, w);
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}, want);
await new Promise((r) => setTimeout(r, 1200));
await pg.screenshot({ path: process.argv[2] || 'out/hang-rot.png' });
console.log(JSON.stringify({ ok, errs }));
await b.close(); srv.close();
