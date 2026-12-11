/* 世界页贴结构：载入 → 贴 plains_house → 站到旁边截图，验证楼梯朝向真的生效
 */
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
}).listen(4191);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 1100, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4191/index.html?light=off', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 1500));
await pg.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('载入'))?.click());
await new Promise((r) => setTimeout(r, 9000));
const out = await pg.evaluate(async () => {
  const before = window.__world().scene.stats.quads;
  const r = await window.__paste('watchtower', 0, 72, 0, 1);
  r.before = before; r.after = window.__world().scene.stats.quads;
  window.__char(-5, 75, 7, 1.6);
  window.__cam(1.6, 0.12, 13);
  /* 证据：贴进来的楼梯在世界里确实带 facing，且朝向不止一种 */
  const w = window.__world().scene.world;
  const facings = {};
  for (let x = 0; x < 15; x++) for (let y = 0; y < 21; y++) for (let z = 0; z < 15; z++) {
    const nm = w.blockNameAtWorld(x, 72 + y, z);
    if (!nm || !/stairs/.test(nm)) continue;
    const pr = w.propsAtWorld(x, 72 + y, z);
    const k = nm.replace('minecraft:', '') + ':' + (pr ? pr.facing : 'none');
    facings[k] = (facings[k] || 0) + 1;
  }
  r.facings = facings;
  const L = window.__world().scene.world.lightPacked.bind(window.__world().scene.world);
  r.light = [7, 6, 4, 1, -1, -3, -6].reduce((o, dx) => (o['dx' + dx] = L(dx, 78, 7), o), {});
  return r;
});
await new Promise((r) => setTimeout(r, 2500));
await pg.screenshot({ path: process.argv[2] || 'out/world-paste.png' });
const stats = await pg.evaluate(() => { const w = window.__world(); return { stats: w.stats, txt: document.body.innerText.replace(/\s+/g, ' ').slice(0, 200) }; });
console.log(JSON.stringify({ paste: out, ...stats, errs }));
await b.close(); srv.close();
