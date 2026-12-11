import puppeteer from 'puppeteer-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png' };
const srv = http.createServer((q, r) => { let f = path.join('dist', decodeURIComponent(q.url.split('?')[0]));
  if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(4210);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const p = await b.newPage(); await p.setViewport({ width: 1360, height: 1000, deviceScaleFactor: 1 });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
await p.goto('http://127.0.0.1:4210/world.html?raf=timer', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__mccam?.scene, { timeout: 60000 });
await p.waitForFunction(() => (document.querySelector('.status')?.textContent || '').includes('就绪'), { timeout: 60000 });
await p.evaluate(() => window.__action('jump'));
await new Promise(r => setTimeout(r, 400));
await p.evaluate(() => [...document.querySelectorAll('.editor button')].find(x => /^复制「/.test(x.textContent.trim()))?.click());
await new Promise(r => setTimeout(r, 600));
console.log(JSON.stringify(await p.evaluate(() => {
  const cv = document.querySelector('canvas.curve');
  const sel = document.querySelector('.curve-head select');
  return { cv: !!cv, w: cv && cv.clientWidth, h: cv && cv.clientHeight, ch: sel && [...sel.options].map(o => o.textContent) };
})));
await p.evaluate(() => document.querySelector('.curve-head').scrollIntoView({ block: 'center' }));
await new Promise(r => setTimeout(r, 400));
const r = await p.evaluate(() => { const e = document.querySelector('.curve-head').getBoundingClientRect();
  return { x: Math.max(0, Math.floor(e.x) - 6), y: Math.max(0, Math.floor(e.y) - 6), width: Math.ceil(e.width) + 12, height: 130 }; });
await p.screenshot({ path: 'out/reg/curve-box.png', clip: r });
await b.close(); srv.close();
