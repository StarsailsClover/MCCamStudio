/* pose-real —— 真 MediaPipe 跑一张真人照片
 *
 * video-track 用假推理测「抽帧 → 轨道」的胶水；这条测另一半：
 * 模型和 WASM 能不能真的拉起来、拉起来之后认不认得出人。
 * 这条会联网（jsdelivr 的 WASM），网络不通时应当报错而不是静默通过。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/fixtures/stand.jpg') {
    r.writeHead(200, { 'content-type': 'image/jpeg' });
    r.end(fs.readFileSync('scripts/fixtures/stand.jpg'));
    return;
  }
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

const out = await page.evaluate(async () => {
  const api = window.__mccam && window.__mccam.video;
  if (!api || !api.loadEngine) return { error: '没有 __mccam.video.loadEngine' };

  const img = new Image();
  await new Promise((ok2, bad) => { img.onload = ok2; img.onerror = () => bad(new Error('图没加载')); img.src = '/fixtures/stand.jpg'; });
  const cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  cv.getContext('2d').drawImage(img, 0, 0);

  const steps = [];
  let det;
  try {
    det = await api.loadEngine((s) => steps.push(s));
  } catch (e) {
    return { error: 'loadEngine: ' + (e && e.message), steps };
  }
  let lm = null;
  try { lm = api.mediaPipeInfer(det)(cv); } catch (e) { return { error: 'infer: ' + (e && e.message), steps }; }
  /* 真检测结果直接走一遍骨架反推，验证整条链路端到端 */
  let pose = null;
  try { pose = api.poseFromLandmarks(lm); } catch (e) { return { error: 'poseFromLandmarks: ' + (e && e.message), steps, lm }; }
  return { steps, lm, pose, w: cv.width, h: cv.height };
});

if (out.error) {
  console.log('  ✗ ' + out.error, JSON.stringify(out.steps));
  fail++;
} else {
  ok('引擎拉起（WASM + 模型）', Array.isArray(out.steps) && out.steps.length > 0, JSON.stringify(out.steps));
  const lm = out.lm;
  ok('照片里认出了人', !!lm && lm.length === 33, lm ? 'landmarks=' + lm.length : 'null');
  if (lm) {
    const vis = (i) => lm[i].visibility;
    ok('肩和髋足够可信', vis(11) > 0.6 && vis(12) > 0.6 && vis(23) > 0.6 && vis(24) > 0.6,
      JSON.stringify([vis(11), vis(12), vis(23), vis(24)].map((v) => +v.toFixed(2))));
    /* 站直的人，肩应该在髋上方（世界坐标 y 向下，所以肩的 y 更小） */
    const sy = (lm[11].y + lm[12].y) / 2, hy = (lm[23].y + lm[24].y) / 2;
    ok('肩在髋上方（y 轴方向对）', sy < hy, `shoulder=${sy.toFixed(3)} hip=${hy.toFixed(3)}`);
    /* 手臂垂下时肘的可见度通常也不错 */
    ok('肘部有结果', vis(13) > 0.4 && vis(14) > 0.4, JSON.stringify([vis(13), vis(14)].map((v) => +v.toFixed(2))));

    const p = out.pose;
    ok('关键点能反推出姿势', !!p, JSON.stringify(p));
    if (p) {
      /* 照片里的人是正面站直的，所以躯干几乎不该有转角 */
      const b = p.pose.body || {};
      const tilt = Math.max(Math.abs(b.rx || 0), Math.abs(b.rz || 0));
      ok('站直 → 躯干几乎不倾斜', tilt < 0.28, JSON.stringify(b));
      /* 手臂自然下垂，不该给出大幅度的抬臂 */
      const arm = Math.max(Math.abs(p.pose.larm?.rx || 0), Math.abs(p.pose.rarm?.rx || 0));
      ok('手臂垂下 → 没有抬臂', arm < 0.45, `arm=${arm.toFixed(3)}`);
      const bend = Math.max(...Object.values(p.bend || {}).map(Math.abs), 0);
      ok('没算出离谱的屈曲', bend < 1.6, JSON.stringify(p.bend));
    }
  }
}

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'pose-real.png') : 'out/pose-real.png' });
await browser.close();
server.close();
console.log(`\npose-real: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
