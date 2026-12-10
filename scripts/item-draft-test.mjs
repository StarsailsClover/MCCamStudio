/* 草稿往返：画几笔 → 刷新页面 → 应该原样接回来
 * 用法：node scripts/item-draft-test.mjs
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const root = path.resolve('dist');
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); res.end(b); });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const browser = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
const pg = await browser.newPage();
await pg.setViewport({ width: 1280, height: 800 });
pg.on('pageerror', (e) => console.log('PAGEERR:', e.message));
const url = `http://127.0.0.1:${port}/item.html`;

await pg.goto(url, { waitUntil: 'load' });
await pg.waitForFunction('window.__item && window.__catalog', { timeout: 20000 });
const before = await pg.evaluate(async () => {
  localStorage.clear();
  await window.__item.load('minecraft:apple');
  window.__item.name('draft_probe');
  window.__item.color('#00e0ff');
  for (let i = 5; i < 11; i++) window.__item.paint(i, 6, 0);
  return { texels: window.__item.grid().count(), name: 'draft_probe' };
});
await new Promise((r) => setTimeout(r, 1200));       // 等防抖

await pg.reload({ waitUntil: 'load' });
await pg.waitForFunction('window.__item && window.__catalog', { timeout: 20000 });
await new Promise((r) => setTimeout(r, 600));
const after = await pg.evaluate(() => ({
  texels: window.__item.grid()?.count() ?? null,
  status: document.querySelector('.statusline')?.textContent || '',
  name: document.querySelector('.is input.name')?.value || '',
}));

const ok = after.texels === before.texels && after.name === 'draft_probe' && after.status.includes('草稿');
console.log('before', JSON.stringify(before));
console.log('after ', JSON.stringify(after));
await browser.close(); srv.close();
console.log(ok ? 'OK：草稿接回来了' : 'FAIL：草稿没接回来');
process.exit(ok ? 0 : 1);
