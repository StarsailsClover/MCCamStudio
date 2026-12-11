/* library-ui —— 存到本地 → 刷新 → 还在 → 载入
 *
 * 这条链是纯 node 测不到的：`library-test.mjs` 钉住了「读写什么」，但
 * 「存下去之后**刷新页面**还在不在」只有真浏览器能答。这也是审计里
 * 「动作存不下来」那条缺口的验收标准。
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
const base = `http://127.0.0.1:${server.address().port}`;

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

const boot = async () => {
  await page.goto(`${base}/world.html?gpu=webgl2`, { waitUntil: 'load' });
  await page.waitForFunction('window.__mccam && window.__mccam.scene', { timeout: 300000 });
  await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });
  await new Promise((r) => setTimeout(r, 400));
};
await boot();

/* 干净起点：把上一次跑剩下的库清掉 */
await page.evaluate(() => localStorage.removeItem('mccam:library:v1'));
await boot();

/* 先精确匹配再退到包含：面板里有「载入 / 重载」，而库里那两行只写「载入」——
 * 用 includes 会点到世界加载按钮上去（它就在同一块面板里）。 */
const btn = (label) => page.evaluate((l) => {
  const all = [...document.querySelectorAll('button')];
  const b = all.find((x) => x.textContent.trim() === l) || all.find((x) => x.textContent.includes(l));
  if (!b) return null;
  b.click();
  return true;
}, label);

/* 不按序号取 select：面板里的 select 会随功能增加而移位（这一版就多了两个），
 * 按「内容」取 —— 带 wave 选项的那个是动作下拉。 */
const libOptions = () => page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => /还没有存过|·\s*\d+\s*帧/.test(o.textContent)));
  return [...(s ? s.options : [])].map((o) => o.textContent);
});

const statusText = () => page.evaluate(() => document.querySelector('.status')?.textContent || '');

ok('一开始库里是空的', (await libOptions()).join() === '（还没有存过动作）', JSON.stringify(await libOptions()));
ok('没有可编辑动作时「存到本地」是灰的', await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '存到本地');
  return !!b && b.disabled === true;
}));

/* 造一份可编辑动作：选内置 wave，复制成副本 */
const pickAction = (id) => page.evaluate((v) => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === v));
  if (!s) return false;
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, v); s.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}, id);
ok('找得到动作下拉', await pickAction('wave'));
await btn('复制「挥手」');
/* 复制是 React 状态更新 + 重建编辑区，慢一点的机器 300ms 不够 */
await page.waitForFunction("!!document.querySelector('.row.lib input')", { timeout: 8000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 200));
ok('复制之后「存到本地」可用', await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '存到本地');
  return !!b && b.disabled === false;
}));

/* 起个名字再存 */
await page.evaluate(() => {
  const i = document.querySelector('.row.lib input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(i, '测试走路');
  i.dispatchEvent(new Event('input', { bubbles: true }));
});
await btn('存到本地');
await new Promise((r) => setTimeout(r, 300));
ok('存下去状态栏报了出来', /存到本地|覆盖/.test(await statusText()), await statusText());
ok('下拉里出现这条', (await libOptions()).some((t) => t.includes('测试走路')), JSON.stringify(await libOptions()));
ok('localStorage 里真有这一条', await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem('mccam:library:v1') || '[]');
  return d.length === 1 && d[0].name === '测试走路' && d[0].track.format === 'mccam-track/1' && d[0].track.keys.length > 0;
}));
const framesSaved = await page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem('mccam:library:v1') || '[]');
  return d[0] ? d[0].track.keys.length : 0;
});

/* ── 刷新：这是整条链的关键一步 ── */
await boot();
ok('刷新之后动作还在', (await libOptions()).some((t) => t.includes('测试走路')), JSON.stringify(await libOptions()));
ok('刷新之后没有自定义轨道（还没载入）', await page.evaluate(() => !document.querySelector('.editor')?.textContent?.includes('关键帧编辑 ·')));

await btn('载入');
await new Promise((r) => setTimeout(r, 300));
ok('载入后有自定义动作', /自定义 · 测试走路/.test(await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'custom'));
  return s ? s.textContent : '';
})));
ok(`载入的帧数对（${framesSaved} 帧）`, await page.evaluate((n) => {
  const t = document.querySelector('.editor')?.textContent || '';
  return t.includes(`关键帧编辑 · ${n} 帧`);
}, framesSaved), await page.evaluate(() => document.querySelector('.editor')?.textContent?.slice(0, 40)));

/* 同名再存 = 覆盖，不是加一条 */
await btn('存到本地');
await new Promise((r) => setTimeout(r, 300));
ok('同名再存是覆盖（不是多一条）', (await libOptions()).filter((t) => t.includes('测试走路')).length === 1, JSON.stringify(await libOptions()));
ok('覆盖时状态栏说了「覆盖」', /覆盖/.test(await statusText()), await statusText());

/* 改名存 → 变两条 */
await page.evaluate(() => {
  const i = document.querySelector('.row.lib input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(i, '第二条');
  i.dispatchEvent(new Event('input', { bubbles: true }));
});
await btn('存到本地');
await new Promise((r) => setTimeout(r, 300));
ok('换个名字存成两条', (await libOptions()).filter((t) => !t.includes('还没有')).length === 2, JSON.stringify(await libOptions()));

/* 删掉当前选中的那条 */
await btn('删');
await new Promise((r) => setTimeout(r, 300));
ok('删完只剩一条', (await libOptions()).filter((t) => !t.includes('还没有')).length === 1, JSON.stringify(await libOptions()));
ok('删完下拉自己选到了剩下那条', await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => /还没有存过|·\s*\d+\s*帧/.test(o.textContent)));
  return !!s && s.value !== '';
}));
ok('删完 localStorage 也少了一条', await page.evaluate(() => (JSON.parse(localStorage.getItem('mccam:library:v1') || '[]')).length === 1));

/* 再刷一次，确认「删」也落了盘 */
await boot();
ok('删掉的不会在刷新后回来', (await libOptions()).filter((t) => !t.includes('还没有')).length === 1, JSON.stringify(await libOptions()));

/* 截图对准本地库那一段：整页截图里它在 1000 px 之下，看不见 */
const shot = await page.evaluate(() => {
  const sec = document.querySelector('.row.lib')?.closest('section');
  if (!sec) return null;
  sec.scrollIntoView({ block: 'center' });
  const r = sec.getBoundingClientRect();
  return { x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 8), width: r.width + 16, height: r.height + 16 };
});
if (shot) await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'library.png') : 'out/library.png', clip: shot });
await browser.close();
server.close();
console.log(`\nlibrary-ui: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
