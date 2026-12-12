/* 动作切换在真实渲染循环里的交叉淡化（不是只算数学）
 *
 * 纯 node 的 transition-test 只证明 blendPose 会混；
 * 这里要证明外壳的「动作下拉」在播放中真的走了过渡：
 *   - 暂停时换动作必须立刻生效（权重按帧推进，钉住帧不能停在旧动作）
 *   - 播放中换动作必须经过中间姿势，而不是一帧跳过去
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const out = path.resolve(process.argv[2] || 'out');
fs.mkdirSync(out, { recursive: true });
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    const ct = u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css'
      : u.endsWith('.png') ? 'image/png' : u.endsWith('.json') ? 'application/json'
        : (u.endsWith('.woff2') || u.endsWith('.task')) ? 'application/octet-stream' : 'text/html';
    r.writeHead(200, { 'content-type': ct });
    r.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium', headless: true, protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

await page.goto(`http://127.0.0.1:${server.address().port}/?gpu=webgl2&world=off`, { waitUntil: 'load', timeout: 300000 });
await page.waitForFunction("typeof window.__pose === 'function'", { timeout: 300000 });
await page.waitForFunction("window.__world?.().scene?.backendName", { timeout: 300000 });
await sleep(800);

await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('取皮肤'))?.click());
await page.waitForFunction("window.__world?.().scene?.lastSkin", { timeout: 60000 }).catch(() => {});
await sleep(500);

/* 属性栏默认在渲染页，动作下拉在物体页 */
await page.evaluate(() => [...document.querySelectorAll('.props .tabs button')].find((b) => b.title === '物体')?.click());
await sleep(300);
const hasSelect = await page.evaluate(() => [...document.querySelectorAll('select')].some((s) => [...s.options].some((o) => o.value === 'wave')));
ok('属性栏有动作下拉', hasSelect);
if (!hasSelect) { await browser.close(); server.close(); process.exit(1); }

async function pick(id) {
  await page.evaluate((want) => {
    const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === want));
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    set.call(s, want); s.dispatchEvent(new Event('change', { bubbles: true }));
  }, id);
}
const rz = () => page.evaluate(() => window.__pose().pose.rarm.rz || 0);
const transition = () => page.evaluate(() => window.__anim().transition);
const snap = async (tag) => {
  const v = await page.evaluate(() => ({ f: window.__frameNow(), act: window.__anim().action, playing: window.__playing(), tr: window.__anim().transition, rz: window.__pose().pose.rarm.rz || 0, ui: window.__ui?.().animAction }));
  console.log('   ', tag, JSON.stringify(v));
};

/* ── 暂停：换动作立刻到位 ── */
await page.evaluate(() => { window.__sec(5); window.__play(false); window.__frame(30); });
await sleep(250);
await pick('idle');
await sleep(300);
const idlePaused = await rz();
await page.evaluate(() => window.__frame(30));
await sleep(250);
await pick('wave');
await sleep(250);
const wavePaused = await rz();
ok('暂停时选动作立刻是新手势', Math.abs(wavePaused - idlePaused) > 0.8 && Math.abs(wavePaused) > 0.8, `${idlePaused.toFixed(2)} → ${wavePaused.toFixed(2)}`);
ok('暂停换动作不留过渡记录', (await transition()) === null);

/* ── 播放：换动作经过中间姿势（先拿到过渡，再逐帧步进，避免无头帧率抖动） ── */
await pick('idle');
await sleep(250);
await page.evaluate(() => { window.__frame(15); window.__play(true); });
await sleep(250);
const before = await rz();
await pick('wave');
const wasPlaying = await page.evaluate(() => window.__playing());
const tr = await transition();
await page.evaluate(() => window.__play(false));
await sleep(120);
ok('播放中换动作确实在播', wasPlaying);
ok('换动作留下了过渡记录', !!tr && tr.duration > 0 && tr.action !== 'wave', JSON.stringify(tr));

const f0 = Math.round((tr?.start ?? 0) * 30);
const fMid = f0 + 5;
const fEnd = Math.ceil(((tr?.start ?? 0) + (tr?.duration ?? 0)) * 30) + 1;
await page.evaluate((f) => window.__frame(f), f0);
await sleep(160);
const p0 = await rz();
const t0 = await transition();
await page.evaluate((f) => window.__frame(f), fMid);
await sleep(160);
const p1 = await rz();
const expMid = await page.evaluate((f) => window.__poseAt(f).pose.rarm.rz || 0, fMid);
ok('导出同一帧也走过渡（不是只改视口）', Math.abs(expMid - p1) < 1e-6, `${expMid} vs ${p1}`);
await page.screenshot({ path: path.join(out, 'transition-mid.png') });
await page.evaluate((f) => window.__frame(f), fEnd);
await sleep(200);
const p2 = await rz();
const t2 = await transition();

ok('过渡起点还是旧姿势', Math.abs(p0 - before) < 0.15 && !!t0, `${before.toFixed(2)} → ${p0.toFixed(2)}`);
ok('过渡中间出现第三种姿势', p1 < p0 - 0.3 && p1 > p2 + 0.15, `${p0.toFixed(2)} → ${p1.toFixed(2)} → ${p2.toFixed(2)}`);
ok('过渡结束到新手势', p2 < -0.8, String(p2.toFixed(2)));
ok('过渡记录走完自动清掉', t2 === null, JSON.stringify(t2));

/* ── 切回待机：act === 'idle' 时也必须按帧计时，不能被真实时钟推到终点 ── */
await page.evaluate(() => { window.__frame(15); window.__play(true); });
await sleep(200);
const waveBeforeIdle = await rz();
await pick('idle');
const trIdle = await transition();
await page.evaluate(() => window.__play(false));
await sleep(120);
const g0 = Math.round((trIdle?.start ?? 0) * 30);
const gMid = g0 + 5;
const gEnd = Math.ceil(((trIdle?.start ?? 0) + (trIdle?.duration ?? 0)) * 30) + 1;
await page.evaluate((f) => window.__frame(f), g0);
await sleep(160);
const i0 = await rz();
await page.evaluate((f) => window.__frame(f), gMid);
await sleep(160);
const i1 = await rz();
await page.evaluate((f) => window.__frame(f), gEnd);
await sleep(180);
const i2 = await rz();
ok('切回待机也留下过渡（旧动作是挥手）', !!trIdle && trIdle.action === 'wave', JSON.stringify(trIdle));
ok('切回待机的起点仍是挥手', i0 < -0.8 && Math.abs(i0 - waveBeforeIdle) < 0.3, `${waveBeforeIdle.toFixed(2)} → ${i0.toFixed(2)}`);
ok('切回待机的中间不是硬切', i1 > i0 + 0.3 && i1 < i2 - 0.1, `${i0.toFixed(2)} → ${i1.toFixed(2)} → ${i2.toFixed(2)}`);
ok('切回待机结束手臂放下', Math.abs(i2) < 0.3, String(i2.toFixed(2)));
ok('页面没有异常', errs.length === 0, errs.join(' | '));

console.log(`\ntransition-gpu: ${pass} pass / ${fail} fail`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
