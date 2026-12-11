/* MP4 端到端：这台上真的能编出可解析的 H.264 文件
 *
 * 以前的结论是「云端 Chromium 有 VideoEncoder 但没有 H.264 编码器，MP4 只能真机验」。
 * 那是旧版本 Chrome 的事；本机的 Chromium 146 自带软件 H.264（实测 2 s / 30 fps
 * 导出成功，2.0 MB / 66 s —— 慢是慢在 SwiftShader 逐帧渲染，不是编码器）。
 * 所以这条终于可以在云端回归里钉住。
 *
 * 只验封装与时长：draw 空转，避免把渲染时间也算进测试（见 __encodeShort）。
 * 段位（4.0 / 4.2）由 encode-test 的纯函数测，这里验的是「文件真的是 MP4」。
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
    r.writeHead(200, { 'content-type': u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css' : 'text/html' });
    r.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };

/* 极简 box 扫描：只认 32 位 size 的顶层/嵌套 box，够读 ftyp 和 mvhd */
function boxes(buf, from = 0, to = buf.length) {
  const out = [];
  let o = from;
  while (o + 8 <= to) {
    let size = buf.readUInt32BE(o);
    const type = buf.toString('ascii', o + 4, o + 8);
    if (size === 1) { size = Number(buf.readBigUInt64BE(o + 8)); }
    if (size < 8) break;
    out.push({ type, start: o, size, body: o + 8 });
    o += size;
  }
  return out;
}
function findBox(buf, list, type, ...rest) {
  const b = list.find((x) => x.type === type);
  if (!b) return null;
  return rest.length ? findBox(buf, boxes(buf, b.body, b.start + b.size), ...rest) : b;
}

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 160)));
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__mccam && window.__mccam.scene', { timeout: 300000 });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });

const enc = async (sec, fps) => page.evaluate(async ([s, f]) => {
  const r = await window.__encodeShort(s, f);
  return r ? { size: r.size, frames: r.frames, ms: r.ms, b64: r.b64 } : null;
}, [sec, fps]);

/* 30 fps：0.4s → 12 帧 */
const r30 = await enc(0.4, 30);
ok('30 fps 短导出拿到了文件', !!r30 && r30.size > 5000, r30 && `${r30.size} B`);
ok('帧数与时长、帧率一致（0.4s × 30 = 12）', r30 && r30.frames === 12, r30 && String(r30.frames));

const buf = Buffer.from(r30.b64, 'base64');
const top = boxes(buf);
ok('文件以 ftyp 开头（真的是 MP4，不是空 blob）', top[0] && top[0].type === 'ftyp');
ok('major brand 是 isom / mp42 之类', /^(isom|mp42|iso2|avc1)$/.test(buf.toString('ascii', 8, 12)), buf.toString('ascii', 8, 12));
ok('有 moov（索引写进去了，能 seek）', !!findBox(buf, top, 'moov'));
ok('有 mdat（真的有数据）', !!findBox(buf, top, 'mdat'));
ok('有视频轨 trak + mdia/hdlr=vide', (() => {
  const moov = findBox(buf, top, 'moov');
  if (!moov) return false;
  const kids = boxes(buf, moov.body, moov.start + moov.size);
  const trak = kids.find((b) => b.type === 'trak');
  if (!trak) return false;
  const tk = boxes(buf, trak.body, trak.start + trak.size);
  const mdia = tk.find((b) => b.type === 'mdia');
  const hdlr = mdia && boxes(buf, mdia.body, mdia.start + mdia.size).find((b) => b.type === 'hdlr');
  return !!hdlr && buf.toString('ascii', hdlr.body + 8, hdlr.body + 12) === 'vide';
})());

const mvhd = (() => {
  const moov = findBox(buf, top, 'moov');
  const m = moov && boxes(buf, moov.body, moov.start + moov.size).find((b) => b.type === 'mvhd');
  if (!m) return null;
  const ver = buf[m.body];
  /* version 0：creation(4) modification(4) timescale(4) duration(4) */
  const at = m.body + 4 + (ver === 1 ? 16 : 8);
  return { timescale: buf.readUInt32BE(at), duration: buf.readUInt32BE(at + 4) };
})();
ok('mvhd 里有 timescale / duration', !!mvhd && mvhd.timescale > 0);
const secs = mvhd ? mvhd.duration / mvhd.timescale : 0;
ok(`mvhd 时长 ≈ 0.4s（${secs.toFixed(3)}s）`, Math.abs(secs - 0.4) < 0.08, mvhd && JSON.stringify(mvhd));

/* 60 fps：0.4s → 24 帧，且 walked codec 应该是 4.2 */
const r60 = await enc(0.4, 60);
ok('60 fps 短导出也成', !!r60 && r60.size > 5000, r60 && `${r60.size} B`);
ok('60 fps 帧数翻倍（24）', r60 && r60.frames === 24, r60 && String(r60.frames));

if (process.argv[2]) {
  /* 留一份真的能播的文件，以及一段自检用的十六进制头 */
  fs.writeFileSync(path.join(process.argv[2], 'short-30fps.mp4'), buf);
  console.log('  wrote', path.join(process.argv[2], 'short-30fps.mp4'));
}

await browser.close();
server.close();
console.log(`\nmp4-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
