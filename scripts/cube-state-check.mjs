/* CubeStudio 状态选择：换 half/shape 与旋转后，逐层体素分布必须真的变 */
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
}).listen(4193);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 1000, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4193/cube.html?block=oak_stairs', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3500));
const prof = () => pg.evaluate(() => {
  const g = window.__item.grid(); const rows = [];
  for (let y = 0; y < 16; y++) { let n = 0; for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) if (g.solid(x, y, z)) n++; rows.push(n); }
  return rows;
});
const flat = (v) => v.map((n) => (n ? '#' : '.')).join('');
const base = await prof();
await pg.screenshot({ path: 'out/cube-base.png' });
await pg.evaluate(() => window.__itemState('half=top,shape=straight', 1));
await new Promise((r) => setTimeout(r, 1200));
const top = await prof();
await pg.screenshot({ path: process.argv[2] || 'out/cube-state.png' });
console.log(JSON.stringify({ base: flat(base), top: flat(top), errs }));
await b.close(); srv.close();
