/* 编辑链路验收：面刷 / 层片复制粘贴清空 / 加厚削薄 / 镜像 / 撤销
 * 用法：node scripts/item-edit-test.mjs [itemId]
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ITEM = process.argv[2] || 'minecraft:grass_block';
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
await pg.goto(`http://127.0.0.1:${port}/item.html`, { waitUntil: 'load' });
await pg.waitForFunction('window.__item && window.__catalog', { timeout: 20000 });

const r = await pg.evaluate(async (id) => {
  const out = {};
  const g = await window.__item.load(id);
  out.loaded = `${g.w}x${g.h}x${g.d}`;
  const cx = g.w >> 1, cy = g.h >> 1, cz = g.d >> 1;
  const base = g.faceColor(cx, cy, cz, 2);
  window.__item.color('#ff0000');
  window.__item.face(cx, cy, cz, 2);
  out.faceChanged = JSON.stringify(g.faceColor(cx, cy, cz, 2)) !== JSON.stringify(base);
  out.otherFaceKept = JSON.stringify(g.faceColor(cx, cy, cz, 4)) === JSON.stringify(g.get(cx, cy, cz));
  window.__item.unface(cx, cy, cz, 2);
  out.faceRestored = JSON.stringify(g.faceColor(cx, cy, cz, 2)) === JSON.stringify(base);
  out.texels = g.count();

  /* 层片：复制 → 清空 → 粘贴 → 还原 */
  const before = Array.from(g.color.slice(0, g.w * g.h * 4));
  window.__item.copyLayer();
  window.__item.clearLayer();
  out.afterClear = window.__item.grid().count();
  window.__item.pasteLayer();
  const same = JSON.stringify(Array.from(window.__item.grid().color.slice(0, g.w * g.h * 4))) === JSON.stringify(before);
  out.pasteRestores = same;

  /* 加厚 / 削薄 / 撤销 */
  const d0 = window.__item.grid().d;
  window.__item.thicken();
  const d1 = window.__item.grid().d;
  window.__item.thin();
  const d2 = window.__item.grid().d;
  window.__item.undo();
  window.__item.redo();
  const d3 = window.__item.grid().d;
  out.layers = `${d0} -> ${d1} -> ${d2} -> redo ${d3}`;
  out.redoRestoresThin = d3 === d2;
  out.undoAgainWorks = (() => { window.__item.undo(); return window.__item.grid().d === d1; })();

  /* 以当前网格为底新建：id 变成 mccs:，网格内容保留 */
  const n0 = window.__item.grid().count();
  const dupId = window.__item.duplicate();
  out.duplicateId = typeof dupId === 'string' && dupId.startsWith('mccs:');
  out.duplicateKeepsGrid = window.__item.grid().count() === n0;

  /* 镜像两次 = 原样 */
  const snap = Array.from(window.__item.grid().color);
  window.__item.mirror('x');
  window.__item.mirror('x');
  out.mirrorInvolution = JSON.stringify(Array.from(window.__item.grid().color)) === JSON.stringify(snap);
  return out;
}, ITEM);

console.log(JSON.stringify(r, null, 1));
const bad = Object.entries(r).filter(([k, v]) => v === false).map(([k]) => k);
await browser.close();
srv.close();
console.log(bad.length ? 'FAIL: ' + bad.join(', ') : 'OK：编辑链路全过');
process.exit(bad.length ? 1 : 0);
