/* ModelStudio B5-1 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：大纲组树（新建组 / 改名 / 拖入组改父子 / 组内排序 / 拖回根 / 折叠 / 显隐 / 锁定 / 不导出）、
 *       组属性面板、多选（Shift 点选）、Ctrl+C/V/D/G、Delete 守卫、旋转/缩放工具轴与画布拖拽、撤销、
 *       枢轴金点手柄相机平面拖拽、网格缓存；截图 out/model-b5.png。
 * 用法：node scripts/model-b5-ui-check.mjs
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

const host = (fn, ...args) => page.evaluate((f, a) => {
  const h = window.__modelHost;
  return h[f](...a);
}, fn, args);
const docSnapshot = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__modelHost.doc())));
const groupsInfo = () => page.evaluate(() => {
  const h = window.__modelHost;
  const d = h.doc();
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
const waitDoc = (expr, timeout = 30000) => page.waitForFunction(expr, { timeout });

const clickTreeCube = async (name, modifiers = []) => {
  const box = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.model-cube')].find((r) => r.querySelector('.mc-name')?.textContent === n);
    if (!row) return null;
    const btn = row.querySelector('.mc-pick');
    btn.scrollIntoView({ block: 'center' });
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  ok(!!box, `找到左轨立方体行 ${name}`);
  for (const k of modifiers) await page.keyboard.down(k);
  await page.mouse.click(box.x, box.y);
  for (const k of modifiers.slice().reverse()) await page.keyboard.up(k);
  await sleep(120);
};
const clickGroupRow = async (name) => {
  const found = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.model-group')].find((r) => r.querySelector('.mg-name')?.textContent === n);
    if (!row) return false;
    row.querySelector('.mg-pick').click();
    return true;
  }, name);
  ok(found, `选中组 ${name}`);
  await sleep(120);
};
const clickTool = async (titlePrefix) => {
  const found = await page.evaluate((tp) => {
    const btn = [...document.querySelectorAll('.model-tools .area-icon')].find((b) => (b.getAttribute('title') || '').startsWith(tp));
    if (!btn) return false;
    btn.click();
    return true;
  }, titlePrefix);
  ok(found, `点击工具「${titlePrefix}…」`);
  await sleep(100);
};
/* 合成 DragEvent 走真实 React dragstart/over/drop 路径（headless 原生 HTML5 拖放不可靠） */
const dragTree = async ({ srcName, dstSelector, dstName = null, pos = 'inside' }) => {
  await page.evaluate(({ srcName, dstSelector, dstName, pos }) => {
    const srcRow = [...document.querySelectorAll('.model-cube')].find((r) => r.querySelector('.mc-name')?.textContent === srcName);
    if (!srcRow) throw new Error('source row missing: ' + srcName);
    let dstRow;
    if (dstSelector === '.model-group') dstRow = [...document.querySelectorAll('.model-group')].find((r) => r.querySelector('.mg-name')?.textContent === dstName);
    else if (dstSelector === '.model-cube') dstRow = [...document.querySelectorAll('.model-cube')].find((r) => r.querySelector('.mc-name')?.textContent === dstName);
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
  await sleep(160);
};
const undoKey = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await sleep(160);
};

/* ── 1) 初始树与新建组 ── */
ok(await page.$('.model-tree') !== null, '左轨大纲树容器存在');
ok((await page.$$eval('.model-cube', (e) => e.length)) === 2, '初始 2 个立方体行');
ok(await page.$('.model-addgroup') !== null, '有新建组按钮 .model-addgroup');
await page.click('.model-addgroup');
await waitDoc('window.__modelHost.rows().some((r) => r.type === "group")');
ok((await page.$$eval('.model-group', (e) => e.length)) === 1, '点击新建组 → 出现 1 个组行');
ok(await page.$('.model-group.on') !== null, '新组自动选中（.model-group.on）');
let gs = await groupsInfo();
const shellId = gs[0].uuid;
ok(gs[0].name === 'group', '新组默认名 group');
ok((await page.$eval('.model-gname', (el) => el.value)) === 'group', '右栏显示组属性面板（组名输入框）');
ok(await page.$('.model-pivot') !== null, '枢轴金点手柄存在');

/* 组改名（真实输入 + 合并撤销） */
await page.click('.model-gname');
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
await page.keyboard.type('shell');
await page.evaluate(() => document.activeElement?.blur());
await sleep(160);
ok((await groupsInfo())[0].name === 'shell', '组名输入改为 shell');
ok((await page.$eval('.model-group .mg-name', (el) => el.textContent)) === 'shell', '树行同步显示 shell');

/* 组 origin 默认经 host 设为 [8,8,8]，检查右栏数值字段 */
await host('patchGroup', shellId, { origin: [8, 8, 8] });
await sleep(120);
const gVals = await page.$$eval('.model-edit .model-xyz .nf .v', (els) => els.map((e) => e.textContent));
ok(gVals.slice(0, 3).join(',') === '8.00,8.00,8.00', `组面板 origin 字段显示 8,8,8（实际 ${gVals.slice(0, 3).join(',')}）`);

/* ── 2) 拖放：立方体拖入组中间 → 改父子；组内排序；拖回根 ── */
await dragTree({ srcName: 'base', dstSelector: '.model-group', dstName: 'shell', pos: 'inside' });
gs = await groupsInfo();
ok(gs[0].children.length === 1 && gs[0].children[0] === (await page.evaluate(() => window.__modelHost.doc().elements.find((e) => e.name === 'base').uuid)), '拖 base 到组行中间 → 成为 shell 子节点');
let rows = await host('rows');
ok(rows.find((r) => r.name === 'base' && r.type === 'cube').depth === 1, 'base 树深度变 1');
await dragTree({ srcName: 'crystal', dstSelector: '.model-group', dstName: 'shell', pos: 'inside' });
gs = await groupsInfo();
ok(gs[0].children.length === 2, '拖 crystal 进组 → shell 有 2 个子节点');
rows = await host('rows');
ok(rows.filter((r) => r.type === 'cube' && r.depth === 1).length === 2, '两个立方体都在 depth=1');
ok((await page.$$eval('.model-rootdrop', (e) => e.length)) === 1, '有拖到根级落点条');

await dragTree({ srcName: 'base', dstSelector: '.model-cube', dstName: 'crystal', pos: 'after' });
let order = await page.evaluate((gid) => {
  const h = window.__modelHost; const d = h.doc();
  const f = (list) => list.flatMap((x) => (x && x.children ? f(x.children) : [x]));
  const g = d.outliner.find((x) => x && x.uuid === gid);
  return g.children.map((u) => d.elements.find((e) => e.uuid === u)?.name);
}, shellId);
ok(order.join(',') === 'crystal,base', `组内拖到 crystal 下方 → 子序 crystal,base（实际 ${order.join(',')}）`);
await undoKey();
order = await page.evaluate((gid) => {
  const h = window.__modelHost; const d = h.doc();
  const g = d.outliner.find((x) => x && x.uuid === gid);
  return g.children.map((u) => d.elements.find((e) => e.uuid === u)?.name);
}, shellId);
ok(order.join(',') === 'base,crystal', '撤销恢复组内顺序 base,crystal');

await dragTree({ srcName: 'base', dstSelector: '.model-rootdrop' });
rows = await host('rows');
ok(rows.find((r) => r.name === 'base' && r.type === 'cube').depth === 0 && rows.find((r) => r.name === 'base').parentUuid === null, '拖到根级落点条 → base 回到根');
await undoKey();
rows = await host('rows');
ok(rows.find((r) => r.name === 'base' && r.type === 'cube').depth === 1, '撤销恢复 base 在组内');

/* 折叠 / 展开（不产生撤销步骤） */
await page.click('.model-group .mg-caret');
await sleep(120);
ok((await page.$$eval('.model-cube', (e) => e.length)) === 0 && (await page.$$eval('.model-group', (e) => e.length)) === 1, '折叠组后子立方体行隐藏');
await page.click('.model-group .mg-caret');
await sleep(120);
ok((await page.$$eval('.model-cube', (e) => e.length)) === 2, '展开组后子行恢复');

/* ── 3) 显隐 / 锁定 / 导出开关 ── */
await clickGroupRow('shell');
await page.click('.model-group .mg-eye');
await sleep(160);
ok((await host('meshInfo')).quads === 0, '组隐藏（visibility=false）→ 网格 0 面（继承生效）');
ok((await page.$$eval('.model-cube.is-hidden', (e) => e.length)) === 2, '组内两行标记 is-hidden');
ok(await page.$('.model-group .mg-eye.off') !== null, '眼睛图标切到 off');
await page.click('.model-group .mg-eye');
await sleep(160);
ok((await host('meshInfo')).quads === 12, '组恢复显示 → 12 面');

await clickGroupRow('shell');
await page.click('.model-group .mg-lock');
await sleep(120);
ok((await host('rows')).filter((r) => r.type === 'cube').every((r) => r.locked), '组锁定 → 子立方体有效 locked 继承');
await page.keyboard.press('Delete');
await sleep(150);
ok((await host('doc')).elements.length === 2 && (await groupsInfo()).length === 1, '锁定组按 Delete 被拦截（元素/组仍在）');
await page.click('.model-group .mg-lock');
await sleep(120);
ok(!(await host('rows')).some((r) => r.locked), '解锁后无 locked 继承');

await clickGroupRow('shell');
await page.click('.model-group .mg-export');
await sleep(120);
ok((await groupsInfo())[0].raw.export === false, '导出开关关闭 → 组 export=false');
ok(await page.$('.model-group .mg-export.off') !== null, '导出图标 off 样式');
const bbExp = await host('exportBbText');
ok(/"export":\s*false/.test(bbExp), '.bbmodel 导出写入组 export:false');
await page.click('.model-group .mg-export');
await sleep(120);
ok((await groupsInfo())[0].raw.export !== false, '再次点击恢复 export=true');

/* 组面板旋转字段 + 子组按钮 */
await host('patchGroup', shellId, { rotation: [0, 30, 0] });
await sleep(120);
const gVals2 = await page.$$eval('.model-edit .model-xyz .nf .v', (els) => els.map((e) => e.textContent));
ok(gVals2.slice(3, 6).join(',') === '0.0,30.0,0.0', `组 rotation 字段显示 0,30,0（实际 ${gVals2.slice(3, 6).join(',')}）`);
await host('patchGroup', shellId, { rotation: [0, 0, 0] });
await sleep(100);

/* ── 4) 枢轴金点手柄拖拽（相机平面）+ 撤销 ── */
await clickGroupRow('shell');
await sleep(140);
const pivotInfo = await page.evaluate(() => {
  const el = document.querySelector('.model-pivot');
  const r = el.getBoundingClientRect();
  const c = document.querySelector('.model-stage > canvas').getBoundingClientRect();
  return {
    display: getComputedStyle(el).display, cx: r.left + r.width / 2, cy: r.top + r.height / 2,
    left: parseFloat(el.style.left), top: parseFloat(el.style.top), screen: window.__modelHost.pivotScreen(),
    canvasLeft: c.left, canvasTop: c.top,
  };
});
ok(pivotInfo.display !== 'none' && pivotInfo.screen, '选中组后枢轴金点可见');
ok(Math.abs(pivotInfo.left - pivotInfo.screen.x) < 1.5 && Math.abs(pivotInfo.top - pivotInfo.screen.y) < 1.5, `金点位置 = 枢轴投影（${pivotInfo.left.toFixed(1)},${pivotInfo.top.toFixed(1)}）`);
const originBefore = (await groupsInfo())[0].raw.origin.slice();
await page.mouse.move(pivotInfo.cx, pivotInfo.cy);
await page.mouse.down();
await page.mouse.move(pivotInfo.cx + 24, pivotInfo.cy + 10, { steps: 5 });
await page.mouse.move(pivotInfo.cx + 46, pivotInfo.cy + 18, { steps: 5 });
await page.mouse.up();
await sleep(180);
const originAfter = (await groupsInfo())[0].raw.origin;
ok(Math.hypot(originAfter[0] - originBefore[0], originAfter[1] - originBefore[1], originAfter[2] - originBefore[2]) > 0.5, `拖金点改变组 origin（${originBefore.map((v) => v.toFixed(2))} → ${originAfter.map((v) => v.toFixed(2))}）`);
await undoKey();
const originUndo = (await groupsInfo())[0].raw.origin;
ok(JSON.stringify(originUndo) === JSON.stringify(originBefore), '撤销恢复组 origin');

/* ── 5) 旋转 / 缩放工具（画布真拖拽 + 轴选择 + Shift 吸附）── */
await host('patchGroup', shellId, { origin: [0, 0, 0], rotation: [0, 0, 0] });
await sleep(100);
await clickTreeCube('base');
await clickTool('旋转工具');
ok((await host('tool')) === 'rotate', '工具切到 rotate');
ok((await page.$$eval('.model-axisbtn', (e) => e.length)) === 3, '旋转工具显示 X/Y/Z 轴按钮');
ok((await page.$eval('.model-axisbtn.on', (e) => e.textContent)) === 'Y', '默认旋转轴 Y');
const canvasBox = await page.$eval('.model-stage > canvas', (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
const surf = await page.evaluate(() => window.__modelHost.project([8, 8, 16]));
const baseRotBefore = await page.evaluate(() => window.__modelHost.doc().elements.find((e) => e.name === 'base').rotation.slice());
await page.mouse.move(canvasBox.x + surf.x, canvasBox.y + surf.y);
await page.mouse.down();
await page.mouse.move(canvasBox.x + surf.x + 40, canvasBox.y + surf.y, { steps: 4 });
await page.mouse.move(canvasBox.x + surf.x + 80, canvasBox.y + surf.y, { steps: 6 });
await page.mouse.up();
await sleep(180);
const baseRotAfter = await page.evaluate(() => window.__modelHost.doc().elements.find((e) => e.name === 'base').rotation.slice());
ok(Math.abs(baseRotAfter[1] - baseRotBefore[1]) > 5, `画布左右拖旋转 Y（${baseRotBefore[1]} → ${baseRotAfter[1].toFixed(2)}°）`);
ok(Math.abs(baseRotAfter[0] - baseRotBefore[0]) < 1e-6 && Math.abs(baseRotAfter[2] - baseRotBefore[2]) < 1e-6, '旋转只影响所选 Y 轴');
await undoKey();
const rotUndo = await page.evaluate(() => window.__modelHost.doc().elements.find((e) => e.name === 'base').rotation.slice());
ok(JSON.stringify(rotUndo) === JSON.stringify(baseRotBefore), '撤销恢复旋转');
/* 切轴 X 并用 Shift 吸附 */
await page.evaluate(() => { const b = [...document.querySelectorAll('.model-axisbtn')].find((x) => x.textContent === 'X'); b.click(); });
await sleep(80);
ok((await host('axis')) === 'x', '轴按钮切到 X');
await page.mouse.move(canvasBox.x + surf.x, canvasBox.y + surf.y);
await page.mouse.down();
await page.keyboard.down('Shift');
await page.mouse.move(canvasBox.x + surf.x + 53, canvasBox.y + surf.y, { steps: 6 });
await page.mouse.up();
await page.keyboard.up('Shift');
await sleep(180);
const rotSnap = await page.evaluate(() => window.__modelHost.doc().elements.find((e) => e.name === 'base').rotation.slice());
ok(Math.abs(rotSnap[0] % 15) < 1e-6 && rotSnap[0] !== 0, `Shift 旋转 15° 吸附（X=${rotSnap[0]}）`);
await undoKey();

await clickTreeCube('base');
await clickTool('缩放工具');
ok((await host('tool')) === 'scale', '工具切到 scale');
ok((await page.$$eval('.model-axisbtn.on', (e) => e.length)) === 1, '缩放工具保持单一轴按钮激活');
await page.evaluate(() => { const b = [...document.querySelectorAll('.model-axisbtn')].find((x) => x.textContent === 'Y'); b.click(); });
await sleep(80);
const spanY0 = await page.evaluate(() => { const c = window.__modelHost.doc().elements.find((e) => e.name === 'base'); return Math.abs(c.to[1] - c.from[1]); });
await page.mouse.move(canvasBox.x + surf.x, canvasBox.y + surf.y);
await page.mouse.down();
await page.mouse.move(canvasBox.x + surf.x + 35, canvasBox.y + surf.y, { steps: 4 });
await page.mouse.move(canvasBox.x + surf.x + 72, canvasBox.y + surf.y, { steps: 6 });
await page.mouse.up();
await sleep(180);
const spanY1 = await page.evaluate(() => { const c = window.__modelHost.doc().elements.find((e) => e.name === 'base'); return Math.abs(c.to[1] - c.from[1]); });
ok(Math.abs(spanY1 / spanY0 - 1.6) < 0.05, `画布拖缩放 Y ×≈1.6（${spanY0} → ${spanY1.toFixed(2)}）`);
await undoKey();
const spanUndo = await page.evaluate(() => { const c = window.__modelHost.doc().elements.find((e) => e.name === 'base'); return Math.abs(c.to[1] - c.from[1]); });
ok(Math.abs(spanUndo - spanY0) < 1e-6, '撤销恢复缩放');
await clickTool('选择工具');

/* ── 6) 多选 + Ctrl+C/V + Ctrl+G + 撤销 ── */
await clickTreeCube('base');
await clickTreeCube('crystal', ['Shift']);
await waitDoc('window.__modelHost.selection().cubes.length === 2');
let selection = await host('selection');
ok(selection.cubes.length === 2 && selection.sel === (await page.evaluate(() => window.__modelHost.doc().elements.find((e) => e.name === 'crystal').uuid)), `Shift 点选多选 2 个立方体（current=${selection.cubes.length}）`);
ok((await page.$$eval('.model-cube.on', (e) => e.length)) === 2, '树行两行同时高亮 .model-cube.on');
ok((await page.$$eval('.model-multilist .model-multirow', (e) => e.length)) === 2, '右栏出现多选列表 2 项');
ok((await page.$eval('.model-edit', (el) => el.textContent)).includes('多选'), '右栏显示「多选」面板');

const builds0 = await host('meshBuilds');
/* 切换选择应复用同一 doc 的网格缓存：重建次数不增加 */
await clickTreeCube('base');
await clickTreeCube('crystal', ['Shift']);
const builds1 = await host('meshBuilds');
ok(builds1.builds === builds0.builds, `同 doc 切换多选不重建网格（cache builds ${builds0.builds} → ${builds1.builds}）`);

await page.keyboard.down('Control'); await page.keyboard.press('c'); await page.keyboard.up('Control');
await sleep(100);
await page.keyboard.down('Control'); await page.keyboard.press('v'); await page.keyboard.up('Control');
await sleep(200);
let d = await docSnapshot();
ok(d.elements.length === 4, 'Ctrl+C / Ctrl+V 粘贴出 2 个立方体（共 4）');
ok(d.elements.some((e) => e.name === 'base_copy') && d.elements.some((e) => e.name === 'crystal_copy'), '粘贴副本命名 base_copy / crystal_copy');
selection = await host('selection');
ok(selection.cubes.length === 2, '粘贴后选中新副本 2 个');
ok(!!selection.cubes.find((u) => d.elements.find((e) => e.uuid === u)?.name === 'base_copy'), '选中的是副本而非原件');
await undoKey();
ok((await docSnapshot()).elements.length === 2, '撤销粘贴恢复 2 个元素');

/* Ctrl+D 原位克隆 */
await clickTreeCube('base');
await page.keyboard.down('Control'); await page.keyboard.press('d'); await page.keyboard.up('Control');
await sleep(180);
d = await docSnapshot();
ok(d.elements.length === 3 && d.elements.some((e) => e.name === 'base_copy'), 'Ctrl+D 克隆当前立方体 base_copy');
await undoKey();
ok((await docSnapshot()).elements.length === 2, '撤销克隆');

/* Ctrl+G 编组（同父 → 嵌套到 shell 里） */
await clickTreeCube('base');
await clickTreeCube('crystal', ['Shift']);
await waitDoc('window.__modelHost.selection().cubes.length === 2');
await page.keyboard.down('Control'); await page.keyboard.press('g'); await page.keyboard.up('Control');
await sleep(200);
await waitDoc('window.__modelHost.rows().filter((r) => r.type === "group").length === 2');
gs = await groupsInfo();
ok(gs.length === 2, 'Ctrl+G 把选中立方体编成新组（2 个组）');
const inner = gs.find((g) => g.uuid !== shellId);
ok(inner.parent === shellId && inner.children.length === 2 && inner.depth === 1, '新组嵌套在 shell 内（depth=1，2 子立方体）');
ok((await host('selection')).group === inner.uuid, '编组后自动选中新组');
rows = await host('rows');
ok(rows.filter((r) => r.type === 'cube' && r.depth === 2).length === 2, '树行缩进 depth=2');
/* Shift 多选 + Delete 删除守卫：先锁定 inner 再尝试 Delete */
await page.click('.model-group.on .mg-lock');
await sleep(100);
await page.keyboard.press('Delete');
await sleep(140);
ok((await docSnapshot()).elements.length === 2 && (await groupsInfo()).length === 2, '锁定嵌套组时 Delete 被拦截');
await page.click('.model-group.on .mg-lock');
await sleep(100);
/* 解锁、锁定、Ctrl+G 编组各一步撤销（Delete 被拦截不入栈）：撤销 3 次回到 shell 两子节点 */
await undoKey();
await undoKey();
await undoKey();
gs = await groupsInfo();
ok(gs.length === 1 && gs[0].children.length === 2, '撤销解锁 + 锁定 + Ctrl+G 恢复 shell 两子节点');

/* 嵌套组按钮：选中 shell → 右栏「子组」 */
await clickGroupRow('shell');
await page.click('.model-addsub');
await sleep(180);
gs = await groupsInfo();
ok(gs.length === 2 && gs.some((g) => g.parent === shellId && g.children.length === 0), '组面板「子组」按钮创建空子组');
await undoKey();
ok((await groupsInfo()).length === 1, '撤销空子组');

/* ── 7) 单立方体枢轴 / 空模型 / 截图 ── */
await clickGroupRow('shell');
await page.evaluate(() => window.__modelHost.patchGroup(window.__modelHost.selection().group, { origin: [8, 8, 8] }));
await sleep(140);
const groupPivot = await page.evaluate(() => window.__modelHost.pivotScreen());
ok(groupPivot && Number.isFinite(groupPivot.x) && Number.isFinite(groupPivot.y), '组选中扇轴投影有效');
/* 截图：保留展开的组树 + 选中组 + 组属性面板 */
await page.screenshot({ path: path.join(outDir, 'model-b5.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5.png')), '截图 out/model-b5.png 已写出');

ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join(' | ')}）`);
await browser.close();
srv.close();
if (fails.length) {
  console.error(`\nmodel-b5-ui-check: ${fails.length} 项失败`);
  fails.forEach((f) => console.error(' - ' + f));
  process.exit(1);
}
console.log('\nmodel-b5-ui-check: 全部通过');
