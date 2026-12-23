/* ModelStudio B5-2 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：三轴 SVG 手柄（move / rotate / scale 沿 X/Y/Z 轴拖拽 + 撤销）、
 *       Ctrl+拖空白框选（实时框 + 选中 2 个立方体）、枢轴金点自动吸附立方体角点（Alt 关闭吸附）、
 *       截图 out/model-b5-2.png。
 * 用法：node scripts/model-b5-2-ui-check.mjs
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
const selection = () => host('selection');
const clickTreeCube = async (name) => {
  const box = await page.evaluate((n) => {
    const row = [...document.querySelectorAll('.model-cube')].find((r) => r.querySelector('.mc-name')?.textContent === n);
    if (!row) return null;
    const btn = row.querySelector('.mc-pick');
    btn.scrollIntoView({ block: 'center' });
    const r = btn.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  ok(!!box, `找到左轨立方体行 ${name}`);
  await page.mouse.click(box.x, box.y);
  await sleep(140);
};
const clickTool = async (titlePrefix) => {
  const found = await page.evaluate((tp) => {
    const btn = [...document.querySelectorAll('.model-tools .area-icon')].find((b) => (b.getAttribute('title') || '').startsWith(tp));
    if (!btn) return false;
    btn.click();
    return true;
  }, titlePrefix);
  ok(found, `点击工具「${titlePrefix}…」`);
  await sleep(160);
};
const undoKey = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await sleep(180);
};
const canvasRect = () => page.$eval('.model-stage > canvas', (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
const dragGizmoAxis = async (axis, px) => {
  const c = await canvasRect();
  const g = await host('gizmoScreen');
  if (!g || !g.axes[axis]) return false;
  const a = g.axes[axis];
  const cx = c.x + g.px + a.dir[0] * a.len * 0.72;
  const cy = c.y + g.py + a.dir[1] * a.len * 0.72;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + a.dir[0] * px * 0.5, cy + a.dir[1] * px * 0.5, { steps: 4 });
  await page.mouse.move(cx + a.dir[0] * px, cy + a.dir[1] * px, { steps: 5 });
  await page.mouse.up();
  await sleep(190);
  return true;
};
const cubeByName = (doc, name) => doc.elements.find((e) => e.name === name);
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
  await sleep(190);
  return true;
};

/* ── 0) 初始状态 ── */
await clickTreeCube('base');
let d0 = await docSnapshot();
ok(cubeByName(d0, 'base') && cubeByName(d0, 'crystal'), '初始模型含 base / crystal');
ok((await selection()).cubes.length === 1, '初始选中 base');

/* ── 1) 三轴手柄：移动工具 X 轴 ── */
await clickTool('移动工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display !== 'none'), '移动工具下三轴手柄显示');
ok((await page.$$eval('.model-gizmo .gizmo-axis', (e) => e.length)) === 3, '三轴手柄有 X/Y/Z 3 个轴');
let g0 = await host('gizmoScreen');
ok(g0 && ['x', 'y', 'z'].every((a) => Math.abs(Math.hypot(g0.axes[a].dir[0], g0.axes[a].dir[1]) - 1) < 1e-6), 'gizmo 轴方向单位化');
const baseBeforeMove = cubeByName(await docSnapshot(), 'base');
const movedX = await dragGizmoAxis('x', 32);
ok(movedX, '真实鼠标命中 X 轴 hit 线并拖拽');
let dMove = await docSnapshot();
const baseMoved = cubeByName(dMove, 'base');
const dxMove = baseMoved.from[0] - baseBeforeMove.from[0];
ok(dxMove > 0.25, `拖 X 轴手柄使 base 沿 +X 平移（dx=${dxMove.toFixed(2)}）`);
ok(Math.abs(baseMoved.from[1] - baseBeforeMove.from[1]) < 1e-4 && Math.abs(baseMoved.from[2] - baseBeforeMove.from[2]) < 1e-4, 'X 轴移动不改 Y/Z');
ok((await selection()).cubes.length === 1 && (await selection()).sel === baseBeforeMove.uuid, '拖手柄保持原选中');
await undoKey();
ok(cubeByName(await docSnapshot(), 'base').from.every((v, i) => Math.abs(v - baseBeforeMove.from[i]) < 1e-6), '撤销恢复 X 轴移动');

/* ── 2) 旋转工具 Y 半圆旋转弧 ── */
await clickTool('旋转工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display !== 'none'), '旋转工具下旋转手柄显示');
ok(await page.$$eval('.model-gizmo .gizmo-ring', (els) => els.filter((el) => getComputedStyle(el).display !== 'none').length) === 3, '旋转工具显示 X/Y/Z 3 条半圆旋转弧');
ok(await page.$eval('.model-gizmo [data-axis="y"]', (el) => getComputedStyle(el).display === 'none'), '旋转工具隐藏线性轴手柄');
const rotBefore = cubeByName(await docSnapshot(), 'base').rotation.slice();
await dragGizmoRing('y', 32);
const rotAfter = cubeByName(await docSnapshot(), 'base').rotation;
ok(Math.abs(rotAfter[1] - rotBefore[1]) > 5, `拖 Y 半圆旋转弧绕 Y 旋转 >5°（实际 Δ=${(rotAfter[1] - rotBefore[1]).toFixed(2)}°）`);
ok(Math.abs(rotAfter[0] - rotBefore[0]) < 1e-6 && Math.abs(rotAfter[2] - rotBefore[2]) < 1e-6, 'Y 轴旋转不改 X/Z 欧拉角');
await undoKey();
ok(cubeByName(await docSnapshot(), 'base').rotation.every((v, i) => Math.abs(v - rotBefore[i]) < 1e-6), '撤销恢复旋转');

/* ── 3) 缩放工具 Y 轴手柄 ── */
await clickTool('缩放工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display !== 'none'), '缩放工具下三轴手柄显示');
const scaleBefore = cubeByName(await docSnapshot(), 'base');
const spanBefore = scaleBefore.to.map((v, i) => v - scaleBefore.from[i]);
await dragGizmoAxis('y', 24);
const scaleAfter = cubeByName(await docSnapshot(), 'base');
const spanAfter = scaleAfter.to.map((v, i) => v - scaleAfter.from[i]);
ok(Math.abs(spanAfter[1] / spanBefore[1] - 1.2) < 0.06, `拖 Y 轴手柄 Y 尺寸约 ×1.2（实际 ×${(spanAfter[1] / spanBefore[1]).toFixed(2)}）`);
ok(Math.abs(spanAfter[0] - spanBefore[0]) < 1e-4 && Math.abs(spanAfter[2] - spanBefore[2]) < 1e-4, 'Y 轴缩放不改 X/Z 尺寸');
await undoKey();
const scaleUndo = cubeByName(await docSnapshot(), 'base');
ok(scaleUndo.to[1] - scaleUndo.from[1] === spanBefore[1], '撤销恢复缩放');

/* ── 4) 枢轴金点角点吸附 + Alt 自由 ── */
await clickTool('选择工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display === 'none'), '选择工具隐藏三轴手柄');
await clickTreeCube('base');
const baseNow = cubeByName(await docSnapshot(), 'base');
const origin0 = baseNow.origin.slice();
const targetCorner = baseNow.to.slice();
const cornerProj = await host('project', targetCorner);
const rect = await canvasRect();
const pivotInfo = await page.evaluate(() => {
  const s = window.__modelHost.pivotScreen();
  const c = document.querySelector('.model-stage > canvas').getBoundingClientRect();
  const el = document.querySelector('.model-pivot').getBoundingClientRect();
  return { x: s.x + c.left, y: s.y + c.top, ex: el.left + el.width / 2, ey: el.top + el.height / 2 };
});
ok(Math.abs(pivotInfo.x - pivotInfo.ex) < 1.5 && Math.abs(pivotInfo.y - pivotInfo.ey) < 1.5, '枢轴金点与投影一致');
await page.mouse.move(pivotInfo.x, pivotInfo.y);
await page.mouse.down();
await page.mouse.move(rect.x + cornerProj.x + 1, rect.y + cornerProj.y + 1, { steps: 8 });
await page.mouse.up();
await sleep(190);
const originSnap = cubeByName(await docSnapshot(), 'base').origin;
ok(Math.hypot(originSnap[0] - targetCorner[0], originSnap[1] - targetCorner[1], originSnap[2] - targetCorner[2]) < 0.02,
  `拖枢轴靠近角点自动吸附到 ${JSON.stringify(targetCorner)}（实际 ${JSON.stringify(originSnap.map((v) => +v.toFixed(2)))}）`);
await undoKey();
ok(cubeByName(await docSnapshot(), 'base').origin.every((v, i) => Math.abs(v - origin0[i]) < 1e-6), '撤销恢复枢轴 origin');
/* Alt 拖动关闭吸附：同样拖到角点附近，但 origin 不应等于角点 */
const pivot2 = await page.evaluate(() => {
  const s = window.__modelHost.pivotScreen();
  const c = document.querySelector('.model-stage > canvas').getBoundingClientRect();
  return { x: s.x + c.left, y: s.y + c.top };
});
await page.keyboard.down('Alt');
await page.mouse.move(pivot2.x, pivot2.y);
await page.mouse.down();
await page.mouse.move(rect.x + cornerProj.x + 1, rect.y + cornerProj.y + 1, { steps: 8 });
await page.mouse.up();
await page.keyboard.up('Alt');
await sleep(190);
const originAlt = cubeByName(await docSnapshot(), 'base').origin;
ok(Math.hypot(originAlt[0] - targetCorner[0], originAlt[1] - targetCorner[1], originAlt[2] - targetCorner[2]) > 0.05, 'Alt 拖动关闭角点吸附（origin 不落在角点）');
await undoKey();

/* ── 5) Ctrl+拖空白框选 ── */
const docNow = await docSnapshot();
const corners = [];
for (const el of docNow.elements) {
  for (const x of [el.from[0], el.to[0]]) for (const y of [el.from[1], el.to[1]]) for (const z of [el.from[2], el.to[2]]) {
    const q = await host('project', [x, y, z]);
    if (q) corners.push(q);
  }
}
const minX = Math.min(...corners.map((q) => q.x)), maxX = Math.max(...corners.map((q) => q.x));
const minY = Math.min(...corners.map((q) => q.y)), maxY = Math.max(...corners.map((q) => q.y));
const cr = await canvasRect();
const docBeforeMarquee = JSON.stringify(await docSnapshot());
const sx = cr.x + Math.max(8, minX - 22), sy = cr.y + Math.max(8, minY - 22);
const ex = cr.x + Math.min(cr.w - 8, maxX + 22), ey = cr.y + Math.min(cr.h - 8, maxY + 22);
await page.keyboard.down('Control');
await page.mouse.move(sx, sy);
await page.mouse.down();
await page.mouse.move((sx + ex) / 2, (sy + ey) / 2, { steps: 5 });
const marqueeMid = await page.$eval('.model-marquee', (el) => ({ display: getComputedStyle(el).display, w: parseFloat(el.style.width), h: parseFloat(el.style.height) }));
ok(marqueeMid.display !== 'none' && marqueeMid.w > 20 && marqueeMid.h > 20, `框选拖拽中显示实时框（${marqueeMid.w.toFixed(0)}×${marqueeMid.h.toFixed(0)}）`);
await page.mouse.move(ex, ey, { steps: 5 });
await page.mouse.up();
await page.keyboard.up('Control');
await sleep(220);
const selMarquee = await selection();
ok(selMarquee.cubes.length === 2, `Ctrl+拖空白框选选中 2 个立方体（实际 ${selMarquee.cubes.length}）`);
ok((await page.$$eval('.model-cube.on', (e) => e.length)) === 2, '大纲里 2 个立方体行高亮');
ok(await page.$eval('.model-marquee', (el) => getComputedStyle(el).display === 'none'), '松手后框选矩形隐藏');
ok(JSON.stringify(await docSnapshot()) === docBeforeMarquee, '框选不修改文档');
ok(await page.$eval('.model-tools .area-icon[title^="撤销"]', (el) => el.disabled), '框选后撤销按钮仍禁用（不污染撤销栈）');

/* 框选空白区域 → 清空选择（左侧空白，避开工具栏与右侧属性栏覆盖区域） */
const bx = cr.x + 40, by = cr.y + 120;
await page.keyboard.down('Control');
await page.mouse.move(bx, by);
await page.mouse.down();
await page.mouse.move(bx + 30, by + 28, { steps: 5 });
await page.mouse.up();
await page.keyboard.up('Control');
await sleep(180);
ok((await selection()).cubes.length === 0 && (await selection()).group === null, '空白区域框选清空选择');

/* 组选中 + 缩放工具：组没有 scale，不显示三轴手柄 */
const tmpGroup = await page.evaluate(() => window.__modelHost.addGroup(null));
await sleep(140);
ok(!!tmpGroup && (await page.evaluate((u) => window.__modelHost.rows().some((r) => r.type === 'group' && r.uuid === u), tmpGroup)), '临时创建组用于检查缩放工具无组 scale');
await host('selectGroup', tmpGroup);
await clickTool('缩放工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display === 'none'), '组选中时缩放工具不显示三轴手柄（对齐 Blockbench 组无 scale）');
await host('undo');
await sleep(160);
ok(!(await page.evaluate((u) => window.__modelHost.rows().some((r) => r.uuid === u), tmpGroup)), '撤销移除临时组');

/* ── 6) 截图：选中 base + 移动工具显示三轴手柄 ── */
await clickTreeCube('base');
await clickTool('移动工具');
await sleep(180);
const shotState = await page.evaluate(() => ({
  gizmo: getComputedStyle(document.querySelector('.model-gizmo')).display,
  axes: document.querySelectorAll('.model-gizmo .gizmo-axis').length,
  lines: [...document.querySelectorAll('.model-gizmo .gizmo-line')].map((l) => [l.getAttribute('x1'), l.getAttribute('y1'), l.getAttribute('x2'), l.getAttribute('y2')]),
}));
ok(shotState.gizmo !== 'none' && shotState.axes === 3 && shotState.lines.every((l) => l.every((v) => v !== null)), '截屏前手柄几何三元组完整');
await page.screenshot({ path: path.join(outDir, 'model-b5-2.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-2.png')), '截图 out/model-b5-2.png 已写出');
ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b5-2-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b5-2-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);
