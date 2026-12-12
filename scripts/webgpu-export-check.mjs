/* WebGPU 页内导出的真机回归（Windows Edge / 有 WebGPU 的 Chromium）
 *
 * 目的：WebGPU 画布的 drawImage / createImageBitmap / VideoFrame 在部分 Chromium
 * 上会拿到全黑，编码器不报错，只是导出一个 1–2 KB 的“空片”。这个脚本跑一次
 * `__encodeShort`，再让浏览器自己解码 MP4 抽帧，断言：
 *   1) 后端确实是 webgpu（不是静默回落）
 *   2) 文件不是 0/1 KB 的空片
 *   3) 解出来的帧不是全黑、分辨率/时长正确
 *
 * 用法：先 `npm run dev`（4173），再 `node scripts/webgpu-export-check.mjs`
 * 可用 MCCS_URL / EDGE / CHROME 覆盖默认值。
 */
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const URL = process.env.MCCS_URL || 'http://127.0.0.1:4173/world.html?gpu=webgpu';
const browserPath = process.env.EDGE || process.env.CHROME || [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium', '/usr/local/bin/chromium', '/usr/bin/google-chrome',
].find((p) => fs.existsSync(p));
if (!browserPath) throw new Error('找不到 Edge/Chromium，请用 EDGE 或 CHROME 指定');

const browser = await puppeteer.launch({
  executablePath: browserPath,
  headless: true,
  defaultViewport: { width: 1100, height: 1000 },
  args: ['--no-first-run', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });

await page.goto(URL, { waitUntil: 'networkidle0', timeout: 60000 });
await page.waitForFunction('window.__backend && window.__backend().name', { timeout: 60000 });
await page.evaluate(() => window.__load && window.__load());
await new Promise((r) => setTimeout(r, 6000));

const backend = await page.evaluate(() => window.__backend().name);
if (backend !== 'webgpu') throw new Error(`后端不是 webgpu，而是 ${backend}`);

const short = await page.evaluate(() => window.__encodeShort(0.5, 30));
if (!short?.b64) throw new Error('__encodeShort 没有返回 MP4');

const decoded = await page.evaluate(async (b64) => {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true;
  v.src = 'data:video/mp4;base64,' + b64;
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('MP4 解码失败')); });
  v.currentTime = Math.min(0.25, v.duration / 2);
  await new Promise((ok) => { v.onseeked = ok; });
  const c = document.createElement('canvas');
  c.width = 160; c.height = 120;
  const x = c.getContext('2d', { alpha: false, willReadFrequently: true });
  x.drawImage(v, 0, 0, 160, 120);
  const d = x.getImageData(0, 0, 160, 120).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3;
  return { w: v.videoWidth, h: v.videoHeight, dur: +v.duration.toFixed(2), avg: +(s / (d.length / 4)).toFixed(1) };
}, short.b64);

await browser.close();
const fail = [];
if (short.size < 50000) fail.push(`文件只有 ${short.size} B，疑似全黑空片`);
if (decoded.w !== 1280 || decoded.h !== 960) fail.push(`分辨率 ${decoded.w}×${decoded.h} 不是 1280×960`);
if (Math.abs(decoded.dur - 0.5) > 0.1) fail.push(`时长 ${decoded.dur}s 不是 0.5s`);
if (decoded.avg < 5) fail.push(`首帧平均亮度 ${decoded.avg}，疑似全黑`);
if (errs.length) fail.push('控制台有错误：' + errs.slice(0, 3).join(' | '));

console.log(JSON.stringify({ backend, size: short.size, frames: short.frames, ms: short.ms, ...decoded }));
if (fail.length) { console.error('FAIL:', fail.join('; ')); process.exit(1); }
console.log('PASS: WebGPU 画布捕获与 MP4 解码链路正常');
