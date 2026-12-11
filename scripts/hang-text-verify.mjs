// 校验悬挂牌旋转姿态下文字是否贴在板面：选变体 + 拖相机
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = process.cwd() + '/dist';
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  const f = fs.existsSync(p) && fs.statSync(p).isDirectory() ? p + '/index.html' : p;
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end('x'); }
  const M = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
  r.writeHead(200, { 'content-type': M[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(4204);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1000, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4204/cube.html?block=oak_hanging_sign', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3000));
await pg.evaluate(() => document.fonts.ready);
const variant = process.argv[3] || 'attached=false,rotation=4';
const drag = Number(process.argv[4] || 0);
await pg.evaluate((w) => {
  window.__signText('你好 ROT'); window.__signColor('white');
  const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'attached=false,rotation=4'));
  if (!sel) return false;
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(sel, w); sel.dispatchEvent(new Event('change', { bubbles: true })); return true;
}, variant);
await new Promise((r) => setTimeout(r, 800));
if (drag) {
  const cv = await pg.$('canvas'); const box = await cv.boundingBox();
  await pg.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await pg.mouse.down();
  await pg.mouse.move(box.x + box.width * 0.5 + drag, box.y + box.height * 0.5, { steps: 20 });
  await pg.mouse.up();
  await new Promise((r) => setTimeout(r, 600));
}
await pg.screenshot({ path: process.argv[2] || 'out/hang-verify.png' });
console.log(JSON.stringify({ errs }));
await b.close(); srv.close();
