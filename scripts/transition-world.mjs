/* 世界页换动作的短过渡：和外壳同一套 blend，只是旧的一侧用切换瞬间快照。
 *
 * 注意世界页的 `__action()` 是回归用的硬切入口；这里测的是 UI 走的
 * 真实动作下拉，避免影响 actioncheck 那批按帧取姿态的测试。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const out = path.resolve(process.argv[2] || 'out');
fs.mkdirSync(out, { recursive: true });
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    const ct = u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css'
      : u.endsWith('.png') ? 'image/png' : u.endsWith('.json') ? 'application/json'
        : (u.endsWith('.woff2') || u.endsWith('.task')) ? 'application/octet-stream' : 'text/html';
    r.writeHead(200, { 'content-type': ct });
    r.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium', headless: true, protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2&world=off`, { waitUntil: 'load', timeout: 300000 });
await page.waitForFunction("typeof window.__poseNow === 'function'", { timeout: 300000 });
await sleep(800);

const has = await page.evaluate(() => typeof window.__actionSmooth === 'function');
ok('世界页暴露了平滑换动作入口', has);
if (!has) { await browser.close(); server.close(); process.exit(1); }
const hasSelect = await page.evaluate(() => !!document.querySelector('[data-act="action"]'));
ok('动作下拉带测试锚点', hasSelect);

/* 硬切入口仍然硬切：测试夹具依赖它 */
await page.evaluate(() => { window.__action('idle'); window.__freeze(0); window.__play(true); });
await sleep(120);
await page.evaluate(() => window.__action('wave'));
await page.evaluate(() => window.__freeze(0));
await sleep(120);
const hard = await page.evaluate(() => window.__poseNow().rarm.rz || 0);
ok('__action 仍是硬切（不污染夹具）', Math.abs(hard) < 0.2, String(hard));

/* UI 平滑入口：播放中切到 jump，钉在 0 / 中 / 末三帧 */
await page.evaluate(() => { window.__action('idle'); window.__freeze(0); window.__play(true); });
await sleep(100);
await page.select('[data-act="action"]', 'wave');
await page.evaluate(() => window.__freeze(0));
await sleep(120);
const p0 = await page.evaluate(() => window.__poseNow().rarm.rz || 0);
await page.evaluate(() => window.__freeze(0.15));
await sleep(120);
const p1 = await page.evaluate(() => window.__poseNow().rarm.rz || 0);
await page.screenshot({ path: path.join(out, 'world-transition-mid.png') });
await page.evaluate(() => window.__freeze(0.4));
await sleep(160);
const p2 = await page.evaluate(() => window.__poseNow().rarm.rz || 0);
ok('过渡起点还是旧姿势', Math.abs(p0) < 0.2, String(p0));
ok('过渡中间不是硬切', p1 < p0 - 0.1 && p1 > p2 + 0.15, `${p0.toFixed(2)} → ${p1.toFixed(2)} → ${p2.toFixed(2)}`);
ok('过渡结束到挥手', p2 < -0.8, String(p2.toFixed(2)));
ok('页面没有异常', errs.length === 0, errs.join(' | '));

console.log(`\ntransition-world: ${pass} pass / ${fail} fail`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
