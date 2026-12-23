/* ModelStudio B5-5 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：Ctrl+拖空白矩形框选替换、Ctrl+Shift 框选加选、Ctrl+Alt 框选减选、
 *       套索模式切换 / 自由圈选替换 / 加选 / 减选（不带动相机）、实时套索可视、不污染撤销栈；
 *       截图 out/model-b5-5-lasso.png / out/model-b5-5-box-add.png。
 * 用法：node scripts/model-b5-5-ui-check.mjs
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const outDir = path.resolve('out');
fs.mkdirSync(outDir, { recursive: true });
const MIME = {
  '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json',
  '.mca': 'application/octet-stream', '.nbt': 'application/octet-stream', '.woff2': 'font/woff2',
};
const srv = http.createServer((q, r) => {
  const rel = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, rel === '/' ? '/index.html' : rel);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'text/html' });
    r.end(b);
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium', headless: true, protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const fails = [];
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : ' FAIL ') + msg); if (!cond) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
await page.setViewport({ width: 1440, height: 860 });
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => window.__ws('模型'));
await page.waitForSelector('.model-rail', { timeout: 60000 });
await page.waitForFunction('window.__modelHost && window.__modelHost.ready()', { timeout: 60000 });
await sleep(500);

const host = (fn, ...args) => page.evaluate((f, a) => window.__modelHost[f](...a), fn, args);
const docSnapshot = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__modelHost.doc())));
const selection = () => host('selection');
const cubeByName = (doc, name) => doc.elements.find((e) => e.name === name);
const clickTreeCube = async (name) => {
  const box = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.model-cube')].find((r) => r.querySelector('.mc-name')?.textContent === n);
    if (!row) return null;
    const btn = row.querySelector('.mc-pick');
    btn.scrollIntoView({ block: 'center' });
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  ok(!!box, `找到立方体行 ${name}`);
  await page.mouse.click(box.x, box.y);
  await sleep(150);
};
const canvasRect = () => page.$eval('.model-stage > canvas', (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
const cubeScreenRects = () => page.evaluate(() => {
  const h = window.__modelHost, d = h.doc(), out = {};
  for (const el of d.elements) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const x of [el.from[0], el.to[0]]) for (const y of [el.from[1], el.to[1]]) for (const z of [el.from[2], el.to[2]]) {
      const q = h.project([x, y, z]);
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
    }
    out[el.name] = { minX, maxX, minY, maxY, uuid: el.uuid };
  }
  return out;
});

const d0 = await docSnapshot();
const baseC = cubeByName(d0, 'base'), crystalC = cubeByName(d0, 'crystal');
ok(baseC && crystalC, '初始模型含 base / crystal');
const rects = await cubeScreenRects();
const cr = await canvasRect();
const base = { ...rects.base, minX: rects.base.minX + cr.x, maxX: rects.base.maxX + cr.x, minY: rects.base.minY + cr.y, maxY: rects.base.maxY + cr.y };
const crystal = { ...rects.crystal, minX: rects.crystal.minX + cr.x, maxX: rects.crystal.maxX + cr.x, minY: rects.crystal.minY + cr.y, maxY: rects.crystal.maxY + cr.y };
ok(base.maxX > base.minX + 80 && crystal.maxY - crystal.minY > 40, '拿到 base / crystal 投影屏幕包围盒');
/* 选块：base 左下小块只碰 base；crystal 上半菱形避开 base 的屏幕 AABB（crystal.minY < base.minY） */
const baseOnly = { x0: base.minX + 18, y0: base.minY + (base.maxY - base.minY) * 0.55, x1: base.minX + 58, y1: base.minY + (base.maxY - base.minY) * 0.55 + 42 };
const crystalCx = (crystal.minX + crystal.maxX) / 2;
/* 起点放在 crystal 投影包围盒上方的空白处（保证 pointerdown 的 rayCubes 为空，进入框选/套索分支） */
const crystalBox = {
  x0: crystalCx - 28, y0: crystal.minY - 12,
  x1: crystalCx + 28, y1: Math.min(crystal.minY + 78, base.minY - 20),
};
const lassoCy = Math.min(crystal.minY + 28, base.minY - 42), lassoHh = 40, lhw = 26;
ok(crystalBox.y1 < base.minY - 2 && crystalBox.x0 > crystal.minX && crystalBox.x1 < crystal.maxX, '测试框落在 crystal 上半部且避开 base 包围盒');
ok(crystalBox.y0 < crystal.minY && crystalBox.y0 > 60 && crystal.minY - 12 > 60, '测试框/套索起点位于 crystal 上方空白区');

/* ── 1) Ctrl+拖空白：矩形框选替换 ── */
await clickTreeCube('crystal');
await page.keyboard.down('Control');
await page.mouse.move(baseOnly.x0, baseOnly.y0);
await page.mouse.down();
await page.mouse.move((baseOnly.x0 + baseOnly.x1) / 2, (baseOnly.y0 + baseOnly.y1) / 2, { steps: 4 });
await page.mouse.move(baseOnly.x1, baseOnly.y1, { steps: 4 });
const boxMid = await page.$eval('.model-marquee', (el) => ({ display: getComputedStyle(el).display, mode: el.dataset.selmode }));
ok(boxMid.display !== 'none' && boxMid.mode === 'replace', `框选拖拽中显示实时框且模式 replace（${boxMid.mode}）`);
await page.mouse.up();
await page.keyboard.up('Control');
await sleep(180);
let sel = await selection();
ok(sel.cubes.length === 1 && sel.cubes[0] === base.uuid, 'Ctrl+框选替换选择为 base');
const docAfterBox = JSON.stringify(await docSnapshot());

/* ── 2) Ctrl+Shift 框选加选 ── */
await page.keyboard.down('Control'); await page.keyboard.down('Shift');
await page.mouse.move(crystalBox.x0, crystalBox.y0);
await page.mouse.down();
await page.mouse.move((crystalBox.x0 + crystalBox.x1) / 2, (crystalBox.y0 + crystalBox.y1) / 2, { steps: 4 });
await page.mouse.move(crystalBox.x1, crystalBox.y1, { steps: 4 });
const addMid = await page.$eval('.model-marquee', (el) => ({ display: getComputedStyle(el).display, mode: el.dataset.selmode }));
ok(addMid.display !== 'none' && addMid.mode === 'add', '加选拖拽中框样式标记 add');
await page.screenshot({ path: path.join(outDir, 'model-b5-5-box-add.png') });
await page.mouse.up();
await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await sleep(180);
sel = await selection();
ok(sel.cubes.length === 2 && sel.cubes.includes(base.uuid) && sel.cubes.includes(crystal.uuid), 'Ctrl+Shift 框选在 base 基础上加选 crystal');

/* ── 3) Ctrl+Alt 框选减选 ── */
const camBefore = await host('camera');
await page.keyboard.down('Control'); await page.keyboard.down('Alt');
await page.mouse.move(crystalBox.x0, crystalBox.y0);
await page.mouse.down();
await page.mouse.move((crystalBox.x0 + crystalBox.x1) / 2, (crystalBox.y0 + crystalBox.y1) / 2, { steps: 4 });
await page.mouse.move(crystalBox.x1, crystalBox.y1, { steps: 4 });
const subMid = await page.$eval('.model-marquee', (el) => ({ display: getComputedStyle(el).display, mode: el.dataset.selmode }));
ok(subMid.display !== 'none' && subMid.mode === 'subtract', '减选拖拽中框样式标记 subtract');
await page.mouse.up();
await page.keyboard.up('Alt'); await page.keyboard.up('Control');
await sleep(180);
sel = await selection();
ok(sel.cubes.length === 1 && sel.cubes[0] === base.uuid, 'Ctrl+Alt 框选从多选中减掉 crystal，仅留 base');
const camAfter = await host('camera');
ok(Math.abs(camAfter.yaw - camBefore.yaw) < 1e-6 && Math.abs(camAfter.pitch - camBefore.pitch) < 1e-6, 'Ctrl+Alt 框选减选不触发相机旋转');
ok(JSON.stringify(await docSnapshot()) === docAfterBox, '框选增删不修改模型文档');

/* ── 4) 切换到套索模式 ── */
const lassoClicked = await page.evaluate(() => {
  const b = [...document.querySelectorAll('.model-tools .area-icon')].find((x) => (x.getAttribute('title') || '').startsWith('套索选择'));
  if (!b) return false;
  b.click();
  return true;
});
ok(lassoClicked, '工具栏找到并点击套索选择按钮');
await sleep(150);
ok((await host('marqueeMode')) === 'lasso', '套索模式已激活');
ok(await page.$eval('.model-tools .area-icon[title^="套索选择"]', (el) => el.classList.contains('on')), '套索按钮高亮');
ok(await page.$eval('.model-lasso', (el) => getComputedStyle(el).display === 'none'), '初始套索画布隐藏');

const lassoDiamond = async (cx, cy, hw, hh, mods = [], { shot = null } = {}) => {
  const pts = [[cx, cy - hh], [cx + hw, cy], [cx, cy + hh], [cx - hw, cy], [cx, cy - hh]];
  for (const k of mods) await page.keyboard.down(k);
  await page.mouse.move(pts[0][0], pts[0][1]);
  await page.mouse.down();
  for (let i = 1; i < pts.length; i++) await page.mouse.move(pts[i][0], pts[i][1], { steps: 6 });
  await sleep(60);
  const mid = await page.evaluate(() => {
    const svg = document.querySelector('.model-lasso'), poly = svg?.querySelector('polygon');
    return { display: svg ? getComputedStyle(svg).display : 'none', points: (poly?.getAttribute('points') || '').trim().split(/\s+/).filter(Boolean).length, mode: poly?.dataset.selmode || '' };
  });
  if (shot) await page.screenshot({ path: path.join(outDir, shot) });
  await page.mouse.up();
  for (const k of mods.slice().reverse()) await page.keyboard.up(k);
  await sleep(180);
  const after = await page.evaluate(() => {
    const svg = document.querySelector('.model-lasso'), poly = svg?.querySelector('polygon');
    return { display: getComputedStyle(svg).display, points: (poly?.getAttribute('points') || '').trim() };
  });
  return { mid, after };
};

/* ── 5) 套索替换选择：从 base 切到 crystal ── */
await clickTreeCube('base');
let lres = await lassoDiamond(crystalCx, lassoCy, lhw, lassoHh, ['Control'], { shot: 'model-b5-5-lasso.png' });
ok(lres.mid.display !== 'none' && lres.mid.points >= 6, `套索拖拽中显示实时多边形（${lres.mid.points} 个点）`);
ok(lres.mid.mode === 'replace', '套索拖拽中标记 replace');
ok(lres.after.display === 'none' && lres.after.points === '', '松手后套索画布隐藏并清空折点');
sel = await selection();
ok(sel.cubes.length === 1 && sel.cubes[0] === crystal.uuid, '自由套索替换选择为 crystal');

/* ── 6) 套索加选 ── */
await clickTreeCube('base');
lres = await lassoDiamond(crystalCx, lassoCy, lhw, lassoHh, ['Control', 'Shift']);
ok(lres.mid.mode === 'add' && lres.mid.points >= 6, '套索拖拽中标记 add 且显示实时折线');
sel = await selection();
ok(sel.cubes.length === 2 && sel.cubes.includes(base.uuid) && sel.cubes.includes(crystal.uuid), 'Ctrl+Shift 套索在 base 上加选 crystal');

/* ── 7) 套索减选（且相机不旋转） ── */
const cam2 = await host('camera');
lres = await lassoDiamond(crystalCx, lassoCy, lhw, lassoHh, ['Control', 'Alt']);
ok(lres.mid.mode === 'subtract', '套索拖拽中标记 subtract');
sel = await selection();
ok(sel.cubes.length === 1 && sel.cubes[0] === base.uuid, 'Ctrl+Alt 套索从多选中减掉 crystal，仅留 base');
const cam3 = await host('camera');
ok(Math.abs(cam3.yaw - cam2.yaw) < 1e-6 && Math.abs(cam3.pitch - cam2.pitch) < 1e-6, 'Ctrl+Alt 套索减选不旋转相机');
ok(JSON.stringify(await docSnapshot()) === docAfterBox, '套索选择不修改模型文档');

/* ── 8) 切回矩形框选 + 不污染撤销栈 ── */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.model-tools .area-icon')].find((x) => (x.getAttribute('title') || '').startsWith('套索选择'));
  b.click();
});
await sleep(140);
ok((await host('marqueeMode')) === 'box', '再次点击套索按钮切回矩形框选');
ok(await page.$eval('.model-tools .area-icon[title^="套索选择"]', (el) => !el.classList.contains('on')), '套索按钮取消高亮');
ok(await page.$eval('.model-tools .area-icon[title^="撤销"]', (el) => el.disabled), '套索/框选增删后撤销按钮仍禁用（不污染撤销栈）');
ok(fs.existsSync(path.join(outDir, 'model-b5-5-lasso.png')) && fs.existsSync(path.join(outDir, 'model-b5-5-box-add.png')), '截图 out/model-b5-5-lasso.png / box-add.png 已写出');
ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b5-5-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b5-5-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);