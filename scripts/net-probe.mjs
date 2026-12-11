import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = process.cwd() + '/dist';
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  const f = fs.existsSync(p) && fs.statSync(p).isDirectory() ? p + '/index.html' : p;
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end('x'); }
  const M = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.mca': 'application/octet-stream' };
  r.writeHead(200, { 'content-type': M[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(4187);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox'] });
const pg = await b.newPage();
const t0 = Date.now();
await pg.goto('http://127.0.0.1:4187/world.html' + (process.argv[2] || 'item.html'), { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 2500));
const ms = Date.now() - t0;
const res = await pg.evaluate(() => performance.getEntriesByType('resource').map((e) => ({ n: e.name.split('/').pop(), kb: Math.round(e.transferSize / 1024), ms: Math.round(e.duration) })));
const total = res.reduce((s, r) => s + r.kb, 0);
console.log(JSON.stringify({ loadMs: ms, totalKB: total, top: res.sort((a, b) => b.kb - a.kb).slice(0, 6) }));
await b.close(); srv.close();
