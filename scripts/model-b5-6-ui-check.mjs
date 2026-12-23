/* ModelStudio B5-6 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：拖拽多选/节点悬停折叠组 500ms 自动展开、离开悬停区取消计时、松手前不移动节点、
 *       展开后继续拖入组并一次撤销（B5-3 多选拖放回归保持通过）；截图 out/model-b5-6.png。
 * 用法：node scripts/model-b5-6-ui-check.mjs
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
const cubeByName = (doc, name) => doc.elements.find((e) => e.name === name);
const groupsInfo = () => page.evaluate(() => {
  const d = window.__modelHost.doc();
  const visit = (list, parent = null, depth = 0, out = []) => {
    for (const x of list || []) {
      if (x && typeof x === 'object' && Array.isArray(x.children)) {
        out.push({ uuid: x.uuid, name: x.name, parent, depth, children: x.children.map((c) => (typeof c === 'string' ? c : c.uuid)), isOpen: x.isOpen !== false });
        visit(x.children, x.uuid, depth + 1, out);
      }
    }
    return out;
  };
  return visit(d.outliner);
});
const visibleRowNames = () => page.$$eval('.model-tree .mc-name, .model-tree .mg-name', (els) => els.map((e) => e.textContent));
const fireTreeDrag = (name, type, yFrac = 0.5) => page.evaluate(({ name, type, yFrac }) => {
  const cubes = [...document.querySelectorAll('.model-cube')];
  const groups = [...document.querySelectorAll('.model-group')];
  let row = cubes.find((r) => r.querySelector('.mc-name')?.textContent === name)
    || groups.find((r) => r.querySelector('.mg-name')?.textContent === name);
  if (!row) throw new Error('row not found: ' + name);
  const rect = row.getBoundingClientRect();
  const clientY = rect.top + rect.height * yFrac;
  const dt = window.__treeDt || (window.__treeDt = new DataTransfer());
  row.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: rect.left + 28, clientY }));
  return { top: rect.top, height: rect.height, clientY };
}, { name, type, yFrac });
const undoKey = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await sleep(200);
};

/* ── 0) 构造：crystal 放进 group 后折叠 ── */
let d = await docSnapshot();
const baseC = cubeByName(d, 'base'), crystalC = cubeByName(d, 'crystal');
ok(baseC && crystalC, '初始模型含 base / crystal');
const groupUuid = await page.evaluate(() => window.__modelHost.addGroup(null));
await sleep(140);
ok(!!groupUuid, '新建测试组');
ok(await host('moveNode', crystalC.uuid, groupUuid, null), '把 crystal 移入测试组');
await sleep(160);
await host('patchGroup', groupUuid, { isOpen: false });
await sleep(180);
let gs = await groupsInfo();
let g0 = gs.find((g) => g.uuid === groupUuid);
ok(g0 && g0.isOpen === false && g0.children.includes(crystalC.uuid), '测试组已折叠且包含 crystal');
ok((await visibleRowNames()).includes('base') && (await visibleRowNames()).includes('group') && !(await visibleRowNames()).includes('crystal'), '折叠时大纲只显示 base 与 group，不显示 crystal');

/* ── 1) 悬停不到 500ms 不展开；移出 inside 区域取消计时 ── */
await fireTreeDrag('base', 'dragstart', 0.5);
await fireTreeDrag('group', 'dragenter', 0.5);
await fireTreeDrag('group', 'dragover', 0.5);
await sleep(320);
gs = await groupsInfo();
ok(gs.find((g) => g.uuid === groupUuid).isOpen === false && !(await visibleRowNames()).includes('crystal'), '悬停 320ms（<500ms）折叠组不展开');
await fireTreeDrag('group', 'dragover', 0.08); /* 移到组行上边缘 before 区，取消计时 */
await sleep(380);
gs = await groupsInfo();
ok(gs.find((g) => g.uuid === groupUuid).isOpen === false && !(await visibleRowNames()).includes('crystal'), '移出 inside 区后等待 380ms 仍不展开（计时已取消）');
await fireTreeDrag('base', 'dragend', 0.5);

/* 再验证 dragend 会取消计时：悬停 300ms 后结束拖拽，等待 320ms 不展开 */
await fireTreeDrag('base', 'dragstart', 0.5);
await fireTreeDrag('group', 'dragover', 0.5);
await sleep(300);
await fireTreeDrag('base', 'dragend', 0.5);
await sleep(320);
gs = await groupsInfo();
ok(gs.find((g) => g.uuid === groupUuid).isOpen === false && !(await visibleRowNames()).includes('crystal'), '悬停 300ms 后 dragend 取消计时，组保持折叠');

/* ── 2) 悬停 500ms 自动展开并继续拖入组（松手前不移动节点） ── */
await fireTreeDrag('base', 'dragstart', 0.5);
await fireTreeDrag('group', 'dragenter', 0.5);
await fireTreeDrag('group', 'dragover', 0.5);
await sleep(620);
gs = await groupsInfo();
const gOpen = gs.find((g) => g.uuid === groupUuid);
ok(gOpen && gOpen.isOpen === true, '悬停 620ms 折叠组自动展开（isOpen=true）');
ok((await visibleRowNames()).includes('crystal'), '自动展开后大纲显示组内 crystal');
const rowsDuring = await host('rows');
const baseRow = rowsDuring.find((r) => r.uuid === baseC.uuid);
ok(baseRow && baseRow.parentUuid === null, '自动展开本身不移动拖拽节点（base 仍在根级）');
ok(await page.$eval('.model-group.dragover-inside', (el) => !!el), '自动展开后组行仍保持 dragover-inside 高亮');
await page.screenshot({ path: path.join(outDir, 'model-b5-6.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-6.png')), '截图 out/model-b5-6.png 已写出');
await fireTreeDrag('group', 'drop', 0.5);
await fireTreeDrag('base', 'dragend', 0.5);
await sleep(220);
gs = await groupsInfo();
const gAfter = gs.find((g) => g.uuid === groupUuid);
ok(gAfter && gAfter.children.includes(crystalC.uuid) && gAfter.children.includes(baseC.uuid), '自动展开后 drop 到组内，crystal 与 base 都在组中');
ok((await visibleRowNames()).includes('base') && (await visibleRowNames()).includes('crystal'), '拖入后组保持展开，两行都可见');
const docAfterDrop = await docSnapshot();
ok(!!docAfterDrop.elements.find((e) => e.uuid === baseC.uuid) && !!docAfterDrop.elements.find((e) => e.uuid === crystalC.uuid), '拖放后两个立方体仍存在（仅改大纲）');

/* ── 3) 撤销一步：drop 的移动回退，自动展开保持（isOpen 视图状态不入撤销栈） ── */
await undoKey();
gs = await groupsInfo();
const gUndo = gs.find((g) => g.uuid === groupUuid);
const baseUndoRow = (await host('rows')).find((r) => r.uuid === baseC.uuid);
ok(baseUndoRow && baseUndoRow.parentUuid === null, '一次撤销把 base 移回根级（drop 只占一步撤销）');
ok(gUndo && gUndo.isOpen === true && gUndo.children.includes(crystalC.uuid), '撤销后组仍展开且 crystal 留在组内');
ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b5-6-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b5-6-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);