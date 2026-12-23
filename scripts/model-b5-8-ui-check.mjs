/* ModelStudio B5-8 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：旋转工具 E 外圈（64 段整圆朝相机、真实鼠标拖拽绕相机视线自由旋转、不改轴按钮、撤销）；
 *       缩放工具 ± 双向轴柄（负向 handle 命中、向外拖拽沿 X 放大 ×1.2、不改 Y/Z、撤销），移动/旋转隐藏负向；
 *       截图 out/model-b5-8-rotate.png / out/model-b5-8-scale.png。
 * 用法：node scripts/model-b5-8-ui-check.mjs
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
const dragNegAxis = async (axis, px) => {
  const c = await canvasRect();
  const g = await host('gizmoScreen');
  const a = g && g.axes && g.axes[axis];
  if (!a || !a.neg) return null;
  const dir = a.neg.dir;
  const cx = c.x + g.px + dir[0] * a.len * 0.72;
  const cy = c.y + g.py + dir[1] * a.len * 0.72;
  const hit = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el ? { cls: el.getAttribute('class') || '', neg: !!el.closest('.gizmo-neg'), axis: el.closest('[data-axis]')?.getAttribute('data-axis') || null } : null;
  }, { x: cx, y: cy });
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dir[0] * px * 0.5, cy + dir[1] * px * 0.5, { steps: 4 });
  await page.mouse.move(cx + dir[0] * px, cy + dir[1] * px, { steps: 5 });
  await page.mouse.up();
  await sleep(200);
  return hit;
};

/* ── 0) 初始状态 ── */
await clickTreeCube('base');
let d0 = await docSnapshot();
ok(cubeByName(d0, 'base') && cubeByName(d0, 'crystal'), '初始模型含 base / crystal');
ok((await selection()).cubes.length === 1, '初始选中 base');

/* ── 1) 旋转工具：E 外圈 + 绕相机视线自由旋转 ── */
await clickTool('旋转工具');
ok(await page.$eval('.model-gizmo', (el) => getComputedStyle(el).display !== 'none'), '旋转工具手柄显示');
ok((await visibleCount('.model-gizmo .gizmo-ring')) === 3, 'X/Y/Z 三条半圆弧仍显示');
ok((await visibleCount('.model-gizmo .gizmo-ering')) === 1, 'E 外圈显示');
ok((await page.$$eval('.model-gizmo .gizmo-ering-line', (els) => (els[0]?.getAttribute('points') || '').trim().split(/\s+/).filter(Boolean).length)) === 65, 'E 外圈含 65 点（64 段整圆）');
const gE = await host('gizmoScreen');
const eRing = gE && gE.rings && gE.rings.e;
ok(!!eRing && eRing.points.length === 65 && eRing.basis && eRing.basis.length === 2 && Math.hypot(...eRing.axisVec) > 0.99, 'gizmoScreen.rings.e 暴露 64 段外圈与相机基');
ok(eRing && eRing.axisVec && Math.abs(Math.hypot(...eRing.axisVec) - 1) < 1e-6, 'E 外圈法向单位化');
const rotBefore = cubeByName(await docSnapshot(), 'base').rotation.slice();
const axisBeforeE = await host('axis');
const eDrag = await dragGizmoRing('e', 34);
ok(!!eDrag && eDrag.hit && eDrag.hit.ring === 'e', `真实鼠标命中 E 外圈（命中 ${eDrag?.hit?.cls || '无'} / ring=${eDrag?.hit?.ring || '无'}）`);
const rotAfter = cubeByName(await docSnapshot(), 'base').rotation;
const rotMag = Math.hypot(rotAfter[0] - rotBefore[0], rotAfter[1] - rotBefore[1], rotAfter[2] - rotBefore[2]);
ok(rotMag > 8, `拖 E 外圈使 base 自由旋转（欧拉变化范数 ${rotMag.toFixed(1)}°）`);
ok(rotAfter.filter((v, i) => Math.abs(v - rotBefore[i]) > 0.5).length >= 2, '绕相机斜轴自由旋转后至少两轴欧拉角同时变化');
ok((await host('axis')) === axisBeforeE, '拖 E 外圈不改左上 X/Y/Z 轴按钮（保持原轴）');
ok((await selection()).sel === cubeByName(await docSnapshot(), 'base').uuid, '拖 E 外圈保持原选中');
await undoKey();
ok(cubeByName(await docSnapshot(), 'base').rotation.every((v, i) => Math.abs(v - rotBefore[i]) < 1e-6), '撤销恢复自由旋转前的欧拉角');

/* ── 2) 缩放工具：± 双向轴柄，负向轴柄向外拖拽放大 ── */
await clickTool('缩放工具');
ok((await visibleCount('.model-gizmo .gizmo-neg')) === 3, '缩放工具显示 3 个负向轴柄（± 双向）');
ok((await visibleCount('.model-gizmo .gizmo-ering')) === 0, '缩放工具隐藏 E 外圈');
ok((await visibleCount('.model-gizmo .gizmo-plane')) === 3, '缩放工具仍显示 XY/XZ/YZ 平面手柄');
const gScale = await host('gizmoScreen');
ok(gScale && ['x', 'y', 'z'].every((a) => gScale.axes[a].neg && gScale.axes[a].neg.dir.every((v, i) => Math.abs(v + gScale.axes[a].dir[i]) < 1e-6)), 'gizmoScreen 每个轴暴露方向相反的 neg 端点');
const plBefore = cubeByName(await docSnapshot(), 'base');
const span0 = plBefore.to.map((v, i) => v - plBefore.from[i]);
const negHit = await dragNegAxis('x', 24);
ok(negHit && negHit.neg && negHit.axis === 'x', `真实鼠标命中 -X 负向轴柄（命中 ${negHit?.cls || '无'} / axis=${negHit?.axis || '无'}）`);
const plAfter = cubeByName(await docSnapshot(), 'base');
const spanAfter = plAfter.to.map((v, i) => v - plAfter.from[i]);
ok(Math.abs(spanAfter[0] / span0[0] - 1.2) < 0.06, `-X 轴柄向外拖 24px 使 X 尺寸约 ×1.2（实际 ×${(spanAfter[0] / span0[0]).toFixed(2)}）`);
ok(Math.abs(spanAfter[1] - span0[1]) < 1e-4 && Math.abs(spanAfter[2] - span0[2]) < 1e-4, '-X 轴柄缩放不改 Y/Z 尺寸');
await undoKey();
ok(cubeByName(await docSnapshot(), 'base').to.every((v, i) => Math.abs(v - plBefore.to[i]) < 1e-6), '撤销恢复 -X 轴柄缩放');

/* ── 3) 移动/旋转隐藏负向轴柄 ── */
await clickTool('移动工具');
ok((await visibleCount('.model-gizmo .gizmo-neg')) === 0, '移动工具隐藏负向轴柄');
ok((await visibleCount('.model-gizmo .gizmo-axis')) === 3, '移动工具正向三轴仍显示');
await clickTool('旋转工具');
ok((await visibleCount('.model-gizmo .gizmo-neg')) === 0, '旋转工具隐藏负向轴柄');

/* ── 4) 截图：旋转 E 外圈 / 缩放 ± 轴柄 ── */
await sleep(180);
await page.screenshot({ path: path.join(outDir, 'model-b5-8-rotate.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-8-rotate.png')), '截图 out/model-b5-8-rotate.png 已写出');
await clickTool('缩放工具');
await sleep(180);
ok((await visibleCount('.model-gizmo .gizmo-neg')) === 3, '截图前缩放 ± 轴柄可见');
await page.screenshot({ path: path.join(outDir, 'model-b5-8-scale.png') });
ok(fs.existsSync(path.join(outDir, 'model-b5-8-scale.png')), '截图 out/model-b5-8-scale.png 已写出');
ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b5-8-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b5-8-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);