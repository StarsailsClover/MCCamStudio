/* 作品库 + 整包导出验收：存两件 → 整包导出 → 解包检查两件都在、模型都能读
 * 用法：node scripts/item-lib-test.mjs
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { PNG } from 'pngjs';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const root = path.resolve('dist');
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => { if (e) { res.writeHead(404); res.end('nf'); return; } res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); res.end(b); });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
const pg = await browser.newPage();
await pg.setViewport({ width: 1560, height: 900 });
pg.on('pageerror', (e) => console.log('PAGEERR:', e.message));
await pg.goto(`http://127.0.0.1:${srv.address().port}/item.html`, { waitUntil: 'load' });
await pg.waitForFunction('window.__item && window.__catalog', { timeout: 20000 });

const res = await pg.evaluate(async () => {
  localStorage.removeItem('mccs.item.library.v1');
  localStorage.removeItem('mccs.item.draft');
  /* 1) 空白 + 画个十字 */
  window.__item.blank(16, 16, 1);
  window.__item.name('lib_star');
  window.__item.color('#ffd23f');
  for (let i = 3; i < 13; i++) { window.__item.paint(i, 8, 0); window.__item.paint(8, i, 0); }
  window.__item.saveLib();
  /* 2) 苹果 + 换色 */
  await window.__item.load('minecraft:apple');
  window.__item.name('lib_apple');
  window.__item.color('#7cf2b0');
  for (let i = 4; i < 12; i++) window.__item.paint(i, 7, 0);
  window.__item.saveLib();
  const out = await window.__item.exportAll();
  return { count: out.count, names: out.names, zip: out.zip, lib: window.__item.lib().map((x) => ({ n: x.name, thumb: !!x.thumb, kb: (JSON.stringify(x.doc).length / 1024).toFixed(1) })) };
});

const buf = Buffer.from(res.zip, 'base64');
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/mccs-library-pack.zip', buf);

/* 解 zip */
const files = new Map();
{
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const cmtLen = buf.readUInt16LE(off + 32);
    const csize = buf.readUInt32LE(off + 20);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    const lnl = buf.readUInt16LE(lho + 26); const lel = buf.readUInt16LE(lho + 28);
    files.set(name, buf.subarray(lho + 30 + lnl + lel, lho + 30 + lnl + lel + csize));
    off += 46 + nameLen + extraLen + cmtLen;
  }
}

const bad = [];
for (const nm of res.names) {
  const itemKey = `assets/mccs/items/${nm}.json`;
  const modelKey = `assets/mccs/models/item/${nm}.json`;
  if (!files.has(itemKey)) { bad.push('缺 items/' + nm); continue; }
  if (!files.has(modelKey)) { bad.push('缺 model/' + nm); continue; }
  const model = JSON.parse(files.get(modelKey).toString());
  if (!model.elements?.length) bad.push(nm + ': elements 空');
  for (const e of model.elements) {
    for (const f of Object.values(e.faces)) {
      const tex = model.textures[f.texture.slice(1)];
      if (!tex) { bad.push(nm + ': 贴图键未定义'); break; }
      const p = 'assets/mccs/textures/item/' + tex.replace('mccs:item/', '') + '.png';
      if (!files.has(p)) { bad.push(nm + ': 缺 ' + p); break; }
    }
  }
}
const meta = JSON.parse(files.get('pack.mcmeta').toString());
const pngCount = [...files.keys()].filter((k) => k.endsWith('.png')).length;
for (const k of [...files.keys()].filter((x) => x.endsWith('.png'))) PNG.sync.read(files.get(k));

console.log('库:', JSON.stringify(res.lib));
console.log(`zip ${(buf.length / 1024).toFixed(1)} KB · ${files.size} 文件 · ${pngCount} 张 PNG · ${meta.pack.description}`);
console.log(bad.length ? 'FAIL:\n  ' + [...new Set(bad)].join('\n  ') : `OK：${res.count} 件都在包里`);
await browser.close(); srv.close();
process.exit(bad.length ? 1 : 0);
