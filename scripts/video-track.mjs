/* video-track —— 视频 → 关键点 → 轨道的整条链路
 *
 * 推理用假的（真 MediaPipe 要拉 5 MB 模型 + WASM，放进无头回归太脆）。
 * 假推理按「第几次调用」把右臂从垂下慢慢抬到前平举，所以能验证：
 * 视频真的被解码了、抽帧时刻是对的、姿态的变化确实进了轨道。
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
await page.setViewport({ width: 1360, height: 900 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 160)));
await page.goto(`http://127.0.0.1:${server.address().port}/?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });

ok('UI 上有「视频动作追踪」按钮', await page.evaluate(() =>
  [...document.querySelectorAll('button')].some((b) => b.textContent.includes('视频动作追踪'))));

const b64 = fs.readFileSync('scripts/fixtures/clip.mp4').toString('base64');

const out = await page.evaluate(async (b64) => {
  const api = window.__mccam && window.__mccam.video;
  if (!api) return { error: '没有 __mccam.video' };

  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const blob = new Blob([bin], { type: 'video/mp4' });

  /* 假推理：右臂从垂下逐渐抬到前平举（模型空间 y 上、z 前） */
  let k = 0;
  const TOTAL = 24;
  const fakeInfer = () => {
    const a = Math.min(1, k++ / (TOTAL - 1));
    const mk = (x, y, zz) => ({ x, y: -y, z: -zz, visibility: 1 });
    const lm = new Array(33).fill(null).map(() => ({ x: 0, y: 0, z: 0, visibility: 0 }));
    const set = (i, x, y, zz) => { lm[i] = mk(x, y, zz); };
    set(0, 0, 0.65, 0.10);
    set(11, 0.20, 0.50, 0); set(12, -0.20, 0.50, 0);
    set(13, 0.20, 0.20, 0); set(15, 0.20, -0.05, 0);
    /* 右臂从垂下插值到前平举：y 抬 0.30、z 前伸 0.42 */
    set(14, -0.20, 0.20 + 0.30 * a, 0.42 * a);
    set(16, -0.20, 0.20 + 0.30 * a - 0.30 * (1 - a), 0.42 * a + 0.30 * a);
    set(23, 0.10, 0, 0); set(24, -0.10, 0, 0);
    set(25, 0.10, -0.42, 0); set(27, 0.10, -0.82, 0);
    set(26, -0.10, -0.42, 0); set(28, -0.10, -0.82, 0);
    return lm;
  };

  const seen = [];
  const { track, report } = await api.trackVideo(blob, {
    fps: 12,
    maxSeconds: 2,
    alpha: 1,
    infer: fakeInfer,
    onProgress: (r, t) => seen.push([+r.toFixed(2), +t.toFixed(2)]),
  });
  return { track, report, progress: seen };
}, b64);

if (out.error) { console.log('  ✗ ' + out.error); fail++; }

if (out.track) {
  const t = out.track, r = out.report;
  ok('拿到轨道', !!t && Array.isArray(t.keys), JSON.stringify(r));
  ok('轨道格式是 mccam-track 那一套', t.id === 'custom' && t.builtin === false && t.loop === false);
  ok('抽帧数 = 2 秒 × 12fps', out.progress.length === 24, 'frames=' + out.progress.length);
  ok('进度单调递增到 1', out.progress.at(-1)[0] === 1);
  ok('时间戳落在 0~2 秒', out.progress.every(([, x]) => x >= 0 && x <= 2.001), JSON.stringify(out.progress.slice(-3)));
  /* n 个关键帧，时间从 0 到 (n-1)/20，所以 duration*20 比 keys.length 少 1 */
ok('关键帧按 20fps 铺满时长', Math.abs(t.duration - 1.95) < 0.15 && t.keys.length === Math.round(t.duration * 20) + 1, `dur=${t.duration} keys=${t.keys.length}`);

  const first = t.keys[0].pose, last = t.keys[t.keys.length - 1].pose;
  const lift0 = Math.abs(first.rarm?.rx || 0), lift1 = Math.abs(last.rarm?.rx || 0);
  ok('开头手臂没抬起来', lift0 < 0.2, 'rx=' + lift0);
  ok('结尾手臂抬到接近前平举', lift1 > 1.2, 'rx=' + lift1);
  ok('中间是渐变的（不是一帧跳过去）', (() => {
    const midY = Math.abs(t.keys[Math.floor(t.keys.length / 2)].pose.rarm?.rx || 0);
    return midY > 0.3 && midY < lift1 - 0.2;
  })(), 'mid=' + Math.abs(t.keys[Math.floor(t.keys.length / 2)].pose.rarm?.rx || 0));
  ok('报告里记了推理来源', r.engine === 'injected', JSON.stringify(r));
}

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'video-track.png') : 'out/video-track.png' });
await browser.close();
server.close();
console.log(`\nvideo-track: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
