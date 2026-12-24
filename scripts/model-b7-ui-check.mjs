/* ModelStudio B7 浏览器回归（puppeteer 真鼠标/指针 + WebGL2，需先 npm run build）：
 *   - UV 面板：原版门 16×32 贴图上的 UV 矩形显示、整体拖动、边/角缩放、texel 对齐、夹紧、单次拖拽一步撤销；
 *   - 贴图工具：铅笔连续笔触（Bresenham 补点）、橡皮、油漆桶连通填充、吸管任意色、任意 hex 颜色输入；
 *   - 帧时间条：4 帧竖条贴图时间条缩略图、点击/拖动定位预览帧（自动暂停）、播放恢复、帧画布变化。
 * 输出：out/model-b7-uv.png、out/model-b7-paint.png、out/model-b7-frames.png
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
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 160)); });
await page.setViewport({ width: 1440, height: 860 });
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => window.__ws('模型'));
await page.waitForSelector('.model-rail', { timeout: 60000 });
await page.waitForFunction('window.__modelHost && window.__modelHost.ready()', { timeout: 60000 });
await sleep(500);

const waitDoc = (expr, timeout = 5000) => page.waitForFunction(`(() => (${expr}))()`, { timeout });
const uvState = () => page.evaluate(() => window.__modelHost.uvState());
const dragBetween = async (x0, y0, x1, y1, steps = 1) => {
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps });
  await page.mouse.up();
  await sleep(80);
};
const clickModelCube = async (name) => {
  const done = await page.evaluate((n) => {
    const btn = [...document.querySelectorAll('.model-cube .mc-pick')].find((b) => b.querySelector('.mc-name')?.textContent === n);
    if (!btn) return false;
    btn.click(); return true;
  }, name);
  ok(done, `左轨选中立方体 ${name}`);
  await sleep(120);
};
const clickFace = async (label) => {
  const done = await page.evaluate((t) => {
    const b = [...document.querySelectorAll('.model-face')].find((x) => x.textContent.trim() === t);
    if (!b) return false; b.click(); return true;
  }, label);
  ok(done, `选择面 ${label}`);
  await sleep(100);
};

/* ── 1) UV 面板：门样原版 16×32 贴图 ── */
await page.select('.model-samplesel', 'door');
await waitDoc('window.__modelHost.doc().name === "oak_door"');
await sleep(250);
await clickModelCube('door_upper');
await clickFace('北');
await page.waitForSelector('.model-uvpanel', { timeout: 5000 });
await page.evaluate(() => document.querySelector('.model-uvpanel')?.scrollIntoView({ block: 'center' }));
await sleep(200);
let st = await uvState();
ok(st.uv.join(',') === '3,0,0,16', `门上半北面初始 UV = [${st.uv}]`);
ok(!!st.panel && !!st.rect, 'UV 面板与矩形叠加层可见');
const aspect = st.panel.width / st.panel.height;
ok(Math.abs(aspect - 0.5) < 0.06, `门 16×32 贴图 UV 面板保持 1:2 比例（${aspect.toFixed(3)}）`);
ok(st.rect.width / st.panel.width > 0.13 && st.rect.width / st.panel.width < 0.24, '反转 U 的 3 texel 宽 UV 矩形按 3/16 显示');
ok(st.rect.height / st.panel.height > 0.44 && st.rect.height / st.panel.height < 0.55, 'UV 矩形半高按 16/32 显示');
ok((await page.$$('.model-uvpanel .uv-handle')).length === 8, 'UV 面板有 8 个边/角缩放手柄');

const texelX = st.panel.width / 16, texelY = st.panel.height / 32;
/* 矩形整体移动 +2 texel U / +2 texel V */
await dragBetween(st.rect.left + st.rect.width / 2, st.rect.top + st.rect.height / 2,
  st.rect.left + st.rect.width / 2 + texelX * 2, st.rect.top + st.rect.height / 2 + texelY * 2);
await waitDoc('window.__modelHost.uvState().uv.join(",") === "5,2,2,18"');
st = await uvState();
ok(st.uv.join(',') === '5,2,2,18', `拖动 UV 矩形整体平移且保持反转端：${st.uv.join(',')}`);
await page.evaluate(() => window.__modelHost.undo());
await sleep(100);
ok((await uvState()).uv.join(',') === '3,0,0,16', 'UV 拖动一次撤销回到 [3,0,0,16]');
await page.evaluate(() => window.__modelHost.redo());
await sleep(100);
ok((await uvState()).uv.join(',') === '5,2,2,18', 'UV 拖动可重做');
await page.evaluate(() => window.__modelHost.undo());
await sleep(100);

/* 反转 U 的物理左边 w 手柄：拖 +2 texel → 修改 min 端 u1 0→2 */
st = await uvState();
let hb = await page.evaluate(() => {
  const r = document.querySelector('.model-uvhandle.uv-w, .uv-handle.uv-w').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await dragBetween(hb.x, hb.y, hb.x + texelX * 2, hb.y);
st = await uvState();
ok(st.uv.join(',') === '3,0,2,16', `反转 UV 拖物理左边 w 改 min 端点：${st.uv.join(',')}`);
await page.evaluate(() => window.__modelHost.undo());
await sleep(100);

/* 选南面（正向 UV [0,0,3,16]），拖右下角 SE：+1 U / +2 V */
await clickFace('南');
st = await uvState();
ok(st.uv.join(',') === '0,0,3,16', `门上半南面 UV = [${st.uv}]`);
hb = await page.evaluate(() => {
  const r = document.querySelector('.uv-handle.uv-se').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await dragBetween(hb.x, hb.y, hb.x + texelX * 1, hb.y + texelY * 2);
await waitDoc('window.__modelHost.uvState().uv.join(",") === "0,0,4,18"');
st = await uvState();
ok(st.uv.join(',') === '0,0,4,18', `SE 角缩放 +1U/+2V：${st.uv.join(',')}`);
await page.evaluate(() => window.__modelHost.undo());
await sleep(100);
ok((await uvState()).uv.join(',') === '0,0,3,16', 'UV 角缩放一次撤销');

/* 拖出边界夹紧到 UV 上限 */
hb = await page.evaluate(() => {
  const r = document.querySelector('.uv-handle.uv-se').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await dragBetween(hb.x, hb.y, hb.x + 500, hb.y + 500);
st = await uvState();
ok(st.uv.join(',') === '0,0,16,32', `UV 缩放夹紧到 [0,0,16,32]：${st.uv.join(',')}`);
await page.evaluate(() => window.__modelHost.undo());
await sleep(100);
await page.screenshot({ path: path.join(outDir, 'model-b7-uv.png') });
const uvShot = await page.$('.model-uvblock');
ok(!!uvShot, 'UV 面板截图区域存在');

/* ── 2) 贴图绘制：铅笔连续笔触 / 橡皮 / 油漆桶 / 吸管 / 任意 hex ── */
const blankId = await page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16;
  return window.__modelHost.addTexture({ name: 'blank.png', source: cv.toDataURL('image/png'), width: 16, height: 16 });
});
ok(typeof blankId === 'string' && blankId.length > 8, '添加 16×16 空白贴图');
await sleep(250);
const opened = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.model-tex')].find((r) => r.querySelector('.mt-name')?.textContent === 'blank.png');
  const b = row?.querySelector('.mc-ico[title="像素画笔"]');
  if (!b) return false; b.click(); return true;
});
ok(opened, '从贴图行打开绘制面板');
await page.waitForSelector('.model-painter', { timeout: 5000 });
await sleep(400);
ok((await page.$$('.mp-tool')).length === 4, '绘制工具栏有 铅笔/橡皮/油漆桶/吸管 四个工具');
ok(await page.$eval('.mp-tool[data-tool="pencil"]', (el) => el.classList.contains('on')), '默认选中铅笔');
const originalBlank = await page.evaluate(() => window.__modelHost.doc().textures.find((t) => t.name === 'blank.png').source);
const setPaintColor = async (hex) => {
  await page.$eval('.mp-color', (el, val) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(el, val);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, hex);
  await sleep(80);
};
await setPaintColor('#123456');
ok((await page.evaluate(() => window.__modelHost.paintState().color)) === '#123456', '任意 hex 颜色输入生效：#123456');
ok((await page.$eval('.mp-hex', (el) => el.textContent)) === '#123456', '绘制面板显示当前 hex');
const pixPt = async (x, y) => {
  const b = await page.$eval('.mp-canvas', (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  return { x: b.x + (x + 0.5) / 16 * b.w, y: b.y + (y + 0.5) / 16 * b.h };
};
const readPix = (x, y) => page.evaluate(([px, py]) => {
  const cv = document.querySelector('.mp-canvas'); const g = cv.getContext('2d');
  return Array.from(g.getImageData(px, py, 1, 1).data);
}, [x, y]);
/* 快速拖动 2→8（1 步 mouse move）仍补全中间像素 */
let p0 = await pixPt(2, 2), p1 = await pixPt(8, 2);
await page.mouse.move(p0.x, p0.y); await page.mouse.down(); await page.mouse.move(p1.x, p1.y, { steps: 1 }); await page.mouse.up();
await sleep(160);
let row = [];
for (let x = 1; x <= 9; x++) row.push((await readPix(x, 2)).join(','));
ok(row[1] === '18,52,86,255' && row[7] === '18,52,86,255', '铅笔起止像素色 #123456');
ok(row.slice(1, 8).every((v) => v === '18,52,86,255'), 'Bresenham 连续笔触补全 2..8 中间像素');
ok((await readPix(2, 1)).join(',') === '0,0,0,0', '相邻行未被误画');
let blankSrc = await page.evaluate(() => window.__modelHost.doc().textures.find((t) => t.name === 'blank.png').source);
ok(blankSrc !== originalBlank, '铅笔一笔写回贴图文档');
await page.evaluate(() => window.__modelHost.undo());
await sleep(200);
ok((await readPix(4, 2)).join(',') === '0,0,0,0', '铅笔一笔撤销恢复透明');
await page.evaluate(() => window.__modelHost.redo());
await sleep(200);
ok((await readPix(4, 2)).join(',') === '18,52,86,255', '铅笔笔画可重做');

/* 橡皮点击像素 (5,2) 清为透明 */
await page.click('.mp-tool[data-tool="eraser"]');
await sleep(80);
ok(await page.$eval('.mp-tool[data-tool="eraser"]', (el) => el.classList.contains('on')), '切换到橡皮工具');
let pe = await pixPt(5, 2);
await page.mouse.click(pe.x, pe.y);
await sleep(160);
ok((await readPix(5, 2)).join(',') === '0,0,0,0', '橡皮将像素擦为透明');
ok((await readPix(4, 2)).join(',') === '18,52,86,255', '橡皮不影响相邻像素');
await page.evaluate(() => window.__modelHost.undo());
await sleep(200);
ok((await readPix(5, 2)).join(',') === '18,52,86,255', '橡皮一笔撤销恢复');

/* 油漆桶：填充连通的 7 像素横行 */
await page.click('.mp-tool[data-tool="bucket"]');
await sleep(80);
await setPaintColor('#00ff00');
p0 = await pixPt(4, 2);
await page.mouse.click(p0.x, p0.y);
await sleep(200);
ok((await readPix(2, 2)).join(',') === '0,255,0,255' && (await readPix(8, 2)).join(',') === '0,255,0,255', '油漆桶填满 4 邻接同色连通行');
ok((await readPix(4, 1)).join(',') === '0,0,0,0' && (await readPix(1, 2)).join(',') === '0,0,0,0', '油漆桶不溢出到其他颜色/未连通区');
await page.evaluate(() => window.__modelHost.undo());
await sleep(200);
ok((await readPix(4, 2)).join(',') === '18,52,86,255', '油漆桶一次撤销恢复原色');

/* 吸管：从像素取回任意色 */
await page.click('.mp-tool[data-tool="picker"]');
await sleep(80);
await setPaintColor('#ffffff');
p0 = await pixPt(4, 2);
await page.mouse.click(p0.x, p0.y);
await sleep(160);
ok((await page.evaluate(() => window.__modelHost.paintState().color)) === '#123456', '吸管从贴图取回 #123456');
p0 = await pixPt(0, 0);
await page.mouse.click(p0.x, p0.y);
await sleep(120);
ok((await page.evaluate(() => window.__modelHost.paintState().color)) === '#123456', '吸管点到透明像素不改当前色');
await page.screenshot({ path: path.join(outDir, 'model-b7-paint.png') });

/* ── 3) 帧时间条：空工程（16×16 UV）上添加 4 帧竖条贴图，拖动定位帧并暂停 ── */
await page.evaluate(() => { window.__modelHost.newEmpty(); window.__modelHost.addCube(); });
await sleep(200);
const flameId = await page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = 16; cv.height = 64;
  const g = cv.getContext('2d');
  ['#ff2020', '#20ff20', '#2040ff', '#ffe020'].forEach((c, i) => { g.fillStyle = c; g.fillRect(0, i * 16, 16, 16); });
  return window.__modelHost.addTexture({ name: 'flame.png', source: cv.toDataURL('image/png'), width: 16, height: 64 });
});
ok(typeof flameId === 'string', '添加 16×64 四帧竖条贴图');
await page.waitForSelector('.model-animbar', { timeout: 6000 });
await page.evaluate(() => document.querySelector('.model-ftimeline')?.scrollIntoView({ block: 'center' }));
await page.evaluate(() => window.__modelHost.tickAnim(0));
await page.waitForFunction('window.__modelHost.texturesReady()', { timeout: 5000 });
await sleep(250);
ok((await page.$$('.model-animcell')).length === 4, '帧时间条按 4 步渲染缩略图格子');
ok((await page.$$('.model-animcell canvas')).length === 4, '时间条包含逐帧缩略 canvas');
const thumb0 = await page.evaluate(() => {
  const cv = document.querySelector('.model-animcell[data-frame="0"] canvas');
  return cv ? Array.from(cv.getContext('2d').getImageData(4, 4, 1, 1).data) : null;
});
const thumb2 = await page.evaluate(() => {
  const cv = document.querySelector('.model-animcell[data-frame="2"] canvas');
  return cv ? Array.from(cv.getContext('2d').getImageData(4, 4, 1, 1).data) : null;
});
ok(thumb0 && thumb0.join(',') === '255,32,32,255', `0 帧缩略图为红色（${thumb0}）`);
ok(thumb2 && thumb2.join(',') === '32,64,255,255', `2 帧缩略图为蓝色（${thumb2}）`);
const bar = await page.$eval('.model-animbar', (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
const barPt = (ratio) => ({ x: bar.x + ratio * bar.w, y: bar.y + bar.h / 2 });
let b0 = barPt(0.62), b1 = barPt(0.12);
await page.mouse.move(b0.x, b0.y); await page.mouse.down();
await sleep(120);
let av = await page.evaluate(() => window.__modelHost.animView());
ok(av.stepIndex === 2 && av.frame === 2, `点击时间条 62% → 第 2 步帧 2（${av.stepIndex}/${av.frame}）`);
ok(av.paused === true, '定位帧时自动暂停播放');
ok((await page.$eval('.model-animbar', (el) => el.dataset.frame)) === '2', '时间条 data-frame=2');
ok(await page.$eval('.model-animcell[data-step="2"]', (el) => el.classList.contains('on')), '第 2 步缩略格高亮');
const canvasFrame2 = await page.evaluate(() => window.__modelHost.canvasUrl());
await page.mouse.move(b1.x, b1.y, { steps: 1 });
await sleep(160);
av = await page.evaluate(() => window.__modelHost.animView());
ok(av.stepIndex === 0 && av.frame === 0, `按住拖到 12% → 第 0 步帧 0（${av.stepIndex}/${av.frame}）`);
await page.mouse.up();
await sleep(120);
ok((await page.$eval('.model-animcell[data-step="0"]', (el) => el.classList.contains('on'))), '第 0 步缩略格高亮');
const lineLeft = await page.$eval('.model-animline', (el) => parseFloat(el.style.left));
ok(lineLeft > 8 && lineLeft < 18, `播放头位于 12% 左右（${lineLeft}%）`);
const canvasFrame0 = await page.evaluate(() => window.__modelHost.canvasUrl());
ok(canvasFrame0 !== canvasFrame2, '定位不同帧后模型画布像素随帧变化');
/* 播放恢复：按钮点击后时间前进，时间条指针仍可用 */
await page.click('.model-animplay');
await sleep(240);
const avPlay = await page.evaluate(() => ({ ...window.__modelHost.animView(), t: window.__modelHost.animTime() }));
ok(avPlay.paused === false && avPlay.t > 0.02, `点击播放恢复帧动画（t=${avPlay.t.toFixed(3)}）`);
await page.click('.model-animplay');
await sleep(80);
await page.screenshot({ path: path.join(outDir, 'model-b7-frames.png') });

ok(!errs.length, `页面无 JS/控制台错误（${errs.join(' | ').slice(0, 240)}）`);
ok(!fails.length, `无失败断言（${fails.length}）`);
await browser.close();
srv.close();
if (fails.length || errs.length) process.exit(1);
console.log('\nmodel-b7-ui-check: 全部通过');
