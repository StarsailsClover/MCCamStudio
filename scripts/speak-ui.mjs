/* speak-ui —— 说话=点头：预览层 + 烘成关键帧
 *
 * 用户给的行业做法（Blockbuster 那一代工具，B 站教程 1:50）：MC 的脸只有 8×8，
 * 嘴表达不了「在说话」，靠的是每个音节点一下头的**节奏**。
 * 这里验两件事：① 勾上之后头真的在动，而且嘴一动不动（不靠嘴形）；
 * ② 一键烘焙之后它变成普通关键帧 —— 能导出、能进库、能再手改。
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
await page.goto(`http://127.0.0.1:${server.address().port}/?gpu=webgl2`, { waitUntil: 'load' });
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
const look = (label) => page.evaluate((l) => {
  const lab = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes(l));
  return lab ? lab.querySelector('input').checked : null;
}, label);
const setCheck = (label, on) => page.evaluate(([l, v]) => {
  const lab = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes(l));
  const i = lab.querySelector('input');
  if (i.checked !== v) i.click();
  return i.checked;
}, [label, on]);
/* __clock() 是拷贝，要让播放头真的动就走面板滑杆 */
const scrub = (t) => page.evaluate((v) => {
  const r = document.querySelector('.scrub input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(r, String(v)); r.dispatchEvent(new Event('input', { bubbles: true }));
}, t);
const headRx = () => page.evaluate(() => window.__poseNow()?.head?.rx ?? NaN);

await page.evaluate(() => window.__action('idle'));
await new Promise((r) => setTimeout(r, 300));
await page.evaluate(() => window.__play(false));

ok('默认没有开说话', (await look('说话')) === false);
const base = [];
for (const t of [0, 0.06, 0.12, 0.18, 0.24]) { await scrub(t); await new Promise((r) => setTimeout(r, 120)); base.push(await headRx()); }
const spread = (a) => Math.max(...a) - Math.min(...a);
ok('没开说话时头的俯仰几乎是死的（只有呼吸微摆）', spread(base) < 0.03, spread(base).toFixed(4));

/* 开说话 */
ok('勾上说话', (await setCheck('说话', true)) === true);
const spoken = [];
for (const t of [0, 0.06, 0.12, 0.18, 0.24]) { await scrub(t); await new Promise((r) => setTimeout(r, 120)); spoken.push(await headRx()); }
ok('开说话后头在 0.24s 内明显上下动（至少 3 个不同角度）',
  spread(spoken) > 0.02 && new Set(spoken.map((v) => v.toFixed(3))).size >= 3,
  spoken.map((v) => v.toFixed(3)).join(','));
ok('说话分量是往下点（俯仰只增不减）', spoken.every((v, i) => i === 0 || v >= spoken[0] - 1e-6),
  spoken.map((v) => v.toFixed(3)).join(','));
ok('嘴一动不动（说话不靠嘴形）', Math.abs((await page.evaluate(() => window.__faceNow()?.mouth || 0))) < 1e-9);

/* 幅度滑杆 */
await page.evaluate(() => {
  const i = [...document.querySelectorAll('label')].map((l) => l.querySelector('input[type=range]')).filter(Boolean)
    .find((x) => x.closest('label')?.textContent.includes('点头幅度'));
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(i, '0.2'); i.dispatchEvent(new Event('input', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 200));
const louder = [];
for (const t of [0, 0.06, 0.12]) { await scrub(t); await new Promise((r) => setTimeout(r, 120)); louder.push(await headRx()); }
ok('幅度调到 0.2 之后点头更大', spread(louder) > spread(spoken) * 1.2, `${spread(spoken).toFixed(3)} → ${spread(louder).toFixed(3)}`);

/* 关掉回到基准 */
await setCheck('说话', false);
await scrub(0.06);
await new Promise((r) => setTimeout(r, 200));
ok('关掉之后回到基准（不残留）', Math.abs((await headRx()) - base[1]) < 0.005, `${(await headRx()).toFixed(4)} vs ${base[1].toFixed(4)}`);

/* 烘成关键帧 */
await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'wave'));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, 'wave'); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 300));
await btn('复制「挥手」');
await new Promise((r) => setTimeout(r, 400));
await setCheck('说话', true);
const before = await page.evaluate(() => ({ dur: window.__track().duration, n: window.__track().keys.length }));
await btn('烘说话点头');
await new Promise((r) => setTimeout(r, 600));
const after = await page.evaluate(() => {
  const t = window.__track();
  const rx = t.keys.map((k) => (k.pose.head || {}).rx || 0);
  return { dur: t.duration, n: t.keys.length, lo: Math.min(...rx), hi: Math.max(...rx), baked: t.baked };
});
ok('烘焙后时长不变', Math.abs(after.dur - before.dur) < 1e-6, `${before.dur} → ${after.dur}`);
ok('烘焙成 20 fps 采样（4s → 81 帧）', after.n === 81, String(after.n));
ok('烘焙后的 head.rx 有起伏（不是一条直线）', after.hi - after.lo > 0.05, `${after.lo.toFixed(3)}..${after.hi.toFixed(3)}`);
ok('烘焙参数记在轨道上（知道它是怎么来的）', !!after.baked && after.baked.kind === 'speak', JSON.stringify(after.baked));
ok('状态栏报了帧数与幅度', /已烘说话点头/.test(await page.evaluate(() => document.querySelector('.status')?.textContent || '')),
  await page.evaluate(() => document.querySelector('.status')?.textContent));
ok('烘焙是可撤销的（一步）', await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '撤销');
  if (!b || b.disabled) return false;
  b.click();
  return true;
}));
await new Promise((r) => setTimeout(r, 400));
ok('撤销回到烘之前（81 → 原来的帧数）', await page.evaluate(() => window.__track().keys.length < 81),
  String(await page.evaluate(() => window.__track().keys.length)));

/* 留一张图：把镜头贴近头部 */
await page.evaluate(() => {
  window.__lookY(1.62);
  window.__cam(0.55, 0.06, 2.2);
  window.__char(0.5, 64, 0.5, 0.35);
});
await btn('烘说话点头');
await new Promise((r) => setTimeout(r, 600));
await scrub(0.12);
await new Promise((r) => setTimeout(r, 900));
const clip = await page.evaluate(() => { const c = document.querySelector('canvas.view'); const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
const shot = await page.screenshot({ clip });
if (process.argv[2]) fs.writeFileSync(path.join(process.argv[2], 'speak.png'), shot);

await browser.close();
server.close();
console.log(`\nspeak-ui: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
