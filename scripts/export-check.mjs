/* 成片校验：页内导出 → ffprobe → 抽帧和静帧比
 *
 * 页内导出这条路是三个组件串起来的（VideoEncoder → mp4-muxer → 下载），
 * 任何一环坏掉，浏览器都不报错，只是给你一个 0 字节或者播不动的文件。所以这里做四件事：
 *   1) 真跑一次导出，等下载落地（不靠 toast 说成功）
 *   2) ffprobe 查编码/分辨率/帧数/时长，和预期逐项比
 *   3) 抽 3 帧和同帧的遮幅静帧算 RMSE，确认画面内容和时间轴对得上
 *   4) 拼一张「视频帧 / 静帧」对照图
 *
 * 用法：node scripts/export-check.mjs [--range=0,180] [--out=out/mccam_world.mp4]
 *   需要 npx vite build 先跑；本机要有 ffmpeg / ffprobe。
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const flag = (n, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.split('=')[1] : d;
};
const [A, B] = flag('range', '0,180').split(',').map(Number);
/* 页内 download 的文件名写死在 App 里（mccam_world.mp4），所以先等它落地再改名 */
const DL = path.resolve('out/mccam_world.mp4');
const OUT = path.resolve(flag('out', 'out/mccam_world.mp4'));
const FPS = 30;
const expectFrames = B - A;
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
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 120)); });
await page.setViewport({ width: 1440, height: 900 });
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: path.dirname(DL), eventsEnabled: true });
await page.goto(`http://127.0.0.1:${srv.address().port}/world.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => window.__ws('动画'));
await new Promise((r) => setTimeout(r, 1200));
await page.evaluate(([a, b]) => {
  const s = window.__shot();
  window.__setShot({ ...s, range: [a, b] });
  window.__setFrame(a);
}, [A, B]);
await new Promise((r) => setTimeout(r, 600));

/* 先拍静帧，导出会把画布临时改成 1280×960，之后再拍就不准了 */
const ap = await page.evaluate(() => {
  const f = document.querySelector('.vp-frame').getBoundingClientRect();
  return { x: f.x, y: f.y, w: f.width, h: f.height };
});
const picks = [A, Math.round((A + B) / 2), Math.max(A, B - 1)];
for (const f of picks) {
  await page.evaluate((ff) => window.__setFrame(ff), f);
  await new Promise((r) => setTimeout(r, 420));
  await page.screenshot({ path: `out/.still-${f}.png`, clip: { x: ap.x, y: ap.y, width: ap.w, height: ap.h } });
}

if (fs.existsSync(DL)) fs.unlinkSync(DL);
const t0 = Date.now();
await page.evaluate(() => window.__export());
let size = 0;
for (let i = 0; i < 400; i++) {
  await new Promise((r) => setTimeout(r, 1500));
  if (!fs.existsSync(DL)) continue;
  const s = fs.statSync(DL).size;
  if (s > 10000 && s === size) break;
  size = s;
}
await browser.close();
srv.close();
const ms = Date.now() - t0;

const fail = (msg) => { console.error('✗', msg); process.exitCode = 1; };
if (!fs.existsSync(DL)) { fail('没有下载到文件'); process.exit(); }
if (DL !== OUT) fs.renameSync(DL, OUT);
size = fs.statSync(OUT).size;
if (size < 10000) fail(`文件过小 ${size}B`);

const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json',
  '-show_entries', 'stream=codec_name,profile,width,height,r_frame_rate,nb_frames',
  '-show_entries', 'format=duration,size,bit_rate', OUT]).toString());
const st = probe.streams[0];
const fmt = probe.format;
const nf = Number(st.nb_frames);
const dur = Number(fmt.duration);

const rows = [];
rows.push(['编码', `${st.codec_name} ${st.profile}`, st.codec_name === 'h264', '']);
rows.push(['分辨率', `${st.width}×${st.height}`, st.width === 1280 && st.height === 960, '']);
rows.push(['帧率', st.r_frame_rate, st.r_frame_rate === `${FPS}/1`, '']);
rows.push(['帧数', String(nf), nf === expectFrames, `期望 ${expectFrames}`]);
rows.push(['时长', `${dur.toFixed(3)}s`, Math.abs(dur - expectFrames / FPS) < 0.05, `期望 ${(expectFrames / FPS).toFixed(3)}s`]);
rows.push(['体积', `${(size / 1048576).toFixed(2)} MB`, true, `码率 ${(Number(fmt.bit_rate) / 1e6).toFixed(1)} Mbps`]);
rows.push(['导出耗时', `${(ms / 1000).toFixed(1)}s`, true, `${(expectFrames / (ms / 1000)).toFixed(1)} fps`]);

for (const [k, v, ok, note] of rows) {
  console.log(`${ok ? '✓' : '✗'} ${k.padEnd(5)} ${String(v).padEnd(16)} ${note}`);
  if (!ok) fail(`${k} ${v} ${note}`);
}

/* 抽帧比 RMSE：视频第 i 帧 ↔ 时间轴第 A+i 帧的静帧 */
const rmse = [];
for (const f of picks) {
  const v = `out/.vid-${f - A}.png`;
  execFileSync('ffmpeg', ['-v', 'error', '-i', OUT, '-vf', `select=eq(n\\,${f - A})`, '-vframes', '1', v, '-y']);
  rmse.push({ f, v, still: `out/.still-${f}.png` });
}
const cmp = execFileSync('python3', ['scripts/export-compare.py', JSON.stringify(rmse)]).toString().trim();
console.log(cmp);
if (errs.length) console.log('pageerror:', errs.slice(0, 2));
console.log(JSON.stringify({ size, ms, probe: { ...st, duration: dur }, rmse }));
