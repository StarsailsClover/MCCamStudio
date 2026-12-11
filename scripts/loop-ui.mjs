/* loop-ui —— 循环开关：播一遍 vs 一直转
 *
 * 这条链以前只能靠手改 JSON：`loop` 字段决定了求值（首尾补帧 / 末帧夹住），
 * 但面板上没有开关，`· 循环` 那行字永远亮着，谁也不知道另一条路长什么样。
 * 断言钉的是「关掉之后真的停在末尾」，而不只是「勾选框变了」。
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

/* 选内置 wave */
await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'wave'));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, 'wave'); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 300));

const loopBox = () => page.evaluate(() => {
  const l = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes('只播一遍'));
  return l ? { on: l.querySelector('input').checked, disabled: l.querySelector('input').disabled } : null;
});
const dur = await page.evaluate(() => window.__clock().dur ?? 0);
ok('内置动作默认是循环的（勾着）', (await loopBox())?.on === true);
ok('切了动作之后勾选框可用', (await loopBox())?.disabled === false);

/* 关掉 → 播一遍 */
await page.evaluate(() => {
  const l = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes('只播一遍'));
  l.querySelector('input').click();
});
await new Promise((r) => setTimeout(r, 200));
ok('关掉时状态栏说了「只播一遍」', /只播一遍/.test(await page.evaluate(() => document.querySelector('.status')?.textContent || '')));
ok('勾选框真的灭了', (await loopBox())?.on === false);

await page.evaluate(() => { window.__clock().t = 0; window.__play(true); });
/* 等它自己停：wave 约 2.4 s，给足 6 s */
await page.waitForFunction('window.__clock().playing === false', { timeout: 20000 }).catch(() => {});
const after = await page.evaluate(() => ({ t: window.__clock().t, playing: window.__clock().playing }));
const d2 = await page.evaluate(() => window.__clock().dur ?? 0);
ok('播一遍之后自己停了', after.playing === false, JSON.stringify(after));
ok('停在末尾而不是弹回开头', Math.abs(after.t - d2) < 0.06, `t=${after.t} dur=${d2}`);
ok('「播放」按钮变回未播放态', await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '播放');
  return !!b;
}));
ok('播放头显示在末尾', await page.evaluate((d) => {
  const m = [...document.querySelectorAll('.mono')].map((x) => x.textContent).find((t) => /\/\s*[\d.]+s/.test(t));
  if (!m) return false;
  const at = parseFloat(m.split('/')[0]);
  return Math.abs(at - d) < 0.08 || Math.abs(at - d) < 0.15;
}, d2), await page.evaluate(() => [...document.querySelectorAll('.mono')].map((x) => x.textContent).find((t) => /\/\s*[\d.]+s/.test(t))));

/* 勾回循环 → 播一遍还在跑 */
await page.evaluate(() => {
  const l = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes('只播一遍'));
  l.querySelector('input').click();
  window.__clock().t = 0;
  window.__play(true);
});
await new Promise((r) => setTimeout(r, Math.min(6000, (d2 + 0.8) * 1000)));
const run = await page.evaluate(() => ({ t: window.__clock().t, playing: window.__clock().playing }));
ok('循环时过了末尾还在播', run.playing === true && run.t > d2, JSON.stringify(run));

/* 复制成可编辑副本：loop 关掉要写进轨道本身（导出/存档跟着走） */
await page.evaluate(() => { window.__play(false); });
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('复制「挥手」'));
  b && b.click();
});
await new Promise((r) => setTimeout(r, 300));
await page.evaluate(() => {
  const l = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes('只播一遍'));
  l.querySelector('input').click();
});
await new Promise((r) => setTimeout(r, 300));
ok('自定义轨道上关循环写进了 loop 字段', await page.evaluate(() => window.__track()?.loop === false), String(await page.evaluate(() => window.__track()?.loop)));
ok('状态栏那行「· 循环」跟着消失', await page.evaluate(() => {
  const p = [...document.querySelectorAll('.mono.dim')].map((x) => x.textContent).find((t) => t.includes('关键帧'));
  return !!p && !p.includes('循环');
}));

/* 导出时长对齐整循环：7s 的成片对着 4s 的循环，应该是 2 个循环 8s */
await page.evaluate(() => window.__sec(7));
await new Promise((r) => setTimeout(r, 200));
const hasBtn = await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '对齐整循环'));
ok('导出面板上有「对齐整循环」', hasBtn);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '对齐整循环')?.click());
await new Promise((r) => setTimeout(r, 300));
const al = await page.evaluate(() => window.__alignLoops());
ok('对齐后是整循环（7s / 4s → 8s，2 个循环）', al.loops === 2 && al.seconds === 8, JSON.stringify(al));
ok('状态栏报了对齐结果', /对齐到 2 个循环/.test(await page.evaluate(() => document.querySelector('.status')?.textContent || '')),
  await page.evaluate(() => document.querySelector('.status')?.textContent));

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'loop-ui.png') : 'out/loop-ui.png', clip: { x: 0, y: 0, width: 380, height: 1000 } });
await browser.close();
server.close();
console.log(`\nloop-ui: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
