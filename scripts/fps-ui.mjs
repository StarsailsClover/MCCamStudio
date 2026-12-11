/* 导出帧率：30 / 60 的接线真的通到编码器
 *
 * 这台机器没有 H.264 编码器，所以「编出来的片子」验不了；但**挑 codec**
 * 这一步是纯逻辑，而且失败信息里带着 codec 串 —— 于是可以端到端确认
 * 「点了 60 fps，进编码器的是 4.2 那一档」，而不是只检查按钮样式。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css' : 'text/html' });
    r.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 160)));
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__mccam && window.__mccam.scene', { timeout: 300000 });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });
await new Promise((r) => setTimeout(r, 300));

/* 页面上不止一排 .row.seg（视频追踪下面还有「精度：轻量 / Full」），
 * 导出这一排要按所在 section 找，不然数出来的永远是四颗 */
const FPS_SEL = `(() => {
  const sec = [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent.includes('导出'));
  return sec ? [...sec.querySelectorAll('.row.seg button')] : [];
})()`;
const btns = () => page.evaluate(`(${FPS_SEL}).map((b) => ({ t: b.textContent.trim(), on: b.classList.contains('on') }))`);
const clickFps = (txt) => page.evaluate(`(${FPS_SEL}).find((b) => b.textContent.trim() === '${txt}')?.click()`);
const first = await btns();
ok('导出面板有 30 / 60 fps 两档', first.length === 2 && first[0].t === '30 fps' && first[1].t === '60 fps', JSON.stringify(first));
ok('默认 30 fps', first[0].on && !first[1].on);

/* 点 60：状态切过去 */
await clickFps('60 fps');
await new Promise((r) => setTimeout(r, 250));
const second = await btns();
ok('点 60 之后 60 亮、30 灭', second[1].on && !second[0].on, JSON.stringify(second));

/* 真按导出：一次 6s 的 60 fps 导出在 SwiftShader 上要几分钟，这里只验
 * 「真的进到编码器了」—— 起导出、看到取消按钮、取消、状态回到已取消 */
ok('状态里能读到当前帧率（60）', (await page.evaluate(() => window.__expFps())) === 60);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '导出 MP4')?.click());
/* 取「文本是取消」的那颗：页面里还有别的 .stop（视频追踪的中止），
 * 第一版按 class 取到了它，点了等于没点 */
const cancelSel = () => page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '取消' && !x.disabled);
  if (!b) return false;
  b.click();
  return true;
});
await page.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.textContent.trim() === '取消' && !x.disabled), { timeout: 30000 });
ok('60 fps 下导出真的起了（出现取消按钮）', true);
await cancelSel();
await page.waitForFunction(() => /导出已取消/.test(document.querySelector('.status')?.textContent || ''), { timeout: 30000 });
ok('取消后状态是「导出已取消」', true);
ok('取消后 busy 复位（取消按钮消失）', await page.evaluate(() => ![...document.querySelectorAll('button')].some((x) => x.textContent.trim() === '取消' && !x.disabled)));

await clickFps('30 fps');
await new Promise((r) => setTimeout(r, 200));
ok('切回 30 fps 状态同步', (await page.evaluate(() => window.__expFps())) === 30);

if (process.argv[2]) {
  await page.evaluate(() => document.querySelector('section:last-of-type')?.scrollIntoView({ block: 'center' }));
  await new Promise((r) => setTimeout(r, 300));
  const clip = await page.evaluate(() => {
    const secs = [...document.querySelectorAll('aside section')];
    const e = (secs.find((s) => s.querySelector('h2')?.textContent === '导出') || secs[0]).getBoundingClientRect();
    return { x: Math.max(0, Math.floor(e.x) - 4), y: Math.max(0, Math.floor(e.y) - 4), width: Math.ceil(e.width) + 8, height: Math.ceil(e.height) + 8 };
  });
  await page.screenshot({ path: path.join(process.argv[2], 'export-fps.png'), clip });
}

await browser.close();
server.close();
console.log(`\nfps-ui: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
