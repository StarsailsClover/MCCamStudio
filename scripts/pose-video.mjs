/* pose-video —— 真 MediaPipe 跑一段真人视频，并且走完整的 UI 入口
 *
 * video-track 用假推理测胶水，pose-real 用真模型测单张照片。
 * 这条补上两者之间的空白：一个 .mp4 真的塞进「视频动作追踪」这个按钮背后的
 * file input，等它自己跑完，看时间轴有没有被接管。
 *
 * 这样连 applyCustom、忙碌文案、隐藏 input 一起验了 —— 这才是用户会走的路。
 * 会联网拉 WASM（unpkg），网络不通要报错而不是静默通过。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const FIX = 'scripts/fixtures/stand.mp4';

const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    const ct = u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css'
      : u.endsWith('.png') ? 'image/png' : u.endsWith('.task') ? 'application/octet-stream' : 'text/html';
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
await page.setViewport({ width: 1360, height: 900 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 200)));
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });

const b64 = fs.readFileSync(FIX).toString('base64');

/* 第一步：直接把 File 塞进隐藏 input，模拟用户选文件 */
const fired = await page.evaluate((b64) => {
  const inp = [...document.querySelectorAll('input[type=file]')].find((i) => i.accept === 'video/*');
  if (!inp) return '没有 video file input';
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const dt = new DataTransfer();
  dt.items.add(new File([bin], 'stand.mp4', { type: 'video/mp4' }));
  inp.files = dt.files;
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  return 'ok';
}, b64);
ok('隐藏的 video input 能被选中（UI 入口通）', fired === 'ok', fired);

/* 真模型第一次要拉 WASM + 5.7 MB 模型，给足时间 */
let busy = '';
const t0 = Date.now();
try {
  await page.waitForFunction(
    () => {
      const b = [...document.querySelectorAll('button')].find((x) => /视频动作追踪|完成|推理|取 WASM|取模型|合成轨道|读视频|改实时|改 CPU|换模型/.test(x.textContent));
      return !!b && /完成/.test(b.textContent);
    },
    { timeout: 600000, polling: 250 },
  );
} catch { /* 下面统一读文案判定 */ }
busy = await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => /视频动作追踪|完成|推理|取 WASM|取模型|合成轨道|读视频|改实时|改 CPU|换模型/.test(x.textContent));
  return b ? b.textContent : '(没找到按钮)';
});
const took = Math.round((Date.now() - t0) / 1000);

ok('按钮文案走到「完成」', /完成/.test(busy), busy + ` · ${took}s`);
ok('报告了抽帧路数', /实时抽帧|帧/.test(busy), busy);

/* 第二步：轨道接管时间轴了吗 */
const tl = await page.evaluate(() => {
  /* 面板里有好几个 select，找「动作」那个：它的选项里会出现自定义轨道 */
  const all = [...document.querySelectorAll('select')].map((s) => [...s.options].map((o) => o.textContent));
  const opts = all.find((o) => o.some((s) => s.startsWith('自定义'))) || all[0] || [];
  const custom = opts.find((s) => s.startsWith('自定义'));
  const err = document.querySelector('.err');
  const t = window.__track ? window.__track() : null;
  return { opts, custom, err: err ? err.textContent : '', track: t, selects: all.length };
});

ok('时间轴出现「自定义」项', !!tl.custom, JSON.stringify(tl.opts));
ok('轨道名字是「视频追踪」', /视频追踪/.test(tl.custom || ''), tl.custom || '');
ok('没有报错文案', !tl.err, tl.err);
ok('轨道带关键帧', !!tl.track && Array.isArray(tl.track.keys) && tl.track.keys.length > 10,
  tl.track ? 'keys=' + tl.track.keys.length : 'no track');
if (tl.track) {
  const k = tl.track.keys;
  ok('时长是视频长度量级', tl.track.duration > 2 && tl.track.duration < 3, String(tl.track.duration));
  /* 站着不动的人 → 所有关键帧躯干都该接近零转角 */
  const tilt = k.map((x) => Math.max(Math.abs(x.pose?.body?.rx || 0), Math.abs(x.pose?.body?.rz || 0)));
  ok('站直的人 → 全程躯干几乎不倾斜', Math.max(...tilt) < 0.3, 'max=' + Math.max(...tilt).toFixed(3));
  const arm = k.map((x) => Math.max(Math.abs(x.pose?.larm?.rx || 0), Math.abs(x.pose?.rarm?.rx || 0)));
  ok('手臂垂下 → 全程没有抬臂', Math.max(...arm) < 0.6, 'max=' + Math.max(...arm).toFixed(3));
}

/* ── 精度档：默认 lite，能切到 Full 并记住 ── */
const tiers = await page.evaluate(() => {
  const labels = [...document.querySelectorAll('.row.seg button')].map((b) => b.textContent.trim());
  return { labels, now: window.__trackTier(), stored: localStorage.getItem('mccam.trackTier') };
});
ok('面板上有「轻量 / Full」两档', tiers.labels.includes('轻量') && tiers.labels.includes('Full'), JSON.stringify(tiers.labels));
ok('默认是轻量', tiers.now === 'lite', String(tiers.now));
/* 追踪刚跑完那 2.6 s 里按钮是 disabled 的（防止中途换档），等它放开 */
await page.waitForFunction(() => {
  const b = [...document.querySelectorAll('.row.seg button')].find((x) => x.textContent.trim() === 'Full');
  return !!b && !b.disabled;
}, { timeout: 8000 });
await page.evaluate(() => [...document.querySelectorAll('.row.seg button')].find((b) => b.textContent.trim() === 'Full')?.click());
await new Promise((r) => setTimeout(r, 300));
const full = await page.evaluate(() => ({ now: window.__trackTier(), stored: localStorage.getItem('mccam.trackTier'),
  status: document.querySelector('.status')?.textContent || '' }));
ok('点了 Full 之后当前档就是 full', full.now === 'full', JSON.stringify(full));
ok('选择写进了 localStorage（下次开页面还是 Full）', full.stored === 'full', String(full.stored));
ok('状态栏说了精度和代价', /Full/.test(full.status) && /准/.test(full.status), full.status);
/* 高端模型本地化了：9.4 MB 那份必须真的在 dist 里，CDN 在国内不可达 */
const fullTask = await page.evaluate(async () => {
  /* 静态服务器对 HEAD 不报 content-length，只能真拉一遍（本地 9 MB，几十毫秒） */
  const r = await fetch('models/pose_landmarker_full.task');
  const b = await r.arrayBuffer();
  return { ok: r.ok, len: b.byteLength };
});
ok('Full 模型随页面部署（本地 9.4 MB）', fullTask.ok && fullTask.len > 9e6, JSON.stringify(fullTask));
await page.evaluate(() => [...document.querySelectorAll('.row.seg button')].find((b) => b.textContent.trim() === '轻量')?.click());
await new Promise((r) => setTimeout(r, 200));
ok('能切回轻量', (await page.evaluate(() => window.__trackTier())) === 'lite');

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'pose-video.png') : 'out/pose-video.png' });
await browser.close();
server.close();
console.log(`\npose-video: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
