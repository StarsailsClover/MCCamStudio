/* 物品图标批量导出：同一套渲染器，出的是最终 PNG，不是截图
 *
 *   node scripts/item-icons.mjs out/icons.png 64
 *   node scripts/item-icons.mjs out/icons.png 128 --items=diamond_sword,grass_block,torch
 *
 * 第一次跑给人看的是「图标对不对」：MC 的 GUI 机位、透明底、最近邻采样。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const OUT = argv[0] || 'out/icons.png';
const PX = Number(argv[1] || 64);
const ITEMS = (argv.find((a) => a.startsWith('--items=')) || '').split('=')[1]
  || 'diamond_sword,iron_sword,golden_apple,bread,diamond,ender_pearl,grass_block,oak_log,torch,crafting_table,glass,tnt';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.mca': 'application/octet-stream' };
const root = path.resolve('dist');
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]) === '/' ? '/index.html' : decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(p, (e, b) => {
    if (e) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const exe = process.env.CHROME || [
  '/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => fs.existsSync(p));
if (!exe) throw new Error('找不到浏览器，设置 CHROME=<path>');

const args = ['--no-first-run', '--no-default-browser-check', '--mute-audio'];
if (process.platform !== 'win32') args.push('--no-sandbox', '--disable-dev-shm-usage');
if (process.env.SWIFTSHADER) args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');

const browser = await puppeteer.launch({ executablePath: exe, headless: true, args, protocolTimeout: 300000 });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ width: 1280, height: 820, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
/* 等后端落定：auto 回退 WebGL2 时会换 URL 重载一次，早了状态会被冲掉 */
await page.waitForFunction('window.__ws && window.__world && window.__world().stats && window.__backend().name', { timeout: 180000 });
await new Promise((r) => setTimeout(r, 800));
await page.evaluate(() => window.__ws('物品'));
try {
  await page.waitForFunction('window.__itemHost && window.__itemHost.names().length > 0', { timeout: 60000 });
} catch (e) {
  console.log('page errors:', errs.slice(0, 5));
  console.log('has __item:', await page.evaluate(() => typeof window.__itemHost));
  console.log('tabs:', await page.evaluate(() => [...document.querySelectorAll('.ws-tab')].map((b) => b.textContent + (b.className.includes('on') ? '*' : ''))));
  throw e;
}

const names = ITEMS.split(',').map((s) => s.trim()).filter(Boolean);
const shots = [];
for (const n of names) {
  await page.evaluate((name) => window.__itemHost.show(name), n);
  await new Promise((r) => setTimeout(r, 220));
  const b64 = await page.evaluate(async (px) => {
    const url = await window.__itemHost.png(px);
    return url ? url.split(',')[1] : null;
  }, PX);
  if (!b64) { console.warn('no png for', n); continue; }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const file = path.join(path.dirname(OUT), `${path.basename(OUT, '.png')}-${n}.png`);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  shots.push({ n, b64 });
}

/* 拼一张对照表：4 列，格子 = 图标 + 名字 */
const sheet = await page.evaluate(({ shots, px }) => {
  const pad = 10, labelH = 16, cols = 4;
  const rows = Math.ceil(shots.length / cols);
  const cellW = px + pad * 2, cellH = px + pad * 2 + labelH;
  const c = document.createElement('canvas');
  c.width = cols * cellW;
  c.height = rows * cellH;
  const g = c.getContext('2d');
  g.fillStyle = '#232323'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingEnabled = false;
  let done = 0;
  return new Promise((res) => {
    shots.forEach((s, i) => {
      const img = new Image();
      img.onload = () => {
        const x = (i % cols) * cellW, y = ((i / cols) | 0) * cellH;
        /* 棋盘底 */
        for (let yy = 0; yy < px; yy += 8) for (let xx = 0; xx < px; xx += 8) {
          g.fillStyle = ((xx / 8 + yy / 8) % 2) ? '#2e2e2e' : '#373737';
          g.fillRect(x + pad + xx, y + pad + yy, 8, 8);
        }
        g.drawImage(img, x + pad, y + pad, px, px);
        g.fillStyle = '#a8b2be'; g.font = '10px Inter, sans-serif'; g.textAlign = 'center';
        g.fillText(s.n, x + cellW / 2, y + pad + px + 11);
        if (++done === shots.length) res(c.toDataURL('image/png'));
      };
      img.src = `data:image/png;base64,${s.b64}`;
    });
    if (!shots.length) res(null);
  });
}, { shots, px: PX });

if (sheet) fs.writeFileSync(OUT, Buffer.from(sheet.split(',')[1], 'base64'));
console.log(`saved ${OUT} · ${shots.length} items @ ${PX}px`, errs.length ? `· errors: ${errs.slice(0, 3).join(' | ')}` : '· no page errors');
await browser.close();
server.close();
