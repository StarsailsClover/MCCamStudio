/* 右手掌：几何在不在、弯肘之后跟不跟着走 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const CHROME = '/usr/local/bin/chromium';
const root = path.resolve('dist');
const out = path.resolve('out');
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); return; }
    const ct = u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css'
      : u.endsWith('.png') ? 'image/png' : u.endsWith('.json') ? 'application/json' : u.endsWith('.task') || u.endsWith('.woff2') ? 'application/octet-stream' : 'text/html';
    r.writeHead(200, { 'content-type': ct }); r.end(b); });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 300000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`${base}/world.html?gpu=webgl2`, { waitUntil: 'load', timeout: 300000 });
await page.waitForFunction(() => /就绪/.test(document.querySelector('.status')?.textContent || ''), { timeout: 180000 });
await page.evaluate(() => { window.__char(0, 1, 0, 0.6); window.__cam(0.55, 0.04, 2.0); });
await new Promise((r) => setTimeout(r, 800));
const shot = async (n) => { const b = await page.screenshot(); fs.writeFileSync(path.join(out, n), b); return b.length; };
console.log('straight', await shot('hand-straight.png'));
/* 弯肘 60°，手掌必须跟着折过去；留在原地就是矩阵没接上 */
await page.evaluate(() => window.__bend({ rarm: 1.05 }));
await new Promise((r) => setTimeout(r, 600));
console.log('bent', await shot('hand-bent.png'));
/* 手掌自己转 40°：腕关节得能独立动 */
await page.evaluate(() => {
  const r = window.__mccam.scene;
  return null;
});
const info = await page.evaluate(() => ({ bones: window.__poseNow ? Object.keys(window.__poseNow()) : null }));
console.log('pose bones', JSON.stringify(info.bones));
console.log('pageerror', errs.length ? errs.slice(0, 3) : 'none');
await browser.close(); server.close();
