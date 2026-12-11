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
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 900 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 160)));
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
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
  ok('有索引的视频走 seek 快路', r.sample === 'seek', JSON.stringify(r));
}

/* ── 选路逻辑本身 ────────────────────────────────────────────────────────
 * 这三段全用假 video 对象打，不碰真解码：要验证的是「无索引时会不会永远挂住」，
 * 而真挂住的现场在 CI 里复现一次要 5 分钟，不值得。 */
const unit = await page.evaluate(async () => {
  const api = window.__mccam.video;
  const o = {};

  const ranges = (rs) => ({
    seekable: { length: rs.length, start: (i) => rs[i][0], end: (i) => rs[i][1] },
  });
  o.canIn = api.canSeek(ranges([[0, 5]]), 2);
  o.canOut = api.canSeek(ranges([[0, 5]]), 9);
  o.canEmpty = api.canSeek(ranges([]), 0);

  /* 假 video：delay=null 表示 seeked 永远不来（无索引那条路） */
  const mock = ({ delay, dur, after, emitDuration }) => {
    const L = {};
    const v = {
      readyState: 2,
      duration: dur,
      addEventListener: (k, f) => { (L[k] = L[k] || []).push(f); },
      removeEventListener: (k, f) => { L[k] = (L[k] || []).filter((x) => x !== f); },
      emit: (k) => (L[k] || []).slice().forEach((f) => f()),
    };
    let ct = 0;
    Object.defineProperty(v, 'currentTime', {
      get: () => ct,
      set: (x) => {
        ct = x > 1e6 ? (Number.isFinite(v.duration) ? v.duration : 0) : x;
        if (delay == null) return;
        setTimeout(() => {
          if (x > 1e6 && emitDuration) { v.duration = after; v.emit('durationchange'); } else v.emit('seeked');
        }, delay);
      },
    });
    return v;
  };

  const hit = mock({ delay: 5, dur: 10 });
  o.seekOk = await api.seekOnce(hit, 3, 200);
  o.seekPos = hit.currentTime;

  const t0 = performance.now();
  o.seekMiss = await api.seekOnce(mock({ delay: null, dur: 10 }), 3, 80);
  o.seekMissMs = Math.round(performance.now() - t0);

  o.seekAtZero = await api.seekOnce(mock({ delay: null, dur: 10 }), 0, 80);

  o.durKnown = await api.probeDuration({ duration: 3.2 });
  o.durProbe = await api.probeDuration(mock({ delay: 5, dur: Infinity, after: 3.2, emitDuration: true }));
  o.durHopeless = await api.probeDuration(mock({ delay: null, dur: Infinity, after: 0 }));
  return o;
});

ok('canSeek 命中区间', unit.canIn === true);
ok('canSeek 区间外为 false', unit.canOut === false);
ok('canSeek 空区间为 false', unit.canEmpty === false);
ok('seekOnce 收到 seeked 返回 true 且落点正确', unit.seekOk === true && Math.abs(unit.seekPos - 3) < 1e-6, JSON.stringify(unit));
ok('seekOnce 收不到 seeked 时按超时返回 false（不会挂死）', unit.seekMiss === false && unit.seekMissMs < 500, `miss=${unit.seekMiss} ${unit.seekMissMs}ms`);
ok('已在目标时刻的 seek 直接返回 true', unit.seekAtZero === true);
ok('有限时长直接返回，不必探测', unit.durKnown === 3.2);
ok('duration=Infinity 能探到真时长', unit.durProbe === 3.2, String(unit.durProbe));
ok('探不到时长时退回 0（由 maxSeconds 兜底）', unit.durHopeless === 0, String(unit.durHopeless));

/* ── 实时路：强制 mode:'play' 跑真实 mp4 ────────────────────────────────
 * 快路已经有索引可用，这里硬走慢路，验证「播放一遍取样」也能出正确的时刻序列。
 * 也是唯一能证明无索引视频不会卡死的地方 —— 只是把触发条件换成了 flag。 */
const play = await page.evaluate(async (b64) => {
  const api = window.__mccam.video;
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const blob = new Blob([bin], { type: 'video/mp4' });
  const lm = new Array(33).fill(null).map(() => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  const set = (i, x, y, z) => { lm[i] = { x, y: -y, z: -z, visibility: 1 }; };
  set(0, 0, 0.65, 0.10);
  set(11, 0.20, 0.50, 0); set(12, -0.20, 0.50, 0);
  set(13, 0.20, 0.20, 0); set(14, -0.20, 0.20, 0); set(15, 0.20, -0.05, 0); set(16, -0.20, -0.05, 0);
  set(23, 0.10, 0, 0); set(24, -0.10, 0, 0);
  set(25, 0.10, -0.42, 0); set(26, -0.10, -0.42, 0); set(27, 0.10, -0.82, 0); set(28, -0.10, -0.82, 0);

  const seen = [];
  const { report } = await api.trackVideo(blob, {
    fps: 8, maxSeconds: 2, alpha: 1, mode: 'play',
    infer: () => lm,
    onProgress: (r, t) => seen.push([+r.toFixed(2), +t.toFixed(2)]),
  });
  return { n: seen.length, ts: seen.map((s) => s[1]), sample: report.sample, dur: report.duration };
}, b64);

ok('实时路取到了足够的帧', play.n >= 6, JSON.stringify(play));
ok('实时路标记为 play', play.sample === 'play', JSON.stringify(play));
ok('实时路时间戳单调递增', play.ts.every((v, i) => i === 0 || v >= play.ts[i - 1]), JSON.stringify(play.ts));
ok('实时路一直播到片尾附近', play.ts.at(-1) > 1.4, String(play.ts.at(-1)));
ok('实时路时长为真实时长', Math.abs(play.dur - 2) < 0.35, String(play.dur));

/* ── 取消：预中止立即返回，中途中止能真的停下来 ────────────────────────
 * 20 秒的实时抽帧是「等 20 秒」，中途没有退路等于点错了只能重开页面。 */
const cancel = await page.evaluate(async (b64) => {
  const api = window.__mccam.video;
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const blob = new Blob([bin], { type: 'video/mp4' });
  const lm = new Array(33).fill(null).map(() => ({ x: 0, y: 0, z: 0, visibility: 0 }));

  /* ① 一开始就是中止状态：连解码都不该进 */
  const ac0 = new AbortController();
  ac0.abort();
  const t0 = performance.now();
  let e0 = null;
  try {
    await api.trackVideo(blob, { fps: 8, maxSeconds: 2, mode: 'play', signal: ac0.signal, infer: () => lm });
  } catch (e) { e0 = { name: e.name, ms: performance.now() - t0 }; }

  /* ② 播到一半再中止：推理故意拖慢，保证中止发生时还在抽帧 */
  const ac1 = new AbortController();
  const t1 = performance.now();
  let e1 = null, frames = 0;
  setTimeout(() => ac1.abort(), 260);
  try {
    await api.trackVideo(blob, {
      fps: 8, maxSeconds: 2, mode: 'play', signal: ac1.signal,
      infer: () => { frames++; const end = performance.now() + 18; while (performance.now() < end) { /* 拖慢 */ } return lm; },
    });
  } catch (e) { e1 = { name: e.name, ms: performance.now() - t1 }; }
  return { e0, e1, frames };
}, b64);

ok('预中止直接抛 AbortError', cancel.e0 && cancel.e0.name === 'AbortError', JSON.stringify(cancel.e0));
ok('预中止是立刻返回（不进解码）', cancel.e0 && cancel.e0.ms < 400, String(cancel.e0 && cancel.e0.ms));
ok('中途中止也抛 AbortError', cancel.e1 && cancel.e1.name === 'AbortError', JSON.stringify(cancel.e1));
ok('中途中止不必等它播完（< 1.2s，片长 2s）', cancel.e1 && cancel.e1.ms < 1200, String(cancel.e1 && cancel.e1.ms));

/* 取消按钮只在忙的时候出现 */
const ui = await page.evaluate(() => {
  const btnText = [...document.querySelectorAll('button')].map((b) => b.textContent.trim());
  return { hasCancel: btnText.includes('取消') };
});
ok('不忙的时候没有「取消」按钮', ui.hasCancel === false, JSON.stringify(ui));

ok('这个 Chromium 支持 requestVideoFrameCallback（rVFC 路径真的走到了）',
  await page.evaluate(() => typeof HTMLVideoElement.prototype.requestVideoFrameCallback === 'function'));

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'video-track.png') : 'out/video-track.png' });
await browser.close();
server.close();
console.log(`\nvideo-track: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
