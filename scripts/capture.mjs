/* 无头取片：起静态服务 → 载入世界 → 用页内编码器导出 MP4
 * 用法：node scripts/capture.mjs out/world.mp4 [seconds] [still.png] [--gpu=webgpu|webgl2|auto]
 * 环境变量：CHROME=<浏览器可执行文件>；SWIFTSHADER=1 强制软件渲染（无 GPU 的机器）
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const camArg = argv.find((a) => a.startsWith('--cam='));
const charArg = argv.find((a) => a.startsWith('--char='));
const gpuArg = argv.find((a) => a.startsWith('--gpu='));
const GPU = gpuArg ? gpuArg.split('=')[1] : (process.env.GPU || 'auto');
const qArg = argv.find((a) => a.startsWith('--q='));
const Q = qArg ? qArg.slice(4) : '';
const rest = argv.filter((a) => !a.startsWith('--'));
const CAM = camArg ? camArg.split('=')[1].split(',').map(Number) : null;
/* --eval=<js>：载入世界之后、开始取片之前跑一段页面脚本。
 * 生物、姿势、时间轴这些还没进 UI 的东西，先用它摆位（示例见 docs/DEV.md）。 */
const evalArg = argv.find((a) => a.startsWith('--eval='));
const EVAL = evalArg ? evalArg.slice('--eval='.length) : null;
const CHAR = charArg ? charArg.split('=')[1].split(',').map(Number) : null;
const OUT = rest[0] || 'out/world.mp4';
const SECONDS = Number(rest[1] || 10);
const STILL = rest[2] || null;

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

/* 认一下这台机器上的 Chromium 系浏览器 */
function findBrowser() {
  if (process.env.CHROME) return process.env.CHROME;
  const c = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome',
  ].find((p) => fs.existsSync(p));
  if (!c) throw new Error('找不到浏览器，设置 CHROME=<path>');
  return c;
}
const exe = findBrowser();

const args = [
  '--no-first-run', '--no-default-browser-check', '--mute-audio',
  '--enable-unsafe-webgpu', '--ignore-gpu-blocklist',
  '--enable-features=Vulkan,WebGPU',
];
if (process.platform !== 'win32') args.push('--no-sandbox', '--disable-dev-shm-usage');
if (process.env.SWIFTSHADER) args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');

const browser = await puppeteer.launch({ executablePath: exe, protocolTimeout: 900000, headless: true, args });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 960 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });

const url = `http://127.0.0.1:${server.address().port}/world.html?gpu=${GPU}${Q ? '&' + Q.replace(/^\?/, '') : ''}`;
console.log('browser', exe, '->', url);
await page.goto(url, { waitUntil: 'load' });
/* 面板不再自动拉 region：等调试钩子出现，替它按下「载入」。
   __load 自己会等 scene 建好；这里再兜一层 scene 就绪，免得钩子刚挂上就调用。 */
await page.waitForFunction('window.__load', { timeout: 60000 });
await page.waitForFunction('!!(window.__mccam && window.__mccam.scene)', { timeout: 120000 });
await page.evaluate(() => window.__load());
await page.waitForFunction('window.__world && window.__world().stats', { timeout: 180000 });
if (!(await page.evaluate(() => window.__world().stats))) throw new Error('世界没载进来：__load() 之后 stats 仍为空');

const back = await page.evaluate(() => window.__backend());
console.log('backend', back?.name, '|', back?.info?.renderer, '|', back?.info?.version);

if (CHAR) {
  await page.evaluate(([x, y, z, yaw]) => window.__char(x, y, z, yaw), CHAR);
  await new Promise((r) => setTimeout(r, 300));
}

if (CAM) {
  await page.evaluate(([az, el, d]) => window.__cam(az, el, d), CAM);
  /* 给了机位就把成片也钉住：否则导出会走默认推轨，跟静帧对不上 */
  await page.evaluate(() => window.__pinCam && window.__pinCam(true));
  await new Promise((r) => setTimeout(r, 400));
}

if (EVAL) {
  await page.evaluate((src) => {
    // eslint-disable-next-line no-new-func
    new Function(src)();
  }, EVAL);
  await new Promise((r) => setTimeout(r, 300));
}

if (STILL) {
  fs.mkdirSync(path.dirname(STILL), { recursive: true });
  await page.screenshot({ path: STILL });
}

await page.evaluate((s) => window.__sec(s), SECONDS);
const res = await page.evaluate(() => window.__exportB64());
if (!res) throw new Error('export returned null (see page errors)');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, Buffer.from(res.b64, 'base64'));
console.log(`${OUT} ${(res.size / 1048576).toFixed(1)}MB encode ${(res.ms / 1000).toFixed(1)}s backend=${res.backend}`);

await browser.close();
server.close();
