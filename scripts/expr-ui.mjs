/* expr-ui —— 表情预设写进关键帧，并真的改变了渲染
 *
 * 两件事要分开验：① 点「微笑」改的是选中那一帧的 mouth/open 两个通道（数据）；
 * ② 脸上真的多了嘴（像素）。第二件事不能靠「读代码觉得对」—— 上一版眼屏把
 * 整张脸换成眼白图，嘴如果只画在 paintFace 里，眼屏开着就永远看不见。
 */
import crypto from 'node:crypto';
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

/* 角色占满画面：镜头贴近头部（lookY 指到脸的高度） */
await page.evaluate(() => {
  window.__lookY(1.62);
  window.__cam(0.55, 0.06, 2.2);
  window.__char(0.5, 64, 0.5, 0.35);
});
await new Promise((r) => setTimeout(r, 900));

const canvasClip = await page.evaluate(() => {
  const c = document.querySelector('canvas.view');
  const r = c.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
});
const shot = async (name) => {
  /* SwiftShader 只有 4~6 fps：等 300 ms 很可能连一帧都没画完，截图会是上一张 */
  await new Promise((r) => setTimeout(r, 1200));
  const buf = await page.screenshot({ clip: canvasClip });
  const p = process.argv[2] ? path.join(process.argv[2], name) : `out/${name}`;
  fs.writeFileSync(p, buf);
  return p;
};

/* 先在「没有动作」的状态下抓一张：脸是原版皮肤 */
await page.evaluate(() => window.__action('idle'));
await new Promise((r) => setTimeout(r, 700));
const nonePng = await shot('expr-none.png');

/* 复制内置动作 → 点「微笑」 */
await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'wave'));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, 'wave'); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 300));
await btn('复制「挥手」');
await new Promise((r) => setTimeout(r, 400));
/* 注意：__clock() 返回的是**拷贝**，改它不会改到时钟。
 * 要让播放头真的到 0，得走面板上那根滑杆（它会同时改 ref 和 state）。 */
await page.evaluate(() => {
  const range = document.querySelector('.scrub input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(range, '0'); range.dispatchEvent(new Event('input', { bubbles: true }));
  window.__play(false);
});
await new Promise((r) => setTimeout(r, 600));

/* 贴图内容：scene 把最后上传的那张 64×64 留在 lastSkin 上，直接读第 13 行 */
const texRow = (y) => page.evaluate((yy) => {
  const t = window.__world().scene.lastSkin;
  if (!t) return null;
  const out = [];
  for (let x = 8; x <= 15; x++) { const i = (yy * 64 + x) * 4; out.push(`${t[i]},${t[i + 1]},${t[i + 2]}`); }
  return out;
}, y);

const faceAt = () => page.evaluate(() => {
  const k = window.__track()?.keys?.[0] || {};
  /* setFace 写 0 时会把通道删掉（不留一堆 0 在文件里），所以「归零」= undefined */
  return { mouth: k.face?.mouth || 0, open: k.face?.open || 0, brow: k.face?.brow || 0, browH: k.face?.browH || 0 };
});

await btn('微笑');
await new Promise((r) => setTimeout(r, 300));
ok('点「微笑」把 mouth 写进当前帧', (await faceAt()).mouth === 1, JSON.stringify(await faceAt()));
ok('渲染用的面部数据里 mouth 也是 1（不是只改了数据）',
  await page.evaluate(() => window.__faceNow()?.mouth) === 1,
  String(await page.evaluate(() => window.__faceNow()?.mouth)));
ok('微笑时 open 归零（不然是笑着张嘴）', (await faceAt()).open === 0, JSON.stringify(await faceAt()));
ok('状态栏说了写在哪一帧', /表情「微笑」/.test(await page.evaluate(() => document.querySelector('.status')?.textContent || '')));
ok('「嘴形」滑杆跟着到 1', await page.evaluate(() => {
  const i = document.querySelector('input[data-ch="face.mouth"]');
  return !!i && Math.abs(+i.value - 1) < 0.001;
}));
const smilePng = await shot('expr-smile.png');
const row13 = await texRow(13);
const skinKey = await page.evaluate(() => window.__world().scene.skinKey);
/* skinKey 现在是 b|嘴形|张嘴|眉毛|抬眉：四个通道都进缓存键 */
ok('上传的贴图真的变了（skinKey 跟着 mouth 走）', /^b\|1\.00\|0\.00\|0\.00\|0\.00$/.test(skinKey), String(skinKey));
ok('贴图第 13 行的嘴角是嘴色', !!row13 && row13[2] === '138,93,112' && row13[5] === '138,93,112', JSON.stringify(row13));

await btn('大笑');
await new Promise((r) => setTimeout(r, 400));
ok('点「大笑」同时给嘴形和张嘴', (await faceAt()).mouth === 1 && (await faceAt()).open > 0.5, JSON.stringify(await faceAt()));
const laughPng = await shot('expr-laugh.png');

await btn('难过');
await new Promise((r) => setTimeout(r, 400));
ok('点「难过」把嘴形压到 -1', (await faceAt()).mouth === -1, JSON.stringify(await faceAt()));
ok('「难过」同时把眉毛抬成担心的方向', (await faceAt()).brow > 0.5, JSON.stringify(await faceAt()));
const sadPng = await shot('expr-sad.png');

/* 生气：嘴角和难过是同一类弧线，区别只在眉毛 —— 这才是加眉毛的理由 */
await btn('生气');
await new Promise((r) => setTimeout(r, 400));
const angryFace = await faceAt();
ok('「生气」把眉毛压到 -1', angryFace.brow === -1, JSON.stringify(angryFace));
ok('「生气」的渲染数据里也带着眉毛', (await page.evaluate(() => window.__faceNow()?.brow)) === -1);
const browPaint = await page.evaluate(() => {
  const sc = window.__world().scene;
  const rig = sc.faceRig;
  const buf = sc.lastSkin;
  const c = rig.browColor;
  let n = 0;
  for (let y = rig.browRow - 1; y <= rig.browRow; y++) {
    for (let x = 8; x <= 15; x++) {
      const i = (y * 64 + x) * 4;
      if (buf[i] === c[0] && buf[i + 1] === c[1] && buf[i + 2] === c[2]) n++;
    }
  }
  return { n, row: rig.browRow, color: c };
});
ok('贴图上真的画出了眉色像素（不是只改数据）', browPaint.n >= 2, JSON.stringify(browPaint));
ok('生气时 skinKey 里眉毛那一栏是 -1', /^b\|-[\d.]+\|[\d.]+\|-1\.00\|0\.00$/.test(await page.evaluate(() => window.__world().scene.skinKey)),
  await page.evaluate(() => window.__world().scene.skinKey));
await btn('撤销');
await new Promise((r) => setTimeout(r, 300));
ok('撤销一步回到难过', (await faceAt()).mouth === -1 && (await faceAt()).brow > 0.5, JSON.stringify(await faceAt()));

/* 再退一步：从难过退回大笑（写表情一次只吃一步撤销） */
await btn('撤销');
await new Promise((r) => setTimeout(r, 300));
ok('撤销回到大笑（表情是一步，不是两步）', (await faceAt()).mouth === 1 && (await faceAt()).open > 0.5, JSON.stringify(await faceAt()));

/* 逐像素差：文件大小只能说明「压缩后不一样」，而压缩率对一块纯色特别不敏感 */
const pixDiff = async (fa, fb) => page.evaluate(async (a, b) => {
  const load = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = src; });
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  const cv = document.createElement('canvas');
  cv.width = ia.width; cv.height = ia.height;
  const g = cv.getContext('2d');
  g.drawImage(ia, 0, 0); const da = g.getImageData(0, 0, cv.width, cv.height).data;
  g.drawImage(ib, 0, 0); const db = g.getImageData(0, 0, cv.width, cv.height).data;
  let n = 0;
  for (let i = 0; i < da.length; i += 4) {
    if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 12) n++;
  }
  return n;
}, 'data:image/png;base64,' + fs.readFileSync(fa).toString('base64'), 'data:image/png;base64,' + fs.readFileSync(fb).toString('base64'));

/* 脸上真的变了：三张图两两不同（不是只在数据里改了） */
const bytes = (f) => fs.statSync(f).size;
const hash = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex').slice(0, 10);
ok('微笑 / 大笑 / 难过的画面各不相同（真的画出来了）',
  new Set([smilePng, laughPng, sadPng].map(hash)).size === 3,
  [smilePng, laughPng, sadPng].map((f) => hash(f) + ':' + bytes(f)).join(' / '));
{
  const n = await pixDiff(nonePng, smilePng);
  ok('有表情和原版皮肤也不一样（逐像素）', n > 300, `${n} px 不同`);
}

await browser.close();
server.close();
console.log(`\nexpr-ui: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
