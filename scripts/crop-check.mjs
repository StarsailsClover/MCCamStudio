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
}).listen(4197);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 400, height: 400 });
await pg.goto('http://127.0.0.1:4197/cube.html?block=blue_banner', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3500));
const info = await pg.evaluate(() => {
  const c = window.__catalog.sampler.crop('entity/banner/cloth_blue');
  const cv = document.createElement('canvas'); cv.width = c.W; cv.height = c.H;
  cv.style.cssText = 'position:fixed;left:0;top:0;width:256px;height:256px;image-rendering:pixelated;background:#333;z-index:9999';
  const x = cv.getContext('2d'); const id = new ImageData(new Uint8ClampedArray(c.data), c.W, c.H);
  x.putImageData(id, 0, 0);
  document.body.appendChild(cv);
  const s = window.__catalog.sampler.get('entity/banner/cloth_blue');
  return { W: c.W, H: c.H, uv: s.uv, atlas: [s.W, s.H] };
});
await new Promise((r) => setTimeout(r, 400));
await pg.screenshot({ path: 'out/crop-check.png' });
console.log(JSON.stringify(info));
await b.close(); srv.close();
