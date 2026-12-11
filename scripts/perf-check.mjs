/* 播放帧率采样：播放时到底顺不顺，用数字说
 *
 * 两类指标：
 *   渲染帧时间 —— 引擎 rAF 间隔的 P50 / P95 / max（最近 240 帧）
 *   播放推进率 —— 播放 3 秒里时间轴前进了多少帧 / 秒，应该逼近 30fps（FPS 常量）
 *
 * 两者的区别很关键：时间轴由 dt 推进，渲染慢时「帧号照样往前走、画面却跳格」，
 * 所以只看 fps 会漏掉掉帧，必须同时看推进率与帧时间分布。
 *
 * 用法：node scripts/perf-check.mjs [秒数]
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const SECS = Number(process.argv[2] || 4);
const root = path.resolve('dist');
const MIME = {
  '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json',
  '.mca': 'application/octet-stream', '.nbt': 'application/octet-stream', '.woff2': 'font/woff2',
};
const srv = http.createServer((q, r) => {
  const rel = q.url.split('?')[0];
  const p = path.join(root, rel === '/' ? '/index.html' : rel);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'text/html' });
    r.end(b);
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ width: 1440, height: 900 });
await page.goto(`http://127.0.0.1:${srv.address().port}/world.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready && window.__ready()', { timeout: 240000 });
await page.evaluate(() => window.__ws('动画'));
await new Promise((r) => setTimeout(r, 800));
await page.evaluate(() => { window.__setFrame(0); window.__play(true); });

const t0 = Date.now();
const f0 = await page.evaluate(() => window.__frameNow());
const trace = [];
for (let i = 0; i < SECS; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  trace.push(await page.evaluate(() => ({ f: +window.__frameNow().toFixed(1), on: window.__playing() })));
}
const f1 = await page.evaluate(() => window.__frameNow());
const wall = (Date.now() - t0) / 1000;
/* 时间轴到末帧会回到起点，直接相减会算成负的；按采样累加并处理回卷 */
const span = await page.evaluate(() => { const r = window.__shot().range; return r[1] - r[0]; });
let total = f0 > f1 ? 0 : 0;
let pv = f0;
for (const t of trace) {
  total += t.f >= pv ? t.f - pv : span - pv + t.f;
  pv = t.f;
}
const perf = await page.evaluate(() => window.__perf());
const fpsNow = await page.evaluate(() => window.__backend().fps);
await page.evaluate(() => window.__play(false));
await page.screenshot({ path: 'out/perf-play.png' });
await browser.close();
srv.close();

const advance = total / wall;
const target = 30;
if (process.argv.includes('--trace')) console.log('trace', JSON.stringify(trace));
console.log(`播放 ${wall.toFixed(1)}s · 时间轴累计推进 ${total.toFixed(0)} 帧（${f0.toFixed(0)} → ${f1.toFixed(0)}，含回卷）`);
console.log(`推进率 ${advance.toFixed(1)} 帧/秒（目标 ${target}）· 掉帧率 ${((1 - advance / target) * 100).toFixed(1)}%`);
if (perf) console.log(`渲染帧时间 P50 ${perf.p50.toFixed(1)}ms · P95 ${perf.p95.toFixed(1)}ms · max ${perf.max.toFixed(1)}ms（n=${perf.n}）`);
console.log(`引擎自报 fps ${fpsNow ? fpsNow.toFixed(1) : '—'} · pageerror ${errs.length ? errs.slice(0, 2) : '无'}`);
console.log(JSON.stringify({ wall, advance, perf, fpsNow }));
