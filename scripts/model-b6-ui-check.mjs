/* ModelStudio B6 浏览器回归（puppeteer，需先 npm run build）：
 * 覆盖：展示模式五套原版预设（Blockbench v5.2.4）当前槽/全部槽应用与缺槽拒绝、
 *       rotation_pivot/scale_pivot 输入与通道重置、GUI 正交相机/±3.2001 裁切框/物品栏参考 overlay/fit_to_frame、
 *       GUI 与第一人称相机锁定（真实拖拽/滚轮不改相机）、第三/头/地面/展示框/花盆/货架逐槽场景相机与参考物、
 *       玩家/盔甲架参考贴图加载、场景参考切换与 Home 回正、编辑相机进出恢复、
 *       截图 out/model-b6-gui.png / out/model-b6-third.png / out/model-b6-first.png。
 * 用法：node scripts/model-b6-ui-check.mjs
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
const waitFor = (expr, timeout = 30000) => page.waitForFunction(expr, { timeout });
const waitDoc = (expr, timeout = 30000) => page.waitForFunction(`(() => { const d = window.__modelHost.doc(); return ${expr}; })()`, { timeout });
const canvasRect = () => page.$eval('.model-stage > canvas', (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
const painted = () => page.evaluate(async () => {
  const url = window.__modelHost.canvasUrl();
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++;
  return { w: img.width, h: img.height, opaque: n };
});
const selectSlot = async (slot) => {
  await page.select('.model-dispsel', slot);
  await waitFor(`window.__modelHost.displaySlot() === ${JSON.stringify(slot)}`);
  await sleep(220);
};
const clickPanelButton = async (selector) => {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);
  if (!box) { ok(false, `找到按钮 ${selector}`); return false; }
  await page.mouse.click(box.x, box.y);
  await sleep(160);
  return true;
};
const clickToggleByText = async (needle) => {
  const box = await page.evaluate((t) => {
    const lab = [...document.querySelectorAll('.model-edit label.row')].find((l) => l.textContent.includes(t));
    if (!lab) return null;
    const sw = lab.querySelector('span');
    if (!sw) return null;
    sw.scrollIntoView({ block: 'center' });
    const r = sw.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, needle);
  if (!box) { ok(false, `找到开关 ${needle}`); return false; }
  await page.mouse.click(box.x, box.y);
  await sleep(180);
  return true;
};
const dragCanvas = async (dx, dy) => {
  const r = await canvasRect();
  const x = r.x + r.w * 0.5, y = r.y + r.h * 0.55;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
  await sleep(150);
};
const wheelCanvas = async (dy) => {
  const r = await canvasRect();
  await page.mouse.move(r.x + r.w * 0.5, r.y + r.h * 0.55);
  await page.mouse.wheel({ deltaY: dy });
  await sleep(150);
};

/* 载入样本 door（自带 gui/ground display） */
await page.select('.model-samplesel', 'door');
await waitDoc('d.name === "oak_door"');
await waitFor('window.__modelHost.texturesReady()');
await sleep(350);
const editCam0 = await host('camera');

/* ── 1) 进入 GUI 展示槽：场景相机 / 正交 / 裁切 / overlay ── */
await selectSlot('gui');
let sc = await host('displayScene');
ok(sc && sc.slotId === 'gui' && sc.refId === 'inventory_nine', 'GUI 槽默认参考 inventory_nine');
ok(sc.camera.ortho && sc.camera.span === 8 && sc.locked === true, 'GUI 场景相机为正交 span=8 且锁定');
ok(Math.abs(sc.camera.dist - 32) < 1e-6 && sc.camera.target.every((v) => Math.abs(v) < 1e-9), 'GUI 相机 [0,0,32]→[0,0,0] 反推正确');
ok(JSON.stringify(sc.clip) === JSON.stringify([-3.2001, -3.2001, 3.2001, 3.2001]), 'GUI 裁剪面 ±3.2001');
ok(sc.area.scale.every((v) => v === 0.4) && sc.area.pos.every((v) => v === 0), 'GUI display_area 原点 + scale 0.4');
let cam = await host('camera');
ok(cam.ortho && cam.span === 8 && Math.abs(cam.dist - 32) < 1e-6, '切到 GUI 自动切到场景相机');
const crop = await host('overlayRect');
ok(crop && crop.width > 200 && crop.height > 200, `GUI 裁切框 overlay 可见（${crop?.width?.toFixed(1)}×${crop?.height?.toFixed(1)}）`);
ok(Math.abs(crop.width - crop.height) < 1.5, 'GUI 裁切框为正方形（正交且 span=8）');
const cr0 = await canvasRect();
ok(Math.abs((crop.left + crop.width / 2) - cr0.w / 2) < 1.5 && Math.abs((crop.top + crop.height / 2) - cr0.h / 2) < 1.5, 'GUI 裁切框在画布居中');
ok(await page.$eval('.model-guicrop', (el) => getComputedStyle(el).display !== 'none' && el.textContent.includes('3.2001')), '裁切框 DOM 显示');
ok(await page.$$eval('.model-guiref-nine .slot', (els) => els.length) === 9, 'GUI 物品栏九格参考 overlay（9 槽）');
ok((await host('meshInfo')).scene?.clip?.length === 4 && (await host('meshInfo')).displaySlot === 'gui', 'meshInfo 套用场景 area + clip');

/* 锁定相机：真实拖拽/滚轮不改相机 */
await dragCanvas(120, 50);
let camAfterDrag = await host('camera');
ok(JSON.stringify(camAfterDrag) === JSON.stringify(cam), 'GUI 相机锁定：拖拽不改相机');
await wheelCanvas(-240);
let camAfterWheel = await host('camera');
ok(JSON.stringify(camAfterWheel) === JSON.stringify(cam), 'GUI 相机锁定：滚轮不改 span');
const pGui0 = await painted();
ok(pGui0.opaque > 2000, `GUI 场景画布有模型像素（opaque=${pGui0.opaque}）`);
/* §GUI 裁剪：画布上不透明像素必须全部位于 ±3.2001 裁切框内（参考 overlay 是 DOM，不在 canvas 里） */
const clipCheck = await page.evaluate(async (crop) => {
  const c = document.querySelector('.model-stage > canvas');
  const rect = c.getBoundingClientRect();
  const url = window.__modelHost.canvasUrl();
  const img = new Image(); img.src = url; await img.decode();
  const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
  const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height).data;
  const sx = rect.width / cv.width, sy = rect.height / cv.height;
  let outside = 0, opaque = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
    if (d[(y * cv.width + x) * 4 + 3] <= 20) continue;
    opaque++;
    const px = x * sx, py = y * sy;
    if (px < minX) minX = px; if (px > maxX) maxX = px;
    if (py < minY) minY = py; if (py > maxY) maxY = py;
    if (px < crop.left - 2 || px > crop.left + crop.width + 2 || py < crop.top - 2 || py > crop.top + crop.height + 2) outside++;
  }
  return { outside, opaque, minX, maxX, minY, maxY };
}, crop);
ok(clipCheck.outside === 0, `GUI 裁剪生效：画布不透明像素均在 ±3.2001 框内（越界 ${clipCheck.outside}）`);
ok(clipCheck.minX >= crop.left - 2 && clipCheck.maxX <= crop.left + crop.width + 2 && clipCheck.minY >= crop.top - 2 && clipCheck.maxY <= crop.top + crop.height + 2, '画布像素包围盒落在裁切框内');
await page.screenshot({ path: path.join(outDir, 'model-b6-gui.png') });

/* GUI 参考 overlay 切换 inventory_full / hud / nine */
await page.select('.model-refsel', 'inventory_full');
await waitDoc("true"); await sleep(150);
sc = await host('displayScene');
ok(sc.refId === 'inventory_full' && sc.overlay === 'inventory_full', '参考切到 inventory_full');
ok(await page.$('.model-guiref-full img') !== null, '完整物品栏参考 img 出现');
await page.select('.model-refsel', 'hud');
await sleep(150);
sc = await host('displayScene');
ok(sc.refId === 'hud' && sc.overlay === 'hud', '参考切到 hud');
ok(await page.$('.model-guiref-hud') !== null && await page.$('.model-guiref-cross') !== null, 'HUD 快捷栏 + 准星参考出现');
await page.select('.model-refsel', 'inventory_nine');
await sleep(120);

/* ── 2) 预设 UI：当前槽 / 全部槽 / 缺槽拒绝 ── */
await page.select('.model-presetsel', 'block');
await clickPanelButton('.model-presetapply');
await waitDoc("d.display.gui && d.display.gui.rotation && d.display.gui.rotation[0] === 30 && d.display.gui.rotation[1] === 225");
let guiRaw = await page.evaluate(() => JSON.parse(JSON.stringify(window.__modelHost.doc().display.gui)));
ok(guiRaw.rotation.join(',') === '30,225,0' && Math.abs(guiRaw.scale[0] - 0.625) < 1e-9, '应用 block 预设到 gui：rotation [30,225,0] / scale 0.625');
const beforeEmbedded = await page.evaluate(() => JSON.stringify(window.__modelHost.doc().display.embedded || null));
await clickPanelButton('.model-presetall');
await waitDoc("Object.keys(d.display || {}).filter(k => ['gui','ground','fixed','on_shelf','thirdperson_righthand','thirdperson_lefthand','firstperson_righthand','firstperson_lefthand'].includes(k)).length === 8");
const allDisp = await page.evaluate(() => JSON.parse(JSON.stringify(window.__modelHost.doc().display)));
ok(allDisp.thirdperson_righthand.rotation.join(',') === '75,45,0' && allDisp.thirdperson_righthand.translation.join(',') === '0,2.5,0', '全部槽应用：thirdperson_righthand 写入 [75,45,0] / [0,2.5,0]');
ok(allDisp.firstperson_lefthand.rotation.join(',') === '0,225,0', '全部槽应用：firstperson_lefthand [0,225,0]');
ok(JSON.stringify(allDisp.embedded || null) === beforeEmbedded, '全部槽应用不修改未覆盖槽 embedded');
/* 缺槽：embedded 槽选 rod 预设点击当前槽 */
await selectSlot('embedded');
const embeddedBefore = await page.evaluate(() => JSON.stringify(window.__modelHost.doc().display.embedded || null));
await page.select('.model-presetsel', 'rod');
await clickPanelButton('.model-presetapply');
const embeddedAfter = await page.evaluate(() => JSON.stringify(window.__modelHost.doc().display.embedded || null));
ok(embeddedAfter === embeddedBefore, 'rod 预设无 embedded 槽：点当前槽不改文档');
ok(await page.$eval('.model-hdstat', (el) => el.textContent.includes('没有定义')), '缺槽时状态栏提示');
/* host applyPreset 返回结构 */
const hostPreset = await host('applyPreset', 'handheld', { all: true });
ok(hostPreset.ok && hostPreset.applied === 4 && hostPreset.slots.length === 4, 'host.applyPreset handheld all 返回 4 槽');

/* ── 3) 回 GUI 测枢轴输入 + 通道重置 + fit_to_frame ── */
await selectSlot('gui');
await page.evaluate(() => window.__modelHost.setDisplay('gui', { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1], rotation_pivot: [0.5, 0.25, 0], scale_pivot: [0, 0.1, 0], fit_to_frame: false }));
await sleep(220);
const pivotVal = await page.evaluate(() => {
  const lbl = [...document.querySelectorAll('.model-edit .model-lbl')].find((e) => e.textContent.includes('rotation_pivot'));
  const xyz = lbl?.nextElementSibling;
  return xyz ? [...xyz.querySelectorAll('.nf .v')].map((s) => s.textContent) : null;
});
ok(pivotVal && pivotVal.join(',') === '0.50,0.25,0.00', `rotation_pivot 字段显示在 UI（${pivotVal}）`);
const scalePivotVal = await page.evaluate(() => {
  const lbl = [...document.querySelectorAll('.model-edit .model-lbl')].find((e) => e.textContent.includes('scale_pivot'));
  const xyz = lbl?.nextElementSibling;
  return xyz ? [...xyz.querySelectorAll('.nf .v')].map((s) => s.textContent) : null;
});
ok(scalePivotVal && scalePivotVal.join(',') === '0.00,0.10,0.00', `scale_pivot 字段显示在 UI（${scalePivotVal}）`);
/* 真实点击 pivot 输入框编辑 rotation_pivot.x → 0.75 */
const pivotBox = await page.evaluate(() => {
  const lbl = [...document.querySelectorAll('.model-edit .model-lbl')].find((e) => e.textContent.includes('rotation_pivot'));
  const nf = lbl?.nextElementSibling?.querySelector('.nf');
  if (!nf) return null;
  nf.scrollIntoView({ block: 'center' });
  const r = nf.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
ok(!!pivotBox, '找到 rotation_pivot.x 输入框');
await page.mouse.click(pivotBox.x, pivotBox.y);
await sleep(80);
await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
await page.keyboard.type('0.75');
await page.keyboard.press('Enter');
await sleep(180);
ok(await page.evaluate(() => window.__modelHost.doc().display.gui.rotation_pivot[0] === 0.75), '真实输入 rotation_pivot.x=0.75 写入 doc');
/* 真实点击通道重置按钮 */
await clickPanelButton('.model-pivotreset[data-channel="rotation_pivot"]');
ok(await page.evaluate(() => ((window.__modelHost.doc().display.gui || {}).rotation_pivot || [0, 0, 0]).every((v) => v === 0)), '真实点击 ↺ 重置 rotation_pivot');
ok(await page.evaluate(() => ((window.__modelHost.doc().display.gui || {}).scale_pivot || [0, 0, 0])[1] === 0.1), '重置 rotation_pivot 不影响 scale_pivot');
await clickPanelButton('.model-pivotreset[data-channel="scale_pivot"]');
ok(await page.evaluate(() => ((window.__modelHost.doc().display.gui || {}).scale_pivot || [0, 0, 0]).every((v) => v === 0)), '真实点击 ↺ 重置 scale_pivot');
/* fit_to_frame 真实开关 */
const boundsNoFit = (await host('meshInfo')).bounds;
ok(await clickToggleByText('fit_to_frame'), '找到并点击 fit_to_frame 复选框');
await waitDoc('d.display.gui.fit_to_frame === true');
const fitInfo = await host('meshInfo');
ok(fitInfo.fitted === true, '开启 fit_to_frame 后网格标记 fitted');
ok(fitInfo.bounds.max[0] <= 3.2002 && fitInfo.bounds.min[0] >= -3.2002 && fitInfo.bounds.max[1] <= 3.2002 && fitInfo.bounds.min[1] >= -3.2002, 'fit_to_frame 后网格落在 ±3.2001 GUI 框内');
const noFitSpan = Math.max(...boundsNoFit.max.map((v, i) => v - boundsNoFit.min[i]).slice(0, 2));
const fitSpan = Math.max(...fitInfo.bounds.max.map((v, i) => v - fitInfo.bounds.min[i]).slice(0, 2));
ok(Math.abs(fitSpan - 6.4002) < 0.02 && fitSpan < noFitSpan, `fit_to_frame 按最大边适配到 ±3.2001 框（span ${noFitSpan.toFixed(2)}→${fitSpan.toFixed(2)}）`);
const exportText = await host('exportBbText');
ok(typeof exportText === 'string' && exportText.length > 0, '导出 bbmodel 文本存在');
ok(!exportText.includes('fit_to_frame'), 'Java/bbmodel 导出不写 fit_to_frame（Blockbench DisplaySlot.export 口径）');
await sleep(200);
await page.screenshot({ path: path.join(outDir, 'model-b6-gui-fit.png') });
/* 关 fit + 重置槽位 */
await clickToggleByText('fit_to_frame');
await waitDoc('!d.display.gui || d.display.gui.fit_to_frame !== true');
ok((await host('meshInfo')).fitted === false, '关闭 fit_to_frame 恢复原网格');
await clickPanelButton('.model-dispreset');
await waitDoc('!d.display.gui');
ok(await page.evaluate(() => !window.__modelHost.doc().display.gui), '重置按钮清空 gui 槽（含 fit_to_frame）');

/* ── 4) 第三/头/第一/地面/展示框/花盆/货架逐槽场景 ── */
await selectSlot('thirdperson_righthand');
sc = await host('displayScene');
ok(sc.refId === 'player' && sc.refs.join(',') === 'player,armor_stand' && sc.locked === false && !sc.camera.ortho, '第三人称右：player 参考、自由轨道、透视相机');
ok(Math.abs(sc.area.rot[0] + 67.5) < 1e-6, '玩家第三人称 display_area 旋转 X=-67.5°');
waitFor('window.__modelHost.refImageLoaded()'); await sleep(350);
ok(await host('refImageLoaded'), 'player_steve.png 参考贴图已加载');
let refLayers = await host('refLayers');
ok(refLayers.some((l) => l.key === 'ref:player_steve' && l.count > 0 && l.hasTex), '渲染器存在 ref:player_skin 参考图层（带贴图）');
cam = await host('camera');
await dragCanvas(-70, 30);
const camOrbit = await host('camera');
ok(Math.abs(camOrbit.yaw - cam.yaw) > 0.02 || Math.abs(camOrbit.pitch - cam.pitch) > 0.02, '第三人称自由轨道：拖拽改变相机');
await clickPanelButton('.model-fit');
const camReset = await host('camera');
ok(Math.abs(camReset.target[1] - 14) < 1e-4 && Math.abs(camReset.yaw - cam.yaw) < 1e-4 && Math.abs(camReset.pitch - cam.pitch) < 1e-4, 'Home 取景回到该槽 Blockbench 场景相机');
/* 给玩家参考截图：第三人称右槽套 block 预设，门更像方块手持 */
await host('applyPreset', 'block');
await sleep(350);
const pThird = await painted();
ok(pThird.opaque > 1500, `第三人称画布含玩家参考 + 模型（opaque=${pThird.opaque}）`);
await page.screenshot({ path: path.join(outDir, 'model-b6-third-player.png') });
/* 切参考到盔甲架 */
const boundPlayerRef = (await host('meshInfo')).bounds;
await page.select('.model-refsel', 'armor_stand');
await sleep(250);
sc = await host('displayScene');
ok(sc.refId === 'armor_stand', '场景参考切到 armor_stand');
ok(Math.abs(sc.area.rot[0] + 90) < 1e-6 && sc.area.pos.join(',') === '6,12,-2', '盔甲架第三人称 display_area [6,12,-2] / Rx=-90');
const boundStandRef = (await host('meshInfo')).bounds;
ok(JSON.stringify(boundPlayerRef) !== JSON.stringify(boundStandRef), '切换参考后主网格场景位置随 display_area 改变');
await waitFor('window.__modelHost.refImageLoaded()'); await sleep(300);
ok(await host('refImageLoaded'), 'armorstand.png 参考贴图已加载');
refLayers = await host('refLayers');
ok(refLayers.some((l) => l.key === 'ref:armorstand' && l.count > 0), '渲染器参考图层切到 ref:armor_stand');
await page.screenshot({ path: path.join(outDir, 'model-b6-third.png') });

/* 头槽 */
await selectSlot('head');
sc = await host('displayScene');
ok(Math.abs(sc.camera.target[1] - 22) < 1e-6 && sc.area.pos.join(',') === '0,28,0' && sc.area.scale[0] === 0.625, 'head 槽相机 target y=22、玩家参考 area [0,28,0] scale .625');

/* 第一人称：锁定 + monitor 参考 + 准星 overlay */
await selectSlot('firstperson_righthand');
sc = await host('displayScene');
ok(sc.locked === true && sc.overlay === 'crosshair' && sc.refId === 'monitor', '第一人称右：锁定、准星 overlay、monitor 参考');
ok(Math.abs(sc.area.pos[0] - 9.039) < 1e-4 && Math.abs(sc.area.pos[1] - 15.682) < 1e-4 && Math.abs(sc.area.pos[2] - 20.8) < 1e-4, '第一人称 monitor display_area [±9.039,15.682,20.8]');
refLayers = await host('refLayers');
ok(refLayers.some((l) => l.key.startsWith('solid:') && l.count > 0), 'monitor 实心参考板已渲染');
ok(await page.$('.model-guiref-cross') !== null, '第一人称准星 overlay 出现');
cam = await host('camera');
await dragCanvas(100, 40);
ok(JSON.stringify(await host('camera')) === JSON.stringify(cam), '第一人称相机锁定：拖拽不改相机');
await wheelCanvas(200);
ok(JSON.stringify(await host('camera')) === JSON.stringify(cam), '第一人称相机锁定：滚轮不改相机');
const pFirst = await painted();
ok(pFirst.opaque > 1200, `第一人称画布有内容（opaque=${pFirst.opaque}）`);
await page.screenshot({ path: path.join(outDir, 'model-b6-first.png') });

/* 地面 / 展示框 / 花盆 / 货架 */
await selectSlot('ground');
sc = await host('displayScene');
ok(sc.refId === 'block' && sc.area.pos.join(',') === '8,4,8' && Math.abs(sc.camera.target[1] - 3) < 1e-6, 'ground 槽：block 参考 area [8,4,8]、相机 target y=3');
ok((await host('refLayers')).length > 0, 'ground 参考方块渲染');
await selectSlot('fixed');
sc = await host('displayScene');
ok(sc.refId === 'frame' && sc.area.pos.join(',') === '8,8,-1' && sc.area.scale[0] === 0.5, 'fixed 槽：frame 参考 area [8,8,-1] scale .5');
waitFor('window.__modelHost.refImageLoaded()'); await sleep(300);
ok(await host('refImageLoaded'), 'frame 参考两张贴图已加载');
refLayers = await host('refLayers');
ok(refLayers.some((l) => l.key === 'ref:missing' && l.hasTex) && refLayers.some((l) => l.key === 'ref:item_frame' && l.hasTex), 'frame 参考 missing + item_frame 双纹理图层');
await page.screenshot({ path: path.join(outDir, 'model-b6-fixed.png') });
await page.select('.model-refsel', 'frame_invisible');
await sleep(180);
sc = await host('displayScene');
ok(sc.refId === 'frame_invisible' && sc.has3dRef === true && sc.area.pos.join(',') === '8,8,0', 'frame_invisible：保留 missing 占位方块参考、area z=0');
ok((await host('refLayers')).some((l) => l.key === 'ref:missing' && l.count > 0), 'frame_invisible 渲染 ref:missing 占位图层');
await selectSlot('embedded');
sc = await host('displayScene');
ok(sc.refId === 'flower_pot' && sc.area.pos.join(',') === '0,12,0' && sc.camera.target[1] === 4, 'embedded 槽：flower_pot 参考 area [0,12,0]');
waitFor('window.__modelHost.refImageLoaded()'); await sleep(300);
refLayers = await host('refLayers');
ok(refLayers.some((l) => l.key === 'ref:flower_pot' && l.hasTex && l.count > 0), '花盆参考带贴图渲染');
await page.screenshot({ path: path.join(outDir, 'model-b6-pot.png') });
await selectSlot('on_shelf');
sc = await host('displayScene');
ok(sc.refId === 'shelf' && sc.area.pos.join(',') === '8,7.75,12' && sc.area.rot.join(',') === '0,180,0' && sc.area.scale[0] === 0.25, 'on_shelf 槽：shelf 参考 area [8,7.75,12] rotY180 scale .25');
waitFor('window.__modelHost.refImageLoaded()'); await sleep(300);
refLayers = await host('refLayers');
ok(refLayers.some((l) => l.key === 'ref:oak_shelf' && l.hasTex && l.count > 0), '货架参考带贴图渲染');
await page.screenshot({ path: path.join(outDir, 'model-b6-shelf.png') });
await page.select('.model-refsel', 'shelf_left');
await sleep(180);
ok((await host('displayScene')).area.pos[0] === 13, 'shelf_left 槽位 x=13');
await page.select('.model-refsel', 'shelf_right');
await sleep(180);
ok((await host('displayScene')).area.pos[0] === 3, 'shelf_right 槽位 x=3');

/* GUI crop overlay only gui；返回编辑视图恢复相机 */
ok(await page.$eval('.model-guicrop', (el) => getComputedStyle(el).display === 'none'), '非 GUI 槽裁切框隐藏');
ok(await page.evaluate(() => window.__modelHost.overlayRect() === null), 'overlayRect 非 GUI 返回 null');
await selectSlot('');
ok(await page.$('.model-dispbadge') === null && await page.$eval('.model-guicrop', (el) => getComputedStyle(el).display === 'none'), '回编辑视图：展示角标隐藏、裁切框隐藏');
ok((await host('refLayers')).length === 0, '回编辑视图清空参考图层');
const editCamBack = await host('camera');
ok(Math.abs(editCamBack.yaw - editCam0.yaw) < 1e-6 && Math.abs(editCamBack.pitch - editCam0.pitch) < 1e-6 && Math.abs(editCamBack.dist - editCam0.dist) < 1e-6, '退出展示模式恢复进入前编辑相机');

ok(errs.length === 0, `页面无 JS/控制台错误（${errs.slice(0, 2).join('; ')}）`);
ok(fails.length === 0, `无失败断言（${fails.length}）`);

await browser.close();
srv.close();
console.log(fails.length ? `\nmodel-b6-ui-check: ${fails.length} 项失败\n - ${fails.join('\n - ')}` : '\nmodel-b6-ui-check: 全部通过');
process.exit(fails.length ? 1 : 0);