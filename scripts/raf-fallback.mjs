/* raf-fallback —— 验证「rAF 被环境完全停掉时渲染循环仍能出帧」
 *
 * 背景：Chrome 在窗口失焦 / 远程桌面 / 省电模式下会把 requestAnimationFrame 停成 0 帧，
 * 页面状态照旧「就绪」，画布却永远黑。App 里为此挂了 250 ms 的 setTimeout 兜底。
 * 这个脚本在真实页面里把 requestAnimationFrame 打桩成永不回调，再确认画面仍在更新。
 *
 * 判定：改「时刻」滑杆后画布像素必须跟着变 —— 变了就说明兜底在推帧。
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
    const ct = u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css' : u.endsWith('.png') ? 'image/png' : 'text/html';
    r.writeHead(200, { 'content-type': ct });
    r.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`;

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓', name); }
  else { fail++; console.log('  ✗', name, extra); }
};

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 160)));
await page.goto(base, { waitUntil: 'load' });
await page.waitForFunction('window.__mccam && window.__mccam.scene', { timeout: 300000 });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });
/* 远端 v26.1 起不再自动拉 region，先手动载入一次，让画面里真有世界和角色 */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('载入'));
  if (b) b.click();
});
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('区块')", { timeout: 300000 });
await new Promise((r) => setTimeout(r, 1500));

/* 基线：能读到非空像素（preserveDrawingBuffer 开着，toDataURL 有内容） */
const snapA = await page.evaluate(() => document.querySelector('canvas').toDataURL().length);
ok('基线画布有内容', snapA > 5000, 'len=' + snapA);

/* 不带 ?time= 打开时必须是白天。Number(null) 是 0，曾经让默认时刻掉进午夜：
 * 页面一切就绪、却是一片黑。 */
const hourLabel = await page.evaluate(() => document.body.innerText.match(/时刻\s*([\d.]+)\s*时/)?.[1]);
ok('默认时刻是白天（不是 0 时）', Number(hourLabel) >= 6, 'hour=' + hourLabel);

/* 打桩：rAF 永不回调，cancel 变空操作 */
await page.evaluate(() => {
  window.__rafHits = 0;
  window.__realRaf = window.requestAnimationFrame;
  window.requestAnimationFrame = () => { window.__rafHits++; return 0; };
  window.cancelAnimationFrame = () => {};
});

/* 改时刻 12 → 3，画面明显变暗。只有 tick 在跑才会反映到画布上 */
await page.evaluate(() => {
  const rs = [...document.querySelectorAll('input[type=range]')];
  const h = rs.find((r) => r.min === '0' && r.max === '24');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(h, '12'); h.dispatchEvent(new Event('input', { bubbles: true })); h.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 1500));
const noon = await page.evaluate(() => document.querySelector('canvas').toDataURL());

await page.evaluate(() => {
  const rs = [...document.querySelectorAll('input[type=range]')];
  const h = rs.find((r) => r.min === '0' && r.max === '24');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(h, '2'); h.dispatchEvent(new Event('input', { bubbles: true })); h.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 1500));
const night = await page.evaluate(() => document.querySelector('canvas').toDataURL());

ok('rAF 已被打桩且确实没被浏览器回调', await page.evaluate('window.__rafHits > 0'));
ok('兜底仍在推帧（时刻 12→2 后画布变化）', noon !== night, `same len=${noon.length}`);
ok('画面不是全黑（正午快照非空）', noon.length > 5000, 'len=' + noon.length);
const px = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  const gl = c.getContext('webgl2');
  const buf = new Uint8Array(4);
  gl.readPixels(c.width >> 1, c.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  return [...buf];
});
ok('中心像素有颜色（非透明）', px[3] > 0 || px[0] + px[1] + px[2] > 0, JSON.stringify(px));

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'raf-fallback.png') : 'out/raf-fallback.png' });

/* ?raf=timer：完全不碰 rAF，只有定时器。用来在真机上确认后端（尤其 WebGPU）
 * 在非 rAF 提交时也能把帧呈现出来。 */
const p2 = await browser.newPage();
await p2.setViewport({ width: 1360, height: 900, deviceScaleFactor: 1 });
await p2.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2&raf=timer`, { waitUntil: 'load' });
await p2.waitForFunction('window.__mccam && window.__mccam.scene', { timeout: 300000 });
await p2.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });
await new Promise((r) => setTimeout(r, 2000));
const timerSnap = await p2.evaluate(() => document.querySelector('canvas').toDataURL().length);
ok('?raf=timer 下画布仍有内容', timerSnap > 5000, 'len=' + timerSnap);
const timerFps = await p2.evaluate(() => Number(document.body.innerText.match(/([\d.]+)\s*fps/)?.[1] || 0));
ok('?raf=timer 下帧率在推进', timerFps > 1, 'fps=' + timerFps);
await p2.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'raf-timer.png') : 'out/raf-timer.png' });
await browser.close();
server.close();
console.log(`\nraf-fallback: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
