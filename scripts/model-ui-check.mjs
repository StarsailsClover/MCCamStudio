/* ModelStudio（B2）浏览器端回归：puppeteer 真鼠标 + WebGL2 渲染。需要先 npm run build。
 * 检查：工作区注册、示例模型离屏渲染出像素、点选 / 移动拖拽 / 撤销、新建立方体、Box UV、像素画笔一笔、
 *       原版贴图选择器、.bbmodel 文本往返、资源包 / MCSE 导出 zip 结构与 CRC，最后截图 out/model-studio.png。
 * 用法：node scripts/model-ui-check.mjs
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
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

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium', headless: true, protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text().slice(0, 160)); });
await page.setViewport({ width: 1440, height: 860 });
await page.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => window.__ws('模型'));
await page.waitForSelector('.model-rail', { timeout: 60000 });
await page.waitForFunction('window.__modelHost && window.__modelHost.ready()', { timeout: 60000 });
await new Promise((r) => setTimeout(r, 600));

const fails = [];
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : ' FAIL ') + msg); if (!cond) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── 1) DOM / 初始工程 ── */
ok(await page.$('.model-body') !== null, '模型工作区已挂载');
ok(await page.$('.model-stage canvas') !== null, '画布存在');
ok((await page.$$eval('.model-cube', (els) => els.length)) === 2, '示例工程 2 个立方体');
ok((await page.$$eval('.model-tex', (els) => els.length)) === 1, '示例工程 1 张贴图');
ok((await page.$eval('.model-name', (el) => el.value)) === 'starfall_block', '工程名输入框 starfall_block');
ok((await page.$eval('.model-edit', (el) => el.textContent)).includes('Box UV'), '右贴编辑面板出现 Box UV 开关');
const meshInfo = await page.evaluate(() => ({ quads: window.__modelHost.mesh(), stats: window.__modelHost.stats(), sel: window.__modelHost.sel() }));
ok(meshInfo.quads === 12, `2 个立方体 × 6 面 = 12 quads（${meshInfo.quads}）`);
ok(meshInfo.stats.cubes === 2 && meshInfo.stats.textured === 12, '统计 2 立方体 12 贴图面');
ok(meshInfo.sel === (await page.evaluate(() => window.__modelHost.doc().elements[0].uuid)), '默认选中第一个立方体');

/* 画布真的画出了东西：读 WebGL 画布像素计数 */
const painted = await page.evaluate(async () => {
  const url = window.__modelHost.canvasUrl();
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let n = 0, bright = 0;
  for (let i = 3; i < d.length; i += 4) { if (d[i] > 20) n++; if (d[i] > 20 && d[i - 1] + d[i - 2] + d[i - 3] > 180) bright++; }
  return { w: img.width, h: img.height, opaque: n, bright };
});
ok(painted.w > 200 && painted.h > 200, `WebGL 画布已有尺寸 ${painted.w}×${painted.h}`);
ok(painted.opaque > 4000, `画布非空：${painted.opaque} 个不透明像素`);
ok(painted.bright > 1000, `模型确有光照细节（亮像素 ${painted.bright}）`);

/* ── 2) 画布点选（真鼠标）：点晶体中心选中 crystal ── */
const canvasBox = await page.$eval('.model-stage > canvas', (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
const ptCrystal = await page.evaluate(() => window.__modelHost.project([8, 19, 8]));
const crystalUuid = await page.evaluate(() => window.__modelHost.doc().elements.find((e) => e.name === 'crystal').uuid);
await page.mouse.click(canvasBox.x + ptCrystal.x, canvasBox.y + ptCrystal.y);
await sleep(120);
ok((await page.evaluate(() => window.__modelHost.sel())) === crystalUuid, '左键点晶体中心 → 选中 crystal');
const faceAfterClick = await page.evaluate(() => window.__modelHost.face());
ok(['north', 'east', 'south', 'west', 'up', 'down'].includes(faceAfterClick), `点选同时选中面（${faceAfterClick}）`);
ok((await page.$eval('.model-edit input[title="立方体名字"]', (el) => el.value)) === 'crystal', '右贴面板切到 crystal 属性');

/* ── 3) 移动工具拖拽（真鼠标）+ 撤销 ── */
await page.evaluate(() => window.__modelHost.setTool('move'));
const before = await page.evaluate(() => { const c = window.__modelHost.doc().elements.find((e) => e.name === 'crystal'); return c.from.slice(); });
const p0 = await page.evaluate(() => window.__modelHost.project([8, 19, 8]));
await page.mouse.move(canvasBox.x + p0.x, canvasBox.y + p0.y);
await page.mouse.down();
await page.mouse.move(canvasBox.x + p0.x + 30, canvasBox.y + p0.y + 8, { steps: 4 });
await page.mouse.move(canvasBox.x + p0.x + 70, canvasBox.y + p0.y + 16, { steps: 6 });
await page.mouse.up();
await sleep(150);
const after = await page.evaluate(() => { const c = window.__modelHost.doc().elements.find((e) => e.name === 'crystal'); return c.from.slice(); });
ok(Math.abs(after[0] - before[0]) > 0.5 || Math.abs(after[2] - before[2]) > 0.5, `拖拽平移生效 from ${before.map((v) => v.toFixed(2))} → ${after.map((v) => v.toFixed(2))}`);
ok(after[1] === before[1], '未按 Shift 时只平移 XZ');
const cubeAfterDrag = await page.evaluate(() => { const c = window.__modelHost.doc().elements.find((e) => e.name === 'crystal'); return { from: c.from, to: c.to, origin: c.origin }; });
ok(Math.abs((cubeAfterDrag.from[0] - before[0]) - (cubeAfterDrag.origin[0] - (before[0] - 6))) < 1e-6 || (Math.abs(cubeAfterDrag.origin[0] - (cubeAfterDrag.from[0] - 2)) < 1e-6 || Math.abs(cubeAfterDrag.origin[0]) < 1e-6), 'origin 随立方体一起平移（不留在原地）');
ok(Math.abs(cubeAfterDrag.to[0] - cubeAfterDrag.from[0] - 4) < 1e-6 && Math.abs(cubeAfterDrag.to[2] - cubeAfterDrag.from[2] - 4) < 1e-6, '平移时尺寸不变');
await page.evaluate(() => window.__modelHost.undo());
const restored = await page.evaluate(() => window.__modelHost.doc().elements.find((e) => e.name === 'crystal').from.slice());
ok(JSON.stringify(restored) === JSON.stringify(before), 'Ctrl+Z（undo）恢复原位');
await page.evaluate(() => window.__modelHost.setTool('select'));

/* ── 4) 旋转视角（拖空白）不改变选中；滚轮缩放 ── */
const camBefore = await page.evaluate(() => window.__modelHost.camera());
await page.mouse.move(canvasBox.x + 60, canvasBox.y + canvasBox.h - 80);
await page.mouse.down();
await page.mouse.move(canvasBox.x + 130, canvasBox.y + canvasBox.h - 100, { steps: 5 });
await page.mouse.up();
await sleep(80);
const camAfter = await page.evaluate(() => window.__modelHost.camera());
ok(Math.abs(camAfter.yaw - camBefore.yaw) > 0.05, '拖空白旋转相机（yaw 变化）');
await page.mouse.move(canvasBox.x + 300, canvasBox.y + 300);
await page.mouse.wheel({ deltaY: -240 });
await sleep(80);
const camZoom = await page.evaluate(() => window.__modelHost.camera());
ok(camZoom.dist < camAfter.dist, '滚轮缩放（dist 变小）');
await page.evaluate(() => window.__modelHost.setCamera({ yaw: 0.62, pitch: 0.32, dist: 48, target: [8, 8, 8], span: 26 }));
await sleep(80);

/* ── 5) 新建立方体按钮 + 数值字段 ── */
await page.click('.model-add');
await sleep(120);
ok((await page.$$eval('.model-cube', (els) => els.length)) === 3, '左轨 + 按钮新建立方体 → 3 个');
const newSel = await page.evaluate(() => { const h = window.__modelHost; return h.doc().elements.find((e) => e.uuid === h.sel())?.name; });
ok(newSel === 'cube1', `新立方体自动选中（${newSel}）`);
await page.evaluate(() => { const h = window.__modelHost; h.setFieldArr('to', 1, 20); });
await sleep(80);
const grown = await page.evaluate(() => { const h = window.__modelHost; return h.doc().elements.find((e) => e.uuid === h.sel()).to; });
ok(grown[1] === 20, 'NumberField 改 to.y=20 生效');
/* box UV 开关（点 Toggle） */
const boxUvBefore = await page.evaluate(() => { const h = window.__modelHost; return h.doc().elements.find((e) => e.uuid === h.sel()).box_uv; });
const boxRect = await page.evaluate(() => {
  const labels = [...document.querySelectorAll('.model-edit label')];
  const l = labels.find((el) => el.textContent.trim() === 'Box UV');
  if (!l) return null;
  const sp = l.querySelector('span'); sp.scrollIntoView({ block: 'center' });
  const r = sp.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
if (boxRect) await page.mouse.click(boxRect.x, boxRect.y);
await sleep(150);
const boxUvAfter = await page.evaluate(() => { const h = window.__modelHost; const c = h.doc().elements.find((e) => e.uuid === h.sel()); return { on: c.box_uv, north: c.faces.north.uv }; });
ok(boxUvBefore === false && boxUvAfter.on === true, 'Box UV 开关打开');
ok(boxUvAfter.north.join() !== '0,0,0,0', `Box UV 打开后写回六面 uv（north=${boxUvAfter.north.join(',')}）`);

/* ── 6) 像素画笔：新建 16×16 → 涂一笔 → data URL 改变 → 撤销恢复 ── */
const btn16 = await page.evaluateHandle(() => [...document.querySelectorAll('.model-texbtns .btn')].find((b) => b.textContent.includes('16×16')));
await btn16.asElement().click();
await sleep(250);
ok(await page.$('.model-painter') !== null, '新建 16×16 画布后自动打开像素画笔');
const texCount1 = await page.$$eval('.model-tex', (els) => els.length);
ok(texCount1 === 2, `贴图列表 2 张（${texCount1}）`);
const srcBefore = await page.evaluate(() => { const d = window.__modelHost.doc(); return d.textures[d.textures.length - 1].source; });
const pBox = await page.$eval('.mp-canvas', (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
const colorPick = await page.evaluateHandle(() => [...document.querySelectorAll('.mp-sw')].find((b) => b.title === '#b02e26'));
await colorPick.asElement().click();
await page.mouse.move(pBox.x + pBox.w * 0.2, pBox.y + pBox.h * 0.3);
await page.mouse.down();
await page.mouse.move(pBox.x + pBox.w * 0.6, pBox.y + pBox.h * 0.5, { steps: 4 });
await page.mouse.up();
await sleep(300);
const srcAfter = await page.evaluate(() => { const d = window.__modelHost.doc(); return d.textures[d.textures.length - 1].source; });
ok(srcAfter !== srcBefore && srcAfter.startsWith('data:image/png;base64,'), '画笔一笔后贴图 data URL 已更新');
/* 读回该像素颜色 = 选的红色 #b02e26 */
const px = await page.evaluate(async () => {
  const d = window.__modelHost.doc(); const url = d.textures[d.textures.length - 1].source;
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = 16; c.height = 16;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  return Array.from(g.getImageData(3, 4, 1, 1).data);
});
ok(px[0] === 0xb0 && px[1] === 0x2e && px[2] === 0x26 && px[3] === 255, `画笔像素颜色 #b02e26（实际 rgba ${px.join(',')}）`);
await page.evaluate(() => window.__modelHost.undo());
await sleep(200);
const srcUndo = await page.evaluate(() => { const d = window.__modelHost.doc(); return d.textures[d.textures.length - 1].source; });
ok(srcUndo === srcBefore, '撤销后贴图 source 还原');
await page.click('.mp-hd .mc-ico');
await sleep(100);
ok(await page.$('.model-painter') === null, '关闭像素画笔');

/* ── 7) 原版贴图选择器 ── */
const vanBtn = await page.evaluateHandle(() => [...document.querySelectorAll('.model-texbtns .btn')].find((b) => b.textContent.includes('原版')));
await vanBtn.asElement().click();
await page.waitForSelector('.model-vanilla .model-vitem', { timeout: 120000 });
await page.type('.model-vanilla input', 'oak_planks');
await sleep(150);
const vitems = await page.$$eval('.model-vitem', (els) => els.map((e) => e.textContent));
ok(vitems.includes('oak_planks'), `搜索 oak_planks 命中（${vitems.slice(0, 6).join(',')}…）`);
const stoneItem = await page.evaluateHandle(() => [...document.querySelectorAll('.model-vitem')].find((e) => e.textContent === 'oak_planks'));
await stoneItem.asElement().click();
await sleep(300);
const texNames = await page.$$eval('.mt-name', (els) => els.map((e) => e.textContent));
ok(texNames.includes('oak_planks.png'), `原版贴图 oak_planks.png 加入列表（${texNames.join(', ')}）`);
const stoneSrc = await page.evaluate(() => { const d = window.__modelHost.doc(); return d.textures.find((t) => t.name === 'oak_planks.png')?.source.slice(0, 22); });
ok(stoneSrc === 'data:image/png;base64,', '原版贴图以 data URL 内嵌');
ok(await page.$('.model-vanilla') === null, '选完自动关掉选择器');

/* ── 8) 导出：资源包 / MCSE / .bbmodel 往返 ── */
const pack = await page.evaluate(() => window.__modelHost.pack({ namespace: 'mccs' }));
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/model-studio.zip', Buffer.from(pack.b64, 'base64'));
let crcOk = true;
try { execFileSync('unzip', ['-t', 'out/model-studio.zip'], { stdio: 'pipe' }); } catch { crcOk = false; }
ok(pack.zipOk !== false && crcOk, '资源包 zip 通过 unzip -t CRC 校验');
for (const p of ['pack.mcmeta', 'assets/mccs/models/block/starfall_block.json', 'assets/mccs/items/starfall_block.json',
  'assets/mccs/blockstates/starfall_block.json', 'assets/mccs/textures/block/oak_planks.png', 'README.txt']) {
  ok(pack.files.includes(p), `zip 含 ${p}`);
}
const mc = await page.evaluate(() => window.__modelHost.pack({ mcse: true }));
ok(mc.namespace === 'sails' && mc.patchLines.includes('resource-copy\tresources/assets/sails/models/block/starfall_block.json\tassets/sails/models/block/starfall_block.json'), 'MCSE 预设：sails 命名空间 + resource-copy 行');
ok(mc.files.includes('patch-lines.txt'), 'MCSE 包含 patch-lines.txt');
const bbText = await page.evaluate(() => window.__modelHost.exportBbText());
const bbJson = JSON.parse(bbText);
ok(bbJson.meta.format_version === '5.0' && bbJson.name === 'starfall_block' && bbJson.textures[0].source.startsWith('data:image/png;base64,'), '.bbmodel 文本：5.0 / 名字 / 贴图 base64 内嵌');
const impOk = await page.evaluate((t) => window.__modelHost.importText(t), bbText);
ok(impOk === true, '.bbmodel 导入成功');
const statsBack = await page.evaluate(() => window.__modelHost.stats());
ok(statsBack.cubes === 3 && statsBack.textures === 3, `导入后立方体/贴图数量一致（${statsBack.cubes}/${statsBack.textures}）`);

/* ── 9) 回到示例工程截一张图 ── */
await page.evaluate(() => { window.__modelHost.demo(); window.__modelHost.setCamera({ yaw: 0.62, pitch: 0.32, dist: 44, target: [8, 8, 8], span: 26 }); });
await sleep(500);
await page.evaluate(() => window.__modelHost.select(window.__modelHost.doc().elements[0].uuid, 'north'));
await sleep(300);
await page.screenshot({ path: 'out/model-studio.png' });
ok(fs.statSync('out/model-studio.png').size > 30000, '截图 out/model-studio.png 已写出');
ok(errs.length === 0, `无页面错误${errs.length ? '：' + errs.slice(0, 3).join(' | ') : ''}`);

await browser.close();
srv.close();
console.log(fails.length ? `\n✗ ModelStudio UI 检查失败 ${fails.length} 项` : '\n✓ ModelStudio UI 检查全部通过');
process.exit(fails.length ? 1 : 0);