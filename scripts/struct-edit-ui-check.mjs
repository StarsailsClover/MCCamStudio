/* 结构编辑 UI 回归（浏览器端，纯 puppeteer；需要先 npm run build）
 * 验证：编辑面板/调色板搜索、窗口接口 setBlock/undo/redo、真实鼠标左键放置 / 右键删除 / Alt 吸管 / Shift 拖拽框选 + 填充、
 * 工具条旋转 / 撤销、导出 gzip .nbt 字节，最后存一张 out/struct-edit.png。
 * 用法：node scripts/struct-edit-ui-check.mjs [--keep]
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
await page.setViewport({ width: 1280, height: 800 });
await page.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => window.__ws('结构'));
await page.waitForSelector('.struct-rail', { timeout: 60000 });
await page.waitForFunction('window.__struct && window.__struct.ready && window.__struct.doc()', { timeout: 120000 });

const fails = [];
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : ' FAIL ') + msg); if (!cond) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── 1) 面板 / 调色板 ── */
ok(await page.$('.struct-edit') !== null, '右侧编辑面板存在');
const blkCount0 = await page.$$eval('.struct-blk', (els) => els.length);
ok(blkCount0 === 140, `调色板默认渲染前 140 项（${blkCount0}）`);
const totalBlocks = await page.$eval('.struct-edit .struct-find .mono', (el) => Number(el.textContent));
ok(totalBlocks === 1303, `调色板总数 1303（blocks.min.json 全量，本身不含空气）实际 ${totalBlocks}`);
await page.click('.struct-edit .struct-find input');
await page.type('.struct-edit .struct-find input', 'diamond_block');
await sleep(80);
const blkFiltered = await page.$$eval('.struct-blk', (els) => els.map((e) => e.textContent));
ok(blkFiltered.length === 1 && blkFiltered[0] === 'diamond_block', `搜索 diamond_block 只剩 1 项（${blkFiltered.join(',')}）`);
await page.click('.struct-blk');
const picked = await page.evaluate(() => window.__struct.edit.picked());
ok(picked.name === 'minecraft:diamond_block', `选中笔刷方块 diamond_block（${picked.name}）`);

/* ── 2) 文档接口：setBlock / undo / redo / stats ── */
const probe = await page.evaluate(() => {
  const S = window.__struct;
  const doc = S.doc();
  const [sx, sy, sz] = doc.size;
  /* 所有「顶上还有空气」的柱子顶面，作为鼠标放置的候选靶子（最高的在前） */
  const at = (x, y, z) => doc.blocks[(y * sz + z) * sx + x];
  const cands = [];
  for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) {
    let top = -1;
    for (let y = 0; y < sy; y++) if (at(x, y, z)) top = y;
    if (top >= 0 && top + 1 < sy) cands.push({ x, y: top, z });
  }
  cands.sort((a, b) => b.y - a.y);
  const before = S.stats().blocks;
  const placed = S.edit.setBlock(0, 0, 0, 'minecraft:diamond_block');
  const nd = S.doc();
  const after = nd.blocks[0] === nd.palette.findIndex((e) => e.name === 'minecraft:diamond_block') + 1 && nd.palette[nd.blocks[0] - 1].name === 'minecraft:diamond_block';
  const statsAfter = S.stats().blocks;
  const undone = S.edit.undo();
  const docAfterUndo = S.doc().blocks[0];
  const redone = S.edit.redo();
  const docAfterRedo = S.doc().blocks[0];
  return {
    cands, placed, after, before, statsAfter, undone, docAfterUndo, redone, docAfterRedo,
    canvas: (() => { const r = document.querySelector('.struct-stage canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })(),
    panel: (() => { const r = document.querySelector('.struct-edit').getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; })(),
  };
});
ok(probe.placed === true && probe.after === true, 'doc.edit.setBlock(0,0,0) 生效');
ok(probe.undone === true && probe.docAfterUndo === 0, 'undo 还原 (0,0,0)');
ok(probe.redone === true && probe.docAfterRedo !== 0, 'redo 恢复 (0,0,0)');
ok(probe.statsAfter === probe.before + 1, `stats().blocks +1（${probe.before} → ${probe.statsAfter}）`);
await page.evaluate(() => window.__struct.edit.undo());

/* ── 3) 真实鼠标：左键放到顶面 → 右键删除 ── */
/* 从高到低试候选柱子的顶面，找到第一个「射线确实先打到这块」且落在可点区的靶子 */
let target = null, topPt = null;
for (const c of probe.cands) {
  const pt = await page.evaluate(({ x, y, z }) => window.__struct.project([x + 0.5, y + 1, z + 0.5]), c);
  if (!(pt.x > probe.canvas.x + 40 && pt.x < probe.panel.left - 20 && pt.y > probe.canvas.y + 50 && pt.y < probe.canvas.y + probe.canvas.h - 30)) continue;
  await page.mouse.move(pt.x, pt.y);
  await sleep(40);
  const hv = await page.evaluate(() => window.__struct.marks().hover);
  if (hv && hv.cell && hv.cell[0] === c.x && hv.cell[1] === c.y + 1 && hv.cell[2] === c.z) { target = c; topPt = pt; break; }
}
ok(!!target, `找到无遮挡的顶面靶子：${target ? `(${target.x},${target.y},${target.z}) 投影 (${Math.round(topPt.x)},${Math.round(topPt.y)})` : 'none'}`);
const hover = await page.evaluate(() => window.__struct.marks().hover);
ok(hover && hover.cell && hover.cell[0] === target.x && hover.cell[1] === target.y + 1 && hover.cell[2] === target.z,
  `悬停线框落在落点格 (${hover?.cell})`);
await page.mouse.click(topPt.x, topPt.y);
await sleep(120);
const afterClick = await page.evaluate(({ x, y, z }) => {
  const S = window.__struct, d = S.doc();
  const v = d.blocks[((y + 1) * d.size[2] + z) * d.size[0] + x];
  return { v, name: v ? d.palette[v - 1].name : null, undo: S.doc().format };
}, target);
ok(afterClick.name === 'minecraft:diamond_block', `左键放到顶面 (${target.x},${target.y + 1},${target.z}) = ${afterClick.name}`);

const placedPt = await page.evaluate(({ x, y, z }) => window.__struct.project([x + 0.5, y + 2, z + 0.5]), target);
await page.mouse.click(placedPt.x, placedPt.y, { button: 'right' });
await sleep(120);
const afterRight = await page.evaluate(({ x, y, z }) => {
  const S = window.__struct, d = S.doc();
  return d.blocks[((y + 1) * d.size[2] + z) * d.size[0] + x];
}, target);
ok(afterRight === 0, '右键删除刚放的方块');

/* ── 4) Alt + 左键吸管 ── */
const pickPt = await page.evaluate(({ x, y, z }) => window.__struct.project([x + 0.5, y + 1, z + 0.5]), target);
await page.keyboard.down('Alt');
await page.mouse.click(pickPt.x, pickPt.y);
await page.keyboard.up('Alt');
await sleep(100);
const picked2 = await page.evaluate(() => window.__struct.edit.picked());
ok(picked2.name !== 'minecraft:diamond_block', `Alt 点击吸取到目标方块：${picked2.name}`);

/* ── 5) Shift + 拖拽框选 → 填充 → 擦除 ── */
await page.evaluate(() => window.__struct.edit.setPicked('minecraft:gold_block'));
await page.keyboard.down('Shift');
await page.mouse.move(topPt.x, topPt.y);
await page.mouse.down();
await page.mouse.move(topPt.x + 26, topPt.y + 18, { steps: 4 });
await sleep(60);
await page.mouse.up();
await page.keyboard.up('Shift');
await sleep(80);
const selInfo = await page.evaluate(() => ({ sel: window.__struct.marks().sel, bar: !!document.querySelector('.struct-selbtns') }));
ok(selInfo.sel && selInfo.sel.a && selInfo.sel.b, `Shift 拖拽出了选区：${JSON.stringify(selInfo.sel)}`);
ok(selInfo.bar, '选区操作按钮出现');
const selText = await page.$eval('.struct-selrow', (el) => el.textContent);
ok(/\d+,\d+,\d+ → \d+,\d+,\d+/.test(selText), `选区范围文案：${selText}`);
await page.click('.struct-selbtns .btn.on');
await sleep(120);
const filled = await page.evaluate(() => {
  const S = window.__struct, d = S.doc();
  const cnt = d.blocks.reduce((n, v) => n + (v && d.palette[v - 1].name === 'minecraft:gold_block' ? 1 : 0), 0);
  return { cnt, sel: S.marks().sel };
});
ok(filled.cnt > 0 && filled.sel === null, `填充选区写入 ${filled.cnt} 格 gold_block 并清空选区`);
await page.evaluate(() => window.__struct.edit.undo());
const undoneFill = await page.evaluate(() => {
  const S = window.__struct, d = S.doc();
  return d.blocks.reduce((n, v) => n + (v && d.palette[v - 1].name === 'minecraft:gold_block' ? 1 : 0), 0);
});
ok(undoneFill === 0, 'undo 撤销填充');

/* ── 6) 工具条：旋转 90° → 尺寸交换；再撤销回来；镜像；尺寸调整 ── */
await page.evaluate(() => window.__struct.load('accessory'));
await page.waitForFunction('window.__struct.cur() === "accessory" && window.__struct.stats().size[2] === 5', { timeout: 30000 });
await sleep(200);
await page.click('.struct-tools .area-icon[title^="顺时针旋转"]');
await sleep(150);
let size = await page.evaluate(() => window.__struct.doc().size);
ok(size[0] === 5 && size[1] === 2 && size[2] === 3, `工具条旋转 90°：3×2×5 → ${size.join('×')}`);
const undoEnabled = await page.$eval('.struct-tools .area-icon[title^="撤销"]', (el) => !el.disabled);
ok(undoEnabled, '撤销按钮可用');
await page.click('.struct-tools .area-icon[title^="撤销"]');
await sleep(150);
size = await page.evaluate(() => window.__struct.doc().size);
ok(size[0] === 3 && size[1] === 2 && size[2] === 5, `撤销旋转：${size.join('×')}`);
await page.click('.struct-tools .area-icon[title^="镜像：翻 X"]');
await sleep(150);
const mirrorHist = await page.evaluate(() => ({
  undo: !document.querySelector('.struct-tools .area-icon[title^="撤销"]').disabled,
  redo: !document.querySelector('.struct-tools .area-icon[title^="重做"]').disabled,
}));
ok(mirrorHist.undo && !mirrorHist.redo, `镜像后撤销可用、重做不可用（新分支清掉 redo）`);
await page.click('.struct-tools .area-icon[title^="撤销"]');
await sleep(120);
/* 尺寸：三段 NumberField 直接改 DOM 输入不方便，走接口 + 面板按钮 disabled 状态检查 */
const sizeBefore = await page.evaluate(() => window.__struct.doc().size.slice());
const resized = await page.evaluate(() => window.__struct.edit.resize([4, 3, 6]));
size = await page.evaluate(() => window.__struct.doc().size);
ok(resized === true && size.join() === '4,3,6', `尺寸调整 3×2×5 → ${size.join('×')}（原 ${sizeBefore.join('×')}）`);
await page.evaluate(() => window.__struct.edit.undo());

/* ── 7) 导出 gzip .nbt ── */
const gz = await page.evaluate(async () => {
  const b = await window.__struct.edit.exportBytes();
  return b ? { head: b.slice(0, 2), len: b.length } : null;
});
ok(gz && gz.head[0] === 0x1f && gz.head[1] === 0x8b && gz.len > 40, `exportBytes 是 gzip（${gz?.len} 字节）`);

/* ── 8) 截图留档 ── */
await page.evaluate(() => window.__struct.edit.selectBox([0, 0, 0], [1, 0, 1]));
await sleep(150);
fs.mkdirSync('out', { recursive: true });
await page.screenshot({ path: 'out/struct-edit.png' });
ok(fs.existsSync('out/struct-edit.png'), '截图 out/struct-edit.png');
ok(errs.length === 0, `无页面脚本错误${errs.length ? '：' + errs.slice(0, 3).join(' | ') : ''}`);

await browser.close();
srv.close();
console.log(`\nstruct-edit-ui-check: ${fails.length ? fails.length + ' failed' : 'all passed'}`);
if (fails.length) process.exit(1);
