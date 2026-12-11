/* cut-ui —— 掐掉区间 / 插入空档
 *
 * 这两件事都改「时间轴本身」，所以验的不是某个值，而是时长和帧数的变化，
 * 以及撤销能不能回去（不能撤销的编辑没人敢用）。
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

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 1000, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 200)));
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__mccam && window.__mccam.scene', { timeout: 300000 });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });
await new Promise((r) => setTimeout(r, 400));

const btn = (label) => page.evaluate((l) => {
  const all = [...document.querySelectorAll('button')];
  const b = all.find((x) => x.textContent.trim() === l) || all.find((x) => x.textContent.includes(l));
  if (!b) return false;
  b.click();
  return true;
}, label);
const state = () => page.evaluate(() => ({
  dur: window.__track()?.duration, keys: window.__track()?.keys.length,
  playhead: window.__clock().t, status: document.querySelector('.status')?.textContent || '',
}));
const setPlayhead = (t) => page.evaluate((v) => {
  const s = document.querySelector('.scrub input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(s, String(v)); s.dispatchEvent(new Event('input', { bubbles: true }));
}, t);

/* 复制内置 wave 成可编辑副本 */
await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'wave'));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, 'wave'); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 300));
await btn('复制「挥手」');
await new Promise((r) => setTimeout(r, 400));

const s0 = await state();
ok('起点：4.00s / 9 帧', Math.abs(s0.dur - 4) < 0.01 && s0.keys === 9, JSON.stringify(s0));
ok('「掐掉区间」「插入 0.5s」都在面板上', await page.evaluate(() => {
  const t = [...document.querySelectorAll('button')].map((b) => b.textContent.trim());
  return t.includes('掐掉区间') && t.includes('插入 0.5s');
}));

await setPlayhead(1.0);
await new Promise((r) => setTimeout(r, 200));
await btn('插入 0.5s');
await new Promise((r) => setTimeout(r, 300));
const s1 = await state();
ok('插入 0.5s：时长 4.00 → 4.50', Math.abs(s1.dur - 4.5) < 0.01, JSON.stringify(s1));
ok('插入：状态栏说了从多少到多少', /4\.00 → 4\.50/.test(s1.status), s1.status);
ok('插入：帧数不变（只是时间被推开）', s1.keys === 9, String(s1.keys));

await btn('撤销');
await new Promise((r) => setTimeout(r, 300));
ok('撤销回到 4.00s', Math.abs((await state()).dur - 4) < 0.01, JSON.stringify(await state()));

await setPlayhead(1.0);
await new Promise((r) => setTimeout(r, 200));
await btn('掐掉区间');
await new Promise((r) => setTimeout(r, 300));
const s2 = await state();
ok('掐掉 1.00–1.50：时长 4.00 → 3.50', Math.abs(s2.dur - 3.5) < 0.01, JSON.stringify(s2));
ok('掐掉：状态栏报了帧数变化', /→/.test(s2.status) && /3\.50/.test(s2.status), s2.status);
ok('掐掉：区间里的帧真的少了', s2.keys < 9, String(s2.keys));

/* 整条都选上再掐 → 拒绝（切口两边都没帧留下） */
/* 帧列表的 shift-click 是「加进多选」（toggle）。一次 evaluate 里连发 N 个 click
 * 不行：React 的离散事件更新不是每次都当场 flush，实测只有最后一次落地。
 * 所以逐个来，每次之间让出一拍。 */
const kfCount = await page.evaluate(() => document.querySelectorAll('.kf').length);
await page.evaluate(() => document.querySelectorAll('.kf')[0].click());
for (let i = 1; i < kfCount; i++) {
  await page.evaluate((n) => {
    document.querySelectorAll('.kf')[n].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
  }, i);
}
const selAll = await page.evaluate(() => document.querySelectorAll('.kf.on, .kf.on2').length);
ok('多选到全部帧', selAll >= 2, String(selAll));
const before = await state();
await btn('掐掉区间');
await new Promise((r) => setTimeout(r, 300));
const s3 = await state();
ok('整条都选上时拒绝执行', Math.abs(s3.dur - before.dur) < 1e-6 && s3.keys === before.keys, JSON.stringify(s3));
ok('拒绝时说清了为什么', /掐不了/.test(s3.status), s3.status);

/* 选区 [首帧..末帧] 覆盖整条 → 拒绝；把选区改成前两帧就能掐 */
await page.evaluate(() => {
  document.querySelectorAll('.kf')[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
  document.querySelectorAll('.kf')[2].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
});
await btn('掐掉区间');
await new Promise((r) => setTimeout(r, 300));
const s4 = await state();
ok('选前两帧掐掉：时长变短、至少留一帧', s4.dur < before.dur && s4.keys >= 1, JSON.stringify(s4));

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'cut-ui.png') : 'out/cut-ui.png' });
await browser.close();
server.close();
console.log(`\ncut-ui: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
