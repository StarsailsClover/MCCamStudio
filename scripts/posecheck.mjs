/* 骨骼姿态检查：起静态服务 → 载入世界 → 放大 idle 幅度 → 按时间点截几帧
 * 用法：node scripts/posecheck.mjs [outdir]
 * 判读：同一相机下不同 t 的手臂 / 头部朝向应当不同，躯干有轻微上下位移。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUTDIR = process.argv[2] || 'out/pose';
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.json': 'application/json', '.mca': 'application/octet-stream',
  '.woff2': 'font/woff2', '.mp4': 'video/mp4',
};
const root = path.resolve('dist');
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

function findBrowser() {
  if (process.env.CHROME) return process.env.CHROME;
  return ['/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => fs.existsSync(p));
}

const browser = await puppeteer.launch({
  executablePath: findBrowser(),
  protocolTimeout: 900000,
  headless: true,
  args: ['--no-first-run', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 960 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });

const url = `http://127.0.0.1:${server.address().port}/world.html?gpu=${process.env.GPU || 'webgl2'}`;
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction('window.__world && window.__world().stats', { timeout: 180000 });
const back = await page.evaluate(() => window.__backend());
console.log('backend', back?.name, '|', back?.info?.renderer);

/* 拉近到半身；--normal 用真实 idle 幅度，否则放大到肉眼可辨 */
const NORMAL = process.argv.includes('--normal');
await page.evaluate((normal) => {
  window.__cam(0.95, 0.06, 4.0);
  window.__idle(normal
    ? { armDeg: 1.8, bob: 0.12, headDeg: 0.08 * (180 / Math.PI), tilt: 0.06 }
    : { armDeg: 26, bob: 0.45, headDeg: 14, tilt: 0 });
}, NORMAL);

fs.mkdirSync(OUTDIR, { recursive: true });
const el = await page.$('main canvas');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* 三个时间点：臂摆一个周期的 0 / 1/3 / 2/3，姿态应明显不同 */
for (const i of [0, 1, 2]) {
  await wait(i === 0 ? 700 : 1400);
  const file = path.join(OUTDIR, `pose_${i}.png`);
  await el.screenshot({ path: file });
  const info = await page.evaluate(() => {
    const p = window.__poseNow();
    return { headRx: p.head.rx.toFixed(3), armRx: p.rarm.rx.toFixed(3), larmRx: p.larm.rx.toFixed(3), bodyTy: p.body.ty.toFixed(3) };
  });
  console.log(file, JSON.stringify(info));
}

await browser.close();
server.close();
