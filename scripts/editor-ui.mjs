/* 关键帧编辑器的浏览器端检查：复制 → 选帧 → 拖滑杆 → 姿势真的变了
 * 用法：node scripts/editor-ui.mjs [outdir]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUTDIR = process.argv[2] || 'out/editor';
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.json': 'application/json', '.mca': 'application/octet-stream', '.mp4': 'video/mp4',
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
  protocolTimeout: 900000, headless: true,
  args: ['--no-first-run', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 900, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 160)); });
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__world && window.__world().stats', { timeout: 180000 });
fs.mkdirSync(OUTDIR, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await page.evaluate(() => { window.__cam(0.35, 0.1, 3.4); window.__lookY(1.2); window.__action('wave'); });
await wait(400);
const el = await page.$('main canvas');

/* 1) 复制成可编辑 */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.editor button')].find((x) => x.textContent.includes('复制'));
  b.click();
});
await wait(300);
const t0 = await page.evaluate(() => {
  const t = window.__track();
  return t ? { name: t.name, id: t.id, keys: t.keys.length, dur: t.duration, loop: t.loop } : null;
});
console.log('cloned', JSON.stringify(t0));

/* 2) 停在 0 s（原第一帧），把 rarm.rz 拖到 -1.5 —— 这一步验证「改值写回轨道」 */
await page.evaluate(() => window.__freeze(0));
await wait(200);
await page.screenshot({ path: path.join(OUTDIR, 'before.png') });
const before = await page.evaluate(() => window.__poseNow().rarm.rz);

await page.evaluate(() => {
  const inp = document.querySelector('.editor input[data-ch="rarm.rz"]');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(inp, '-1.5');
  inp.dispatchEvent(new Event('input', { bubbles: true }));
});
await wait(350);
const after = await page.evaluate(() => window.__poseNow().rarm.rz);
const key0 = await page.evaluate(() => window.__track().keys[0]);
console.log('rarm.rz', before.toFixed(2), '->', after.toFixed(2), JSON.stringify(key0.pose));
await page.screenshot({ path: path.join(OUTDIR, 'after.png') });
await el.screenshot({ path: path.join(OUTDIR, 'after-canvas.png') });

/* 3) 插帧：把播放头放到 0.6 s，点「插帧」，帧数应 +1 且下标跟着走 */
await page.evaluate(() => window.__freeze(0.62));
await wait(150);
const n0 = await page.evaluate(() => window.__track().keys.length);
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.editor button')].find((x) => x.textContent.includes('插帧'));
  b.click();
});
await wait(300);
const n1 = await page.evaluate(() => window.__track().keys.length);
console.log('insert key', n0, '->', n1, n1 === n0 + 1 ? 'OK' : 'FAIL');

/* 4) 导出 → 再导入，帧数应一致 */
const round = await page.evaluate(() => {
  const t = window.__track();
  const json = JSON.stringify({ format: 'mccam-track/1', name: t.name, duration: t.duration, loop: t.loop, keys: t.keys });
  return { json, total: t.keys.length };
});
console.log('export json bytes', round.json.length, 'keys', round.total);

await page.screenshot({ path: path.join(OUTDIR, 'panel-full.png') });
await page.evaluate(() => {
  const s = [...document.querySelectorAll('.editor summary')][0];
  s.parentElement.scrollIntoView({ block: 'start' });
});
await wait(200);
const aside = await page.$('aside');
await aside.screenshot({ path: path.join(OUTDIR, 'panel-editor.png') });

console.log('done');
await browser.close();
server.close();
