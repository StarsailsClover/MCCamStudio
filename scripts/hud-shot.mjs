/* HUDStudio 截图：起 dist 静态服务，打开 hud.html，等资产加载完再截整页。
 *   node scripts/hud-shot.mjs out/hud-inventory.png 1200 800 --mode=inventory --scale=3 --slot=0
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const OUT = argv[0] || 'out/hud-inventory.png';
const WIDTH = Number(argv[1] || 1200);
const HEIGHT = Number(argv[2] || 800);
const kv = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : '';
};
const mode = kv('mode') || 'inventory';
const scale = kv('scale') || '3';
const slot = kv('slot') || '0';
const screen = kv('screen') || 'crafting_table';
const lit = kv('lit') || '0.65';
const burn = kv('burn') || '0.45';
const storage = kv('storage') || '5';
const tab = kv('tab') || '0';
const scroll = kv('scroll') || '0';
const overlay = kv('overlay') || 'effects';
const boss = kv('boss') || '0.72';
const slide = kv('slide') || '1';
const yaw = kv('yaw') || '0';

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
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

const args = ['--no-first-run', '--no-default-browser-check', '--mute-audio'];
if (process.platform !== 'win32') args.push('--no-sandbox', '--disable-dev-shm-usage');
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args });
const page = await browser.newPage();
await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 400)); });
page.on('response', (r) => {
  if (r.status() >= 400) console.log('HTTP', r.status(), r.url().replace(/^http:\/\/[^/]+/, ''));
});
const base = `http://127.0.0.1:${server.address().port}/hud.html?mode=${encodeURIComponent(mode)}&scale=${encodeURIComponent(scale)}&slot=${encodeURIComponent(slot)}&screen=${encodeURIComponent(screen)}&lit=${encodeURIComponent(lit)}&burn=${encodeURIComponent(burn)}&storage=${encodeURIComponent(storage)}&tab=${encodeURIComponent(tab)}&scroll=${encodeURIComponent(scroll)}&overlay=${encodeURIComponent(overlay)}&boss=${encodeURIComponent(boss)}&slide=${encodeURIComponent(slide)}&yaw=${encodeURIComponent(yaw)}`;
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction('window.__hudReady === true', { timeout: 60000 });
const err = await page.evaluate(() => window.__hudError || '');
if (err) throw new Error(err);
await new Promise((r) => setTimeout(r, 350));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await page.screenshot({ path: OUT, fullPage: false });
console.log(`saved ${OUT} ${WIDTH}×${HEIGHT} (${mode}, ${scale}×, slot ${slot}, screen ${screen})`);
await browser.close();
server.close();
