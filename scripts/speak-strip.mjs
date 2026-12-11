/* 生成说话点头的接触表：一个音节里取几帧，横向拼起来看头在怎么动
 * node scripts/speak-strip.mjs out/reg
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const OUT = process.argv[2] || 'out/reg';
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

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: true,
  protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 760, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${server.address().port}/world.html?gpu=webgl2`, { waitUntil: 'load' });
await page.waitForFunction('window.__mccam && window.__mccam.scene', { timeout: 300000 });
await page.waitForFunction("document.querySelector('.status')?.textContent?.includes('就绪')", { timeout: 300000 });

await page.evaluate(() => {
  window.__action('idle');
  window.__play(false);
  /* 正脸、略高于眼睛，头的高度：127.5 = 64(脚) + 64 - 0.5 */
  window.__char(0.5, 64, 0.5, 0);
  window.__lookY(1.66);
  window.__cam(0, 0.05, 1.9);
  /* 幅度拉满一点，接触表里看得清 */
  const r = [...document.querySelectorAll('input[type=range]')].find((x) => x.closest('label')?.textContent.includes('点头幅度'));
  if (r) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(r, '0.22'); r.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const c = [...document.querySelectorAll('label.check')].find((x) => x.textContent.includes('说话'));
  if (c && !c.querySelector('input').checked) c.querySelector('input').click();
});
await new Promise((r) => setTimeout(r, 800));

const times = [0, 0.04, 0.08, 0.12, 0.16, 0.2];
const clip = await page.evaluate(() => { const c = document.querySelector('canvas.view'); const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
const files = [];
times.forEach((t, i) => {
  /* 用滑杆真的把播放头挪过去 —— __clock() 是拷贝 */
  page.evaluate((v) => {
    const r = document.querySelector('.scrub input');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(r, String(v)); r.dispatchEvent(new Event('input', { bubbles: true }));
  }, t);
});
for (let i = 0; i < times.length; i++) {
  await page.evaluate((v) => {
    const r = document.querySelector('.scrub input');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(r, String(v)); r.dispatchEvent(new Event('input', { bubbles: true }));
  }, times[i]);
  await new Promise((r) => setTimeout(r, 1100));
  const f = path.join(OUT, `spk${i}.png`);
  await page.screenshot({ clip, path: f });
  files.push(f);
  console.log(`t=${times[i]}  head.rx=${(await page.evaluate(() => window.__poseNow()?.head?.rx ?? 0)).toFixed(3)}`);
}
await browser.close();
server.close();

/* 裁到头部：画布下半部分才是身子，头在上三分之一偏中 */
const crops = files.map((f, i) => {
  const c = path.join(OUT, `spkc${i}.png`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', f, '-vf', 'crop=380:340:250:150,scale=304:272', c]);
  return c;
});
execFileSync('ffmpeg', ['-v', 'error', '-y', ...crops.flatMap((c) => ['-i', c]), '-filter_complex', `hstack=inputs=${crops.length}`, path.join(OUT, 'speak-strip.png')]);
console.log('wrote', path.join(OUT, 'speak-strip.png'));
