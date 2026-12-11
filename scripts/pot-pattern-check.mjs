/* 陶片花纹：选图案后体素颜色必须变（侧面色不同），且不炸 */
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
}).listen(4195);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 1000, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4195/cube.html?block=decorated_pot', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3500));
await pg.screenshot({ path: 'out/pot-plain.png' });
await pg.evaluate(() => { window.__itemPattern('angler'); return 0; });
await new Promise((r) => setTimeout(r, 1200));
await pg.screenshot({ path: process.argv[2] || 'out/pot-angler.png' });
const same = fs.readFileSync('out/pot-plain.png').equals(fs.readFileSync(process.argv[2] || 'out/pot-angler.png'));
const stats = await pg.evaluate(() => { const s = window.__item.stats(); return { texels: s.texels, quads: s.quads }; });
console.log(JSON.stringify({ identicalScreens: same, stats, errs }));
await b.close(); srv.close();
