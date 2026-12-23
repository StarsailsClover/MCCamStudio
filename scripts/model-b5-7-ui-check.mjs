/* ModelStudio B5-7 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：大纲 Shift/Ctrl 点多组选择（选中/取消/主选高亮/右侧「多选 N 个组」面板）、点击立方体清空组多选、
 *       多组移动（X 轴直线手柄）与多组旋转（Y 半圆弧）及撤销、多组复制/粘贴、克隆、删除与撤销；
 *       截图 out/model-b5-7.png。
 * 用法：node scripts/model-b5-7-ui-check.mjs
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
const clickGroup = async (name, mods = []) => {
  const box = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.model-group')].find((r) => r.querySelector('.mg-name')?.textContent === n);
    if (!row) return null;
    const btn = row.querySelector('.mg-pick');
    btn.scrollIntoView({ block: 'center' });
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  if (!box) { ok(false, `找到组行 ${name}`); return false; }
  for (const k of mods) await page.keyboard.down(k);
  await page.mouse.click(box.x, box.y);
  for (const k of mods.slice().reverse()) await page.keyboard.up(k);
  await sleep(150);
  return true;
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
const clickTool = async (titlePrefix) => {
  const found = await page.evaluate((tp) => {
    const btn = [...document.querySelectorAll('.model-tools .area-icon')].find((b) => (b.getAttribute('title') || '').startsWith(tp));
    if (!btn) return false;
    btn.click();
    return true;
  }, titlePrefix);
  ok(found, `点击工具「${titlePrefix}…」`);
  await sleep(170);
};
const clickPanelBtn = async (titlePrefix) => {
  const found = await page.evaluate((tp) => {
    const btn = [...document.querySelectorAll('.model-body button')].find((b) => (b.getAttribute('title') || '').startsWith(tp));
    if (!btn || btn.disabled) return false;
    btn.click();
    return true;
  }, titlePrefix);
  ok(found, `点击面板按钮「${titlePrefix}…」`);
  await sleep(180);
};
const undoKey = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await sleep(200);
};
const canvasRect = () => page.$eval('.model-stage > canvas', (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
const groupState = async (uuid) => {
  const rs = await rows();
  const r = rs.find((x) => x.uuid === uuid && x.type === 'group');
  return r ? { origin: r.group.origin.slice(), rotation: r.group.rotation.slice(), name: r.name } : null;
};
const groupCount = async () => (await rows()).filter((r) => r.type === 'group').length;
const dragGizmoAxis = async (axis, px) => {
  const c = await canvasRect();
  const g = await host('gizmoScreen');
  const a = g && g.axes && g.axes[axis];
  if (!a) return false;
  const cx = c.x + g.px + a.dir[0] * a.len * 0.72;
  const cy = c.y + g.py + a.dir[1] * a.len * 0.72;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + a.dir[0] * px * 0.5, cy + a.dir[1] * px * 0.5, { steps: 4 });
  await page.mouse.move(cx + a.dir[0] * px, cy + a.dir[1] * px, { steps: 5 });
  await page.mouse.up();
  await sleep(200);
  return true;
};
const dragGizmoRing = async (axis, px) => {
  const c = await canvasRect();
  const g = await host('gizmoScreen');
  const ring = g && g.rings && g.rings[axis];
  if (!ring || !ring.points || ring.points.length < 5) return false;
  let bestIdx = Math.floor(ring.points.length / 2), bestD = -1;
  for (let i = 2; i < ring.points.length - 2; i++) {
    const p = ring.points[i];
    let md = 1e9;
    for (const other of ['x', 'y', 'z']) {
      if (other === axis || !g.rings[other]) continue;
      for (const q of g.rings[other].points) md = Math.min(md, Math.hypot(p[0] - q[0], p[1] - q[1]));
    }
    if (md > bestD) { bestD = md; bestIdx = i; }
  }
  const i2 = bestIdx >= ring.points.length - 2 ? bestIdx - 2 : bestIdx + 2;
  const p0 = ring.points[bestIdx], p1 = ring.points[i2];
  const dl = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
  const tx = (p1[0] - p0[0]) / dl, ty = (p1[1] - p0[1]) / dl;
  const cx = c.x + p0[0], cy = c.y + p0[1];
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + tx * px * 0.5, cy + ty * px * 0.5, { steps: 4 });
  await page.mouse.move(cx + tx * px, cy + ty * px, { steps: 5 });
  await page.mouse.up();
  await sleep(200);
  return true;
};

/* ── 0) 构造两个组：g1(base) / g2(crystal) ── */
const d0 = await docSnapshot();
const baseC = cubeByName(d0, 'base'), crystalC = cubeByName(d0, 'crystal');
ok(baseC && crystalC, '初始模型含 base / crystal');
const g1 = await page.evaluate(() => window.__modelHost.addGroup(null));
await sleep(140);
const g2 = await page.evaluate(() => window.__modelHost.addGroup(null));
await sleep(140);
ok(!!g1 && !!g2 && g1 !== g2, '新建两个根组 g1 / g2');
ok(await host('moveNode', baseC.uuid, g1, null) && await host('moveNode', crystalC.uuid, g2, null), 'base 放入 g1，crystal 放入 g2');
await sleep(200);
let rs = await rows();
const g1Name = rs.find((r) => r.uuid === g1).name;
const g2Name = rs.find((r) => r.uuid === g2).name;
ok(g1Name && g2Name, `拿到两个组名（${g1Name} / ${g2Name}）`);

/* ── 1) 真实点击 + Ctrl 多选组、切换与主选高亮 ── */
await clickGroup(g1Name);
let sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g1 && sel.group === g1 && sel.cubes.length === 0, '单击 g1 单选组（groups=[g1]）');
await clickGroup(g2Name, ['Control']);
sel = await selection();
ok(sel.groups.length === 2 && sel.groups.includes(g1) && sel.groups.includes(g2), 'Ctrl 点 g2 加入多组选择（2 组）');
ok(sel.group === g2 && sel.cubes.length === 0, 'Ctrl 加选后 g2 为主选，组选与立方体选择互斥');
ok((await page.$$eval('.model-group.on', (els) => els.length)) === 2 && (await page.$$eval('.model-group.primary', (els) => els.length)) === 1, '两行组高亮且仅一行 primary');
const panelText = await page.$eval('.model-body', (el) => el.innerText);
ok(panelText.includes('多选') && panelText.includes('2 个组'), '右侧面板显示「多选 2 个组」');
await clickGroup(g1Name, ['Control']);
sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g2 && sel.cubes.length === 0, '再 Ctrl 点已选 g1 将其从多选中移除，仅留 g2');
await clickGroup(g1Name, ['Shift']);
sel = await selection();
ok(sel.groups.length === 2 && sel.groups.includes(g1) && sel.groups.includes(g2) && sel.group === g1, 'Shift 点 g1 重新加选，主选切到 g1');
await clickCube('base');
sel = await selection();
ok(sel.groups.length === 0 && sel.group === null && sel.cubes.length === 1 && sel.cubes[0] === baseC.uuid, '点击立方体清空组多选并单选该立方体');

/* ── 2) 多组移动：X 轴手柄同时移动两个组 origin + 一次撤销 ── */
await clickGroup(g1Name);
await clickGroup(g2Name, ['Control']);
await clickTool('移动工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display !== 'none'), '多组选中时显示变换手柄');
const g1Before = await groupState(g1), g2Before = await groupState(g2);
const moved = await dragGizmoAxis('x', 32);
ok(moved, '真实鼠标拖 X 轴手柄（多组选中）');
const g1Moved = await groupState(g1), g2Moved = await groupState(g2);
const d1x = g1Moved.origin[0] - g1Before.origin[0], d2x = g2Moved.origin[0] - g2Before.origin[0];
ok(d1x > 0.25 && d2x > 0.25 && Math.abs(d1x - d2x) < 1e-3, `两个组 origin 同步沿 +X 移动（Δ=${d1x.toFixed(2)} / ${d2x.toFixed(2)}）`);
ok(Math.abs(g1Moved.origin[1] - g1Before.origin[1]) < 1e-5 && Math.abs(g2Moved.origin[2] - g2Before.origin[2]) < 1e-5, '多组移动不改非目标轴');
await undoKey();
let g1Undo = await groupState(g1), g2Undo = await groupState(g2);
ok(g1Undo.origin.every((v, i) => Math.abs(v - g1Before.origin[i]) < 1e-6) && g2Undo.origin.every((v, i) => Math.abs(v - g2Before.origin[i]) < 1e-6), '一次撤销恢复两个组 origin');

/* ── 3) 多组旋转：Y 半圆弧同时旋转两个组 + 一次撤销 ── */
await clickTool('旋转工具');
ok(await page.$$eval('.model-gizmo .gizmo-ring', (els) => els.filter((el) => getComputedStyle(el).display !== 'none').length) === 3, '多组选中旋转工具显示 3 条半圆弧');
const rotPromise = await dragGizmoRing('y', 32);
ok(rotPromise, '真实鼠标拖 Y 旋转弧（多组选中）');
const g1Rot = await groupState(g1), g2Rot = await groupState(g2);
const dr1 = g1Rot.rotation[1] - g1Before.rotation[1], dr2 = g2Rot.rotation[1] - g2Before.rotation[1];
ok(Math.abs(dr1) > 5 && Math.abs(dr2) > 5 && Math.abs(dr1 - dr2) < 1e-3, `两个组绕 Y 同步旋转（Δ=${dr1.toFixed(2)}° / ${dr2.toFixed(2)}°）`);
ok(Math.abs(g1Rot.rotation[0] - g1Before.rotation[0]) < 1e-6 && Math.abs(g1Rot.rotation[2] - g1Before.rotation[2]) < 1e-6, '多组 Y 旋转不改 X/Z 欧拉角');
await undoKey();
g1Undo = await groupState(g1); g2Undo = await groupState(g2);
ok(g1Undo.rotation.every((v, i) => Math.abs(v - g1Before.rotation[i]) < 1e-6) && g2Undo.rotation.every((v, i) => Math.abs(v - g2Before.rotation[i]) < 1e-6), '一次撤销恢复两个组旋转');

/* ── 4) 多组复制 / 粘贴 / 克隆 / 删除 ── */
await clickTool('选择工具');
await sleep(150);
await page.screenshot({ path: path.join(outDir, 'model-b5-7.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-7.png')), '截图 out/model-b5-7.png 已写出');
ok((await groupCount()) === 2, '操作前共 2 个组');
await clickPanelBtn('复制选中组');
await clickPanelBtn('粘贴剪贴板');
ok((await groupCount()) === 4, '多组复制+粘贴后组数 2→4');
await undoKey();
ok((await groupCount()) === 2, '撤销粘贴恢复 2 个组');

await clickGroup(g1Name); await clickGroup(g2Name, ['Control']);
await clickPanelBtn('原位克隆选中组');
ok((await groupCount()) === 4, '多组原位克隆后组数 2→4');
await undoKey();
ok((await groupCount()) === 2, '撤销克隆恢复 2 个组');

await clickGroup(g1Name); await clickGroup(g2Name, ['Control']);
await clickPanelBtn('删除所有选中组');
rs = await rows();
ok((await groupCount()) === 0 && rs.filter((r) => r.type === 'cube').length === 0, '多组一起删除（组与子立方体均移除）');
await undoKey();
rs = await rows();
ok((await groupCount()) === 2 && rs.filter((r) => r.type === 'cube').length === 2, '一次撤销恢复两个组及其立方体');
ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b5-7-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b5-7-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);