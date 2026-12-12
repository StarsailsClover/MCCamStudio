/* 本地 WebGPU 验证：同一机位、同一时刻，两个后端各出一帧，再逐像素比对
 *
 *   node scripts/gpu-check.mjs                 # WebGPU + WebGL2 各一帧 + 差异报告
 *   node scripts/gpu-check.mjs --only=webgl2   # 只跑一个后端
 *   node scripts/gpu-check.mjs --out=out/gpu   # 改输出前缀
 *   node scripts/gpu-check.mjs --pair=a.png,b.png   # 只比对两张已有的帧
 *
 * 云端没有 GPU，WebGPU 这一段会以 unavailable 记进报告；本地 Windows 上跑同一份
 * 文件就能拿到真机结论。产物：
 *   out/gpu-webgpu.png   860×? 画布原图
 *   out/gpu-webgl2.png
 *   out/gpu-diff.png     差异热力（白=一致，越黑差得越多）
 *   out/gpu-report.json  后端信息、fps、平均差 / 超阈值像素占比
 *
 * 判读：mean < 2 且 pctOver8 < 4% 基本就是「同一张画」；MSAA（WebGPU 4×）
 * 与 WebGL2 的 antialias 在草叶边缘本来就会差一点，别拿 0 当目标。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const arg = (k, d) => {
  const hit = argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : d;
};
const OUT = arg('out', 'out/gpu');
const ONLY = arg('only', '');
const WIDTH = Number(arg('w', 1440));
const HEIGHT = Number(arg('h', 900));
const WAIT = Number(arg('wait', 1200));
const PAIR = arg('pair', '');

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.json': 'application/json', '.mca': 'application/octet-stream', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};
const root = path.resolve('dist');
if (!fs.existsSync(path.join(root, 'index.html'))) {
  console.error('先 npm run build：dist/index.html 不存在');
  process.exit(2);
}
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function findBrowser() {
  if (process.env.CHROME) return process.env.CHROME;
  const c = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome',
  ].find((p) => fs.existsSync(p));
  if (!c) throw new Error('找不到 Chrome/Edge，用 CHROME=<可执行文件> 指定');
  return c;
}

const args = [
  '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan,WebGPU',
];
if (process.platform !== 'win32') args.push('--no-sandbox', '--disable-dev-shm-usage');
if (process.env.SWIFTSHADER) args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');

const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args, protocolTimeout: 600000 });
fs.mkdirSync(path.dirname(OUT), { recursive: true });
if (PAIR) {
  const [a, b] = PAIR.split(',');
  const d = await diffPair(a, b);
  fs.writeFileSync(`${OUT}-diff.png`, Buffer.from(d.png.split(',')[1], 'base64'));
  fs.writeFileSync(`${OUT}-report.json`, JSON.stringify({ when: new Date().toISOString(), pair: [a, b], diff: d, verdict: d.mean < 2 && d.pctOver8 < 4 ? 'same frame' : 'check the diff image' }, null, 2));
  console.log(`diff ${a} vs ${b}: mean ${d.mean} · >8 ${d.pctOver8}% · max ${d.max}`);
  console.log('report:', `${OUT}-report.json`);
  await browser.close();
  server.close();
  process.exit(0);
}



const backends = ONLY ? [ONLY] : ['webgpu', 'webgl2'];
const report = { when: new Date().toISOString(), platform: process.platform, viewport: [WIDTH, HEIGHT], backends: {} };

for (const want of backends) {
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
  await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
  const rec = { ok: false };
  try {
    await page.goto(`${base}/world.html?gpu=${want}`, { waitUntil: 'load' });
    /* 世界面板已改为手动载入；直接等 stats 会永远等不到。 */
    await page.waitForFunction('window.__load', { timeout: 120000 });
    await page.evaluate(() => window.__load());
    await page.waitForFunction('window.__world && window.__world().stats', { timeout: 240000 });
    const info = await page.evaluate(() => window.__backend());
    rec.label = info?.info?.label || info?.name;
    rec.renderer = info?.info?.renderer || '';
    rec.active = info?.name;
    if (info?.name !== want) {
      rec.note = `请求 ${want}，实际 ${info?.name}`;
    }
    if (want === 'webgpu' && info?.name !== 'webgpu') {
      rec.reason = 'WebGPU 不可用或首帧即失联，已回落 WebGL2';
      throw new Error('webgpu unavailable');
    }
    /* 固定机位 + 固定时间：两次截图必须是同一帧 */
    await page.evaluate(() => {
      const p = window.__charState().pos;
      window.__char(p[0], p[1], p[2], 0.4);
      window.__cam(0.72, 0.22, 6.2);
      window.__freeze(0);
      if (window.__frame) window.__frame(0);
      if (window.__hud) window.__hud(false);
    });
    await new Promise((r) => setTimeout(r, WAIT));
    rec.fps = await page.evaluate(() => window.__backend().fps ?? null);
    rec.view = await page.evaluate(() => window.__charState());
    rec.caps = await page.evaluate(() => window.__backend().caps ?? null);
    const el = await page.$('canvas.view');
    const box = await el.boundingBox();
    rec.size = [Math.round(box.width), Math.round(box.height)];
    await el.screenshot({ path: `${OUT}-${want}.png` });
    rec.ok = true;
  } catch (e) {
    rec.error = rec.error || e.message;
  }
  rec.consoleErrors = errs.slice(0, 6);
  report.backends[want] = rec;
  await page.close();
  console.log(`${want}: ${rec.ok ? 'ok' : 'FAIL'} ${rec.label || ''} ${rec.reason || rec.error || ''}`);
}

/* 差异：把两张 PNG 丢回浏览器里算，省一个解码依赖 */
async function diffPair(aFile, bFile) {
  const b64 = (f) => fs.readFileSync(f).toString('base64');
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 800 });
  const diff = await page.evaluate(async (a, b) => {
    const load = (s) => new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i); i.onerror = rej; i.src = `data:image/png;base64,${s}`;
    });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const w = Math.min(ia.width, ib.width), h = Math.min(ia.height, ib.height);
    const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const ca = mk(), cb = mk();
    ca.getContext('2d').drawImage(ia, 0, 0);
    cb.getContext('2d').drawImage(ib, 0, 0);
    const da = ca.getContext('2d').getImageData(0, 0, w, h).data;
    const db = cb.getContext('2d').getImageData(0, 0, w, h).data;
    let sum = 0, over = 0, worst = 0;
    const out = mk();
    const co = out.getContext('2d');
    const img = co.createImageData(w, h);
    for (let i = 0; i < da.length; i += 4) {
      const d = (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2])) / 3;
      sum += d; if (d > 8) over++; if (d > worst) worst = d;
      const v = Math.max(0, 255 - d * 4);
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    co.putImageData(img, 0, 0);
    return { w, h, mean: sum / (w * h), pctOver8: (over / (w * h)) * 100, max: worst, png: out.toDataURL('image/png') };
  }, b64(aFile), b64(bFile));
  await page.close();
  return { ...diff, mean: +diff.mean.toFixed(2), pctOver8: +diff.pctOver8.toFixed(2), max: Math.round(diff.max) };
}

if (report.backends.webgpu?.ok && report.backends.webgl2?.ok) {
  const d = await diffPair(`${OUT}-webgpu.png`, `${OUT}-webgl2.png`);
  fs.writeFileSync(`${OUT}-diff.png`, Buffer.from(d.png.split(',')[1], 'base64'));
  report.diff = { mean: d.mean, pctOver8: d.pctOver8, max: d.max, size: [d.w, d.h] };
  report.verdict = d.mean < 2 && d.pctOver8 < 4 ? 'same frame' : 'check the diff image';
  console.log(`diff: mean ${d.mean} · >8 ${d.pctOver8}% · max ${d.max} → ${report.verdict}`);
} else {
  console.log('diff: 跳过（需要两个后端都成功）');
}

fs.writeFileSync(`${OUT}-report.json`, JSON.stringify(report, null, 2));
console.log('report:', `${OUT}-report.json`);
await browser.close();
server.close();
