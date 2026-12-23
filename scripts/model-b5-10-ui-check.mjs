/* ModelStudio B5-10 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：组 + 立方体混合选择（Ctrl 点立方体保留组、Ctrl 点组保留立方体、Ctrl+Shift 框选加立方体保留组）、
 *       混合面板「多选 1 组 + 1 立方体」、混合 X 轴平移 / Y 弧旋转（组内立方体不双重变换）与撤销、
 *       混合复制粘贴 / 克隆 / 删除与撤销、组存在时缩放工具隐藏；截图 out/model-b5-10.png。
 * 用法：node scripts/model-b5-10-ui-check.mjs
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
const clickRow = async (selector, name, mods = []) => {
  const box = await page.evaluate(({ selector, name }) => {
    const row = [...document.querySelectorAll(selector)].find((r) => r.querySelector('.mg-name,.mc-name')?.textContent === name);
    if (!row) return null;
    const btn = row.querySelector('.mg-pick,.mc-pick');
    btn.scrollIntoView({ block: 'center' });
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, { selector, name });
  if (!box) { ok(false, `找到行 ${name}`); return false; }
  for (const k of mods) await page.keyboard.down(k);
  await page.mouse.click(box.x, box.y);
  for (const k of mods.slice().reverse()) await page.keyboard.up(k);
  await sleep(150);
  return true;
};
const clickGroup = (name, mods = []) => clickRow('.model-group', name, mods);
const clickCube = (name, mods = []) => clickRow('.model-cube', name, mods);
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
const gstate = async (uuid) => {
  const r = (await rows()).find((x) => x.uuid === uuid && x.type === 'group');
  return r ? { origin: r.group.origin.slice(), rotation: r.group.rotation.slice() } : null;
};
const cstate = async (uuid) => {
  const el = (await docSnapshot()).elements.find((e) => e.uuid === uuid);
  return el ? { from: el.from.slice(), to: el.to.slice(), rotation: el.rotation.slice() } : null;
};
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
    for (const other of Object.keys(g.rings)) {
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

/* ── 0) 构造：g1(base) 与根级 crystal ── */
const d0 = await docSnapshot();
const baseC = cubeByName(d0, 'base'), crystalC = cubeByName(d0, 'crystal');
ok(baseC && crystalC, '初始模型含 base / crystal');
const g1 = await page.evaluate(() => window.__modelHost.addGroup(null));
await sleep(140);
ok(!!g1 && await host('moveNode', baseC.uuid, g1, null), '新建 g1 并把 base 放入 g1（crystal 留根级）');
await sleep(180);
const g1Name = (await rows()).find((r) => r.uuid === g1).name;
ok(g1Name === 'group', '组名为 group');

/* ── 1) Ctrl 点击混合选择 / 面板 / 双向切换 ── */
await clickGroup(g1Name);
let sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g1 && sel.cubes.length === 0, '单击 g1 为纯组选择');
await clickCube('crystal', ['Control']);
sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g1 && sel.cubes.length === 1 && sel.cubes[0] === crystalC.uuid, 'Ctrl 点 crystal 保留 g1 → 组+立方体混合选择');
ok(sel.group === g1 && sel.sel === crystalC.uuid, '混合选择同时保留主选组与主选立方体');
ok((await page.$$eval('.model-group.on', (els) => els.length)) === 1 && (await page.$$eval('.model-cube.on', (els) => els.length)) === 1, '大纲组行与立方体行同时高亮');
let panelText = await page.$eval('.model-body', (el) => el.innerText);
ok(panelText.includes('多选') && panelText.includes('1 组 + 1 立方体'), '右侧面板显示「多选 1 组 + 1 立方体」');
await page.screenshot({ path: path.join(outDir, 'model-b5-10.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-10.png')), '截图 out/model-b5-10.png 已写出');

await clickGroup(g1Name, ['Control']);
sel = await selection();
ok(sel.groups.length === 0 && sel.group === null && sel.cubes.length === 1 && sel.cubes[0] === crystalC.uuid, 'Ctrl 再点 g1 移除组，保留 crystal 立方体选择');
await clickGroup(g1Name, ['Control']);
sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g1 && sel.cubes.length === 1 && sel.cubes[0] === crystalC.uuid, 'Ctrl 点 g1 重新加组，保留 crystal（恢复混合）');

/* ── 2) Ctrl+Shift 框选加立方体保留已选组 ── */
await clickGroup(g1Name);
sel = await selection();
ok(sel.groups.length === 1 && sel.cubes.length === 0, '重新单选 g1');
const rects = await cubeScreenRects();
const cr = await canvasRect();
const base = { ...rects.base, minX: rects.base.minX + cr.x, maxX: rects.base.maxX + cr.x, minY: rects.base.minY + cr.y, maxY: rects.base.maxY + cr.y };
const crystal = { ...rects.crystal, minX: rects.crystal.minX + cr.x, maxX: rects.crystal.maxX + cr.x, minY: rects.crystal.minY + cr.y, maxY: rects.crystal.maxY + cr.y };
const crystalCx = (crystal.minX + crystal.maxX) / 2;
const crystalBox = { x0: crystalCx - 28, y0: crystal.minY - 12, x1: crystalCx + 28, y1: Math.min(crystal.minY + 78, base.minY - 20) };
await page.keyboard.down('Control'); await page.keyboard.down('Shift');
await page.mouse.move(crystalBox.x0, crystalBox.y0);
await page.mouse.down();
await page.mouse.move((crystalBox.x0 + crystalBox.x1) / 2, (crystalBox.y0 + crystalBox.y1) / 2, { steps: 4 });
await page.mouse.move(crystalBox.x1, crystalBox.y1, { steps: 4 });
await page.mouse.up();
await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await sleep(180);
sel = await selection();
ok(sel.groups.length === 1 && sel.groups[0] === g1 && sel.cubes.length === 1 && sel.cubes[0] === crystalC.uuid, 'Ctrl+Shift 框选加选 crystal 时保留已选组 g1（混合）');

/* ── 3) 混合移动：X 轴手柄同时移动组与组外立方体（组内 base 不双重平移） ── */
await clickTool('移动工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display !== 'none'), '混合选择显示变换手柄');
const g1Before = await gstate(g1), cryBefore = await cstate(crystalC.uuid), baseBefore = await cstate(baseC.uuid);
ok(await dragGizmoAxis('x', 32), '真实鼠标拖 X 轴手柄（混合选择）');
const g1Moved = await gstate(g1), cryMoved = await cstate(crystalC.uuid), baseMoved = await cstate(baseC.uuid);
const dg = g1Moved.origin[0] - g1Before.origin[0], dc = cryMoved.from[0] - cryBefore.from[0];
ok(dg > 0.25 && dc > 0.25 && Math.abs(dg - dc) < 1e-3, `组 origin 与组外 crystal 同步沿 +X 移动（Δ=${dg.toFixed(2)} / ${dc.toFixed(2)}）`);
ok(baseMoved.from.every((v, i) => Math.abs(v - baseBefore.from[i]) < 1e-6), '组内 base 本地坐标不变（随组移动，不双重平移）');
await undoKey();
const g1Undo = await gstate(g1), cryUndo = await cstate(crystalC.uuid), baseUndo = await cstate(baseC.uuid);
ok(g1Undo.origin.every((v, i) => Math.abs(v - g1Before.origin[i]) < 1e-6) && cryUndo.from.every((v, i) => Math.abs(v - cryBefore.from[i]) < 1e-6) && baseUndo.from.every((v, i) => Math.abs(v - baseBefore.from[i]) < 1e-6), '一次撤销恢复组与立方体位置');

/* ── 4) 混合旋转：Y 半圆弧同时旋转组与组外立方体（组内 base 不双重旋转） ── */
await clickTool('旋转工具');
ok(await dragGizmoRing('y', 32), '真实鼠标拖 Y 旋转弧（混合选择）');
const g1Rot = await gstate(g1), cryRot = await cstate(crystalC.uuid), baseRot = await cstate(baseC.uuid);
const r1 = g1Rot.rotation[1] - g1Before.rotation[1], r2 = cryRot.rotation[1] - cryBefore.rotation[1];
ok(Math.abs(r1) > 5 && Math.abs(r2) > 5 && Math.abs(r1 - r2) < 1e-3, `组与组外 crystal 绕 Y 同步旋转（Δ=${r1.toFixed(2)}° / ${r2.toFixed(2)}°）`);
ok(baseRot.rotation.every((v, i) => Math.abs(v - baseBefore.rotation[i]) < 1e-6), '组内 base 本地旋转不变（随组旋转，不双重旋转）');
await undoKey();
const g1RotU = await gstate(g1), cryRotU = await cstate(crystalC.uuid);
ok(g1RotU.rotation.every((v, i) => Math.abs(v - g1Before.rotation[i]) < 1e-6) && cryRotU.rotation.every((v, i) => Math.abs(v - cryBefore.rotation[i]) < 1e-6), '一次撤销恢复组与立方体旋转');

/* ── 5) 混合剪贴板 / 删除 ── */
await clickTool('选择工具');
await sleep(120);
let rs = await rows();
ok(rs.filter((r) => r.type === 'group').length === 1 && rs.filter((r) => r.type === 'cube').length === 2, '操作前 1 组 + 2 立方体（g1 含 base，根级 crystal）');
await clickPanelBtn('复制选中节点');
await clickPanelBtn('粘贴剪贴板');
rs = await rows();
ok(rs.filter((r) => r.type === 'group').length === 2 && rs.filter((r) => r.type === 'cube').length === 4, '混合复制粘贴后 2 组 + 4 立方体（组克隆含 base、crystal 克隆）');
await undoKey();
rs = await rows();
ok(rs.filter((r) => r.type === 'group').length === 1 && rs.filter((r) => r.type === 'cube').length === 2, '撤销粘贴恢复 1 组 + 2 立方体');

/* 撤销后选择可能被清理，重新构造混合选择 */
await clickGroup(g1Name); await clickCube('crystal', ['Control']);
sel = await selection();
ok(sel.groups.length === 1 && sel.cubes.length === 1, '重新选中 g1 + crystal 混合');
await clickPanelBtn('原位克隆选中节点');
rs = await rows();
ok(rs.filter((r) => r.type === 'group').length === 2 && rs.filter((r) => r.type === 'cube').length === 4, '混合原位克隆后 2 组 + 4 立方体');
await undoKey();
rs = await rows();
ok(rs.filter((r) => r.type === 'group').length === 1 && rs.filter((r) => r.type === 'cube').length === 2, '撤销克隆恢复 1 组 + 2 立方体');

await clickGroup(g1Name); await clickCube('crystal', ['Control']);
sel = await selection();
ok(sel.groups.length === 1 && sel.cubes.length === 1, '再次选中 g1 + crystal 混合');
await clickPanelBtn('删除所有选中组与立方体');
rs = await rows();
ok(rs.filter((r) => r.type === 'group').length === 0 && rs.filter((r) => r.type === 'cube').length === 0, '混合删除：g1(base) 与根级 crystal 一并移除');
await undoKey();
rs = await rows();
ok(rs.filter((r) => r.type === 'group').length === 1 && rs.filter((r) => r.type === 'cube').length === 2, '一次撤销恢复 g1 + base + crystal');

/* ── 6) 含组选择时缩放工具隐藏手柄 ── */
await clickGroup(g1Name); await clickCube('crystal', ['Control']);
await clickTool('缩放工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display === 'none'), '混合选择含组时缩放工具隐藏手柄（组无 scale）');
ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b5-10-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b5-10-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);