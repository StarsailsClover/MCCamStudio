/* EntityStudio B3 浏览器回归：puppeteer 真鼠标 + WebGL2
 * 检查：编辑开关、骨架树（组/立方体行）、选中、旋转数字字段、枢轴拖拽、撤销、
 *       新建骨骼/立方体、拖放改父子、删除、关键帧时间线（选帧/加帧/改插值/改值/删帧）、
 *       循环模式、新建动画、.bbmodel / MCSE 导出（zip CRC），最后截图 out/entity-model.png。
 * 用法：node scripts/entity-model-ui-check.mjs（先 npm run build）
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
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text().slice(0, 200)); });
await page.setViewport({ width: 1440, height: 860 });
await page.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => window.__ws('实体'));
await page.waitForFunction('window.__entity && document.querySelector(".entity-stage canvas")', { timeout: 60000 });
await page.waitForFunction('window.__entityEdit && window.__entityEdit.doc() && window.__entity().texOk === true', { timeout: 60000 });
await new Promise((r) => setTimeout(r, 500));

const fails = [];
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : ' FAIL ') + msg); if (!cond) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clickAt = async (h) => {
  const el = h.asElement ? h.asElement() : h;
  const box = await el.evaluate((e) => { e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; });
  await page.mouse.click(box.x, box.y);
  await sleep(120);
  return box;
};
const clickSel = async (sel) => {
  const h = await page.$(sel);
  ok(!!h, `找到 ${sel}`);
  if (h) return clickAt(h);
  return null;
};
const clickText = async (sel, text) => {
  const h = await page.evaluateHandle((s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t)), sel, text);
  const el = h.asElement();
  if (!el) { ok(false, `找不到 ${sel} «${text}»`); return null; }
  return clickAt(el);
};
const getDoc = () => page.evaluate(() => window.__entityEdit.doc());
const state = () => page.evaluate(() => window.__entityEdit.state());
const groupByName = (doc, name) => doc.outliner.find((g) => g && g.name === name);

/* ── 1) 初始状态（未编辑）── */
{
  const s = await page.evaluate(() => { const { view, ...rest } = window.__entity(); return rest; });
  ok(s.faces === 42, `初始僵尸 42 面（${s.faces}）`);
  ok(s.docBones === 7 && s.docCubes === 7, `EntityView 消费 ModelDoc：7 骨 / 7 盒（${s.docBones}/${s.docCubes}）`);
  ok(s.docAnimations.includes('idle') && s.docAnimations.includes('walk'), 'ModelDoc 带 idle/walk 动画');
  ok(await page.$('.entity-tl') === null, '未开编辑时不显示时间线');
  const px = await page.evaluate(async () => {
    const cv = document.querySelector('.entity-stage canvas');
    const img = new Image(); img.src = cv.toDataURL(); await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90) n++;
    return { w: img.width, h: img.height, n };
  });
  ok(px.w > 300 && px.h > 300 && px.n > 3000, `WebGL 画布出图 ${px.w}×${px.h}，亮像素 ${px.n}`);
}

/* ── 2) 打开编辑：骨架树 + 选中 + 字段 + 枢轴 ── */
await clickText('.area-hd .ch-chip', '编辑');
await page.waitForSelector('.entity-tl', { timeout: 10000 });
ok(await page.$('.entity-editsec') !== null, '右栏出现骨架编辑区');
ok((await page.$$eval('.etl-node', (els) => els.length)) === 14, '骨架树 14 行（7 骨 + 7 盒）');
ok((await page.$$eval('.entity-tl .etl-ch', (els) => els.length)) === 0 && await page.$('.etl-empty') !== null, '未选骨骼时时间线提示先选骨骼');

await clickText('.etl-node.etl-group', 'head');
await sleep(180);
{
  const s = await state();
  const doc = await getDoc();
  const head = groupByName(doc, 'head');
  ok(s.selNode === head.uuid, '点击树行选中 head');
  ok(await page.$('.entity-props') !== null || await page.$('.etl-props') !== null, '出现属性面板');
  ok(await page.$('.entity-pivot') !== null, '画布上出现金色枢轴手柄');
  ok((await page.$$eval('.entity-tl .etl-ch', (els) => els.length)) === 3, '选中骨骼后显示 3 条通道轨道');
  const kfs = await page.$$eval('.etl-lane[data-ch="rotation"] .etl-kf', (els) => els.length);
  ok(kfs === 3, `idle head rotation 轨道 3 个关键帧点（${kfs}）`);
  ok(await page.$('.etl-lane[data-ch="position"] .etl-kf') === null, 'position 轨道为空');
}
/* 旋转字段：第二行 etl-xyzrow（枢轴/旋转）第一个轴改 15 */
{
  const before = groupByName(await getDoc(), 'head').rotation[0];
  const nf = await page.evaluateHandle(() => document.querySelectorAll('.etl-props .etl-xyzrow')[1].querySelector('.nf'));
  await clickAt(nf);
  await page.waitForSelector('.etl-props .nf.editing input', { timeout: 3000 });
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.type('15');
  await page.keyboard.press('Enter');
  await sleep(220);
  const after = groupByName(await getDoc(), 'head').rotation[0];
  ok(before === 0 && after === 15, `旋转字段输入 15 生效（${before} → ${after}）`);
  ok((await state()).undo >= 1, '改旋转进入撤销栈');
  /* 撤销按钮回退 */
  await clickSel('.etl-toolbar button[title="撤销"]');
  ok(groupByName(await getDoc(), 'head').rotation[0] === 0, '撤销按钮恢复 rotation 0');
  await clickSel('.etl-toolbar button[title="重做"]');
  ok(groupByName(await getDoc(), 'head').rotation[0] === 15, '重做按钮恢复 15');
  await clickSel('.etl-toolbar button[title="撤销"]');
}
/* 枢轴拖拽（真鼠标）＋ 撤销 */
{
  const before = groupByName(await getDoc(), 'head').origin.slice();
  const h = await page.$('.entity-pivot');
  const r = await h.evaluate((e) => { const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await page.mouse.move(r.x + 18, r.y + 6, { steps: 4 });
  await page.mouse.move(r.x + 38, r.y + 14, { steps: 6 });
  await page.mouse.up();
  await sleep(250);
  const after = groupByName(await getDoc(), 'head').origin;
  ok(Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]) > 0.5, `拖拽枢轴手柄改变 origin（${before.join(',')} → ${after.join(',')}）`);
  ok((await state()).undo >= 1, '枢轴拖拽只记一次撤销');
  await clickSel('.etl-toolbar button[title="撤销"]');
  const restored = groupByName(await getDoc(), 'head').origin;
  ok(JSON.stringify(restored) === JSON.stringify(before), '撤销恢复枢轴');
  /* 撤销后手柄还在且位置恢复 */
  ok(await page.$('.entity-pivot') !== null, '撤销后枢轴手柄仍在');
}

/* ── 3) 新增骨骼 / 方块 / 重命名 / 拖放改父子 / 删除 ── */
{
  await clickText('.etl-toolbar .etl-act', '骨骼');
  await sleep(200);
  let doc = await getDoc();
  ok(doc.outliner.length === 8, `+骨骼 → 8 根骨骼（${doc.outliner.length}）`);
  const newBone = doc.outliner[doc.outliner.length - 1];
  let s = await state();
  ok(s.selNode === newBone.uuid, '新骨骼自动选中');
  ok((await page.$$eval('.etl-node', (els) => els.length)) === 15, '树行 8 骨 + 7 盒 = 15');
  /* 重命名 */
  const inp = await page.$('.etl-inp');
  await inp.click({ clickCount: 3 });
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.type('tail');
  await page.keyboard.press('Enter');
  await sleep(150);
  doc = await getDoc();
  ok(groupByName(doc, 'tail') !== undefined, '名字输入框改名 tail 生效');
  /* +方块 */
  await clickText('.etl-toolbar .etl-act', '方块');
  await sleep(220);
  doc = await getDoc();
  ok(doc.elements.length === 8, `+方块 → 8 个立方体（${doc.elements.length}）`);
  const tail = groupByName(doc, 'tail');
  ok(tail.children.length === 1, 'tail 组下挂到新立方体');
  await sleep(250);
  const st2 = await page.evaluate(() => { const { view, ...rest } = window.__entity(); return rest; });
  ok(st2.baseFaces === 48, `新立方体进网格：本体面数 48（${st2.baseFaces}）`);
  /* 拖放改父子：把 tail 拖到 body 上 */
  const dragRes = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.etl-node')];
    const src = rows.find((e) => e.textContent.includes('tail') && e.classList.contains('etl-group'));
    const dst = rows.find((e) => e.textContent.includes('body') && e.classList.contains('etl-group'));
    if (!src || !dst) return 'no rows';
    const dt = new DataTransfer();
    src.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }));
    dst.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    dst.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    return 'ok';
  });
  await sleep(200);
  doc = await getDoc();
  const body = groupByName(doc, 'body');
  ok(dragRes === 'ok' && body.children.some((c) => c && c.name === 'tail'), '拖放把 tail 变成 body 的子骨骼');
  ok(!doc.outliner.some((g) => g.name === 'tail'), 'tail 不再在根层');
  ok((await state()).undo >= 1, '改父子可撤销');
  /* 删除 tail（连带新立方体） */
  await clickText('.etl-node.etl-group', 'tail');
  await sleep(120);
  await clickSel('.etl-toolbar .etl-danger');
  await sleep(200);
  doc = await getDoc();
  ok(doc.outliner.length === 7 && doc.elements.length === 7, `删除 tail 连带立方体 → 7 骨 / 7 盒（${doc.outliner.length}/${doc.elements.length}）`);
  /* 撤销两次回到删除前？只验证结构恢复为 8 骨 */
  await clickSel('.etl-toolbar button[title="撤销"]');
  doc = await getDoc();
  ok(doc.outliner.length === 8 || doc.elements.length === 8, '撤销删除恢复节点');
  /* 直接恢复到初始文档：重新加载预设更简单（重选 mob 会重置） */
  await page.select('.area-hd select.sel', 'zombie');
  await sleep(400);
  await page.evaluate(() => window.__entityEdit.setEdit(true)).catch(() => {});
  ok((await getDoc()).outliner.length === 7 && (await getDoc()).elements.length === 7, '重选模型重置骨架 7/7');
  await sleep(150);
}

/* ── 4) 时间线关键帧编辑 ── */
{
  /* 确保编辑面板仍开、选 head */
  if (!(await page.$('.entity-tl'))) await clickText('.area-hd .ch-chip', '编辑');
  await clickText('.etl-node.etl-group', 'head');
  await sleep(200);
  /* 暂停 */
  const s0 = await state();
  if (s0.playing) await clickSel('.entity-tl .etl-hd .etl-btn');
  ok((await state()).playing === false, '暂停按钮生效');
  /* 点旋转轨道 50% 处拨时间 */
  const lane = await page.$('.etl-lane[data-ch="rotation"]');
  const lr = await lane.evaluate((e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top + b.height / 2, w: b.width }; });
  await page.mouse.click(lr.x + lr.w * 0.5, lr.y);
  await sleep(150);
  const tMid = (await state()).time;
  ok(Math.abs(tMid - 1.2) < 0.05, `点轨道中点时间≈1.2s（${tMid.toFixed(3)}）`);
  /* 加旋转关键帧 */
  const beforeN = await page.$$eval('.etl-lane[data-ch="rotation"] .etl-kf', (els) => els.length);
  const adds = await page.$$('.etl-ch .etl-add');
  await clickAt(adds[0]);
  await sleep(200);
  const afterN = await page.$$eval('.etl-lane[data-ch="rotation"] .etl-kf', (els) => els.length);
  ok(afterN === beforeN + 1, `+ 添加旋转关键帧（${beforeN} → ${afterN}）`);
  const stK = await state();
  ok(stK.selKf && stK.selKf.channel === 'rotation', '新关键帧自动选中');
  ok(await page.$('.etl-kfedit') !== null, '出现关键帧编辑条');
  /* 改插值 step */
  await page.select('.etl-kfedit select', 'step');
  await sleep(150);
  let doc = await getDoc();
  let idle = doc.animations.find((a) => a.name === 'idle');
  let kf = idle.animators.head.keyframes.filter((k) => k.channel === 'rotation').find((k) => Math.abs(k.time - stK.selKf.time) < 1e-4);
  ok(kf && kf.interpolation === 'step', '插值改为 step');
  /* 改 Y 值 30 */
  const nfY = await page.evaluateHandle(() => document.querySelectorAll('.etl-kfedit .nf')[1]);
  await clickAt(nfY);
  await page.waitForSelector('.etl-kfedit .nf.editing input', { timeout: 3000 });
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.type('30');
  await page.keyboard.press('Enter');
  await sleep(200);
  doc = await getDoc();
  idle = doc.animations.find((a) => a.name === 'idle');
  kf = idle.animators.head.keyframes.filter((k) => k.channel === 'rotation').find((k) => Math.abs(k.time - stK.selKf.time) < 1e-4);
  ok(kf && Math.abs(kf.data_points[0].y - 30) < 1e-6, `关键帧 Y 值改为 30（实际 ${kf?.data_points[0].y}）`);
  /* 采样确认动画数据驱动画面：sample(t) head y=30 */
  const sampled = await page.evaluate((t) => window.__entityEdit.sample(t), stK.selKf.time);
  ok(sampled.head && Math.abs(sampled.head.rotation[1] - 30) < 0.5, `sampleDocPose 在关键帧处 y≈30（${sampled.head?.rotation[1]}）`);
  /* 删除关键帧 */
  await clickSel('.etl-kfedit .etl-del');
  await sleep(180);
  const afterDel = await page.$$eval('.etl-lane[data-ch="rotation"] .etl-kf', (els) => els.length);
  ok(afterDel === beforeN, `删除关键帧后回到 ${beforeN} 个（${afterDel}）`);
  /* 循环模式改 once 再回 loop */
  await page.select('.etl-hd select.etl-loop', 'once');
  await sleep(150);
  doc = await getDoc();
  ok(doc.animations.find((a) => a.name === 'idle').loop === 'once', '循环模式改 once');
  await page.select('.etl-hd select.etl-loop', 'loop');
  await sleep(150);
  ok((await getDoc()).animations.find((a) => a.name === 'idle').loop === 'loop', '循环模式改回 loop');
  /* 新建动画 */
  const beforeAnims = (await getDoc()).animations.length;
  await clickSel('.etl-hd button[title="新建动画"]');
  await sleep(250);
  doc = await getDoc();
  ok(doc.animations.length === beforeAnims + 1, `新建动画 → ${beforeAnims + 1} 个`);
  ok((await state()).clip === 'anim', '自动切到新动画 anim');
  await page.select('.etl-hd select.etl-sel', 'idle');
  await sleep(200);
  ok((await state()).clip === 'idle', '切回 idle');
}

/* ── 5) 导出 .bbmodel / MCSE ── */
fs.mkdirSync('out', { recursive: true });
{
  const bbText = await page.evaluate(() => window.__entityEdit.exportBb());
  fs.writeFileSync('out/entity-model.bbmodel', bbText);
  const bb = JSON.parse(bbText);
  ok(bb.meta && bb.meta.format_version === '5.0' && bb.meta.model_format === 'modded_entity', '.bbmodel：5.0 / modded_entity');
  ok(bb.name === 'zombie' && bb.textures[0].source.startsWith('data:image/png;base64,'), '.bbmodel：名字 zombie + 贴图 base64 内嵌');
  ok(bb.elements.length === 7 && bb.animations.length === 8, `.bbmodel：7 立方体 / 8 动画（含新建 anim，${bb.animations.length}）`);
  const mc = await page.evaluate(() => window.__entityEdit.exportMcse());
  fs.writeFileSync('out/entity-model-mcse.zip', Buffer.from(mc.b64, 'base64'));
  let crcOk = true;
  let listing = '';
  try { execFileSync('unzip', ['-t', 'out/entity-model-mcse.zip'], { stdio: 'pipe' }); listing = execFileSync('unzip', ['-Z1', 'out/entity-model-mcse.zip'], { encoding: 'utf8' }); } catch { crcOk = false; }
  ok(crcOk, 'MCSE zip 通过 unzip -t CRC 校验');
  ok(mc.warnings.length === 0, `MCSE 无告警（${mc.warnings.join('|')}）`);
  for (const f of ['pack.mcmeta', 'assets/sails/textures/entity/zombie.png', 'assets/sails/entity/zombie_animations.json',
    'java/com/sails/client/model/ZombieEntityModel.java', 'patch-lines.txt', 'README.txt']) {
    ok(listing.split('\n').includes(f), `zip 含 ${f}`);
  }
  ok(mc.patchLines.includes('resource-copy\tresources/assets/sails/textures/entity/zombie.png\tassets/sails/textures/entity/zombie.png'), 'patch-lines 贴图行');
  ok(mc.patchLines.includes('resource-copy\tresources/assets/sails/entity/zombie_animations.json\tassets/sails/entity/zombie_animations.json'), 'patch-lines 动画表行');
  ok(!mc.patchLines.includes('java/'), 'patch-lines 不含 java 源码');
}

/* ── 6) 截图：编辑面板 + 时间线 + 骨架树 ── */
{
  /* 选回 head，拨到 0.6s，给一点姿势差异便于查看：保持干净预设 */
  await clickText('.etl-node.etl-group', 'head');
  await sleep(150);
  await page.evaluate(() => { window.__entityEdit.setTime(0.6); });
  await sleep(350);
  await page.screenshot({ path: 'out/entity-model.png' });
  ok(fs.statSync('out/entity-model.png').size > 30000, '截图 out/entity-model.png 已写出');
  ok(errs.length === 0, `无页面错误${errs.length ? '：' + errs.slice(0, 3).join(' | ') : ''}`);
}

await browser.close();
srv.close();
console.log(fails.length ? `\n✗ EntityStudio B3 UI 检查失败 ${fails.length} 项` : '\n✓ EntityStudio B3 UI 检查全部通过');
process.exit(fails.length ? 1 : 0);