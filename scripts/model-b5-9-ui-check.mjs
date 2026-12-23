/* ModelStudio B5-9 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：工具栏框选/套索「按组」目标开关；组目标下框选替换（嵌套组立方体命中顶层组）、
 *       Ctrl+Shift 框选加组、Ctrl+Alt 框选减组、自由套索替换/加组、实时框虚线标记；
 *       切回按立方体后框选恢复选中立方体；截图 out/model-b5-9.png。
 * 用法：node scripts/model-b5-9-ui-check.mjs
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
const rows = () => host('rows');
const cubeByName = (doc, name) => doc.elements.find((e) => e.name === name);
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
const clickGroup = async (name) => {
  const box = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.model-group')].find((r) => r.querySelector('.mg-name')?.textContent === n);
    if (!row) return null;
    const btn = row.querySelector('.mg-pick');
    btn.scrollIntoView({ block: 'center' });
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  ok(!!box, `找到组行 ${name}`);
  if (box) { await page.mouse.click(box.x, box.y); await sleep(150); }
};
const clickCube = async (name) => {
  const box = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.model-cube')].find((r) => r.querySelector('.mc-name')?.textContent === n);
    if (!row) return null;
    const btn = row.querySelector('.mc-pick');
    btn.scrollIntoView({ block: 'center' });
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  ok(!!box, `找到立方体行 ${name}`);
  if (box) { await page.mouse.click(box.x, box.y); await sleep(150); }
};

/* ── 0) 构造：g1(inner(base)) 与 g2(crystal) ── */
const d0 = await docSnapshot();
const baseC = cubeByName(d0, 'base'), crystalC = cubeByName(d0, 'crystal');
ok(baseC && crystalC, '初始模型含 base / crystal');
const g1 = await page.evaluate(() => window.__modelHost.addGroup(null));
await sleep(130);
const inner = await page.evaluate((p) => window.__modelHost.addGroup(p), g1);
await sleep(130);
const g2 = await page.evaluate(() => window.__modelHost.addGroup(null));
await sleep(130);
ok(g1 && inner && g2, '创建 g1 / inner / g2 嵌套组');
ok(await host('moveNode', baseC.uuid, inner, null) && await host('moveNode', crystalC.uuid, g2, null), 'base 放入 inner(parent g1)，crystal 放入 g2');
await sleep(200);
let rs = await rows();
const baseRow = rs.find((r) => r.uuid === baseC.uuid), innerRow = rs.find((r) => r.uuid === inner), g2Row = rs.find((r) => r.uuid === g2);
ok(baseRow && baseRow.parentUuid === inner && innerRow && innerRow.parentUuid === g1 && g2Row && g2Row.parentUuid === null, '嵌套关系正确（base→inner→g1，crystal→g2）');
const g1Name = rs.find((r) => r.uuid === g1).name;
const g2Name = rs.find((r) => r.uuid === g2).name;
const docAfterSetup = JSON.stringify(await docSnapshot());

/* 屏幕坐标与测试框（沿用 B5-5 的空白起点避免 pointerdown 命中立方体） */
const rects = await cubeScreenRects();
const cr = await canvasRect();
const base = { ...rects.base, minX: rects.base.minX + cr.x, maxX: rects.base.maxX + cr.x, minY: rects.base.minY + cr.y, maxY: rects.base.maxY + cr.y };
const crystal = { ...rects.crystal, minX: rects.crystal.minX + cr.x, maxX: rects.crystal.maxX + cr.x, minY: rects.crystal.minY + cr.y, maxY: rects.crystal.maxY + cr.y };
const baseOnly = { x0: base.minX + 18, y0: base.minY + (base.maxY - base.minY) * 0.55, x1: base.minX + 58, y1: base.minY + (base.maxY - base.minY) * 0.55 + 42 };
const crystalCx = (crystal.minX + crystal.maxX) / 2;
const crystalBox = { x0: crystalCx - 28, y0: crystal.minY - 12, x1: crystalCx + 28, y1: Math.min(crystal.minY + 78, base.minY - 20) };
const lassoCy = Math.min(crystal.minY + 28, base.minY - 42), lassoHh = 40, lhw = 26;
ok(crystalBox.y1 < base.minY - 2 && baseOnly.x1 < crystal.minX, 'baseOnly 与 crystalBox 测试区域互不重叠');

const dragBox = async (box, mods = [], { shot = null } = {}) => {
  for (const k of mods) await page.keyboard.down(k);
  await page.mouse.move(box.x0, box.y0);
  await page.mouse.down();
  await page.mouse.move((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, { steps: 4 });
  await page.mouse.move(box.x1, box.y1, { steps: 4 });
  await sleep(50);
  const mid = await page.$eval('.model-marquee', (el) => ({ display: getComputedStyle(el).display, selmode: el.dataset.selmode || '', target: el.dataset.target || '' }));
  if (shot) await page.screenshot({ path: path.join(outDir, shot) });
  await page.mouse.up();
  for (const k of mods.slice().reverse()) await page.keyboard.up(k);
  await sleep(180);
  return mid;
};
const dragLasso = async (cx, cy, hw, hh, mods = []) => {
  const pts = [[cx, cy - hh], [cx + hw, cy], [cx, cy + hh], [cx - hw, cy], [cx, cy - hh]];
  for (const k of mods) await page.keyboard.down(k);
  await page.mouse.move(pts[0][0], pts[0][1]);
  await page.mouse.down();
  for (let i = 1; i < pts.length; i++) await page.mouse.move(pts[i][0], pts[i][1], { steps: 6 });
  await sleep(50);
  const mid = await page.evaluate(() => {
    const poly = document.querySelector('.model-lasso polygon');
    return { display: getComputedStyle(document.querySelector('.model-lasso')).display, points: (poly?.getAttribute('points') || '').trim().split(/\s+/).filter(Boolean).length, selmode: poly?.dataset.selmode || '', target: poly?.dataset.target || '' };
  });
  await page.mouse.up();
  for (const k of mods.slice().reverse()) await page.keyboard.up(k);
  await sleep(180);
  return mid;
};

/* ── 1) 开启「按组」目标 ── */
const clickedTarget = await page.evaluate(() => {
  const b = [...document.querySelectorAll('.model-tools .area-icon')].find((x) => (x.getAttribute('title') || '').startsWith('框选/套索按组'));
  if (!b) return false;
  b.click();
  return true;
});
ok(clickedTarget, '工具栏找到并点击「框选/套索按组」按钮');
await sleep(150);
ok((await host('marqueeTarget')) === 'group', '框选/套索目标切换为组');
ok(await page.$eval('.model-tools .area-icon[title^="框选/套索按组"]', (el) => el.classList.contains('on')), '按组按钮高亮');
ok((await host('tool')) === 'select', '按组按钮自动切到选择工具');

/* ── 2) 按组框选替换：命中 inner 内 base → 顶层组 g1（非 inner） ── */
await clickCube('base'); /* 起始为立方体选择 */
const boxMid1 = await dragBox(baseOnly, ['Control']);
ok(boxMid1.display !== 'none' && boxMid1.target === 'group' && boxMid1.selmode === 'replace', '按组框选拖拽中框带 target=group（虚线）');
let sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g1 && sel.group === g1 && sel.cubes.length === 0, '按组框选替换：base 映射到顶层组 g1，不选 inner（cubes 清空）');
ok((await page.$$eval('.model-group.on', (els) => els.length)) === 1 && (await page.$$eval('.model-group.primary', (els) => els.length)) === 1, '大纲只高亮 g1 一行且为 primary');

/* ── 3) 按组框选加选 / 减选 ── */
const boxMid2 = await dragBox(crystalBox, ['Control', 'Shift']);
ok(boxMid2.display !== 'none' && boxMid2.target === 'group' && boxMid2.selmode === 'add', '按组加选框拖拽中 target=group / selmode=add');
sel = await selection();
ok(sel.groups.length === 2 && sel.groups.includes(g1) && sel.groups.includes(g2) && sel.group === g2, 'Ctrl+Shift 按组框选加选 g2，主选 g2');
ok((await page.$$eval('.model-group.on', (els) => els.length)) === 2, '大纲两行组高亮');
await page.screenshot({ path: path.join(outDir, 'model-b5-9.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-9.png')), '截图 out/model-b5-9.png 已写出');
const boxMid3 = await dragBox(crystalBox, ['Control', 'Alt']);
ok(boxMid3.display !== 'none' && boxMid3.target === 'group' && boxMid3.selmode === 'subtract', '按组减选框拖拽中 target=group / selmode=subtract');
sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g1 && sel.cubes.length === 0, 'Ctrl+Alt 按组框选减掉 g2，仅留 g1');

/* ── 4) 按组套索：替换 / 加选 ── */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.model-tools .area-icon')].find((x) => (x.getAttribute('title') || '').startsWith('套索选择'));
  b.click();
});
await sleep(150);
ok((await host('marqueeMode')) === 'lasso', '切换到套索模式');
const lassoMid1 = await dragLasso(crystalCx, lassoCy, lhw, lassoHh, ['Control']);
ok(lassoMid1.display !== 'none' && lassoMid1.points >= 6 && lassoMid1.target === 'group' && lassoMid1.selmode === 'replace', '按组套索拖拽中显示实时多边形且 target=group');
sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g2 && sel.cubes.length === 0, '按组套索替换：crystal → g2，清空 g1 与立方体选择');
await clickGroup(g1Name);
sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g1, '点击组行切回 g1 单选');
const lassoMid2 = await dragLasso(crystalCx, lassoCy, lhw, lassoHh, ['Control', 'Shift']);
ok(lassoMid2.target === 'group' && lassoMid2.selmode === 'add' && lassoMid2.points >= 6, '按组套索加选拖拽中标记 add / target=group');
sel = await selection();
ok(sel.groups.length === 2 && sel.groups.includes(g1) && sel.groups.includes(g2), 'Ctrl+Shift 按组套索加选 g2（[g1,g2]）');

/* ── 5) 切回按立方体 ── */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.model-tools .area-icon')].find((x) => (x.getAttribute('title') || '').startsWith('框选/套索按组'));
  b.click();
});
await sleep(150);
ok((await host('marqueeTarget')) === 'cube', '再次点击按组按钮切回按立方体');
ok(await page.$eval('.model-tools .area-icon[title^="框选/套索按组"]', (el) => !el.classList.contains('on')), '按组按钮取消高亮');
/* 切回矩形框选 */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.model-tools .area-icon')].find((x) => (x.getAttribute('title') || '').startsWith('套索选择'));
  b.click();
});
await sleep(150);
const cubeMid = await dragBox(baseOnly, ['Control']);
ok(cubeMid.target === 'cube' && cubeMid.selmode === 'replace', '切回按立方体后框选 target=cube');
sel = await selection();
ok(sel.groups.length === 0 && sel.group === null && sel.cubes.length === 1 && sel.cubes[0] === baseC.uuid, '切回按立方体后框选命中 base 立方体（不再选组）');
ok(JSON.stringify(await docSnapshot()) === docAfterSetup, '按组/按立方体框选套索均不修改模型文档');
ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b5-9-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b5-9-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);