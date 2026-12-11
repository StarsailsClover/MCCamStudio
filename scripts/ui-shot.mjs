/* UI 截图：起静态服务 → 载入世界 → 按视口尺寸截一张整页图
 *   node scripts/ui-shot.mjs out/ui.png [宽] [高] [--workspace=动画] [--world] [--click=.status-perf] [--key=F3] [--type=遮幅] [--pause=900]
 * 只给开发时看版式用，不进产品包。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const OUT = argv[0] || 'out/ui.png';
const WIDTH = Number(argv[1] || 1440);
const HEIGHT = Number(argv[2] || 900);
/* 只按第一个 = 切分：选择器里常带 =（如 [data-menu="视图"] 之外的属性选择器） */
const kv = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : '';
};
const WS = kv('workspace');
const STUDIO = argv.includes('--studio');
const TIME = kv('time');
const CLICK = kv('click');
const PAUSE = Number(kv('pause') || 900);
const KEY = kv('key');
const TYPE = kv('type');
const QUERY = kv('query');          // 额外查询串，例：mob=skeleton&clip=wave
/* 默认拍统一外壳；--world 回到旧世界页（动画/皮肤线自己的验收仍用那个入口） */
const WORLD = argv.includes('--world') || argv.includes('--entry=world');

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.json': 'application/json', '.mca': 'application/octet-stream', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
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
  const c = [
    '/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => fs.existsSync(p));
  if (!c) throw new Error('找不到浏览器，设置 CHROME=<path>');
  return c;
}

const args = ['--no-first-run', '--no-default-browser-check', '--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
if (process.platform !== 'win32') args.push('--no-sandbox', '--disable-dev-shm-usage');
if (process.env.SWIFTSHADER) args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');

const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args, protocolTimeout: 600000 });
const page = await browser.newPage();
await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 400)); });

await page.goto(`http://127.0.0.1:${server.address().port}/${WORLD ? 'world.html' : ''}?gpu=${process.env.GPU || 'auto'}${STUDIO ? '&world=off' : ''}${TIME ? `&time=${TIME}` : ''}${QUERY ? `&${QUERY}` : ''}`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready && window.__ready()', { timeout: 240000 });
if (WS && !WORLD) {
  await page.evaluate((w) => window.__ws(w), WS);
  await new Promise((r) => setTimeout(r, 900));
}
await new Promise((r) => setTimeout(r, 1200));
/* 想拍弹出层就点一下；选择器不存在时直接报错，免得拍出一张「看着正常其实没打开」的图 */
if (KEY) {
  await page.keyboard.press(KEY);
  await new Promise((r) => setTimeout(r, 250));
}
if (CLICK) {
  /* 必须走真实点击：evaluate 里 el.click() 打不开 React 的弹出层 */
  await page.click(CLICK);
  await new Promise((r) => setTimeout(r, PAUSE));
  const pops = await page.evaluate(() => {
    const p = document.querySelector('.pop');
    if (!p) return null;
    const r = p.getBoundingClientRect();
    const cs = getComputedStyle(p);
    return { n: document.querySelectorAll('.pop').length, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), op: cs.opacity, vis: cs.visibility, z: cs.zIndex, over: cs.overflow };
  });
  console.log('clicked', CLICK, '· popover', JSON.stringify(pops));
}
if (TYPE) {
  await page.keyboard.type(TYPE, { delay: 40 });
  await new Promise((r) => setTimeout(r, 250));
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
await page.screenshot({ path: OUT });
console.log('saved', OUT, WIDTH + 'x' + HEIGHT);
await browser.close();
server.close();
