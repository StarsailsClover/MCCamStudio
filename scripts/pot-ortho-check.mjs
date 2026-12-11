/* 陶罐正交正视/俯视：检查四面是否闭合、顶口是否正常 */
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
}).listen(4197);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 900, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4197/cube.html?block=decorated_pot', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3200));
const unusedClick = (t) => pg.evaluate((txt) => {
  const b2 = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === txt);
  b2?.click(); return !!b2;
}, t);
await pg.evaluate(() => { const l = [...document.querySelectorAll('label.chk')].find((x) => x.textContent.includes('体素 AO')); l?.querySelector('input')?.click(); });
await new Promise((r) => setTimeout(r, 600));
await pg.screenshot({ path: 'out/pot-final-plain.png' });
await pg.evaluate(() => { window.__itemPattern('angler'); return 0; });
await new Promise((r) => setTimeout(r, 1200));
await pg.screenshot({ path: 'out/pot-final-angler.png' });
await pg.screenshot({ path: 'out/pot-ao-top.png' });
await pg.screenshot({ path: 'out/pot-top.png' });
console.log(JSON.stringify({ errs }));
await b.close(); srv.close();
