/* 物品资源包验收：默认草方块 → 原版 item_model zip
 *   node scripts/item-pack-check.mjs [out/item-pack.zip]
 * 检查 zip 结构：pack.mcmeta / items / models / textures；再用 unzip -t 做 CRC 校验。
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const OUT = process.argv[2] || 'out/item-pack.zip';
const root = path.resolve('dist');
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.html': 'text/html', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
    r.end(b);
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium', headless: true, protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ width: 1440, height: 900 });
await page.goto(`http://127.0.0.1:${srv.address().port}/?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready && window.__ready()', { timeout: 240000 });
await page.evaluate(() => window.__ws('物品'));
await page.waitForFunction('window.__itemHost && window.__itemHost.voxel()', { timeout: 120000 });
await page.evaluate(() => window.__itemHost.show('grass_block'));
await page.waitForFunction(() => window.__itemHost.voxel()?.id?.endsWith('grass_block'), { timeout: 60000 });
await new Promise((r) => setTimeout(r, 220));

const p = await page.evaluate(() => window.__itemHost.pack());
if (!p) throw new Error('pack 返回空');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(p.b64, 'base64'));
const buf = fs.readFileSync(OUT);
if (buf.readUInt32LE(0) !== 0x04034b50) throw new Error('不是 zip：' + buf.subarray(0, 4).toString('hex'));

/* 读 central directory 里的文件名，不依赖 unzip 是否安装 */
const names = [];
for (let i = 0; i < buf.length - 4; i++) {
  if (buf.readUInt32LE(i) !== 0x02014b50) continue;
  const n = buf.readUInt16LE(i + 28), ex = buf.readUInt16LE(i + 30), cm = buf.readUInt16LE(i + 32);
  names.push(buf.subarray(i + 46, i + 46 + n).toString('utf8'));
  i += 45 + n + ex + cm;
}
const must = ['pack.mcmeta', 'assets/mccs/items/grass_block.json', 'assets/mccs/models/item/grass_block.json', 'README.txt'];
const missing = must.filter((x) => !names.includes(x));
const tex = names.filter((x) => x.startsWith('assets/mccs/textures/item/'));
let crcOk = true;
try { execFileSync('unzip', ['-t', OUT], { stdio: 'pipe' }); } catch { crcOk = false; }
console.log(`  · zip ${(p.size / 1024).toFixed(0)}KB · ${names.length} 条目 · ${tex.length} 张烘焙贴图 · CRC ${crcOk ? 'ok' : 'bad'}`);
if (missing.length) console.log('  ✗ 缺：' + missing.join(', '));
if (tex.length < 1) console.log('  ✗ 没有烘焙贴图');
if (errs.length) console.log('  pageerror: ' + errs.slice(0, 3).join(' | '));
const bad = missing.length || !tex.length || !crcOk || errs.length;
console.log(bad ? '\n✗ 资源包验收失败' : '\n✓ 资源包结构 / CRC 全部通过');
await browser.close();
srv.close();
process.exit(bad ? 1 : 0);
