/* 带肘膝的 BVH 导入：bend 通道真的被驱动
 * 用法：node scripts/bend-bvh.mjs [outdir]
 */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const OUTDIR = process.argv[2] || 'out/bend-bvh';
const MIME = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.json':'application/json','.mca':'application/octet-stream','.mp4':'video/mp4' };
const root = path.resolve('dist');
const server = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); r.end(b); }); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', protocolTimeout: 900000, headless: true,
  args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1360, height: 900, deviceScaleFactor: 2 });
pg.on('pageerror', (e) => console.log('PAGEERR', e.message));
pg.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 160)); });
await pg.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await pg.waitForFunction('window.__world && window.__world().stats', { timeout: 180000 });
fs.mkdirSync(OUTDIR, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await pg.evaluate(() => { window.__cam(-1.15, 0.02, 3.3); window.__face(0); window.__pinCam(1); });
await wait(400);
await pg.evaluate(() => [...document.querySelectorAll('.editor button')].find((x) => x.textContent.includes('复制')).click());
await wait(300);

const input = await pg.$('input[accept=".bvh,text/plain"]');
await input.uploadFile('scripts/fixtures/elbow.bvh');
await wait(1400);
console.log('status', await pg.evaluate(() => document.querySelector('.status')?.textContent || ''));
const tk = await pg.evaluate(() => { const t = window.__track(); return t && { name: t.name, keys: t.keys.length, dur: +t.duration.toFixed(2) }; });
console.log('track', JSON.stringify(tk));

const el = await pg.$('main canvas');
for (const s of [0, 0.2, 0.33, 0.6]) {
  await pg.evaluate((v) => window.__freeze(v), s);
  await wait(320);
  await el.screenshot({ path: path.join(OUTDIR, `bvhb-${String(s).replace('.', '_')}.png`) });
  const p = await pg.evaluate(() => { const q = window.__poseNow(); return { rarm: q.rarm && q.rarm.bend, rleg: q.rleg && q.rleg.bend }; });
  console.log('t=' + s, JSON.stringify(p));
}
await b.close(); server.close();
console.log('done');
