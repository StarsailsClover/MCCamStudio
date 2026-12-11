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
}).listen(4200);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.goto('http://127.0.0.1:4200/cube.html?block=oak_sign', { waitUntil: 'domcontentloaded' });
await pg.evaluate(() => document.fonts.ready);
await new Promise((r) => setTimeout(r, 1200));
const dataUrl = await pg.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 90; c.height = 40;
  const x = c.getContext('2d'); x.fillStyle = '#000'; x.textBaseline = 'alphabetic';
  x.fillRect(0, 0, 90, 40);
  const lines = ['你好 MC', 'Item Studio'];
  lines.forEach((ln, i) => {
    let cx = 4;
    const base = 7 + i * 10;
    for (const ch of ln) {
      const cjk = ch.codePointAt(0) > 0x2E80;
      x.font = cjk ? '16px "MC Unifont", monospace' : '16px "MC Bitmap", monospace';
      x.fillStyle = '#fff';
      x.fillText(ch, cx, base);
      cx += cjk ? 16 : 6;
    }
  });
  c.style.cssText = 'position:fixed;left:0;top:0;width:720px;height:320px;image-rendering:pixelated;z-index:9999';
  document.body.appendChild(c);
  return c.toDataURL();
});
fs.writeFileSync('out/sign-canvas.png', Buffer.from(dataUrl.split(',')[1], 'base64'));
await pg.screenshot({ path: 'out/sign-canvas-page.png' });
await b.close(); srv.close();
