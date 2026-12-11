/* 洋葱皮：
 * 1) ghostTimes 的边界（片头/片尾/中间）
 * 2) 浏览器里真的多画了两张 —— 用截图哈希比对，不靠肉眼
 */
import { ghostTimes, ONION_STEP, ONION_TINTS, ONION_PARTS, partsOf, ONION_STEPS_FRAMES, ONION_DEFAULT_FRAMES, onionStepSec } from '../src/lib/onion.js';
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const eq = (a, b, m) => ok(Math.abs(a - b) < 1e-9, `${m}（${a} vs ${b}）`);

console.log('ghostTimes');
{
  const g = ghostTimes(1.0, 4);
  ok(g.length === 2, '轨道中间给两张');
  eq(g[0].t, 1.0 - ONION_STEP, '前一张在 t-step');
  eq(g[1].t, 1.0 + ONION_STEP, '后一张在 t+step');
  ok(g[0].side === 'prev' && g[1].side === 'next', 'side 标对');
  ok(g[0].tint === ONION_TINTS.prev && g[1].tint === ONION_TINTS.next, '前后用不同染色');
}
{
  const g = ghostTimes(0, 4);
  ok(g.length === 1 && g[0].side === 'next', '片头只画「后一帧」');
  eq(g[0].t, ONION_STEP, '片头后一张就是 step');
}
{
  const g = ghostTimes(4, 4);
  ok(g.length === 1 && g[0].side === 'prev', '片尾只画「前一帧」');
}
{
  ok(ghostTimes(0, 0.02).length === 0, '轨道比一步还短时一张都不画');
  ok(ghostTimes(2, 4, 0).length === 0, 'step=0 不画（否则和自己重合）');
  const g = ghostTimes(2, 4, 0.5);
  eq(g[0].t, 1.5, 'step 可换');
}

console.log('部位');
{
  const ids = ONION_PARTS.map((p) => p.id);
  ok(new Set(ids).size === ids.length, '部位 id 不重复');
  ok(ids.includes('all') && ONION_PARTS.find((p) => p.id === 'all').bones === null, '全身是 null（叠全部）');
  ok(JSON.stringify(partsOf('arms')) === JSON.stringify(['rarm', 'rhand', 'larm']), '双臂 = rarm + rhand + larm（手掌跟手臂一起叠）');
  ok(partsOf('nope') === null, '未知部位当全身（宁可多画，不画空）');
  ok(ONION_PARTS.every((p) => p.bones === null || p.bones.every((b) => ['head', 'body', 'rarm', 'rhand', 'larm', 'rleg', 'lleg'].includes(b))),
    '部位里的骨名都对得上骨骼表');
}

console.log('步长');
{
  ok(ONION_DEFAULT_FRAMES === 3 && ONION_STEPS_FRAMES[1] === 3, '默认 3 帧，且在预设里');
  ok(ONION_STEPS_FRAMES.join(',') === '1,3,6,12', '四档是 1/3/6/12 帧');
  eq(onionStepSec(1), 0.05, '1 帧 = 0.05s');
  eq(onionStepSec(12), 0.6, '12 帧 = 0.6s');
  eq(onionStepSec(-3), 0.15, '负数取绝对值（别把步长搞反方向）');
  eq(onionStepSec('abc'), 0, '非数字当 0（ghostTimes 会因此不画，而不是画错）');
  const g = ghostTimes(2, 4, onionStepSec(6));
  eq(g.length, 2, '6 帧步长在轨道中段还是两张');
  eq(+g[0].t.toFixed(2), 1.7, '6 帧 = 0.30s，前一张 1.70');
}

/* 极简 PNG 解码：只认 8 位 RGB/RGBA、非隔行 —— puppeteer 截的就是这种。
 * 有了它，测试就能直接看「叠影是冷色还是暖色」，不用靠人眼。 */
function readPng(buf) {
  let o = 8, w = 0, h = 0, ct = 0, idat = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString('ascii', o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const up = y ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0;
      const b = up[i];
      const c = i >= bpp ? up[i - bpp] : 0;
      let v = src[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}

/* ── 浏览器：截图哈希 ── */
const root = 'dist';
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.task': 'application/octet-stream', '.wasm': 'application/wasm', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  let f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    r.end(d);
  });
}).listen(4192);

const b = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const p = await b.newPage();
await p.setViewport({ width: 900, height: 640 });
await p.goto('http://127.0.0.1:4192/world.html?raf=timer', { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__mccam?.scene, { timeout: 60000 });
await p.waitForFunction(() => (document.querySelector('.status')?.textContent || '').includes('就绪'), { timeout: 60000 });

/* 只截画布：连面板一起截的话，勾选框本身的变化就会被当成「画面变了」 */
const canvasBox = await p.evaluate(() => {
  const c = document.querySelector('canvas').getBoundingClientRect();
  return { x: Math.round(c.x), y: Math.round(c.y), width: Math.round(c.width), height: Math.round(c.height) };
});
const shot = async () => crypto.createHash('sha1')
  .update(await p.screenshot({ clip: canvasBox })).digest('hex');

/* 造一条可编辑轨道：选挥手 → 复制（复制会把时钟归零，所以暂停要放在后面） */
await p.evaluate(() => window.__action('wave'));
await new Promise(r => setTimeout(r, 400));
await p.evaluate(() => [...document.querySelectorAll('.editor button')].find(x => /^复制「/.test(x.textContent.trim()))?.click());
await new Promise(r => setTimeout(r, 600));
ok(await p.evaluate(() => !!window.__track()), '轨道建好了');

/* 暂停 + 钉在轨道中段：洋葱皮只在暂停时画 */
await p.evaluate(() => window.__freeze(2.0));
await new Promise(r => setTimeout(r, 250));

ok(await p.evaluate(() => !!document.querySelector('label.onion input[type=checkbox]')), '面板上有洋葱皮勾选框');
ok((await p.evaluate(() => window.__mccam.onion.ghosts().length)) === 0, '默认关闭时不画叠影');

const gs = await p.evaluate(() => window.__mccam.onion.ghosts());
ok(gs.length === 0, '关着的时候 ghosts() 无论如何都是空');

const off1 = await shot();
await p.evaluate(() => document.querySelector('label.onion input[type=checkbox]').click());
await new Promise(r => setTimeout(r, 350));
const onGhosts = await p.evaluate(() => window.__mccam.onion.ghosts());
ok(onGhosts.length === 2, '打开后有前后两张');
const clk = await p.evaluate(() => window.__clock());
/* 默认 3 帧（0.15s）：1 帧在快动作上会与本体完全重合，看不出是洋葱皮 */
eq(ONION_DEFAULT_FRAMES, 3, '默认步长是 3 帧');
eq(onGhosts[0].t, clk.t - ONION_STEP * ONION_DEFAULT_FRAMES, '前一张在播放头前 3 帧');
eq(onGhosts[1].t, clk.t + ONION_STEP * ONION_DEFAULT_FRAMES, '后一张在播放头后 3 帧');
const on1 = await shot();
ok(on1 !== off1, '画面确实变了（截图哈希不同）');

/* 关掉必须回到一模一样的一帧 */
await p.evaluate(() => document.querySelector('label.onion input[type=checkbox]').click());
await new Promise(r => setTimeout(r, 350));
const off2 = await shot();
ok(off2 === off1, '关掉之后和打开之前逐字节相同（没有残留状态）');

/* 播放中不画 */
await p.evaluate(() => document.querySelector('label.onion input[type=checkbox]').click());
ok(await p.evaluate(() => window.__mccam.onion.on()), '勾选框状态同步给渲染循环');
await p.evaluate(() => window.__play(true));
await new Promise(r => setTimeout(r, 400));
ok((await p.evaluate(() => window.__mccam.onion.ghosts())).length === 0, '播放中不画叠影');
await p.evaluate(() => window.__freeze(1.0));
await new Promise(r => setTimeout(r, 300));
ok((await p.evaluate(() => window.__mccam.onion.ghosts())).length === 2, '再暂停又回来两张');

/* ── 步长四档 ── */
ok(await p.evaluate(() => [...document.querySelectorAll('.row.onion-step button')].map(b => b.textContent.trim()).join('|') === '1 帧|3 帧|6 帧|12 帧'),
  '打开后出现 1/3/6/12 帧四档');
ok(await p.evaluate(() => document.querySelector('.row.onion-step button.on')?.textContent.trim()) === '3 帧',
  '默认高亮 3 帧');
{
  const before = await p.evaluate(() => window.__mccam.onion.ghosts().map((g) => +g.t.toFixed(3)));
  await p.evaluate(() => [...document.querySelectorAll('.row.onion-step button')].find((b) => b.textContent.trim() === '6 帧').click());
  await new Promise(r => setTimeout(r, 300));
  const after = await p.evaluate(() => window.__mccam.onion.ghosts().map((g) => +g.t.toFixed(3)));
  const clk2 = await p.evaluate(() => window.__clock());
  eq(after[0], +(clk2.t - 0.30).toFixed(3), '选 6 帧后前一张退到 0.30s');
  eq(after[1], +(clk2.t + 0.30).toFixed(3), '选 6 帧后后一张进到 0.30s');
  ok(Math.abs(after[0] - before[0]) > 1e-6, '和默认 3 帧时确实不同');
  eq(await p.evaluate(() => localStorage.getItem('mccam.onionStep')), '6', '步长记进 localStorage');
  await p.evaluate(() => [...document.querySelectorAll('.row.onion-step button')].find((b) => b.textContent.trim() === '1 帧').click());
  await new Promise(r => setTimeout(r, 250));
}

/* ── 播放中播放头必须留在可视范围（×4 放大） ── */
{
  await p.evaluate(() => { const b = [...document.querySelectorAll('.row.ktz button')].find((x) => x.textContent.includes('放大')); b.click(); b.click(); });
  await new Promise(r => setTimeout(r, 300));
  await p.evaluate(() => window.__freeze(1.2));
  await p.evaluate(() => window.__play(true));
  /* 采样 12 次、允许漏 3 次：SwiftShader 上整轮回归跑到这里时 CPU 正忙，
   * 单帧渲染能拖到 300 ms，采样点落在「刚换帧、还没滚」的瞬间是正常的。
   * 真坏了（revealTime 失效）会是一场 0~2 次，不是 9 次。 */
  let seen = 0;
  for (let i = 0; i < 12; i++) {
    await new Promise(r => setTimeout(r, 220));
    const inside = await p.evaluate(() => {
      const ph = document.querySelector('.kt-ph'), box = document.querySelector('.ktscroll');
      if (!ph || !box) return false;
      const a = ph.getBoundingClientRect(), b = box.getBoundingClientRect();
      return a.left >= b.left - 1 && a.left <= b.right + 1;
    });
    if (inside) seen++;
  }
  ok(seen >= 9, `播放时播放头一直在可视范围里（${seen}/12 次采样）`);
  /* 没有别的代码会滚这条轨道：scrollLeft > 0 就是「跟随真的发生了」的铁证。
   * 用轮询而不是一枪：忙的时候滚动发生在下一帧 */
  let sl = 0;
  try {
    await p.waitForFunction(() => document.querySelector('.ktscroll').scrollLeft > 20, { timeout: 4000 });
  } catch { /* 下面统一读一次给证据 */ }
  sl = await p.evaluate(() => document.querySelector('.ktscroll').scrollLeft);
  ok(sl > 20, '轨道确实被跟着滚走了（scrollLeft=' + sl + '）');
  await p.evaluate(() => window.__freeze(0));
}

/* ── 冷暖色语义：换一个位移大的动作（跳跃），叠影必须一眼看出方向 ── */
await p.reload({ waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__mccam?.scene, { timeout: 60000 });
await p.waitForFunction(() => (document.querySelector('.status')?.textContent || '').includes('就绪'), { timeout: 60000 });
await p.evaluate(() => window.__action('jump'));
await new Promise(r => setTimeout(r, 400));
await p.evaluate(() => [...document.querySelectorAll('.editor button')].find(x => /^复制「/.test(x.textContent.trim()))?.click());
await new Promise(r => setTimeout(r, 500));
await p.evaluate(() => window.__freeze(0.9));
await new Promise(r => setTimeout(r, 300));
const jOff = await p.screenshot({ clip: canvasBox, encoding: 'binary' });
await p.evaluate(() => document.querySelector('label.onion input[type=checkbox]').click());
await new Promise(r => setTimeout(r, 500));
const jOn = await p.screenshot({ clip: canvasBox, encoding: 'binary' });
{
  const A = readPng(Buffer.from(jOff)), B = readPng(Buffer.from(jOn));
  let cool = 0, warm = 0, moved = 0;
  for (let i = 0; i < A.data.length; i += A.bpp) {
    const dr = B.data[i] - A.data[i], dg = B.data[i + 1] - A.data[i + 1], db = B.data[i + 2] - A.data[i + 2];
    if (Math.abs(dr) + Math.abs(dg) + Math.abs(db) < 12) continue;
    moved++;
    if (db > dr + 20) cool++;
    else if (dr > db + 20) warm++;
  }
  ok(moved > 1500, `跳跃这一帧叠影覆盖够大（${moved} 像素）`);
  ok(cool > 200, `过去那一帧是冷色（${cool} 像素偏蓝）`);
  ok(warm > 200, `将来那一帧是暖色（${warm} 像素偏红）`);
}

/* ── 只叠双臂：整身鬼影变少，但手臂还在 ── */
{
  const beforePart = await p.evaluate(() => window.__world().scene.lastGhostParts);
  ok(Array.isArray(beforePart) && beforePart.every((x) => x === null), '默认全身（parts 为 null）', JSON.stringify(beforePart));

  await p.evaluate(() => {
    const s = document.querySelector('.row.onion-part select');
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    set.call(s, 'arms'); s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise(r => setTimeout(r, 700));
  const parts = await p.evaluate(() => window.__world().scene.lastGhostParts);
  ok(Array.isArray(parts) && parts.length > 0 && parts.every((x) => JSON.stringify(x) === JSON.stringify(['rarm', 'rhand', 'larm'])),
    '场景里真的按「只叠双臂」在画', JSON.stringify(parts));

  const armsShot = await p.screenshot({ clip: canvasBox, encoding: 'binary' });
  const A = readPng(Buffer.from(jOff)), B = readPng(Buffer.from(armsShot)), F = readPng(Buffer.from(jOn));
  const count = (X, ctxBuf) => {
    let n = 0;
    for (let i = 0; i < X.data.length; i += X.bpp) {
      const d = Math.abs(ctxBuf.data[i] - X.data[i]) + Math.abs(ctxBuf.data[i + 1] - X.data[i + 1]) + Math.abs(ctxBuf.data[i + 2] - X.data[i + 2]);
      if (d >= 12) n++;
    }
    return n;
  };
  const full = count(A, F), arms = count(A, B);
  /* 别用「像素变少」当断言：叠影是画在本体后面的，被挡住的部分本来就看不见，
   * 所以「整身」和「只叠双臂」的可见像素能差不多（这里 2997 → 2660，只差 11%）。
   * 真正该钉的是「画面确实变了、手臂还在」，以及场景里传的 parts 是对的。 */
  let diff = 0;
  for (let i = 0; i < A.data.length; i += A.bpp) {
    if (Math.abs(B.data[i] - F.data[i]) + Math.abs(B.data[i + 1] - F.data[i + 1]) + Math.abs(B.data[i + 2] - F.data[i + 2]) >= 12) diff++;
  }
  ok(arms > 200, `只叠双臂时手臂鬼影还在（${arms} 像素和「不叠」不同）`);
  ok(diff > 100, `「整身」和「只叠双臂」画面明显不同（${diff} 像素）`);
  ok(arms <= full + 120, `只叠部位不会画出更多鬼影（${full} → ${arms}）`);

  /* 留一张对比图：整身 / 只叠双臂 */
  if (process.argv[2]) {
    fs.writeFileSync(path.join(process.argv[2], 'onion-arms.png'), Buffer.from(armsShot));
    fs.writeFileSync(path.join(process.argv[2], 'onion-full.png'), Buffer.from(jOn));
  }

  await p.evaluate(() => {
    const s = document.querySelector('.row.onion-part select');
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    set.call(s, 'all'); s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise(r => setTimeout(r, 400));
  ok(await p.evaluate(() => window.__world().scene.lastGhostParts.every((x) => x === null)), '切回全身');
}

await b.close();
srv.close();
console.log(`\nonion-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
