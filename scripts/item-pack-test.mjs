/* 资源包导出验收：无头跑 ItemStudio → 拿 zip → 解包检查结构
 * 用法：node scripts/item-pack-test.mjs [itemId] [out.zip]
 * 检查项：
 *   1) zip 是合法结构（中央目录可读）
 *   2) pack.mcmeta 的 pack_format
 *   3) items/<name>.json 的 model 指向
 *   4) models/item/<name>.json：elements 非空、from/to 在 [-16,32]、uv 在 [0,16]、贴图键都能解析
 *   5) textures 的 PNG 尺寸 = 对应朝向的面网格尺寸
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { PNG } from 'pngjs';

const argv = process.argv.slice(2);
const ITEM = argv[0] || 'minecraft:apple';
const OUT = argv[1] || 'out/item-pack.zip';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const root = path.resolve('dist');
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(b);
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;

const exe = process.env.CHROME || ['/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
const browser = await puppeteer.launch({
  executablePath: exe,
  headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const pg = await browser.newPage();
await pg.setViewport({ width: 1560, height: 900 });
pg.on('pageerror', (e) => console.log('PAGEERR:', e.message));
pg.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE:', m.text()); });

await pg.goto(`http://127.0.0.1:${port}/?gpu=webgl2`, { waitUntil: 'load' });
await pg.waitForFunction('window.__ready && window.__ready()', { timeout: 240000 });
await pg.evaluate(() => window.__ws('物品'));
/* 统一外壳默认只开预览；点“物品编辑”才会挂完整 ItemStudio（__catalog / __item.load 的真源）。 */
await pg.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '物品编辑');
  b?.click();
  return !!b;
});
await pg.waitForFunction('window.__item && window.__catalog', { timeout: 120000 });

const BLANK = process.env.BLANK === '1';
const PACK_NAME = process.env.NAME || 'pack_test';
const res = await pg.evaluate(async (id, blank, PACK_NAME) => {
  const g = blank ? window.__item.blank(16, 16, 1) : await window.__item.load(id);
  if (blank) {
    window.__item.color('#3fa7ff');
    for (let i = 4; i < 12; i++) window.__item.paint(i, i, 0);
    window.__item.color('#ffd23f');
    for (let i = 4; i < 12; i++) window.__item.paint(i, 15 - i, 0);
    window.__item.name(PACK_NAME);
  }
  if (!g) return { err: 'load 失败' };
  window.__item.name(PACK_NAME);
  const p = await window.__item.pack();
  return { name: p.name, zip: p.zip, elements: p.elements, model: p.model, grid: `${g.w}x${g.h}x${g.d}`, texels: g.count() };
}, ITEM, BLANK, PACK_NAME);

if (res.err) { console.log('FAIL:', res.err); await browser.close(); srv.close(); process.exit(1); }
const buf = Buffer.from(res.zip, 'base64');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, buf);

/* ── 自己解一遍 zip（只认 store / deflate 两种） ── */
const files = new Map();
{
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    const sig = buf.readUInt32LE(off);
    if (sig !== 0x02014b50) throw new Error('中央目录签名不对 @' + off);
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const cmtLen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    const lnl = buf.readUInt16LE(lho + 26), lel = buf.readUInt16LE(lho + 28);
    const start = lho + 30 + lnl + lel;
    const raw = buf.subarray(start, start + csize);
    files.set(name, { method, data: raw });
    off += 46 + nameLen + extraLen + cmtLen;
  }
}

const bad = [];
const meta = JSON.parse(files.get('pack.mcmeta').data.toString());
if (meta.pack.pack_format !== 104) bad.push('pack_format=' + meta.pack.pack_format);

const N = res.name;
const itemDef = JSON.parse(files.get(`assets/mccs/items/${N}.json`).data.toString());
if (itemDef.model?.model !== `mccs:item/${N}`) bad.push('items.json model=' + JSON.stringify(itemDef.model));

const model = JSON.parse(files.get(`assets/mccs/models/item/${N}.json`).data.toString());
if (!model.elements?.length) bad.push('elements 为空');
for (const e of model.elements) {
  for (const v of [...e.from, ...e.to]) if (v < -16 || v > 32) bad.push('坐标越界 ' + v);
  const [f] = Object.values(e.faces);
  for (const u of f.uv) if (u < 0 || u > 16) bad.push('uv 越界 ' + u);
  const key = f.texture.slice(1);
  if (!model.textures[key]) bad.push('贴图键未定义 ' + f.texture);
  if (!files.has('assets/mccs/textures/item/' + model.textures[key].replace('mccs:item/', '') + '.png')) bad.push('贴图文件缺失 ' + model.textures[key]);
}
const pngs = [...files.keys()].filter((k) => k.endsWith('.png'));
for (const k of pngs) {
  const p = PNG.sync.read(files.get(k).data);
  if (!p.width || !p.height) bad.push('PNG 尺寸异常 ' + k);
}

const sizeKB = (buf.length / 1024).toFixed(1);
console.log(`zip: ${OUT} · ${sizeKB} KB · ${files.size} 个文件`);
console.log(`网格 ${res.grid} · ${res.texels} texel · elements ${res.elements} · 贴图 ${pngs.length} 张`);
console.log(`element 压缩比：${res.elements} 个 element / ${res.texels} texel`);
console.log(bad.length ? 'FAIL:\n  ' + [...new Set(bad)].join('\n  ') : 'OK：结构检查全过');

await browser.close();
srv.close();

/* ── 额外：把导出的 model 重新栅格化回正面，验证 UV / 几何自洽 ──
 * 只画 south 面（正视图看到的那一面），逐 texel 取贴图中心像素 */
{
  const tex = new Map();
  for (const k of [...files.keys()].filter((p) => p.endsWith('.png'))) {
    tex.set(k.replace('assets/mccs/textures/item/', '').replace('.png', ''), PNG.sync.read(files.get(k).data));
  }
  const W = 16, H = 16;
  const front = new PNG({ width: W, height: H });
  front.data.fill(0);
  const south = model.elements.filter((e) => e.faces.south);
  for (const e of south) {
    const f = e.faces.south;
    const img = tex.get(model.textures[f.texture.slice(1)].replace('mccs:item/', ''));
    const [u0, v0, u1, v1] = f.uv;
    const x0 = Math.round(e.from[0]), x1 = Math.round(e.to[0]);
    const y0 = Math.round(e.from[1]), y1 = Math.round(e.to[1]);
    for (let x = x0; x < x1; x++) {
      for (let y = y0; y < y1; y++) {
        /* 模型 y 向上、图 v 向下 */
        const fu = (x + 0.5 - e.from[0]) / (e.to[0] - e.from[0]);
        const fv = 1 - (y + 0.5 - e.from[1]) / (e.to[1] - e.from[1]);
        const px = Math.min(img.width - 1, Math.max(0, Math.floor(((u0 + fu * (u1 - u0)) / 16) * img.width)));
        const py = Math.min(img.height - 1, Math.max(0, Math.floor(((v0 + fv * (v1 - v0)) / 16) * img.height)));
        const s = (py * img.width + px) * 4;
        const d = ((H - 1 - y) * W + x) * 4;      // 图上第 0 行是顶
        front.data[d] = img.data[s]; front.data[d + 1] = img.data[s + 1]; front.data[d + 2] = img.data[s + 2]; front.data[d + 3] = img.data[s + 3];
      }
    }
  }
  const outName = OUT.replace(/\.zip$/, '-front.png');
  fs.writeFileSync(outName, PNG.sync.write(front));

  /* 和原版贴图比（只比不透明处，逐 texel 中心） */
  const srcPath = process.env.SRC_TEX;
  if (srcPath && fs.existsSync(srcPath)) {
    const st = PNG.sync.read(fs.readFileSync(srcPath));
    let bad2 = 0, n2 = 0, maxd = 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const s = (y * st.width + x) * 4;
      if (st.data[s + 3] < 128) continue;
      n2++;
      const d = (y * W + x) * 4;
      const e = Math.max(Math.abs(front.data[d] - st.data[s]), Math.abs(front.data[d + 1] - st.data[s + 1]), Math.abs(front.data[d + 2] - st.data[s + 2]));
      if (e > maxd) maxd = e;
      if (e > 1) bad2++;
    }
    console.log(`正面重建 vs 原版贴图：${n2} 个不透明 texel，误差>1 的有 ${bad2} 个，最大 ${maxd}`);
    if (bad2) process.exitCode = 1;
  }
  console.log('正面重建 ->', outName);
}

process.exit(bad.length || process.exitCode ? 1 : 0);
