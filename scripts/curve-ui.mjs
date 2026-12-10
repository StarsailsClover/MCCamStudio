/* 曲线视图的浏览器验证：画出来了、能切通道、能拖值、能拖切线
 * 用法：SWIFTSHADER=1 node scripts/curve-ui.mjs [outDir]
 *
 * 纯函数在 curve-test 里；这里只钉三件必须有真浏览器才能确认的事：
 * ① 画布上真的有曲线（不是空白 canvas）；
 * ② 拖方块改的是**值**，拖手柄改的是**切线**，两者不会串；
 * ③ 拖完手柄，相邻段真的变成样条（否则用户会觉得拖了个寂寞）。
 */
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2] || 'out/reg';
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.task': 'application/octet-stream', '.wasm': 'application/wasm', '.png': 'image/png' };
const srv = http.createServer((q, r) => {
  let f = path.join('dist', decodeURIComponent(q.url.split('?')[0]));
  if (f.endsWith('/')) f += 'index.html';
  fs.readFile(f, (e, d) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    r.end(d);
  });
}).listen(4330);

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (extra ? '  ' + extra : '')); }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 1000, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:4330/?raf=timer', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__mccam && window.__mccam.scene, { timeout: 60000 });
await page.waitForFunction(() => (document.querySelector('.status')?.textContent || '').includes('就绪'), { timeout: 60000 });

await page.evaluate(() => window.__action('jump'));
await wait(400);
await page.evaluate(() => [...document.querySelectorAll('.editor button')].find((b) => /^复制「/.test(b.textContent.trim()))?.click());
await wait(600);

const hash = () => page.evaluate(() => {
  const cv = document.querySelector('canvas.curve');
  let h = 0;
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) >>> 0;
  return h;
});

ok('曲线画布存在且铺满面板', await page.evaluate(() => {
  const cv = document.querySelector('canvas.curve');
  const ed = document.querySelector('.editor');
  return !!cv && cv.clientWidth > 200 && Math.abs(cv.clientWidth - ed.clientWidth + 24) < 40;
}), await page.evaluate(() => {
  const cv = document.querySelector('canvas.curve');
  const ed = document.querySelector('.editor');
  return JSON.stringify(cv ? [cv.clientWidth, ed.clientWidth] : null);
}));

const h0 = await hash();
ok('画布上画了东西（不是空白）', h0 !== 0, String(h0));

/* 通道下拉里只列真正动过的通道，且能切 */
const opts = await page.evaluate(() => [...document.querySelectorAll('.curve-head select option')].map((o) => o.textContent));
ok('通道列表有内容', opts.length >= 5, JSON.stringify(opts));
const hA = await hash();
await page.evaluate(() => {
  const s = document.querySelector('.curve-head select');
  s.value = s.options[2].value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
});
await wait(400);
const hB = await hash();
ok('换通道后曲线变了', hB !== hA, `${hA} → ${hB}`);

/* 回到身体高度，这个通道的走势最明显 */
await page.evaluate(() => {
  const s = document.querySelector('.curve-head select');
  s.value = 'body.ty';
  s.dispatchEvent(new Event('change', { bubbles: true }));
});
await wait(400);

const geom = async () => page.evaluate(() => {
  const cv = document.querySelector('canvas.curve');
  const r = cv.getBoundingClientRect();
  const hit = window.__curveHit();
  return { left: r.left, top: r.top, hit };
});
await page.evaluate(() => document.querySelector('canvas.curve').scrollIntoView({ block: 'center' }));
await wait(400);

const g1 = await geom();
ok('命中框里有选中帧的方块', !!(g1.hit && g1.hit.key));

/* ── 拖方块：改值 ── */
const before = await page.evaluate(() => {
  const t = window.__track();
  const k = t.keys[0];
  return (k.pose.body && k.pose.body.ty) || 0;
});
const kx = g1.left + g1.hit.key.x, ky = g1.top + g1.hit.key.y;
await page.mouse.move(kx, ky);
await page.mouse.down();
await page.mouse.move(kx, ky - 22, { steps: 6 });
await page.mouse.up();
await wait(400);
const afterVal = await page.evaluate(() => {
  const t = window.__track();
  const k = t.keys[0];
  return { v: (k.pose.body && k.pose.body.ty) || 0, status: document.querySelector('.status')?.textContent || '' };
});
ok('拖方块把值拖高了', afterVal.v > before + 0.05, `${before.toFixed(3)} → ${afterVal.v.toFixed(3)}`);
ok('状态栏说了改的是哪一帧', /第 1 帧/.test(afterVal.status), afterVal.status);

/* ── 拖手柄：改切线 ── */
const g2 = await geom();
const hs = g2.hit.ends.find((e) => e.side > 0);
ok('右侧有手柄端', !!hs);
const hx = g2.left + hs.x, hy = g2.top + hs.y;
await page.mouse.move(hx, hy);
await page.mouse.down();
await page.mouse.move(hx, hy + 26, { steps: 6 });
await page.mouse.up();
await wait(400);
const afterTan = await page.evaluate(() => {
  const t = window.__track();
  const k = t.keys[0];
  return { tan: k.tan ? k.tan.body && k.tan.body.ty : null, ease: k.ease || null,
    nextEase: t.keys[1].ease || null, status: document.querySelector('.status')?.textContent || '' };
});
ok('拖手柄写进了 tan', afterTan.tan != null && Number.isFinite(afterTan.tan), String(afterTan.tan));
ok('这一帧切成了样条', afterTan.ease === 'spline', String(afterTan.ease));
/* 只动这一帧：手柄是给「从这一帧出去」那段用的，顺手把整条轨道改成样条
 * 才是 bug（用户的手感是「拖这根线」，不是「把我的动作风格全换了」） */
ok('只切了这一帧（下一帧仍是默认平滑）', afterTan.nextEase == null, String(afterTan.nextEase));
ok('状态栏说了切线数值', /切线/.test(afterTan.status), afterTan.status);

const hC = await hash();
ok('切线改了以后曲线形状变了', hC !== hB, `${hB} → ${hC}`);

/* ── 数值输入：拖不准的地方靠打字 ── */
const setNum = async (i, v) => {
  await page.evaluate((idx, val) => {
    const inp = document.querySelectorAll('.curve-ops input')[idx];
    inp.focus();
    /* React 接管了 value 的 setter，直接赋值不会触发 onChange */
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(inp, val);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  }, i, v);
  await wait(150);
  await page.evaluate((idx) => document.querySelectorAll('.curve-ops input')[idx].blur(), i);
  await wait(400);
};

ok('这排输入框不溢出面板', await page.evaluate(() => {
  const ops = document.querySelector('.curve-ops');
  const ed = document.querySelector('.editor');
  return ops.scrollWidth <= ops.clientWidth + 1 && ed.scrollWidth <= ed.clientWidth + 1;
}));
ok('标签不换行（一行排得下）', await page.evaluate(() => {
  const lbl = document.querySelector('.curve-ops .num');
  return lbl.getBoundingClientRect().height < 26;
}), await page.evaluate(() => String(document.querySelector('.curve-ops .num').getBoundingClientRect().height)));

await setNum(0, '-0.10');
const typed = await page.evaluate(() => {
  const k = window.__track().keys[0];
  return { v: (k.pose.body && k.pose.body.ty) || 0, status: document.querySelector('.status')?.textContent || '' };
});
ok('输入「值」把这一帧改成 -0.10', Math.abs(typed.v + 0.1) < 1e-6, String(typed.v));
ok('状态栏说了新值', /-0\.100/.test(typed.status), typed.status);

await setNum(1, '1.25');
const typedTan = await page.evaluate(() => {
  const k = window.__track().keys[0];
  return { tan: k.tan ? k.tan.body && k.tan.body.ty : null, ease: k.ease || null,
    shown: [...document.querySelectorAll('.curve-ops input')].map((i) => i.value) };
});
ok('输入「切线」写进 tan', typedTan.tan != null && Math.abs(typedTan.tan - 1.25) < 1e-6, String(typedTan.tan));
ok('输入切线也会切成样条', typedTan.ease === 'spline', String(typedTan.ease));
ok('两个框回填的是最新值', typedTan.shown[0] === '-0.100' && typedTan.shown[1] === '1.25', JSON.stringify(typedTan.shown));

/* ── 抬/压：选中的帧整段动 ── */
const beforeNudge = await page.evaluate(() => window.__track().keys.map((k) => (k.pose.body && k.pose.body.ty) || 0));
await page.evaluate(() => [...document.querySelectorAll('.curve-ops button')].find((b) => b.textContent === '抬')?.click());
await wait(400);
const afterNudge = await page.evaluate(() => {
  const t = window.__track();
  return { vals: t.keys.map((k) => (k.pose.body && k.pose.body.ty) || 0),
    status: document.querySelector('.status')?.textContent || '' };
});
ok('「抬」只动选中的那一帧', Math.abs(afterNudge.vals[0] - (beforeNudge[0] + 0.05)) < 1e-6
  && Math.abs(afterNudge.vals[2] - beforeNudge[2]) < 1e-6, `${beforeNudge[0]} → ${afterNudge.vals[0]}`);
ok('「抬」说了动了多少帧', /身 TY 抬 0\.05/.test(afterNudge.status), afterNudge.status);

/* 多选两帧再抬：两帧一起动 */
await page.evaluate(() => { document.querySelectorAll('.kf')[0].click(); });
await wait(200);
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.kf')];
  btns[2].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
});
await wait(300);
const pre2 = await page.evaluate(() => window.__track().keys.map((k) => (k.pose.body && k.pose.body.ty) || 0));
await page.evaluate(() => [...document.querySelectorAll('.curve-ops button')].find((b) => b.textContent === '压')?.click());
await wait(400);
const post2 = await page.evaluate(() => window.__track().keys.map((k) => (k.pose.body && k.pose.body.ty) || 0));
ok('多选时「压」两帧一起动', Math.abs(post2[0] - (pre2[0] - 0.05)) < 1e-6 && Math.abs(post2[2] - (pre2[2] - 0.05)) < 1e-6,
  `${JSON.stringify(pre2.map((x) => +x.toFixed(2)))} → ${JSON.stringify(post2.map((x) => +x.toFixed(2)))}`);
ok('没选中的帧不动', Math.abs(post2[1] - pre2[1]) < 1e-6);

/* ── 自动：清掉切线 ── */
await page.evaluate(() => [...document.querySelectorAll('.curve-head button')].find((b) => b.textContent === '自动')?.click());
await wait(400);
const cleared = await page.evaluate(() => {
  const k = window.__track().keys[0];
  return { tan: k.tan ? k.tan.body && k.tan.body.ty : null, status: document.querySelector('.status')?.textContent || '' };
});
ok('「自动」把切线清掉了', cleared.tan == null, String(cleared.tan));

await page.evaluate(() => document.querySelector('.curve-head').scrollIntoView({ block: 'center' }));
await wait(300);
const rect = await page.evaluate(() => {
  const e = document.querySelector('.curve-head').getBoundingClientRect();
  return { x: Math.max(0, Math.floor(e.x) - 6), y: Math.max(0, Math.floor(e.y) - 6), width: Math.ceil(e.width) + 12, height: 168 };
});
fs.mkdirSync(OUT, { recursive: true });
await page.screenshot({ path: path.join(OUT, 'curve-ui.png'), clip: rect });

console.log(`\ncurve-ui: ${pass} pass / ${fail} fail`);
await browser.close();
srv.close();
process.exit(fail ? 1 : 0);
