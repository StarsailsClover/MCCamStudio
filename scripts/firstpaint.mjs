/* firstpaint —— 不点「载入 / 重载」时，首屏也应该有角色
 *
 * 远景：地形要手动拉（7.7 MB 的 .mca），但角色不该跟着一起等。
 * 这条守住「打开就是一片天空、看着像渲染坏了」那个回归。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    const ct = u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css' : u.endsWith('.png') ? 'image/png' : 'text/html';
    r.writeHead(200, { 'content-type': ct });
    r.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 160)));
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });
await new Promise((r) => setTimeout(r, 1200));

const st = await page.evaluate(() => document.querySelector('.status').textContent);
ok('首屏不自动拉地形（等用户点载入）', st.includes('点「载入'), st);

const charCount = await page.evaluate(() => window.__mccam.scene.charCount || 0);
ok('角色几何已经上传', charCount > 1000, 'charCount=' + charCount);

const px = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  const gl = c.getContext('webgl2');
  if (!gl) return null;
  const w = c.width, h = c.height;
  /* 只读中间那块：角色就在画心。纯天空在那里是一条平滑渐变，
   * 每个通道的标准差只有个位数；有角色就是粉/白/青多色，标准差几十。 */
  const S = 300, x0 = (w - S) >> 1, y0 = (h - S) >> 1;
  const buf = new Uint8Array(S * S * 4);
  gl.readPixels(x0, y0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  const sum = [0, 0, 0], sum2 = [0, 0, 0];
  const n = S * S;
  for (let i = 0; i < n; i++) {
    for (let ch = 0; ch < 3; ch++) { const v = buf[i * 4 + ch]; sum[ch] += v; sum2[ch] += v * v; }
  }
  const sd = sum.map((s, ch) => Math.sqrt(Math.max(0, sum2[ch] / n - (s / n) ** 2)));
  return { sd: sd.map((v) => +v.toFixed(2)), maxSd: +Math.max(...sd).toFixed(2) };
});
ok('画面中心有色块（不是一片平滑天空）', px && px.maxSd > 18, JSON.stringify(px));

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'firstpaint.png') : 'out/firstpaint.png' });
await browser.close();
server.close();
console.log(`\nfirstpaint: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
