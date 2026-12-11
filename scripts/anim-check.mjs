/* 运镜端到端校验：曲线 → 姿态 → 画面
 *
 * 1) 逐帧比 window.__pose()（真喂给渲染器的那份）与 window.__expectPose(f)（按曲线现算的），
 *    误差应当为 0——两者同时刻同公式，只要渲染循环里混进了别的偏移就会露出来。
 * 2) 按相机遮幅裁剪逐帧画面，拼成对照图（out/anim-sheet.png），肉眼看运镜节奏。
 * 3) 打印每帧的机位位移，确认镜头真的在动，而不是只有数字在动。
 *
 * 用法：node scripts/anim-check.mjs [out/anim-sheet.png] [宽] [高] [--frames=0,45,90,135,180]
 *   需要先 npx vite build。
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flag = (n, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${n}=`));
  return hit ? hit.split('=')[1] : d;
};
const OUT = args[0] || 'out/anim-sheet.png';
const W = Number(args[1] || 1440);
const H = Number(args[2] || 900);
const FRAMES = flag('frames', '0,45,90,135,180').split(',').map(Number);
const CENTER = process.argv.includes('--center');
/* 质心测量要固定角色动画时间，否则同一帧两次截图的胳膊位置不同，测出来会飘 */
const FREEZE = Number((process.argv.find((a) => a.startsWith('--freeze=')) || '').split('=')[1] || 2);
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
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 100)); });
await page.setViewport({ width: W, height: H });
await page.goto(`http://127.0.0.1:${srv.address().port}/world.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => window.__ws('动画'));
await new Promise((r) => setTimeout(r, 1200));
/* 整轮都钉在同一个时刻：角色动画和天空/光照都吃真实时钟。
   不钉住，帧与帧之间天色会变，质心差分把整幅画都算进去。 */
await page.evaluate((t) => window.__freeze?.(t), FREEZE);

/* 相机遮幅在页面里的位置，截图按这个框裁，才算「真正出片的那块」 */
const ap = await page.evaluate(() => {
  const r = document.querySelector('.vp').getBoundingClientRect();
  const f = document.querySelector('.vp-frame')?.getBoundingClientRect();
  return f ? { x: f.x, y: f.y, w: f.width, h: f.height } : { x: r.x, y: r.y, w: r.width, h: r.height };
});

const rows = [];
for (const f of FRAMES) {
  await page.evaluate((ff) => window.__setFrame(ff), f);
  await new Promise((r) => setTimeout(r, 420));
  const m = await page.evaluate(() => {
    const p = window.__pose();
    const e = window.__expectPose(window.__frameNow());
    const s = window.__shot();
    return {
      pose: p.eye, expect: e.eye, target: p.target,
      err: Math.hypot(p.eye[0] - e.eye[0], p.eye[1] - e.eye[1], p.eye[2] - e.eye[2]),
      az: window.__evalShot(window.__frameNow()).az,
      el: window.__evalShot(window.__frameNow()).el,
      dist: window.__evalShot(window.__frameNow()).dist,
    };
  });
  rows.push({ f, ...m });
  await page.screenshot({ path: `out/.frame-${f}.png`, clip: { x: ap.x, y: ap.y, width: ap.w, height: ap.h } });

  /* 可选：只换 yaw 再拍一张，靠差分找角色质心——缩略图看位置看不准，得量 */
  if (CENTER) {
    await page.evaluate(() => {
      const s = window.__shot();
      const cur = window.__evalShot(window.__frameNow()).yaw;
      /* 对照朝向要和当前朝向差得够远；末帧本来就在 3.6，再用 3.6 差分就是空的 */
      const alt = cur > 0 ? cur - 2.6 : cur + 2.6;
      window.__origYaw = s.keys.yaw;      // 存原轨道，还原时不能再去读已经被改过的 state
      window.__setShot({ ...s, keys: { ...s.keys, yaw: [{ f: 0, v: alt }, { f: 180, v: alt }] } });
    });
    await new Promise((r) => setTimeout(r, 520));
    await page.screenshot({ path: `out/.cen-${f}.png`, clip: { x: ap.x, y: ap.y, width: ap.w, height: ap.h } });
    /* 还原用先前存下的原轨道，并且换一个新对象：把 state 里同一个引用塞回去，
       React 会 bail out，朝向停在对照值，后面每帧的「原图」和「对照图」就成了同一张。 */
    await page.evaluate(() => {
      const s = window.__shot();
      window.__setShot({ ...s, keys: { ...s.keys, yaw: window.__origYaw } });
      delete window.__origYaw;
    });
  }
}
await page.evaluate(() => window.__freeze?.(null));
await browser.close();
srv.close();

const table = rows.map((r, i) => {
  const prev = i ? rows[i - 1] : null;
  return {
    f: r.f,
    az: +r.az.toFixed(3), el: +r.el.toFixed(3), dist: +r.dist.toFixed(3),
    err: r.err,
    moved: prev ? Math.hypot(...r.pose.map((v, k) => v - prev.pose[k])) : 0,
  };
});

console.log('帧   方位   俯仰   距离    姿态误差      相对上一采样位移');
for (const t of table) {
  console.log(
    String(t.f).padStart(3),
    t.az.toFixed(2).padStart(6), t.el.toFixed(2).padStart(6), t.dist.toFixed(2).padStart(6),
    t.err.toExponential(1).padStart(12),
    t.moved.toFixed(3).padStart(16),
  );
}
const worst = Math.max(...table.map((t) => t.err));
console.log(`最大姿态误差 ${worst.toExponential(2)} · pageerror ${errs.length ? errs.slice(0, 2) : '无'}`);
fs.writeFileSync('out/.anim-check.json', JSON.stringify({ ap, rows: table, errs }, null, 2));
console.log('单帧已存到 out/.frame-*.png');
if (worst > 1e-6) process.exitCode = 1;
