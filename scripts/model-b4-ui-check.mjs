/* ModelStudio B4 浏览器回归（puppeteer 真点击 + WebGL2），需先 npm run build。
 * 覆盖：样本下拉加载/切换、镜像 X（更新 counterpart / 删除后新建 / 改几何再更新）、tintindex 预览染色、
 *       display 槽位预览/左栏边框/重置/编辑视图、贴图帧动画（自动识别 4 帧、backwards 帧变化、暂停/播放、
 *       .mcmeta 文件上传、mcmeta 导出）、深链 ?model=door 自动进模型工作区，及截图。
 * 输出：out/model-b4.png、out/model-b4-display.png、out/model-b4-anim.png；临时 out/model-b4-test.mcmeta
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

const canvasUrl = () => page.evaluate(() => window.__modelHost.canvasUrl());
const painted = () => page.evaluate(async () => {
  const url = window.__modelHost.canvasUrl();
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let n = 0, colored = 0;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] > 20) { n++; if (Math.abs(d[i] - d[i - 1]) + Math.abs(d[i - 1] - d[i - 2]) > 24) colored++; }
  }
  return { w: img.width, h: img.height, opaque: n, colored };
});
const selectCubeByName = async (name) => {
  const okc = await page.evaluate((n) => {
    const btn = [...document.querySelectorAll('.model-cube .mc-pick')].find((b) => b.querySelector('.mc-name')?.textContent === n);
    if (btn) { btn.click(); return true; }
    return false;
  }, name);
  ok(okc, `左轨选中立方体 ${name}`);
  await sleep(120);
};
const clickModelButton = async (text) => {
  const r = await page.evaluate((t) => {
    const btn = [...document.querySelectorAll('.model-edit button')].find((b) => b.textContent.replace(/\s+/g, ' ').includes(t));
    if (btn) { btn.click(); return true; }
    return false;
  }, text);
  ok(r, `点击右栏按钮「${text}」`);
  await sleep(180);
  return r;
};
const waitDoc = (expr, timeout = 60000) => page.waitForFunction(expr, { timeout });
const waitTex = async () => { await page.waitForFunction('window.__modelHost.texturesReady()', { timeout: 30000 }); await sleep(220); };

/* ── 1) 初始页 + B4 入口 ── */
ok(await page.$('.model-body') !== null, '模型工作区已挂载');
const sampleOpts = await page.$$eval('.model-samplesel option', (els) => els.map((e) => e.value));
ok(sampleOpts.length === 5 && ['door', 'lamp', 'fence_post', 'armor_stand'].every((v) => sampleOpts.includes(v)), `样本下拉有 4 个样本（${sampleOpts.join(',')}）`);
const editText0 = await page.$eval('.model-edit', (el) => el.textContent);
ok(editText0.includes('展示') && editText0.includes('Java display 槽位'), '右栏出现「展示 display 槽位」段');
ok(await page.$('.model-dispsel') !== null, '展示槽位下拉存在');
ok(await page.$('.model-texstyle') !== null, '左栏贴图动画面板存在（当前贴图）');
ok(await page.$('.model-tintsel') !== null, '面面板有 tintindex 选择器');

/* ── 2) 样本加载 + 镜像 X（更新 / 删除后新建 / 改几何再更新） ── */
await page.select('.model-samplesel', 'door');
await waitDoc('window.__modelHost.doc().name === "oak_door"');
await waitTex();
ok((await page.evaluate(() => window.__modelHost.doc().elements.length)) === 2, '样本 door：2 个半门板立方体（26.4 原版 alpha 窗格门）');
ok((await page.$eval('.model-name', (el) => el.value)) === 'oak_door', '工程名更新为 oak_door');
const resVal = await page.$eval('.model-header select, .model-name ~ select', () => null).catch(() => null);
const resText = await page.evaluate(() => [...document.querySelectorAll('select option')].filter((o) => o.selected).map((o) => o.textContent).join('|'));
ok(resText.includes('16×32'), `分辨率下拉显示 16×32（${resText}）`);
/* door 已改为 26.4 原版 2 盒门；镜像配对改用 armor_stand 的 stand_arm_left/right 一对 */
await page.select('.model-samplesel', 'armor_stand');
await waitDoc('window.__modelHost.doc().name === "armor_stand"');
await waitTex();
await selectCubeByName('stand_arm_left');
const rightBefore = await page.evaluate(() => JSON.parse(JSON.stringify(window.__modelHost.doc().elements.find((e) => e.name === 'stand_arm_right'))));
await clickModelButton('镜像 X');
let selInfo = await page.evaluate(() => { const h = window.__modelHost; const d = h.doc(); const c = d.elements.find((e) => e.uuid === h.sel()); return { count: d.elements.length, name: c?.name, uuid: c?.uuid, westUv: c?.faces.west.uv }; });
ok(selInfo.count === 11, '镜像已有 counterpart：元素数仍为 11（更新而非新建）');
ok(selInfo.name === 'stand_arm_right', '选中切到 counterpart stand_arm_right');
ok(JSON.stringify(rightBefore.faces.west.uv) !== JSON.stringify(selInfo.westUv), '默认（UV 也镜像开）counterpart UV 按 X 轴翻转（同 Blockbench mirror_uv 默认 true）');
const flippedUv = selInfo.westUv;
/* 关掉「UV 也镜像」再镜像左立柱 → counterpart 沿用自己原有 UV（同 Blockbench maintainUV） */
await page.evaluate(() => { const lab = [...document.querySelectorAll('.model-edit label')].find((l) => l.textContent.includes('UV 也镜像')); lab?.querySelector('span')?.click(); });
await sleep(120);
await selectCubeByName('stand_arm_left');
await clickModelButton('镜像 X');
selInfo = await page.evaluate(() => { const h = window.__modelHost; const d = h.doc(); const c = d.elements.find((e) => e.uuid === h.sel()); return { count: d.elements.length, name: c?.name, westUv: c?.faces.west.uv }; });
ok(selInfo.count === 11 && selInfo.name === 'stand_arm_right', 'UV 也镜像关闭：仍更新原 counterpart');
ok(JSON.stringify(selInfo.westUv) === JSON.stringify(flippedUv), 'UV 也镜像关闭后 counterpart 沿用自己原有 UV（不二次翻转）');
/* 右立柱删除 → 选左立柱镜像 → 新建 counterpart */
await selectCubeByName('stand_arm_right');
await clickModelButton('删除');
await waitDoc('window.__modelHost.doc().elements.length === 10');
await selectCubeByName('stand_arm_left');
const leftUuid = await page.evaluate(() => window.__modelHost.sel());
await clickModelButton('镜像 X');
selInfo = await page.evaluate(() => { const h = window.__modelHost; const d = h.doc(); const c = d.elements.find((e) => e.uuid === h.sel()); return { count: d.elements.length, name: c?.name, uuid: c?.uuid, from: c?.from, to: c?.to, outliner: d.outliner }; });
ok(selInfo.count === 11, '无 counterpart：镜像新建第 11 个立方体');
ok(selInfo.uuid !== leftUuid && selInfo.name === 'stand_arm_right', '新立方体翻名 stand_arm_left → stand_arm_right');
ok(JSON.stringify(selInfo.from) === JSON.stringify([14, 9, 7]) && JSON.stringify(selInfo.to) === JSON.stringify([16, 15, 9]), '新立方体几何 [14,9,7]→[16,15,9]');
ok(selInfo.outliner.indexOf(leftUuid) + 1 === selInfo.outliner.indexOf(selInfo.uuid), '新立方体插在原立方体后（同一层）');
/* 改原立方体 from.x 0→1，再镜像：counterpart 跟随更新到 [14..15] */
await selectCubeByName('stand_arm_left');
await page.evaluate(() => window.__modelHost.setFieldArr('from', 0, 1));
await waitDoc('window.__modelHost.doc().elements.find((e) => e.name === "stand_arm_left").from[0] === 1');
await clickModelButton('镜像 X');
selInfo = await page.evaluate(() => { const h = window.__modelHost; const d = h.doc(); const c = d.elements.find((e) => e.uuid === h.sel()); return { count: d.elements.length, name: c?.name, from: c?.from, to: c?.to }; });
ok(selInfo.count === 11 && selInfo.name === 'stand_arm_right', '改几何再镜像：按名字配对更新 counterpart（不新建）');
ok(selInfo.from[0] === 14 && selInfo.to[0] === 15, `counterpart 跟随原 cube：${JSON.stringify(selInfo.from)}→${JSON.stringify(selInfo.to)}`);
await page.keyboard.press('Escape');

/* ── 3) tintindex 预览染色（样本 fence_post 立柱 tint=1） ── */
await page.select('.model-samplesel', 'fence_post');
await waitDoc('window.__modelHost.doc().name === "fence_post"');
await waitTex();
await selectCubeByName('fence_post');
await page.evaluate(() => { const b = [...document.querySelectorAll('.model-face')].find((x) => x.textContent.trim() === '南'); b?.click(); });
await sleep(120);
ok((await page.$eval('.model-tintsel', (el) => el.value)) === '1', '样本立柱南面（默认相机可见面）tintindex=1');
let tintLayers = await page.evaluate(() => window.__modelHost.meshInfo().layers);
const tint1 = tintLayers.find((l) => l.key === 'sample-fence-tex|tint:1');
ok(!!tint1 && Math.abs(tint1.tint[0] - 0x77 / 255) < 1e-6 && Math.abs(tint1.tint[1] - 0xab / 255) < 1e-6, '网格生成 tint:1 层（树叶色 #77ab2f）');
const canvasTintBefore = await canvasUrl();
await page.select('.model-tintsel', '0');
await waitDoc('window.__modelHost.doc().elements.find((e) => e.name === "fence_post").faces.south.tint === 0');
await sleep(180);
const canvasTintAfter = await canvasUrl();
tintLayers = await page.evaluate(() => window.__modelHost.meshInfo().layers);
const tint0 = tintLayers.find((l) => l.key === 'sample-fence-tex|tint:0');
ok(!!tint0 && Math.abs(tint0.tint[0] - 0x91 / 255) < 1e-6 && Math.abs(tint0.tint[1] - 0xbd / 255) < 1e-6, '改 tint 为 0 后网格层变为草地色 #91bd59');
ok(canvasTintBefore !== canvasTintAfter, '画布像素因 tintindex 染色变化');
const bbText = await page.evaluate(() => window.__modelHost.exportBbText());
ok(/"tint":\s*0/.test(bbText), '.bbmodel 导出写入 "tint": 0');
ok((await painted()).opaque > 3000, '画布仍正常绘制（不透明像素 > 3000）');

/* ── 4) 贴图帧动画：4 帧竖条自动识别 / backwards / 暂停播放 / mcmeta ── */
const newTex = await page.evaluate(() => {
  const cv = document.createElement('canvas'); cv.width = 16; cv.height = 64;
  const g = cv.getContext('2d');
  const cols = ['#ff2020', '#20ff20', '#2040ff', '#ffe020'];
  cols.forEach((c, i) => { g.fillStyle = c; g.fillRect(0, i * 16, 16, 16); });
  return window.__modelHost.addTexture({ name: 'flame.png', source: cv.toDataURL('image/png'), width: 16, height: 64 });
});
ok(typeof newTex === 'string' && newTex.length > 8, '通过 UI 流程添加 16×64 竖条帧贴图');
await waitDoc('window.__modelHost.doc().textures.length === 2');
await waitTex();
await waitDoc('window.__modelHost.doc().textures.some((t) => t.name === "flame.png")');
await sleep(250);
const texPanelText = await page.$eval('.model-texstyle', (el) => el.textContent);
ok(texPanelText.includes('4 帧'), `贴图动画面板显示 4 帧（${texPanelText.replace(/\s+/g, ' ').slice(0, 90)}）`);
ok(await page.$('.model-ords') !== null, '帧顺序下拉存在');
await page.select('.model-ords', 'backwards');
await waitDoc('window.__modelHost.doc().textures.find((t) => t.name === "flame.png").frame_order_type === "backwards"');
await page.evaluate(() => window.__modelHost.tickAnim(0));
await sleep(120);
const animFrame0 = await canvasUrl();
const f0info = await page.evaluate(() => { const t = window.__modelHost.doc().textures.find((x) => x.name === 'flame.png'); return { frame_time: t.frame_time, order: t.frame_order_type }; });
ok(f0info.frame_time === 1 && f0info.order === 'backwards', '帧动画字段 frametime=1 / backwards');
await page.evaluate(() => window.__modelHost.tickAnim(0.05));
await sleep(120);
const animFrame1 = await canvasUrl();
ok(animFrame0 !== animFrame1, 'backwards：tickAnim 0→0.05s 画布换帧（4→2? 实际 3→2）');
const tPaused = await page.evaluate(() => window.__modelHost.animTime());
await sleep(160);
const tPaused2 = await page.evaluate(() => window.__modelHost.animTime());
ok(Math.abs(tPaused - 0.05) < 1e-9 && Math.abs(tPaused2 - 0.05) < 1e-9, 'tickAnim 后动画暂停，时间不漂移');
/* 播放按钮：继续 → 时间前进 → 再点暂停 */
await page.click('.model-animplay');
await sleep(260);
const tPlaying = await page.evaluate(() => window.__modelHost.animTime());
ok(tPlaying > 0.09, `点击播放后动画时间前进（${tPlaying.toFixed(3)}s）`);
await page.click('.model-animplay');
await sleep(120);
const tStopped = await page.evaluate(() => window.__modelHost.animTime());
await sleep(140);
const tStopped2 = await page.evaluate(() => window.__modelHost.animTime());
ok(Math.abs(tStopped - tStopped2) < 1e-9, '再点暂停后时间停住');
/* 上传 .png.mcmeta（真实 file input） */
const mcPath = path.join(outDir, 'model-b4-test.mcmeta');
fs.writeFileSync(mcPath, JSON.stringify({ animation: { frametime: 2, interpolate: true, frames: [0, 2, 1, 3] } }));
const mcInput = await page.$('input[accept*=".mcmeta"]');
ok(!!mcInput, '存在 mcmeta 文件输入');
await mcInput.uploadFile(mcPath);
await waitDoc('(() => { const t = window.__modelHost.doc().textures.find((x) => x.name === "flame.png"); return t.frame_time === 2 && t.frame_interpolate === true && t.frame_order_type === "custom"; })()');
const mcFields = await page.evaluate(() => { const t = window.__modelHost.doc().textures.find((x) => x.name === 'flame.png'); return { frame_time: t.frame_time, interp: t.frame_interpolate, type: t.frame_order_type, order: t.frame_order }; });
ok(mcFields.frame_time === 2 && mcFields.interp === true && mcFields.order === '0 2 1 3', `mcmeta 上传生效：${JSON.stringify(mcFields)}`);
const statusMsg = await page.$eval('.model-hdstat', (el) => el.textContent);
ok(/已应用 mcmeta/.test(statusMsg), `状态栏提示 mcmeta：${statusMsg}`);
/* 插值半程：frametime=2、t=0.05s = 1 tick → blend 0.5 */
await page.evaluate(() => window.__modelHost.tickAnim(0.05));
await sleep(140);
const animInterp = await canvasUrl();
ok(animInterp !== animFrame1, 'mcmeta 插值/自定义顺序改变画布帧');
await page.screenshot({ path: path.join(outDir, 'model-b4-anim.png') });
const packFiles = await page.evaluate(() => window.__modelHost.pack({ name: 'anim_probe' }).files);
ok(packFiles.includes('assets/mccs/textures/block/flame.png.mcmeta'), '导出资源包包含 flame.png.mcmeta');
ok(packFiles.includes('assets/mccs/textures/block/flame.png'), '导出资源包包含 flame.png');
const animPanelText = await page.$eval('.model-texstyle', (el) => el.textContent.replace(/\s+/g, ' '));
ok(animPanelText.includes('单帧 16×16') && animPanelText.includes('frametime'), 'mcmeta 生效后左栏显示单帧尺寸与 frametime 控件');

/* ── 5) display 槽位预览（样本 door 自带 gui / ground） ── */
await page.select('.model-samplesel', 'door');
await waitDoc('window.__modelHost.doc().name === "oak_door"');
await waitTex();
const canvasEdit = await canvasUrl();
const boundsEdit = await page.evaluate(() => window.__modelHost.meshInfo().bounds);
await page.select('.model-dispsel', 'gui');
await waitDoc('window.__modelHost.displaySlot() === "gui"');
await sleep(300);
const guiState = await page.evaluate(() => { const h = window.__modelHost; return { slot: h.displaySlot(), disp: h.display(), mesh: h.meshInfo(), raw: JSON.parse(JSON.stringify(h.doc().display)) }; });
ok(guiState.slot === 'gui' && guiState.mesh.displaySlot === 'gui', '切到 gui 展示槽：画布网格套用 display');
ok(Math.abs(guiState.disp.rotation[0] - 30) < 1e-9 && Math.abs(guiState.disp.scale[0] - 0.625) < 1e-9, '读取样本 gui：rotation [30,45,0] / scale 0.625');
ok(JSON.stringify(guiState.mesh.bounds) !== JSON.stringify(boundsEdit), '展示变换后包围盒变化');
const badge = await page.$eval('.model-dispbadge', (el) => el.textContent);
ok(badge.includes('GUI') && badge.includes('gui'), `画布出现展示模式角标：${badge.replace(/\s+/g, ' ').trim()}`);
const canvasGui = await canvasUrl();
ok(canvasGui !== canvasEdit, '画布像素因 display 变换变化');
const pGui = await painted();
ok(pGui.opaque > 2500, `展示模式画布非空（不透明像素 ${pGui.opaque}）`);
await page.screenshot({ path: path.join(outDir, 'model-b4-display.png') });
/* 左手槽 + 修改 display：host.setDisplay 写入并在 UI 字段体现 */
await page.select('.model-dispsel', 'thirdperson_lefthand');
await waitDoc('window.__modelHost.displaySlot() === "thirdperson_lefthand"');
await page.evaluate(() => window.__modelHost.setDisplay('thirdperson_lefthand', { rotation: [10, 20, 30], translation: [1, 2, 3], scale: [0.5, 0.5, 0.5], mirror: [true, false, false] }));
await waitDoc('!!window.__modelHost.doc().display.thirdperson_lefthand');
const lh = await page.evaluate(() => { const h = window.__modelHost; return { disp: h.display(), raw: h.doc().display.thirdperson_lefthand, badge: document.querySelector('.model-dispbadge')?.textContent || '' }; });
ok(JSON.stringify(lh.raw.rotation) === JSON.stringify([10, 20, 30]) && JSON.stringify(lh.raw.translation) === JSON.stringify([1, 2, 3]), '左手槽 display 存储原始 rotation/translation');
ok(JSON.stringify(lh.raw.scale) === JSON.stringify([-0.5, 0.5, 0.5]), 'mirror X 导出为负 scale [-0.5,0.5,0.5]');
ok(lh.disp.mirror[0] === true && lh.disp.scale[0] === 0.5, '读取回槽位：mirror[0]=true / scale[0]=0.5');
ok(lh.badge.includes('thirdperson_lefthand'), '角标跟随切到左手槽');
ok((await painted()).opaque > 1500, '左手槽展示画布非空');
/* 重置槽位按钮 */
await page.click('.model-dispreset');
await waitDoc('!window.__modelHost.doc().display.thirdperson_lefthand');
const afterReset = await page.evaluate(() => window.__modelHost.display());
ok(afterReset.rotation.every((v) => v === 0) && afterReset.scale.every((v) => v === 1) && !afterReset.mirror.some(Boolean), '重置按钮清空槽位并回默认值');
/* 回编辑视图 */
await page.select('.model-dispsel', '');
await waitDoc('window.__modelHost.displaySlot() === ""');
await sleep(200);
ok(await page.$('.model-dispbadge') === null, '切回编辑视图后角标消失');
ok((await page.evaluate(() => window.__modelHost.meshInfo().displaySlot)) === null, '编辑视图 mesh.displaySlot=null');

/* ── 6) 最终截图：样本 armor_stand（11 盒） ── */
await page.select('.model-samplesel', 'armor_stand');
await waitDoc('window.__modelHost.doc().name === "armor_stand"');
await waitTex();
await sleep(250);
const asInfo = await page.evaluate(() => ({ cubes: window.__modelHost.doc().elements.length, quads: window.__modelHost.mesh(), stats: window.__modelHost.stats() }));
ok(asInfo.cubes === 11 && asInfo.quads === 66, `样本 armor_stand：11 盒 66 面（quads=${asInfo.quads}）`);
const pAs = await painted();
ok(pAs.opaque > 4000 && pAs.colored > 500, `盔甲架样本画布非空且有材质细节（${pAs.opaque}/${pAs.colored}）`);
await page.screenshot({ path: path.join(outDir, 'model-b4.png') });

/* ── 7) 深链 ?model=door：自动进模型工作区并加载样本 ── */
const page2 = await browser.newPage();
const errs2 = [];
page2.on('pageerror', (e) => errs2.push(e.message));
page2.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs2.push(m.text().slice(0, 160)); });
await page2.setViewport({ width: 1440, height: 860 });
await page2.goto(`http://127.0.0.1:${port}/?model=door`, { waitUntil: 'load' });
await page2.waitForFunction('window.__modelHost && window.__modelHost.ready()', { timeout: 120000 });
await page2.waitForFunction('window.__modelHost.doc().name === "oak_door"', { timeout: 30000 });
ok(await page2.$('.model-body') !== null, '深链 ?model=door 首屏直接落在模型工作区');
const dl = await page2.evaluate(() => ({ name: window.__modelHost.doc().name, cubes: window.__modelHost.doc().elements.length, res: window.__modelHost.doc().resolution, slot: window.__modelHost.displaySlot() }));
ok(dl.cubes === 2 && dl.res.width === 16 && dl.res.height === 32 && dl.slot === '', `深链加载 door：2 盒 16×32（${JSON.stringify(dl)}）`);
await page2.waitForFunction('window.__modelHost.texturesReady()', { timeout: 30000 });
ok(await page2.evaluate(() => !!window.__modelHost.doc().textures[0]?.source?.startsWith('data:image/png')), '深链样本贴图内嵌 PNG');
/* 深链 ?sample=armor_stand 也认 */
await page2.goto(`http://127.0.0.1:${port}/?sample=armor_stand`, { waitUntil: 'load' });
await page2.waitForFunction('window.__modelHost && window.__modelHost.ready()', { timeout: 120000 });
await page2.waitForFunction('window.__modelHost.doc().name === "armor_stand"', { timeout: 30000 });
ok((await page2.evaluate(() => window.__modelHost.doc().elements.length)) === 11, '深链 ?sample=armor_stand 加载 11 盒样本');
await page2.close();

ok(errs.length === 0, `主页面无 JS/控制台错误${errs.length ? '：' + errs.slice(0, 3).join(' | ') : ''}`);
ok(errs2.length === 0, `深链页面无 JS/控制台错误${errs2.length ? '：' + errs2.slice(0, 3).join(' | ') : ''}`);

await browser.close();
srv.close();
if (fails.length) {
  console.error(`\nmodel-b4-ui-check: ${fails.length} 项失败`);
  for (const f of fails) console.error(' - ' + f);
  process.exit(1);
}
console.log('\nmodel-b4-ui-check: 全部通过');
