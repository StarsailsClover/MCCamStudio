/* 通用无头取帧：node scripts/gl-shot.mjs <page> [out.png] [waitMs] */
//    GitHub@StarsailsClover
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const [, , page = 'entity.html', out = 'out/entity-gl2.png', wait = '1200'] = process.argv;
const root = process.cwd() + '/dist';
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  const f = fs.existsSync(p) && fs.statSync(p).isDirectory() ? p + '/index.html' : p;
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end('x'); }
  const e = path.extname(f);
  const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  r.writeHead(200, { 'content-type': MIME[e] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(4183);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 900, height: 620, deviceScaleFactor: 1 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
const url = page.includes('.html') ? page : 'world.html' + page;
await pg.goto('http://127.0.0.1:4183/' + url, { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, +wait));
const stats = await pg.evaluate(() => (window.__stats ? window.__stats() : null));
const dbg = await pg.evaluate(() => (window.__dbg ? window.__dbg() : null));
const perf = await pg.evaluate(() => (window.__perf ? window.__perf() : null));
fs.mkdirSync(path.dirname(out), { recursive: true });
await pg.screenshot({ path: out });
console.log(JSON.stringify({ perf, dbg, stats, hud: await pg.evaluate(() => document.getElementById('hud')?.textContent),
  tail: await pg.evaluate(() => document.body.innerText.slice(-90).replace(/\s+/g, ' ')), pageErrors: errs }));
await b.close(); srv.close();
