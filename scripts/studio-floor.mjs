/* studio-floor —— 不载入世界时，角色脚下该有一块摄影棚地面
 *
 * 之前首屏是「角色悬在一片天空里」，能用但看着像半成品。
 * 这条同时守两件事：地面真的画出来了、地面和天空有明确分界（地平线）。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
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
await page.setViewport({ width: 1360, height: 900, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 160)));
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });
await new Promise((r) => setTimeout(r, 1200));

const st = await page.evaluate(() => document.querySelector('.status').textContent);
ok('没有世界（等用户点载入）', st.includes('点「载入'), st);

const geo = await page.evaluate(() => {
  const d = window.__mccam?.scene?.studioData;
  if (!d) return null;
  let tris = d.length / 18;            /* 3 顶点 × 6 float */
  return { floats: d.length, tris: +tris.toFixed(0) };
});
ok("摄影棚几何已生成", geo && geo.tris > 150, JSON.stringify(geo));

const px = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  const gl = c.getContext('webgl2');
  const w = c.width, h = c.height;
  /* 上下各取一条横带。readPixels 原点在左下，所以 y=0 是画面底部。 */
  const band = (y0, bh) => {
    const buf = new Uint8Array(w * bh * 4);
    gl.readPixels(0, y0, w, bh, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const n = w * bh;
    let sr = 0, sg = 0, sb = 0, s2 = 0, sv = 0;
    for (let i = 0; i < n; i++) {
      const r = buf[i * 4], g = buf[i * 4 + 1], b = buf[i * 4 + 2];
      sr += r; sg += g; sb += b;
      const v = (r + g + b) / 3;
      sv += v; s2 += v * v;
    }
    const v = sv / n;
    return {
      r: +(sr / n).toFixed(1), g: +(sg / n).toFixed(1), b: +(sb / n).toFixed(1),
      lum: +v.toFixed(1),
      sd: +Math.sqrt(Math.max(0, s2 / n - v * v)).toFixed(2),
    };
  };
  /* 地平线在哪：从底部往上扫，找亮度第一次超过 100 的行 */
  const colBuf = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, colBuf);
  let horizon = -1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = 0; x < w; x += 8) s += (colBuf[(y * w + x) * 4] + colBuf[(y * w + x) * 4 + 1] + colBuf[(y * w + x) * 4 + 2]) / 3;
    const lum = s / (w / 8);
    if (lum > 100) { horizon = y; break; }
  }
  return { bottom: band(0, Math.floor(h * 0.18)), top: band(h - Math.floor(h * 0.18), Math.floor(h * 0.18)), horizon, h };
});
ok('下半画面是暗的地面', px.bottom.lum < 90 && px.bottom.r < 80, JSON.stringify(px.bottom));
ok('地面偏冷灰（不是纯黑/纯灰）', px.bottom.b > px.bottom.r + 2, JSON.stringify(px.bottom));
ok('地面有网格纹理（不是一整块死色）', px.bottom.sd > 0.8, 'sd=' + px.bottom.sd);
ok('天空明显比地面亮', px.top.lum - px.bottom.lum > 40, `top=${px.top.lum} bottom=${px.bottom.lum}`);
ok('地面至少占下半屏一半', px.horizon > px.h * 0.5, `horizon=${px.horizon}/${px.h}`);

/* ── 没有世界也能导出 ────────────────────────────────────────────────────
 * 「站在摄影棚地面上录一段角色」是唯一不需要下载 7.7 MB 世界就能出片的用法。
 * 以前导出的开关挂在 stats 上（只有载入世界才填），于是它被静默禁掉了 ——
 * 按钮是灰的，没人会想到「先载入一个世界才能导出角色」。 */
ok('没载入世界时导出按钮可用', await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('导出 MP4'));
  return !!b && b.disabled === false;
}));

ok('点导出立刻开工（按钮变灰、出现取消）', await page.evaluate(async () => {
  const btn = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('导出 MP4'));
  btn.click();
  await new Promise((r) => setTimeout(r, 400));
  const stop = [...document.querySelectorAll('button')].find((x) => x.className === 'stop' && x.textContent.trim() === '取消');
  return btn.disabled === true && !!stop;
}));

/* 真浏览器里跑一遍「编码中取消」：这台机器没有 H.264 也会先渲染一帧才轮到判信号，
 * 所以给足 8 s；成不成不追，只钉「取消真的打断并给了回话」。 */
ok('导出能取消并回话', await page.evaluate(async () => {
  const stop = [...document.querySelectorAll('button')].find((x) => x.className === 'stop' && x.textContent.trim() === '取消');
  if (!stop) return false;
  stop.click();
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const t = document.querySelector('.status')?.textContent || '';
    if (/导出已取消/.test(t)) return true;
    if (/导出完成|导出失败/.test(t)) return false;   /* 抢在取消之前跑完了就不算过 */
  }
  return false;
}));

/* ── 单帧 PNG：这台机器上没有 H.264 编码器，MP4 出不来，
 * 但 toDataURL 是纯浏览器能力 —— 它是这台机器上唯一能端到端验的「导出」。 */
const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'mccam-dl-'));
await page._client().send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === '当前帧 PNG');
  b.click();
});
let png = null;
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 200));
  const f = fs.readdirSync(dl).find((x) => x.endsWith('.png'));
  if (f) { png = path.join(dl, f); break; }
}
const buf = png ? fs.readFileSync(png) : null;
const isPng = !!buf && buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47;
ok('「当前帧 PNG」真的落了一个文件', !!png, png || '(没有下载)');
ok('落下来的是 PNG（不是空文件）', isPng && buf.length > 20000, buf ? buf.length + ' B' : '0');
ok('PNG 尺寸就是画布尺寸（1280×960）', isPng && buf.readUInt32BE(16) === 1280 && buf.readUInt32BE(20) === 960,
  isPng ? `${buf.readUInt32BE(16)}×${buf.readUInt32BE(20)}` : '');
ok('状态栏说是「已保存当前帧」', /已保存当前帧/.test(await page.evaluate(() => document.querySelector('.status')?.textContent || '')));
/* 留在 out/reg 里当交付图：这张就是「应用真的吐出来的那一帧」 */
if (png && process.argv[2]) fs.copyFileSync(png, path.join(process.argv[2], 'still-frame.png'));

await page.screenshot({ path: process.argv[2] ? path.join(process.argv[2], 'studio.png') : 'out/studio.png' });
await browser.close();
server.close();
console.log(`\nstudio-floor: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
