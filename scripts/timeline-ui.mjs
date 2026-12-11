/* 时间轴面板的无头检查：播放头拖动、播放推进、面板渲染
 * 用法：node scripts/timeline-ui.mjs [outdir]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUTDIR = process.argv[2] || 'out/timeline';
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.json': 'application/json', '.mca': 'application/octet-stream', '.woff2': 'font/woff2', '.mp4': 'video/mp4',
};
const root = path.resolve('dist');
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/local/bin/chromium',
  protocolTimeout: 900000,
  headless: true,
  args: ['--no-first-run', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 760, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });

await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__world && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => {
  window.__cam(0.35, 0.1, 3.4);
  window.__lookY(1.2);
});
await new Promise((r) => setTimeout(r, 600));
fs.mkdirSync(OUTDIR, { recursive: true });

/* 选「挥手」，导出时长应自动变成 4 s */
await page.evaluate(() => window.__action('wave'));
await new Promise((r) => setTimeout(r, 300));
console.log('after pick', JSON.stringify(await page.evaluate(() => window.__clock())));
console.log('panel note', await page.evaluate(() => [...document.querySelectorAll('p.mono')].map((e) => e.textContent).join(' | ')));

/* 播放头停在 0.05 与 1.0 */
for (const t of [0.05, 1.0, 2.4]) {
  await page.evaluate((v) => window.__freeze(v), t);
  await new Promise((r) => setTimeout(r, 260));
  await page.screenshot({ path: path.join(OUTDIR, `head-${String(t).replace('.', '_')}.png`) });
}

/* 播放推进：解除冻结后 900 ms，时钟应该往前走了 */
await page.evaluate(() => window.__freeze(null));
const t0 = (await page.evaluate(() => window.__clock())).t;
await new Promise((r) => setTimeout(r, 900));
const t1 = (await page.evaluate(() => window.__clock())).t;
console.log('play advance', t0.toFixed(2), '->', t1.toFixed(2), t1 > t0 ? 'OK' : 'STUCK');

/* 暂停后应该不再前进 */
await page.evaluate(() => window.__play(false));
const p0 = (await page.evaluate(() => window.__clock())).t;
await new Promise((r) => setTimeout(r, 500));
const p1 = (await page.evaluate(() => window.__clock())).t;
console.log('paused hold', p0.toFixed(3), '->', p1.toFixed(3), Math.abs(p1 - p0) < 0.05 ? 'OK' : 'DRIFT');

await page.screenshot({ path: path.join(OUTDIR, 'panel.png') });
await browser.close();
server.close();
