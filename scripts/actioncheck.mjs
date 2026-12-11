/* 动作轨道的逐帧检查：把时间钉住，每个动作截三四个姿态
 * 用法：node scripts/actioncheck.mjs [outdir]
 * 判读：挥手应在右侧看到手臂抬起并摆动；点头应看到头部俯仰变化；
 *       环视应看到头左右转；鞠躬应看到躯干前倾。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const OUTDIR = process.argv[2] || 'out/actions';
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
await page.setViewport({ width: 720, height: 720, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 200)); });

await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__world && window.__world().stats', { timeout: 180000 });

/* 正脸中景，头的高低交给动作自己 */
await page.evaluate(() => {
  window.__lookY(1.2);
  window.__cam(0.30, 0.06, 3.2);
  window.__idle({ headDeg: 0, tilt: 0, armDeg: 0, bob: 0, pitch: 0 });
});

fs.mkdirSync(OUTDIR, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const el = await page.$('main canvas');

const plan = [
  ['jump', [0.0, 0.30, 0.78, 1.05, 1.40]],
  ['point', [0.0, 0.35, 1.20, 2.10]],
  ['clap', [0.0, 0.08, 0.16, 0.34]],
  ['tilt', [0.0, 0.40, 1.00, 2.20]],
  ['strut', [0.0, 0.30, 0.60, 0.90]],
];
const dur = { wave: 4, nod: 3, look: 6, bow: 4 };

for (const [id, times] of plan) {
  await page.evaluate((a) => window.__action(a), id);
  for (const t of times) {
    await page.evaluate((v) => window.__freeze(v), t);
    await wait(260);
    await el.screenshot({ path: path.join(OUTDIR, `${id}-${String(t).replace('.', '_')}.png`) });
    const p = await page.evaluate(() => {
      const q = window.__poseNow();
      return {
        headRx: (q.head?.rx ?? 0).toFixed(3), headRy: (q.head?.ry ?? 0).toFixed(3),
        bodyRx: (q.body?.rx ?? 0).toFixed(3), rarmRz: (q.rarm?.rz ?? 0).toFixed(3),
      };
    });
    console.log(id, 't=' + t, JSON.stringify(p));
  }
}

/* 第三组：开着脸部表情，看动作里的眨眼/眼动是否真的落到脸上 */
await page.evaluate(() => {
  window.__face(1);
  window.__lookY(1.9);
  window.__cam(0.45, 0.3, 1.5);
});
for (const [id, t, tag] of [['nod', 0.95, 'nod-blink'], ['wave', 1.0, 'wave-gaze'], ['bow', 2.4, 'bow-blink']]) {
  await page.evaluate((a) => window.__action(a), id);
  await page.evaluate((v) => window.__freeze(v), t);
  await wait(300);
  await el.screenshot({ path: path.join(OUTDIR, `face-${tag}.png`) });
  const f = await page.evaluate(() => {
    const q = window.__faceNow();
    return q ? { gaze: q.gaze, blinkL: +q.blinkL.toFixed(2), blinkR: +q.blinkR.toFixed(2) } : null;
  });
  console.log('face', tag, JSON.stringify(f));
}

await page.evaluate(() => { window.__freeze(null); window.__action('idle'); window.__face(0); });
await browser.close();
server.close();
