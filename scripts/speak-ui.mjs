/* speak-ui —— 说话=点头：预览层 + 烘成关键帧
 *
 * 用户给的行业做法（Blockbuster 那一代工具，B 站教程 1:50）：MC 的脸只有 8×8，
 * 嘴表达不了「在说话」，靠的是每个音节点一下头的**节奏**。
 * 这里验两件事：① 勾上之后头真的在动，而且嘴一动不动（不靠嘴形）；
 * ② 一键烘焙之后它变成普通关键帧 —— 能导出、能进库、能再手改。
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
await new Promise((r) => setTimeout(r, 400));

const btn = (label) => page.evaluate((l) => {
  const all = [...document.querySelectorAll('button')];
  const b = all.find((x) => x.textContent.trim() === l) || all.find((x) => x.textContent.includes(l));
  if (!b) return false;
  b.click();
  return true;
}, label);
const look = (label) => page.evaluate((l) => {
  const lab = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes(l));
  return lab ? lab.querySelector('input').checked : null;
}, label);
const setCheck = (label, on) => page.evaluate(([l, v]) => {
  const lab = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes(l));
  const i = lab.querySelector('input');
  if (i.checked !== v) i.click();
  return i.checked;
}, [label, on]);
/* __clock() 是拷贝，要让播放头真的动就走面板滑杆 */
const scrub = (t) => page.evaluate((v) => {
  const r = document.querySelector('.scrub input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(r, String(v)); r.dispatchEvent(new Event('input', { bubbles: true }));
}, t);
const headRx = () => page.evaluate(() => window.__poseNow()?.head?.rx ?? NaN);

await page.evaluate(() => window.__action('idle'));
await new Promise((r) => setTimeout(r, 300));
await page.evaluate(() => window.__play(false));

ok('默认没有开说话', (await look('说话')) === false);
const base = [];
for (const t of [0, 0.06, 0.12, 0.18, 0.24]) { await scrub(t); await new Promise((r) => setTimeout(r, 120)); base.push(await headRx()); }
const spread = (a) => Math.max(...a) - Math.min(...a);
ok('没开说话时头的俯仰几乎是死的（只有呼吸微摆）', spread(base) < 0.03, spread(base).toFixed(4));

/* 开说话 */
ok('勾上说话', (await setCheck('说话', true)) === true);
const spoken = [];
for (const t of [0, 0.06, 0.12, 0.18, 0.24]) { await scrub(t); await new Promise((r) => setTimeout(r, 120)); spoken.push(await headRx()); }
ok('开说话后头在 0.24s 内明显上下动（至少 3 个不同角度）',
  spread(spoken) > 0.02 && new Set(spoken.map((v) => v.toFixed(3))).size >= 3,
  spoken.map((v) => v.toFixed(3)).join(','));
ok('说话分量是往下点（俯仰只增不减）', spoken.every((v, i) => i === 0 || v >= spoken[0] - 1e-6),
  spoken.map((v) => v.toFixed(3)).join(','));
ok('嘴一动不动（说话不靠嘴形）', Math.abs((await page.evaluate(() => window.__faceNow()?.mouth || 0))) < 1e-9);

/* 幅度滑杆 */
await page.evaluate(() => {
  const i = [...document.querySelectorAll('label')].map((l) => l.querySelector('input[type=range]')).filter(Boolean)
    .find((x) => x.closest('label')?.textContent.includes('点头幅度'));
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(i, '0.2'); i.dispatchEvent(new Event('input', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 200));
const louder = [];
for (const t of [0, 0.06, 0.12]) { await scrub(t); await new Promise((r) => setTimeout(r, 120)); louder.push(await headRx()); }
ok('幅度调到 0.2 之后点头更大', spread(louder) > spread(spoken) * 1.2, `${spread(spoken).toFixed(3)} → ${spread(louder).toFixed(3)}`);

/* 关掉回到基准 */
await setCheck('说话', false);
await scrub(0.06);
await new Promise((r) => setTimeout(r, 200));
ok('关掉之后回到基准（不残留）', Math.abs((await headRx()) - base[1]) < 0.005, `${(await headRx()).toFixed(4)} vs ${base[1].toFixed(4)}`);

/* 烘成关键帧 */
await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'wave'));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, 'wave'); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 300));
await btn('复制「挥手」');
await new Promise((r) => setTimeout(r, 400));
await setCheck('说话', true);
const before = await page.evaluate(() => ({ dur: window.__track().duration, n: window.__track().keys.length }));
await btn('烘说话点头');
await new Promise((r) => setTimeout(r, 600));
const after = await page.evaluate(() => {
  const t = window.__track();
  const rx = t.keys.map((k) => (k.pose.head || {}).rx || 0);
  return { dur: t.duration, n: t.keys.length, lo: Math.min(...rx), hi: Math.max(...rx), baked: t.baked };
});
ok('烘焙后时长不变', Math.abs(after.dur - before.dur) < 1e-6, `${before.dur} → ${after.dur}`);
ok('烘焙成 20 fps 采样（4s → 81 帧）', after.n === 81, String(after.n));
ok('烘焙后的 head.rx 有起伏（不是一条直线）', after.hi - after.lo > 0.05, `${after.lo.toFixed(3)}..${after.hi.toFixed(3)}`);
ok('烘焙参数记在轨道上（知道它是怎么来的）', !!after.baked && after.baked.kind === 'speak', JSON.stringify(after.baked));
ok('状态栏报了帧数与幅度', /已烘说话点头/.test(await page.evaluate(() => document.querySelector('.status')?.textContent || '')),
  await page.evaluate(() => document.querySelector('.status')?.textContent));
ok('烘焙是可撤销的（一步）', await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '撤销');
  if (!b || b.disabled) return false;
  b.click();
  return true;
}));
await new Promise((r) => setTimeout(r, 400));
ok('撤销回到烘之前（81 → 原来的帧数）', await page.evaluate(() => window.__track().keys.length < 81),
  String(await page.evaluate(() => window.__track().keys.length)));

/* ── 语音驱动：有音节表时点头跟着音节走，而不是凭空节拍 ── */
/* 合成一段「声音」交给页面（和真实路径共用 findOnsets）：0.30s 与 0.90s 各一个音节 */
const onsets = await page.evaluate(() => {
  const sr = 16000, n = sr * 1.4;
  const arr = new Float32Array(n);
  for (const st of [0.3, 0.9]) {
    const a = Math.round(st * sr), len = Math.round(0.14 * sr);
    for (let i = 0; i < len; i++) {
      const envl = Math.min(1, i / (0.01 * sr), (len - i) / (0.01 * sr));
      arr[a + i] = 0.3 * envl * Math.sin(2 * Math.PI * 180 * i / sr);
    }
  }
  return window.__voiceFromSamples(arr, sr);
});
ok('合成波形切出两个音节（0.30 / 0.90）', onsets.length === 2 && Math.abs(onsets[0].t - 0.3) < 0.03 && Math.abs(onsets[1].t - 0.9) < 0.03,
  JSON.stringify(onsets.map((o) => o.t)));
ok('页面记下了语音（__voiceNow）', (await page.evaluate(() => window.__voiceNow()?.n)) === 2);

const at = async (t) => { await scrub(t); await new Promise((r) => setTimeout(r, 140)); return page.evaluate(() => window.__poseNow().head.rx); };
/* 量的是**说话层贡献了多少**：关掉再量一次同一时刻的基准姿态。
 * 直接量绝对值会把轨道/待机的头部姿态算进来（第一次就是这么误判成 0.05 的） */
const on = {}, off = {};
for (const t of [0.37, 0.6, 0.05]) {
  await setCheck('说话', false);
  off[t] = await at(t);
  await setCheck('说话', true);
  on[t] = await at(t);
}
const dPeak = on[0.37] - off[0.37];
const dGap = on[0.6] - off[0.6];
const dQuiet = on[0.05] - off[0.05];
ok('语音音节中点确实低头', dPeak > 0.03, dPeak.toFixed(3));
ok('两个音节之间是平的（不是等幅节拍）', Math.abs(dGap) < 0.006, dGap.toFixed(3));
ok('第一个音节之前也是平的', Math.abs(dQuiet) < 0.006, dQuiet.toFixed(3));
ok('峰值明显高于间隙', dPeak - Math.max(dGap, dQuiet) > 0.03, `${dPeak.toFixed(3)} vs ${Math.max(dGap, dQuiet).toFixed(3)}`);

/* 语音驱动烘焙用 30 fps（20 fps 采不到 100~200ms 音节的顶） */
await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'wave'));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, 'wave'); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 300));
await btn('复制「挥手」');
await new Promise((r) => setTimeout(r, 400));
await btn('烘说话点头');
await new Promise((r) => setTimeout(r, 700));
const vb = await page.evaluate(() => ({ n: window.__track().keys.length, baked: window.__track().baked }));
ok('语音驱动烘焙用 30 fps（4s → 121 帧）', vb.n === 121, String(vb.n));
ok('烘焙记录了来源是 voice', vb.baked && vb.baked.source === 'voice', JSON.stringify(vb.baked));
ok('状态栏报了幅度与帧数', /已烘说话点头/.test(await page.evaluate(() => document.querySelector('.status')?.textContent || '')));

/* ── 真路径：写一个 WAV 上传，走 WebAudio 解码 ──
 * 上面那条用钩子塞波形，验的是「分析」；这条验的是「文件能不能进来」。 */
{
  const sr = 16000, secs = 1.4;
  const n = Math.round(sr * secs);
  const pcm = Buffer.alloc(n * 2);
  for (const st of [0.3, 0.9]) {
    const a = Math.round(st * sr), len = Math.round(0.14 * sr);
    for (let i = 0; i < len; i++) {
      const envl = Math.min(1, i / (0.01 * sr), (len - i) / (0.01 * sr));
      const v = Math.max(-1, Math.min(1, 0.3 * envl * Math.sin(2 * Math.PI * 180 * i / sr)));
      pcm.writeInt16LE(Math.round(v * 32767), (a + i) * 2);
    }
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVE', 8);
  hdr.write('fmt ', 12); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22);
  hdr.writeUInt32LE(sr, 24); hdr.writeUInt32LE(sr * 2, 28); hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34);
  hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
  const outDir = process.argv[2] || '/tmp';
  fs.mkdirSync(outDir, { recursive: true });
  const wav = path.join(outDir, 'voice-test.wav');
  fs.writeFileSync(wav, Buffer.concat([hdr, pcm]));

  const input = await page.$('.row.voice input[type=file]');
  ok('面板上有语音文件输入框', !!input);
  await input.uploadFile(wav);
  await page.waitForFunction(() => (window.__voiceNow()?.n ?? 0) >= 2, { timeout: 20000 });
  const got = await page.evaluate(() => window.__voiceNow());
  ok('上传 WAV 后 WebAudio 解码出了两个音节', got && got.n === 2, JSON.stringify(got));
  /* 解码是异步的：音节数在 __voiceNow 到位之后还要再走一次 React 渲染才落到状态栏，
   * 直接读一次会读到上一句（机器忙的时候尤其明显）。轮询到超时再判。 */
  const saySyllables = await page.waitForFunction(
    () => /语音：.*2 个音节/.test(document.querySelector('.status')?.textContent || ''),
    { timeout: 8000 },
  ).then(() => true).catch(() => false);
  ok('状态栏报了音节数', saySyllables,
    await page.evaluate(() => document.querySelector('.status')?.textContent));
}

/* 清掉语音回到节拍合成 */
await page.evaluate(() => [...document.querySelectorAll('.row.voice button')].find((b) => b.textContent === '清除')?.click());
/* 清除也是「先置状态、再重渲染」：等它真的空了，别用固定 300ms 赌 */
const cleared = await page.waitForFunction(() => window.__voiceNow() === null, { timeout: 8000 })
  .then(() => true).catch(() => false);
ok('清除后回到节拍合成（__voiceNow 为空）', cleared);
await page.evaluate(() => [...document.querySelectorAll('.row.voice button')].find((b) => b.textContent === '清除')?.click());
await page.evaluate(() => { const c = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes('说话')); if (c.querySelector('input').checked) c.querySelector('input').click(); });

/* 留一张图：把镜头贴近头部 */
await page.evaluate(() => {
  window.__lookY(1.62);
  window.__cam(0.55, 0.06, 2.2);
  window.__char(0.5, 64, 0.5, 0.35);
});
await btn('烘说话点头');
await new Promise((r) => setTimeout(r, 600));
await scrub(0.12);
await new Promise((r) => setTimeout(r, 900));
const clip = await page.evaluate(() => { const c = document.querySelector('canvas.view'); const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
const shot = await page.screenshot({ clip });
if (process.argv[2]) fs.writeFileSync(path.join(process.argv[2], 'speak.png'), shot);

await browser.close();
server.close();
console.log(`\nspeak-ui: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
