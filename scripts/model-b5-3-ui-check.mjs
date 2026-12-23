/* ModelStudio B5-3 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：大纲行内双击改名（Enter 提交 / Esc 取消 / 撤销）、立方体/组/根右键菜单（重命名、子组、复制、粘贴、Esc 关闭）、
 *       多选立方体整体拖放（进入组 / 相对排序，保持顺序且一次撤销）、截图 out/model-b5-3.png。
 * 用法：node scripts/model-b5-3-ui-check.mjs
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
const selection = () => host('selection');
const rows = () => host('rows');
const docSnapshot = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__modelHost.doc())));
const groupsInfo = () => page.evaluate(() => {
  const d = window.__modelHost.doc();
  const visit = (list, parent = null, depth = 0, out = []) => {
    for (const x of list || []) {
      if (x && typeof x === 'object' && Array.isArray(x.children)) {
        out.push({ uuid: x.uuid, name: x.name, parent, depth, children: x.children.map((c) => (typeof c === 'string' ? c : c.uuid)), raw: x });
        visit(x.children, x.uuid, depth + 1, out);
      }
    }
    return out;
  };
  return visit(d.outliner);
});
const undoKey = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await sleep(180);
};
const labelPoint = async (selector, text) => page.evaluate(({ selector, text }) => {
  const row = [...document.querySelectorAll(selector)].find((el) => el.textContent.trim() === text);
  if (!row) return null;
  row.scrollIntoView({ block: 'center' });
  const r = row.getBoundingClientRect();
  return { x: r.left + Math.min(r.width - 8, Math.max(8, r.width * 0.35)), y: r.top + r.height / 2 };
}, { selector, text });
const clickTreeCube = async (name, modifiers = []) => {
  const box = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.model-cube')].find((r) => r.querySelector('.mc-name')?.textContent === n);
    if (!row) return null;
    const btn = row.querySelector('.mc-pick');
    btn.scrollIntoView({ block: 'center' });
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  ok(!!box, `找到立方体行 ${name}`);
  for (const k of modifiers) await page.keyboard.down(k);
  await page.mouse.click(box.x, box.y);
  for (const k of modifiers.slice().reverse()) await page.keyboard.up(k);
  await sleep(140);
};
const clickGroupRow = async (name) => {
  const found = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.model-group')].find((r) => r.querySelector('.mg-name')?.textContent === n);
    if (!row) return false;
    row.querySelector('.mg-pick').click();
    return true;
  }, name);
  ok(found, `选中组 ${name}`);
  await sleep(140);
};
const dblClickName = async (kind, text) => {
  const box = await labelPoint(kind === 'group' ? '.model-group .mg-name' : '.model-cube .mc-name', text);
  ok(!!box, `找到可双击的${kind === 'group' ? '组' : '立方体'}名 ${text}`);
  await page.mouse.click(box.x, box.y, { clickCount: 2, delay: 25 });
  await sleep(160);
};
const rightClickName = async (kind, text) => {
  const box = await labelPoint(kind === 'group' ? '.model-group .mg-name' : '.model-cube .mc-name', text);
  ok(!!box, `找到可右键的${kind === 'group' ? '组' : '立方体'}名 ${text}`);
  await page.mouse.click(box.x, box.y, { button: 'right' });
  await sleep(160);
};
const ctxItems = () => page.$$eval('.model-ctxmenu .model-ctxitem', (els) => els.map((e) => ({ label: e.textContent.trim(), disabled: e.disabled })));
const clickCtxItem = async (label) => {
  const found = await page.evaluate((l) => {
    const b = [...document.querySelectorAll('.model-ctxmenu .model-ctxitem')].find((x) => x.textContent.trim() === l);
    if (!b || b.disabled) return false;
    b.click();
    return true;
  }, label);
  ok(found, `点击右键菜单项「${label}」`);
  await sleep(170);
};
const dragTree = async ({ srcName, dstSelector, dstName = null, pos = 'inside' }) => {
  await page.evaluate(({ srcName, dstSelector, dstName, pos }) => {
    const srcRow = [...document.querySelectorAll('.model-cube')].find((r) => r.querySelector('.mc-name')?.textContent === srcName);
    if (!srcRow) throw new Error('source row missing: ' + srcName);
    let dstRow;
    if (dstSelector === '.model-group') dstRow = [...document.querySelectorAll('.model-group')].find((r) => r.querySelector('.mg-name')?.textContent === dstName);
    else dstRow = document.querySelector(dstSelector);
    if (!dstRow) throw new Error('drop target missing: ' + dstSelector + '/' + dstName);
    const dt = new DataTransfer();
    srcRow.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const rect = dstRow.getBoundingClientRect();
    const y = pos === 'inside' ? rect.top + rect.height * 0.5 : pos === 'before' ? rect.top + 1 : rect.bottom - 1;
    const init = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: rect.left + 30, clientY: y };
    dstRow.dispatchEvent(new DragEvent('dragenter', init));
    dstRow.dispatchEvent(new DragEvent('dragover', init));
    dstRow.dispatchEvent(new DragEvent('drop', init));
    srcRow.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, { srcName, dstSelector, dstName, pos });
  await sleep(180);
};

/* ── 1) 行内双击改名：立方体 Enter 提交 / Esc 取消 / 撤销 ── */
await dblClickName('cube', 'base');
ok(await page.$('.mt-rename') !== null, '双击立方体名进入行内重命名');
let ren = await page.$eval('.mt-rename', (el) => ({ value: el.value, focused: document.activeElement === el }));
ok(ren.value === 'base' && ren.focused, '行内输入框初始化为原名并自动聚焦');
await page.keyboard.type('base_renamed');
await page.keyboard.press('Enter');
await sleep(180);
let d = await docSnapshot();
ok(d.elements.some((e) => e.name === 'base_renamed') && !d.elements.some((e) => e.name === 'base'), 'Enter 提交行内改名（base → base_renamed）');
ok((await page.$('.mt-rename')) === null, '提交后输入框关闭');
await undoKey();
d = await docSnapshot();
ok(d.elements.some((e) => e.name === 'base') && !d.elements.some((e) => e.name === 'base_renamed'), '撤销恢复原名 base');

await dblClickName('cube', 'crystal');
ok(await page.$('.mt-rename') !== null, '双击 crystal 进入行内重命名');
await page.keyboard.type('tmp_name');
await page.keyboard.press('Escape');
await sleep(160);
d = await docSnapshot();
ok((await page.$('.mt-rename')) === null && d.elements.some((e) => e.name === 'crystal') && !d.elements.some((e) => e.name === 'tmp_name'), 'Esc 取消行内改名，不改文档');
ok((await selection()).cubes.length >= 1, 'Esc 只关闭输入框，不清空选择');

/* ── 2) 立方体右键菜单 ── */
await rightClickName('cube', 'base');
ok(await page.$('.model-ctxmenu') !== null, '右键立方体弹出右键菜单');
let items = await ctxItems();
ok(['重命名', '复制', '克隆', '删除'].every((x) => items.some((i) => i.label === x)), `立方体菜单项完整（${items.map((i) => i.label).join(' / ')}）`);
await clickCtxItem('重命名');
ok(await page.$('.mt-rename') !== null, '右键「重命名」进入行内编辑');
await page.keyboard.type('base_ctx');
await page.keyboard.press('Enter');
await sleep(180);
d = await docSnapshot();
ok(d.elements.some((e) => e.name === 'base_ctx'), '右键菜单改名生效（base → base_ctx）');
await undoKey();
ok((await docSnapshot()).elements.some((e) => e.name === 'base'), '撤销右键改名');
await rightClickName('cube', 'crystal');
ok(await page.$('.model-ctxmenu') !== null, '再次打开右键菜单用于 Esc 测试');
const selBeforeEsc = JSON.stringify(await selection());
await page.keyboard.press('Escape');
await sleep(140);
ok((await page.$('.model-ctxmenu')) === null, 'Esc 关闭右键菜单');
ok(JSON.stringify(await selection()) === selBeforeEsc, 'Esc 关闭菜单不改变选择');

/* ── 3) 组：新建 → 右键子组 / 复制 → 根级粘贴 → 行内改名 ── */
await page.click('.model-addgroup');
await sleep(180);
ok((await groupsInfo()).length === 1 && (await groupsInfo())[0].name === 'group', '新建组 group');
await rightClickName('group', 'group');
items = await ctxItems();
ok(['重命名', '新建子组', '复制', '克隆', '折叠', '删除组'].every((x) => items.some((i) => i.label === x)), `组菜单项完整（${items.map((i) => i.label).join(' / ')}）`);
await clickCtxItem('新建子组');
ok((await groupsInfo()).length === 2 && (await groupsInfo()).some((g) => g.children.length === 0), '右键「新建子组」创建空子组');
await undoKey();
ok((await groupsInfo()).length === 1, '撤销移除空子组');
await rightClickName('group', 'group');
await clickCtxItem('复制');
await page.evaluate(() => {
  const tree = document.querySelector('.model-tree');
  const r = tree.getBoundingClientRect();
  tree.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.bottom - 14 }));
});
await sleep(160);
ok(await page.$('.model-ctxmenu') !== null, '空白大纲区右键弹出根级菜单');
items = await ctxItems();
ok(items.some((i) => i.label === '新建立方体') && items.some((i) => i.label === '新建组'), '根级菜单含 新建立方体 / 新建组');
const pasteItem = items.find((i) => i.label === '粘贴');
ok(pasteItem && !pasteItem.disabled, '复制组后根级菜单「粘贴」可用');
await clickCtxItem('粘贴');
ok((await groupsInfo()).length === 2, '根级粘贴组副本（2 个组）');
await undoKey();
ok((await groupsInfo()).length === 1, '撤销根级粘贴恢复 1 个组');

await dblClickName('group', 'group');
ok(await page.$('.mt-rename') !== null, '双击组名进入行内重命名');
await page.keyboard.type('shell');
await page.keyboard.press('Enter');
await sleep(180);
ok((await groupsInfo()).length === 1 && (await groupsInfo())[0].name === 'shell', '组行内改名 group → shell');
const shellId = (await groupsInfo())[0].uuid;

/* ── 4) 多选立方体整体拖放：进入组 + 相对排序（一次撤销） ── */
await clickTreeCube('base');
await clickTreeCube('crystal', ['Control']);
ok((await selection()).cubes.length === 2, '真实 Ctrl 点选 base + crystal（多选 2）');
await dragTree({ srcName: 'base', dstSelector: '.model-group', dstName: 'shell', pos: 'inside' });
let gs = await groupsInfo();
let grpRow = gs.find((g) => g.uuid === shellId);
const baseId = (await docSnapshot()).elements.find((e) => e.name === 'base').uuid;
const crystalId = (await docSnapshot()).elements.find((e) => e.name === 'crystal').uuid;
ok(grpRow && grpRow.children.length === 2 && grpRow.children[0] === baseId && grpRow.children[1] === crystalId,
  `多选整体拖入组 shell，保持 [base, crystal] 顺序（实际 ${grpRow?.children?.length}）`);
let allRows = await rows();
ok(allRows.filter((r) => ['base', 'crystal'].includes(r.name)).every((r) => r.depth === 1 && r.parentUuid === shellId), '两立方体树 depth=1 且父组为 shell');
await undoKey();
allRows = await rows();
grpRow = (await groupsInfo()).find((g) => g.uuid === shellId);
ok(grpRow && grpRow.children.length === 0 && allRows.filter((r) => ['base', 'crystal'].includes(r.name)).every((r) => r.depth === 0), '一次撤销把两个立方体一起退回根级（单快照批处理）');

await clickTreeCube('base');
await clickTreeCube('crystal', ['Control']);
ok((await selection()).cubes.length === 2, '重新多选 base + crystal');
await dragTree({ srcName: 'base', dstSelector: '.model-group', dstName: 'shell', pos: 'after' });
allRows = await rows();
const rootNames = allRows.filter((r) => r.depth === 0).map((r) => r.name);
ok(rootNames.join(',') === 'shell,base,crystal', `多选相对排序 after 保持原顺序（实际 ${rootNames.join(',')}）`);
await undoKey();
allRows = await rows();
ok(allRows.filter((r) => r.depth === 0).map((r) => r.name).join(',') === 'base,crystal,shell', '一次撤销恢复相对排序前顺序');

/* ── 5) 截图：多选移入组 → 选中组 → 打开右键菜单 ── */
await clickTreeCube('base');
await clickTreeCube('crystal', ['Control']);
await dragTree({ srcName: 'base', dstSelector: '.model-group', dstName: 'shell', pos: 'inside' });
await clickGroupRow('shell');
await rightClickName('group', 'shell');
ok(await page.$('.model-ctxmenu') !== null, '截屏前组右键菜单可见');
await page.screenshot({ path: path.join(outDir, 'model-b5-3.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-3.png')), '截图 out/model-b5-3.png 已写出');
ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b5-3-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b5-3-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);
