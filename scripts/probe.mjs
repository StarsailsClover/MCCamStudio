// 临时探针：打印某个方块在解码后的结构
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
}).listen(4198);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.goto('http://127.0.0.1:4198/cube.html?block=oak_sign', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3000));
console.log(JSON.stringify(await pg.evaluate(() => {
  const d = window.__catalog.blocks['minecraft:oak_sign'];
  return { keys: Object.keys(d || {}), hasFaces: !!(d && d.faces), n: d && d.faces && d.faces.length, cross: d && d.cross, kind: window.__catalog.items['minecraft:oak_sign'] && window.__catalog.items['minecraft:oak_sign'].k };
})));
await b.close(); srv.close();
