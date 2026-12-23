/* ModelStudio B5-4 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：旋转工具 X/Y/Z 朝相机半圆弧（真实鼠标沿弧拖拽旋转 + 撤销）、
 *       缩放工具 XY/XZ/YZ 平面手柄（双轴同时缩放 + 撤销）、中心手柄三轴等比缩放、
 *       移动工具中心方框相机平面自由移动；截图 out/model-b5-4-rotate.png / out/model-b5-4-scale.png。
 * 用法：node scripts/model-b5-4-ui-check.mjs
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
const spans = (cube) => cube.to.map((v, i) => v - cube.from[i]);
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
const undoKey = async () => {
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await sleep(200);
};
const canvasRect = () => page.$eval('.model-stage > canvas', (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
const visibleCount = (sel) => page.$$eval(sel, (els) => els.filter((el) => getComputedStyle(el).display !== 'none').length);

const dragGizmoRing = async (axis, px) => {
  const c = await canvasRect();
  const g = await host('gizmoScreen');
  const ring = g && g.rings && g.rings[axis];
  if (!ring || !ring.points || ring.points.length < 5) return null;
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
  const hit = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el ? { cls: el.getAttribute('class') || '', ring: el.closest('[data-ring]')?.getAttribute('data-ring') || null } : null;
  }, { x: cx, y: cy });
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + tx * px * 0.5, cy + ty * px * 0.5, { steps: 4 });
  await page.mouse.move(cx + tx * px, cy + ty * px, { steps: 5 });
  await page.mouse.up();
  await sleep(200);
  return { hit, sep: bestD };
};

const dragPlane = async (key, px) => {
  const c = await canvasRect();
  const g = await host('gizmoScreen');
  const pl = g && g.planes && g.planes[key];
  if (!pl) return false;
  const cx = c.x + pl.screen[0], cy = c.y + pl.screen[1];
  const dx = pl.sumDir[0], dy = pl.sumDir[1];
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx * px * 0.5, cy + dy * px * 0.5, { steps: 4 });
  await page.mouse.move(cx + dx * px, cy + dy * px, { steps: 5 });
  await page.mouse.up();
  await sleep(200);
  return true;
};

const dragCenter = async (dx, dy) => {
  const c = await canvasRect();
  const g = await host('gizmoScreen');
  if (!g || !g.center) return false;
  const cx = c.x + g.center.px, cy = c.y + g.center.py;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx * 0.5, cy + dy * 0.5, { steps: 4 });
  await page.mouse.move(cx + dx, cy + dy, { steps: 5 });
  await page.mouse.up();
  await sleep(200);
  return true;
};

/* ── 0) 初始状态 ── */
await clickTreeCube('base');
let d0 = await docSnapshot();
ok(cubeByName(d0, 'base') && cubeByName(d0, 'crystal'), '初始模型含 base / crystal');
ok((await selection()).cubes.length === 1, '初始选中 base');

/* ── 1) 旋转工具：X/Y/Z 半圆弧 + 真实拖拽旋转 + 撤销 ── */
await clickTool('旋转工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display !== 'none'), '旋转工具下旋转手柄显示');
ok((await visibleCount('.model-gizmo .gizmo-ring')) === 3, '旋转工具显示 X/Y/Z 3 条半圆弧');
ok((await page.$$eval('.model-gizmo .gizmo-ring-line', (els) => els.every((el) => (el.getAttribute('points') || '').trim().split(/\s+/).length === 33))), '半圆弧各含 33 个折点（32 段）');
ok((await visibleCount('.model-gizmo .gizmo-axis')) === 0, '旋转工具隐藏线性轴手柄');
ok((await visibleCount('.model-gizmo .gizmo-plane')) === 0, '旋转工具隐藏缩放平面手柄');
ok((await visibleCount('.model-gizmo .gizmo-center')) === 0, '旋转工具隐藏中心手柄');
let gRing = await host('gizmoScreen');
ok(gRing && ['x', 'y', 'z'].every((a) => gRing.rings[a] && gRing.rings[a].points.length === 33 && gRing.rings[a].points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))), 'gizmoScreen 暴露三轴环屏幕点且全部有限');
const rotBefore = cubeByName(await docSnapshot(), 'base').rotation.slice();
const ringDrag = await dragGizmoRing('x', 34);
ok(!!ringDrag && ringDrag.hit && ringDrag.hit.ring === 'x', `真实鼠标命中 X 半圆弧（命中 ${ringDrag?.hit?.cls || '无'}）`);
const rotAfter = cubeByName(await docSnapshot(), 'base').rotation;
ok(Math.abs(rotAfter[0] - rotBefore[0]) > 5, `拖 X 半圆弧绕 X 旋转 >5°（实际 Δ=${(rotAfter[0] - rotBefore[0]).toFixed(2)}°）`);
ok(Math.abs(rotAfter[1] - rotBefore[1]) < 1e-6 && Math.abs(rotAfter[2] - rotBefore[2]) < 1e-6, 'X 环旋转不改 Y/Z 欧拉角');
ok((await selection()).cubes.length === 1 && (await selection()).sel === cubeByName(await docSnapshot(), 'base').uuid, '拖旋转弧保持原选中');
await undoKey();
ok(cubeByName(await docSnapshot(), 'base').rotation.every((v, i) => Math.abs(v - rotBefore[i]) < 1e-6), '撤销恢复旋转角度');

/* ── 2) 缩放工具：平面手柄 XY 同时缩放两轴 + 撤销 ── */
await clickTool('缩放工具');
ok((await visibleCount('.model-gizmo .gizmo-plane')) === 3, '缩放工具显示 XY/XZ/YZ 3 个平面手柄');
ok((await visibleCount('.model-gizmo .gizmo-center')) === 1, '缩放工具显示中心等比手柄');
ok((await visibleCount('.model-gizmo .gizmo-ring')) === 0, '缩放工具隐藏旋转弧');
let gScale = await host('gizmoScreen');
ok(gScale && ['xy', 'xz', 'yz'].every((k) => gScale.planes[k] && gScale.planes[k].points.length === 4 && gScale.planes[k].center && gScale.planes[k].normal), 'gizmoScreen 暴露三组平面手柄');
const plBefore = cubeByName(await docSnapshot(), 'base');
const span0 = spans(plBefore);
ok(await dragPlane('xy', 40), '真实鼠标拖拽 XY 平面手柄');
const plAfter = cubeByName(await docSnapshot(), 'base');
const spanPlane = spans(plAfter);
const fx = spanPlane[0] / span0[0], fy = spanPlane[1] / span0[1];
ok(fx > 1.02 && fy > 1.02, `拖 XY 平面手柄放大 X/Y 两轴（×${fx.toFixed(2)} / ×${fy.toFixed(2)}）`);
ok(Math.abs(fx - fy) < 0.04, 'XY 平面手柄两轴缩放因子基本一致');
ok(Math.abs(spanPlane[2] - span0[2]) < 1e-4, 'XY 平面手柄不改 Z 尺寸');
await undoKey();
const plUndo = cubeByName(await docSnapshot(), 'base');
ok(plUndo.to.every((v, i) => Math.abs(v - plBefore.to[i]) < 1e-6), '撤销恢复平面缩放');

/* ── 3) 缩放工具：中心手柄三轴等比缩放 + 撤销 ── */
await dragCenter(24, 0);
const cenAfter = cubeByName(await docSnapshot(), 'base');
const spanCen = spans(cenAfter);
const ratios = spanCen.map((v, i) => v / span0[i]);
ok(ratios.every((r) => Math.abs(r - 1.2) < 0.06), `拖中心手柄使三轴等比约 ×1.2（${ratios.map((r) => r.toFixed(2)).join(' / ')}）`);
await undoKey();
ok(cubeByName(await docSnapshot(), 'base').to.every((v, i) => Math.abs(v - plBefore.to[i]) < 1e-6), '撤销恢复中心等比缩放');

/* ── 4) 移动工具：中心方框相机平面自由移动 + 撤销 ── */
await clickTool('移动工具');
ok((await visibleCount('.model-gizmo .gizmo-axis')) === 3, '移动工具显示线性三轴');
ok((await visibleCount('.model-gizmo .gizmo-center')) === 1, '移动工具显示中心平面手柄');
ok((await visibleCount('.model-gizmo .gizmo-plane')) === 0, '移动工具隐藏缩放平面手柄');
const mvBefore = cubeByName(await docSnapshot(), 'base');
ok(await dragCenter(28, 14), '真实鼠标拖拽移动中心方框');
const mvAfter = cubeByName(await docSnapshot(), 'base');
const mvDelta = mvAfter.from.map((v, i) => v - mvBefore.from[i]);
ok(Math.hypot(...mvDelta) > 0.2, `拖中心方框自由平移（世界位移 ${mvDelta.map((v) => v.toFixed(2)).join(', ')}）`);
ok(mvAfter.from.every((v, i) => Math.abs((mvAfter.to[i] - mvAfter.from[i]) - (mvBefore.to[i] - mvBefore.from[i])) < 1e-6), '中心平面移动不改变立方体尺寸');
await undoKey();
ok(cubeByName(await docSnapshot(), 'base').from.every((v, i) => Math.abs(v - mvBefore.from[i]) < 1e-6), '撤销恢复中心平面移动');

/* ── 5) 截图：旋转半圆弧 / 缩放平面+中心手柄 ── */
await clickTreeCube('base');
await clickTool('旋转工具');
await sleep(220);
ok((await visibleCount('.model-gizmo .gizmo-ring')) === 3, '截图前旋转半圆弧 3 条可见');
await page.screenshot({ path: path.join(outDir, 'model-b5-4-rotate.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-4-rotate.png')), '截图 out/model-b5-4-rotate.png 已写出');
await clickTool('缩放工具');
await sleep(220);
ok((await visibleCount('.model-gizmo .gizmo-plane')) === 3 && (await visibleCount('.model-gizmo .gizmo-center')) === 1, '截图前缩放平面手柄与中心手柄可见');
await page.screenshot({ path: path.join(outDir, 'model-b5-4-scale.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-4-scale.png')), '截图 out/model-b5-4-scale.png 已写出');
ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b5-4-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b5-4-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);