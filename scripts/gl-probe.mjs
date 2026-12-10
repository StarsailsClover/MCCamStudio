import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = process.cwd() + '/dist';
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  const f = fs.existsSync(p) && fs.statSync(p).isDirectory() ? p + '/index.html' : p;
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end('x'); }
  const e = path.extname(f);
  r.writeHead(200, { 'content-type': e === '.js' ? 'text/javascript' : e === '.html' ? 'text/html' : 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(4179);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4179/gltest.html', { waitUntil: 'networkidle0' });
await pg.evaluate(() => window.__texReady);
const out = await pg.evaluate(() => ({ px: window.__probe ? window.__probe() : null, err: window.__glErr }));
console.log(JSON.stringify({ ...out, pageErrors: errs }));
await b.close(); srv.close();
