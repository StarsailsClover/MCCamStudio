/* 3D 侧脸部特写：把镜头怼到脸上，强制不同闭合量截几帧
 * 用法：node scripts/face3d.mjs [outdir]
 * 判读：睁眼帧应看到虹膜/瞳孔在睫毛线下面，闭眼帧变成眼皮色；
 *       睫毛行（v=12）在睁眼/闭眼两帧都必须原样保留。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUTDIR = process.argv[2] || 'out/face3d';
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
  return ['/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((p) => fs.existsSync(p));
}

const browser = await puppeteer.launch({
  executablePath: findBrowser(),
  protocolTimeout: 900000,
  headless: true,
  args: ['--no-first-run', '--no-sandbox', '--disable-dev-shm-usage',
    '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 900, deviceScaleFactor: 3 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });

await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__world && window.__world().scene', { timeout: 180000 });

/* 正脸近距离：角色 yaw 0.45，相机也摆 0.45；镜头目标抬到脸的高度，
 * 头部的 idle 幅度归零，保证几帧之间只有眼睛在变 */
await page.evaluate(() => {
  window.__lookY(1.86);
  window.__cam(0.45, 0.02, 2.4);
  window.__idle({ headDeg: 0, tilt: 0, armDeg: 0, bob: 0 });
});

fs.mkdirSync(OUTDIR, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const el = await page.$('main canvas');
console.log('canvas', JSON.stringify(await page.evaluate(() => ({ w: el => 0 }))));
console.log('state', JSON.stringify(await page.evaluate(() => window.__charState())));
console.log('box', JSON.stringify(await el.boundingBox()));

/* 第四列是强制视线位移（texel）；null 表示交回自动扫视。
 * 横向是能真挪的一维——眼窝两侧是眼白，挪走之后原位露白，不是补丁。 */
const cases = [
  ['open', 0, 0, null],
  ['half', 0.5, 0.5, null],
  ['closed', 1, 1, null],
  ['seqL', 1, 0, null],
  ['gazeL', 0, 0, { x: -1, y: 0 }],
  ['gazeR', 0, 0, { x: 1, y: 0 }],
  ['gazeU', 0, 0, { x: 0, y: -1 }],
  ['gazeD', 0, 0, { x: 0, y: 1 }],
];

for (const [name, L, R, gz] of cases) {
  await page.evaluate((g) => window.__gaze(g), gz);
  await page.evaluate((a, b) => window.__blink(a, b), L, R);
  await wait(420);
  await el.screenshot({ path: path.join(OUTDIR, `${name}.png`) });
  const box = await el.boundingBox();
  await page.screenshot({ path: path.join(OUTDIR, `${name}-face.png`), clip: { x: box.x + box.width * 0.20, y: box.y + box.height * 0.26, width: box.width * 0.60, height: box.height * 0.42 } });
  const f = await page.evaluate(() => window.__faceNow());
  console.log(name, JSON.stringify(f));
}

await browser.close();
server.close();
