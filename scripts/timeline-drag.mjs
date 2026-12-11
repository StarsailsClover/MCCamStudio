/* timeline-drag —— 关键帧轨道上真的拖动一帧，验证它落到吸附后的新时间
 *
 * 用真实的 page.mouse 事件（不是 dispatchEvent），这样 pointer capture、
 * React 的合成事件链路都会被走到。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    const ct = u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css' : u.endsWith('.png') ? 'image/png' : 'text/html';
    r.writeHead(200, { 'content-type': ct });
    r.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 1000, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 200)));
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__mccam && window.__mccam.scene', { timeout: 300000 });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });

/* 复制一个内置动作成可编辑副本：点「复制『挥手』」 */
/* 面板在长（贴结构、旋转角都是 select），别按下标取；
 * 按「哪个 select 里有『挥手』这一项」找，再把它的 value 设成那一项 */
await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.textContent.includes('挥手')));
  if (!s) throw new Error('no action select');
  const opt = [...s.options].find((o) => o.textContent.includes('挥手'));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, opt.value); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 400));
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('复制'));
  if (b) b.click();
});
await page.waitForFunction("document.querySelector('.keytrack')", { timeout: 5000 });
/* 编辑器在左栏很下面，先滚进视口，否则鼠标坐标落在视口外、一个事件都打不中 */
await page.evaluate(() => document.querySelector('.keytrack').scrollIntoView({ block: 'center' }));
await new Promise((r) => setTimeout(r, 300));

const before = await page.evaluate(() => window.__track().keys.map((k) => k.t));
ok('复制后有关键帧', before.length >= 2, 'n=' + before.length);

/* 找一个不贴着 0 或末尾的帧来拖，避免撞到 0/duration 边界把断言搞脏 */
const idx = await page.evaluate(() => {
  const t = window.__track();
  let best = 0, bestD = -1;
  t.keys.forEach((k, i) => {
    const d = Math.min(k.t, t.duration - k.t);
    if (d > bestD) { bestD = d; best = i; }
  });
  return best;
});
const box = await page.evaluate((i) => {
  const el = document.querySelectorAll('.keytrack .kt-key')[i];
  const r = el.getBoundingClientRect();
  const tr = document.querySelector('.keytrack').getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: tr.width, left: tr.left, dur: window.__track().duration };
}, idx);

/* 往右拖 18% 轨道宽度 */
const dx = box.w * 0.18;
const x0 = box.x, y0 = box.y;
await page.mouse.move(x0, y0);
await page.mouse.down();
for (let k = 1; k <= 6; k++) {
  await page.mouse.move(x0 + (dx * k) / 6, y0);
  await new Promise((r) => setTimeout(r, 60));
}
await page.mouse.up();
await new Promise((r) => setTimeout(r, 300));

const after = await page.evaluate(() => ({
  keys: window.__track().keys.map((k) => k.t),
  sel: window.__track().keys.length,
  playhead: +document.body.innerText.match(/([\d.]+)\s*\/\s*[\d.]+s/)?.[1],
}));

console.log('  before', before.map((v) => v.toFixed(2)).join(' '));
console.log('  after ', after.keys.map((v) => v.toFixed(2)).join(' '));

ok('帧数没变（是移动不是删除）', after.keys.length === before.length, `${before.length}→${after.keys.length}`);
ok('关键帧整体顺序仍是升序', after.keys.every((v, i) => i === 0 || v >= after.keys[i - 1]));
ok('被拖的帧确实挪了位置', JSON.stringify(after.keys) !== JSON.stringify(before));

/* 吸附到 0.05 s（20 fps）帧格：只看被拖动那一帧的新落点
 * （原有帧是手写的，本来就不在网格上） */
const moved = after.keys.filter((v) => !before.some((b) => Math.abs(b - v) < 1e-6));
const onGrid = (v) => Math.abs(v * 20 - Math.round(v * 20)) < 1e-3 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-3;
ok('被拖的帧落到了 0.05 s 网格上', moved.length === 1 && onGrid(moved[0]), 'moved=' + JSON.stringify(moved));

/* 拖动中会跟着 scrub，播放头应该落在拖动终点附近 */
const expectT = Math.round(((box.x + dx - box.left) / box.w) * box.dur * 20) / 20;
const near = after.keys.some((v) => Math.abs(v - expectT) < 0.05);
ok('落点和指针位置一致（±0.05s）', near, `expect≈${expectT.toFixed(2)}`);

/* 点空白处应该只动播放头，不动关键帧 */
const beforeClick = await page.evaluate(() => window.__track().keys.map((k) => k.t));
await page.mouse.click(box.left + box.w * 0.02, y0);
await new Promise((r) => setTimeout(r, 250));
const afterClick = await page.evaluate(() => ({
  keys: window.__track().keys.map((k) => k.t),
  ph: +document.body.innerText.match(/([\d.]+)\s*\/\s*[\d.]+s/)?.[1],
}));
ok('点空白不改关键帧', JSON.stringify(afterClick.keys) === JSON.stringify(beforeClick));
ok('点空白把播放头挪过去', Math.abs(afterClick.ph - 0.02 * box.dur) < 0.12, 'ph=' + afterClick.ph);

/* ── 多选：Shift 加选，拖任一选中帧整组平移 ────────────────────────────
 * 这是编辑器里唯一会「一次动好几个帧」的操作，也是最容易做错的一处：
 * 逐帧夹边界会把一组帧挤到同一时刻上，相对间距（节奏）就没了。 */
const pre = await page.evaluate(() => window.__track().keys.map((k) => k.t));
const iA = 0;
const iB = pre.length > 2 ? 2 : 1;
const boxAt = (i) => page.evaluate((j) => {
  const el = document.querySelectorAll('.keytrack .kt-key')[j];
  const r = el.getBoundingClientRect();
  const tr = document.querySelector('.keytrack').getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: tr.width, dur: window.__track().duration };
}, i);

const bA = await boxAt(iA);
const bB = await boxAt(iB);
await page.mouse.click(bA.x, bA.y);
await page.keyboard.down('Shift');
await page.mouse.click(bB.x, bB.y);
await page.keyboard.up('Shift');
await new Promise((r) => setTimeout(r, 200));

const selText = await page.evaluate(() => [...document.querySelectorAll('.mono')].map((n) => n.textContent).join(' | '));
ok('Shift 加选后显示「已选 2 帧」', /已选\s*2\s*帧/.test(selText), selText.slice(0, 120));
ok('两个帧都上了选中样式', await page.evaluate(() =>
  document.querySelectorAll('.keytrack .kt-key.on, .keytrack .kt-key.on2').length === 2));

const bB2 = await boxAt(iB);
const dx2 = bB2.w * 0.10;
await page.mouse.move(bB2.x, bB2.y);
await page.mouse.down();
for (let k = 1; k <= 5; k++) {
  await page.mouse.move(bB2.x + (dx2 * k) / 5, bB2.y);
  await new Promise((r) => setTimeout(r, 50));
}
await page.mouse.up();
await new Promise((r) => setTimeout(r, 250));

const multi = await page.evaluate(() => window.__track().keys.map((k) => k.t));
/* 按「时刻集合」比较，不按下标：整组平移如果越过了没选的帧，顺序会换，
 * 下标对不上，但时刻集合永远说得清发生了什么。 */
const eq = (a, b) => Math.abs(a - b) < 1e-6;
const kept = pre.filter((t) => multi.some((m) => eq(m, t)));
const gone = pre.filter((t) => !multi.some((m) => eq(m, t))).sort((a, b) => a - b);
const came = multi.filter((m) => !pre.some((t) => eq(t, m))).sort((a, b) => a - b);
const deltas = gone.map((t, i) => came[i] - t);

console.log('  multi ', multi.map((v) => v.toFixed(2)).join(' '));
ok('帧数不变', multi.length === pre.length, `${pre.length}→${multi.length}`);
ok('正好两帧动了', gone.length === 2 && came.length === 2, `gone=${JSON.stringify(gone)} came=${JSON.stringify(came)}`);
ok('两帧位移相同（相对间距保住）', deltas.length === 2 && Math.abs(deltas[0] - deltas[1]) < 1e-6,
  JSON.stringify(deltas));
ok('位移非零', deltas.length > 0 && Math.abs(deltas[0]) > 0.05, JSON.stringify(deltas));
ok('位移落在 0.05 网格上', deltas.length > 0 && Math.abs(deltas[0] * 20 - Math.round(deltas[0] * 20)) < 1e-3,
  JSON.stringify(deltas));
ok('没选中的帧一个都没动', kept.length === pre.length - 2, `${kept.length}/${pre.length}`);
ok('关键帧仍按时间升序', multi.every((v, i) => i === 0 || v >= multi[i - 1]));

/* 点未选中的帧应该把选择重置成单帧 */
const bC = await boxAt(0);
await page.mouse.click(bC.x, bC.y);
await new Promise((r) => setTimeout(r, 200));
ok('点未选中帧后选择重置成单帧', await page.evaluate(() =>
  document.querySelectorAll('.keytrack .kt-key.on, .keytrack .kt-key.on2').length === 1));

/* ── 撤销：一次整组拖动 = 一步 ────────────────────────────────────────
 * 拖动过程中 applyCustom 被调了几十次，如果每次都入栈，Ctrl+Z 一次只退一个
 * 像素。这里断言的是「一次撤销退回拖动前」。 */
const beforeUndo = await page.evaluate(() => window.__track().keys.map((k) => k.t));
console.log('  stack before undo', JSON.stringify(await page.evaluate(() => ({
  len: window.__mccam.hist.len(), redo: window.__mccam.hist.redoLen(), key: window.__mccam.hist.key(),
}))));
await page.keyboard.down('Control');
await page.keyboard.press('z');
await page.keyboard.up('Control');
await new Promise((r) => setTimeout(r, 250));
const afterUndo = await page.evaluate(() => window.__track().keys.map((k) => k.t));
ok('Ctrl+Z 一次退掉整组拖动', JSON.stringify(afterUndo) === JSON.stringify(pre),
  `undo=${JSON.stringify(afterUndo.map((v) => +v.toFixed(2)))} pre=${JSON.stringify(pre.map((v) => +v.toFixed(2)))}`);

await page.keyboard.down('Control');
await page.keyboard.down('Shift');
await page.keyboard.press('z');
await page.keyboard.up('Shift');
await page.keyboard.up('Control');
await new Promise((r) => setTimeout(r, 250));
const afterRedo = await page.evaluate(() => window.__track().keys.map((k) => k.t));
ok('Ctrl+Shift+Z 重做回到拖动后', JSON.stringify(afterRedo) === JSON.stringify(multi),
  JSON.stringify(afterRedo.map((v) => +v.toFixed(2))));

/* 撤销按钮也走同一条路（顺手验 UI 接线） */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.editor button')].find((x) => x.textContent === '撤销');
  if (b) b.click();
});
await new Promise((r) => setTimeout(r, 250));
const afterBtn = await page.evaluate(() => window.__track().keys.map((k) => k.t));
ok('点「撤销」按钮同样生效', JSON.stringify(afterBtn) === JSON.stringify(pre));
ok('按钮上标了可撤销的步数', await page.evaluate(() =>
  [...document.querySelectorAll('.editor .mono')].some((n) => /^\d+\s*步$/.test(n.textContent.trim()))));

/* ── 区间缩放：把最左三帧压成一半，左端不动 ──────────────────────────
 * 缩放和整组平移是互补的两个操作，共用同一套多选，所以 UI 入口也在同一处。 */
const preScale = await page.evaluate(() => window.__track().keys.map((k) => k.t));
const b0 = await boxAt(0), b1 = await boxAt(1), b2 = await boxAt(2);
await page.mouse.click(b0.x, b0.y);
await page.keyboard.down('Shift');
await page.mouse.click(b1.x, b1.y);
await page.mouse.click(b2.x, b2.y);
await page.keyboard.up('Shift');
await new Promise((r) => setTimeout(r, 200));

const scaleBtns = await page.evaluate(() =>
  [...document.querySelectorAll('.editor .row.scale button')].map((b) => b.textContent));
ok('选中 2 帧以上才出现「区间缩放」那排', scaleBtns.length === 4, JSON.stringify(scaleBtns));
ok('四个倍率都在', scaleBtns.join(',') === '×0.5,×0.8,×1.25,×2', JSON.stringify(scaleBtns));

await page.evaluate(() => {
  const b = [...document.querySelectorAll('.editor .row.scale button')].find((x) => x.textContent === '×0.5');
  if (b) b.click();
});
await new Promise((r) => setTimeout(r, 250));
const scaled = await page.evaluate(() => window.__track().keys.map((k) => k.t));
console.log('  scaled', scaled.map((v) => v.toFixed(3)).join(' '));

const sp = preScale;
ok('左端不动', Math.abs(scaled[0] - sp[0]) < 1e-6, `${scaled[0]} vs ${sp[0]}`);
ok('第二帧压到一半', Math.abs((scaled[1] - sp[0]) - (sp[1] - sp[0]) * 0.5) < 1e-3,
  `${(scaled[1] - sp[0]).toFixed(3)} vs ${((sp[1] - sp[0]) * 0.5).toFixed(3)}`);
ok('第三帧同样压到一半', Math.abs((scaled[2] - sp[0]) - (sp[2] - sp[0]) * 0.5) < 1e-3,
  `${(scaled[2] - sp[0]).toFixed(3)} vs ${((sp[2] - sp[0]) * 0.5).toFixed(3)}`);
ok('没选中的帧一个都没动', sp.slice(3).every((t, i) => Math.abs(t - scaled[3 + i]) < 1e-6),
  JSON.stringify(sp.slice(3).map((t, i) => [t, scaled[3 + i]])));
ok('缩放后仍按时间升序', scaled.every((v, i) => i === 0 || v >= scaled[i - 1]));

/* 缩放也是一步撤销 */
await page.keyboard.down('Control');
await page.keyboard.press('z');
await page.keyboard.up('Control');
await new Promise((r) => setTimeout(r, 250));
const afterScaleUndo = await page.evaluate(() => window.__track().keys.map((k) => k.t));
ok('缩放能一步撤销（等比关系原样回来）', JSON.stringify(afterScaleUndo) === JSON.stringify(sp),
  JSON.stringify(afterScaleUndo.map((v) => +v.toFixed(3))));

/* ── 过渡曲线：挂在帧上的那条「到下一帧」的曲线 ──────────────────────
 * 曲线本身在 ease-test 里算过，这里只验 UI 是否真的把值写进轨道、形状标记
 * 是否跟着变、以及它是否照旧走一步撤销。 */
await page.evaluate(() => document.querySelectorAll('.kf')[0].click());
await new Promise((r) => setTimeout(r, 200));

const easeLabels = await page.evaluate(() =>
  [...document.querySelectorAll('.editor .row.ease button')].map((b) => b.textContent));
ok('曲线那排有六个模式（含样条）', easeLabels.join(',') === '平滑,线性,缓入,缓出,定格,样条', JSON.stringify(easeLabels));
/* 六个按钮挤在 287px 的面板里，不能把面板挤宽 */
ok('六个曲线按钮不溢出面板', await page.evaluate(() => {
  const row = document.querySelector('.editor .row.ease');
  const panel = document.querySelector('.editor');
  return row.scrollWidth <= row.clientWidth + 1 && panel.scrollWidth <= panel.clientWidth + 1;
}));

const onByDefault = await page.evaluate(() => {
  const b = [...document.querySelectorAll('.editor .row.ease button')].find((x) => x.className.includes('on'));
  return b ? b.textContent : null;
});
ok('新帧默认高亮「平滑」', onByDefault === '平滑', String(onByDefault));

await page.evaluate(() => {
  const b = [...document.querySelectorAll('.editor .row.ease button')].find((x) => x.textContent === '定格');
  if (b) b.click();
});
await new Promise((r) => setTimeout(r, 250));
const holdState = await page.evaluate(() => ({
  ease: window.__track().keys[0].ease,
  cls: document.querySelectorAll('.kt-key')[0].className,
  status: document.querySelector('.status')?.textContent || '',
}));
ok('点「定格」写进轨道', holdState.ease === 'hold', JSON.stringify(holdState.ease));
ok('轨道上的帧换成定格的形状', /\be-hold\b/.test(holdState.cls), holdState.cls);
ok('状态栏说清是「到下一帧」', holdState.status.includes('→ 定格') && holdState.status.includes('到下一帧'), holdState.status);

await page.evaluate(() => {
  const b = [...document.querySelectorAll('.editor .row.ease button')].find((x) => x.textContent === '线性');
  if (b) b.click();
});
await new Promise((r) => setTimeout(r, 250));
const linState = await page.evaluate(() => ({
  ease: window.__track().keys[0].ease,
  cls: document.querySelectorAll('.kt-key')[0].className,
}));
ok('换成「线性」覆盖前一条', linState.ease === 'linear' && !/\be-hold\b/.test(linState.cls), JSON.stringify(linState));

await page.keyboard.down('Control');
await page.keyboard.press('z');
await page.keyboard.up('Control');
await new Promise((r) => setTimeout(r, 250));
ok('切曲线是一步撤销（退回定格）', await page.evaluate(() => window.__track().keys[0].ease === 'hold'));
await page.keyboard.down('Control');
await page.keyboard.press('z');
await page.keyboard.up('Control');
await new Promise((r) => setTimeout(r, 250));
ok('再退一步回到缺省平滑（字段被删掉）',
  await page.evaluate(() => !('ease' in window.__track().keys[0])));

/* 多选整批改：曲线是节奏的一部分，一段里头不该剩下半截默认曲线 */
await page.evaluate(() => {
  document.querySelectorAll('.kf')[0].click();
  const ev = new MouseEvent('click', { bubbles: true, shiftKey: true });
  document.querySelectorAll('.kf')[1].dispatchEvent(ev);
});
await new Promise((r) => setTimeout(r, 200));
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.editor .row.ease button')].find((x) => x.textContent === '缓出');
  if (b) b.click();
});
await new Promise((r) => setTimeout(r, 250));
const multiEase = await page.evaluate(() => ({
  e: window.__track().keys.slice(0, 2).map((k) => k.ease || null),
  status: document.querySelector('.status')?.textContent || '',
}));
ok('多选时整批改曲线', multiEase.e[0] === 'out' && multiEase.e[1] === 'out', JSON.stringify(multiEase.e));
ok('整批改时状态栏报帧数', multiEase.status.includes('2 帧'), multiEase.status);

/* ── 复制 / 粘贴 ──────────────────────────────────────────────────────
 * 粘贴的落点是播放头，所以要先把播放头挪到一个明确的秒数：走真实的
 * range 输入（native setter + input 事件），不直接改 React state。 */
const pickKf = (list) => page.evaluate((ns) => {
  document.querySelectorAll('.kf')[ns[0]].click();
  for (const n of ns.slice(1)) {
    document.querySelectorAll('.kf')[n].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
  }
}, list);
const btn = (prefix) => page.evaluate((p) => [...document.querySelectorAll('button')]
  .find((b) => b.textContent.trim().startsWith(p))?.click(), prefix);
const setPlayhead = (v) => page.evaluate((val) => {
  const el = document.querySelector('.scrub input[type=range]');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(el, String(val));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, v);

await pickKf([0, 1, 2]);
await new Promise((r) => setTimeout(r, 200));
const beforeCopy = await page.evaluate(() => window.__track().keys.map((k) => k.t));
const pasteDisabledBefore = await page.evaluate(() =>
  [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('粘贴')).disabled);

await btn('复制');
await new Promise((r) => setTimeout(r, 200));
const copyState = await page.evaluate(() => ({
  status: document.querySelector('.status')?.textContent || '',
  label: [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('粘贴')).textContent.trim(),
  disabled: [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('粘贴')).disabled,
}));
ok('复制前「粘贴」是禁用的', pasteDisabledBefore === true);
ok('复制后状态栏说清帧数和时长', /复制 3 帧 · [\d.]+s/.test(copyState.status), copyState.status);
ok('「粘贴」按钮转为可用并标出帧数', !copyState.disabled && copyState.label.includes('3 帧'), JSON.stringify(copyState));

await setPlayhead(3);
await new Promise((r) => setTimeout(r, 200));
await btn('粘贴');
await new Promise((r) => setTimeout(r, 250));
const pasted = await page.evaluate(() => ({
  ts: window.__track().keys.map((k) => k.t),
  status: document.querySelector('.status')?.textContent || '',
  sel: document.querySelectorAll('.kf.on, .kf.on2').length,
}));
console.log('  pasted', pasted.ts.map((v) => +v.toFixed(2)).join(' '));
ok('粘贴把三帧都放进轨道', pasted.ts.length === beforeCopy.length + 3, `${beforeCopy.length} → ${pasted.ts.length}`);
ok('贴进来的帧落在播放头起的相对位置', [0, 0.45, 0.8].every((d, i) =>
  pasted.ts.some((t) => Math.abs(t - (3 + d)) < 1e-6)), JSON.stringify(pasted.ts.map((v) => +v.toFixed(2))));
ok('贴完自动选中这批帧', pasted.sel === 3, 'sel=' + pasted.sel);
ok('状态栏报「粘贴 3 帧」', pasted.status.includes('粘贴 3 帧'), pasted.status);

await page.keyboard.down('Control');
await page.keyboard.press('z');
await page.keyboard.up('Control');
await new Promise((r) => setTimeout(r, 250));
ok('粘贴是一步撤销', JSON.stringify(await page.evaluate(() => window.__track().keys.map((k) => k.t))) === JSON.stringify(beforeCopy));

/* ── 时间反向 ───────────────────────────────────────────────────────── */
await pickKf([0, 1, 2]);
await new Promise((r) => setTimeout(r, 200));
const preRev = await page.evaluate(() => window.__track().keys.slice(0, 3).map((k) => [+k.t.toFixed(3), +((k.pose.rarm || {}).rz || 0).toFixed(4)]));
await btn('时间反向');
await new Promise((r) => setTimeout(r, 250));
const postRev = await page.evaluate(() => window.__track().keys.slice(0, 3).map((k) => [+k.t.toFixed(3), +((k.pose.rarm || {}).rz || 0).toFixed(4)]));
console.log('  reverse', JSON.stringify(preRev), '→', JSON.stringify(postRev));
ok('时间反向保住区间（首尾时刻不变）', postRev[0][0] === preRev[0][0] && postRev[2][0] === preRev[2][0]);
ok('时间反向把值的顺序倒过来', postRev[0][1] === preRev[2][1] && postRev[2][1] === preRev[0][1],
  JSON.stringify([postRev[0][1], preRev[2][1]]));
ok('仍有升序', postRev.every((v, i) => i === 0 || v[0] >= postRev[i - 1][0]));

/* ── 左右镜像 ───────────────────────────────────────────────────────── */
await pickKf([1]);
await new Promise((r) => setTimeout(r, 200));
const preMirror = await page.evaluate(() => JSON.parse(JSON.stringify(window.__track().keys[1].pose || {})));
await btn('左右镜像');
await new Promise((r) => setTimeout(r, 250));
const postMirror = await page.evaluate(() => JSON.parse(JSON.stringify(window.__track().keys[1].pose || {})));
const SWAP = { rarm: 'larm', larm: 'rarm', rleg: 'lleg', lleg: 'rleg' };
const SIGN = { ry: -1, rz: -1, tx: -1 };
let mirrorOk = true, mirrorDetail = '';
for (const [bone, ch] of Object.entries(preMirror)) {
  const tgt = SWAP[bone] || bone;
  for (const [ax, v] of Object.entries(ch)) {
    const want = Math.round((SIGN[ax] ? -v : v) * 1e4) / 1e4;
    const got = Math.round(((postMirror[tgt] || {})[ax] || 0) * 1e4) / 1e4;
    if (Math.abs(got - want) > 1e-3) { mirrorOk = false; mirrorDetail = `${bone}.${ax}=${v} → 期望 ${tgt}.${ax}=${want}，实际 ${got}`; }
  }
}
ok('左右镜像：手臂/腿互换且 ry/rz 反号', mirrorOk, mirrorDetail);
ok('镜像状态栏说清做了什么', await page.evaluate(() =>
  (document.querySelector('.status')?.textContent || '').includes('左右镜像')));

/* ── 轨道缩放 ─────────────────────────────────────────────────────────
 * 50 帧的追踪结果在 287 px 里每帧只隔 5.7 px，帧块本体 9 px —— 必然重叠。
 * 这里验三件事：能滚、帧间距真的被拉开、放大后点击的时间映射仍然对。 */
const zoomBox = () => page.evaluate(() => {
  const b = document.querySelector('.ktscroll');
  const r = b.getBoundingClientRect();
  return { sw: b.scrollWidth, cw: b.clientWidth, left: r.left, top: r.top, w: r.width, h: r.height };
});
const gaps = () => page.evaluate(() => {
  const xs = [...document.querySelectorAll('.kt-key')].map((k) => k.getBoundingClientRect().left).sort((a, b) => a - b);
  return xs.slice(1).map((x, i) => +(x - xs[i]).toFixed(2));
});
const readClock = () => page.evaluate(() => {
  const n = [...document.querySelectorAll('span.mono')].find((x) => /^[\d.]+ \/ [\d.]+s$/.test(x.textContent.trim()));
  if (!n) return { t: NaN, dur: NaN };
  const [a, b] = n.textContent.trim().split('/').map((x) => parseFloat(x));
  return { t: a, dur: b };
});
const zoomLabel = () => page.evaluate(() => [...document.querySelectorAll('.row.ktz .mono')].map((n) => n.textContent).join('|'));

const z0 = await zoomBox();
const g0 = await gaps();
ok('默认不缩放：轨道正好铺满面板', Math.abs(z0.sw - z0.cw) <= 2, JSON.stringify([z0.sw, z0.cw]));
ok('缩放标签是 ×1', (await zoomLabel()).includes('×1'), await zoomLabel());

const ruler0 = await page.evaluate(() => [...document.querySelectorAll('.kt-ruler span')].map((s) => s.textContent));
ok('尺子有刻度且从 0s 起', ruler0.length >= 2 && ruler0[0] === '0s', JSON.stringify(ruler0));

await btn('放大');
await new Promise((r) => setTimeout(r, 350));
const z1 = await zoomBox();
const g1 = await gaps();
ok('放大后可以横向滚动（内容宽约为两倍）',
  Math.abs(z1.sw / z1.cw - 2) < 0.08, (z1.sw / z1.cw).toFixed(2));
ok('放大后帧间距翻倍（不再是 5.7 px）',
  g1.length && Math.abs(Math.min(...g1) / Math.max(0.1, Math.min(...g0)) - 2) < 0.1,
  `${Math.min(...g0).toFixed(1)} → ${Math.min(...g1).toFixed(1)}`);
ok('放大后标签变 ×2', (await zoomLabel()).includes('×2'), await zoomLabel());

/* 滚到最右再点最右边：时间映射必须仍然跟着轨道走，不能按视口算 */
/* 面板比自己长，轨道可能不在视口里 —— 先滚进视口再取坐标，
 * 否则鼠标事件打在空白页面上，什么都不发生（也不报错）。 */
await page.evaluate(() => document.querySelector('.ktscroll').scrollIntoView({ block: 'center' }));
await new Promise((r) => setTimeout(r, 250));
await page.evaluate(() => { const b = document.querySelector('.ktscroll'); b.scrollLeft = b.scrollWidth; });
await new Promise((r) => setTimeout(r, 150));
/* 坐标取自轨道**自己**的矩形：滚过之后它的 left 是负的，按视口算会偏 */
const ktRect = await page.evaluate(() => {
  const r = document.querySelector('.keytrack').getBoundingClientRect();
  return { right: r.right, top: r.top, mid: r.top + r.height / 2, viewH: innerHeight };
});
await page.mouse.click(ktRect.right - 3, ktRect.mid);
await new Promise((r) => setTimeout(r, 200));
const clockEnd = await readClock();
const tEnd = clockEnd.t, dur = clockEnd.dur;
ok('放大 + 滚到右端后点最右边 ≈ 片尾（映射按轨道宽算）',
  tEnd > dur - 0.25 && tEnd <= dur + 1e-6, `${tEnd} / ${dur}`);

await btn('缩小');
await new Promise((r) => setTimeout(r, 300));
const z2 = await zoomBox();
ok('缩回来仍是铺满（没有留下空白）', Math.abs(z2.sw - z2.cw) <= 2, JSON.stringify([z2.sw, z2.cw]));
ok('缩小按钮在 ×1 时禁用', await page.evaluate(() =>
  [...document.querySelectorAll('.row.ktz button')].find((b) => b.textContent === '缩小').disabled));

/* 帧列表：视频追踪一次出 50 帧，换行会把面板撑成七八行 —— 必须单行横滚 */
{
  const listCss = await page.evaluate(() => {
    const el = document.querySelector('.kf-list');
    const st = getComputedStyle(el);
    return { wrap: st.flexWrap, ox: st.overflowX };
  });
  ok('帧列表是单行（flex-wrap: nowrap）', listCss.wrap === 'nowrap', listCss.wrap);
  ok('帧列表可以横向滚动', listCss.ox === 'auto' || listCss.ox === 'scroll', listCss.ox);

  /* 点最后一个帧按钮，它必须完整落在列表的可视区里（自动滚过去） */
  const last = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.kf')];
    btns[btns.length - 1].click();
    return btns.length;
  });
  await new Promise((r) => setTimeout(r, 350));
  const contained = await page.evaluate((n) => {
    const el = document.querySelector('.kf-list');
    const b = document.querySelectorAll('.kf')[n - 1].getBoundingClientRect();
    const l = el.getBoundingClientRect();
    return b.left >= l.left - 1 && b.right <= l.right + 1;
  }, last);
  ok('点最后一个帧，它自动滚进可视区', contained);
}

/* 顺带钉住一个真 bug：rAF 回写播放头时无条件对 duration 取模，
 * 于是「拖到最右端」会被写成 0，看起来像弹回开头。只有播放中才该取模。 */
const durNow = (await readClock()).dur;
await setPlayhead(durNow);
await new Promise((r) => setTimeout(r, 400));
const atEnd = await readClock();
ok('把播放头拖到片尾不会被取模弹回开头', Math.abs(atEnd.t - durNow) < 1e-6, `${atEnd.t} / ${durNow}`);

/* 截图留一张放大的样子 */
await btn('放大');
await new Promise((r) => setTimeout(r, 300));

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'timeline-drag.png') : 'out/timeline-drag.png' });
await browser.close();
server.close();
console.log(`\ntimeline-drag: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
