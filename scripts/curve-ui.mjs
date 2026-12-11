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
await page.goto('http://127.0.0.1:4330/world.html?raf=timer', { waitUntil: 'domcontentloaded' });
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
  return { tanOut: k.tanOut ? k.tanOut.body && k.tanOut.body.ty : null,
    tan: k.tan ? k.tan.body && k.tan.body.ty : null, ease: k.ease || null,
    nextEase: t.keys[1].ease || null, status: document.querySelector('.status')?.textContent || '' };
});
ok('拖右臂写进了 tanOut', afterTan.tanOut != null && Number.isFinite(afterTan.tanOut), String(afterTan.tanOut));
/* 拖一侧只钉一侧：顺手把两侧都写成同一个数，等于又变回单手柄 */
ok('拖右臂没有顺手写两侧', afterTan.tan == null, String(afterTan.tan));
ok('这一帧切成了样条', afterTan.ease === 'spline', String(afterTan.ease));
/* 只动这一帧：手柄是给「从这一帧出去」那段用的，顺手把整条轨道改成样条
 * 才是 bug（用户的手感是「拖这根线」，不是「把我的动作风格全换了」） */
ok('只切了这一帧（下一帧仍是默认平滑）', afterTan.nextEase == null, String(afterTan.nextEase));
ok('状态栏说了切线数值', /切线/.test(afterTan.status), afterTan.status);

/* ── 拖左边的圆：只改「进来那一段」，形成分叉 ──
 * 首帧没有左边那一段（时间轴外面没有曲线），所以先选中第二帧。 */
await page.evaluate(() => window.__selKey(1));
await wait(500);
/* 先给这一帧钉上右臂（它从没被拖过，两侧都还是自动），再拖左臂 */
const g3a = await geom();
const hsOut1 = g3a.hit.ends.find((e) => e.side > 0);
await page.mouse.move(g3a.left + hsOut1.x, g3a.top + hsOut1.y);
await page.mouse.down();
await page.mouse.move(g3a.left + hsOut1.x, g3a.top + hsOut1.y + 12, { steps: 5 });
await page.mouse.up();
await wait(500);
const g3 = await geom();
const hsIn = g3.hit.ends.find((e) => e.side < 0);
ok('左边也有手柄端', !!hsIn);
const hx2 = g3.left + hsIn.x, hy2 = g3.top + hsIn.y;
await page.mouse.move(hx2, hy2);
await page.mouse.down();
await page.mouse.move(hx2, hy2 - 14, { steps: 6 });
await page.mouse.up();
await wait(400);
const split = await page.evaluate(() => {
  const h = window.__curveHit();
  const k = window.__track().keys[1];
  return { split: h.split, mIn: h.mIn, mOut: h.mOut, pinnedIn: h.pinnedIn, pinnedOut: h.pinnedOut,
    tin: k.tanIn ? k.tanIn.body && k.tanIn.body.ty : null,
    tout: k.tanOut ? k.tanOut.body && k.tanOut.body.ty : null,
    legacy: k.tan ? k.tan.body && k.tan.body.ty : null,
    status: document.querySelector('.status')?.textContent || '' };
});
ok('拖左臂后这一帧分叉了', split.split && split.pinnedIn && split.pinnedOut, JSON.stringify(split));
ok('两只臂的斜率不相等', Math.abs(split.mIn - split.mOut) > 1e-3, `${split.mIn} / ${split.mOut}`);
ok('左臂的值只落在 tanIn，右臂没被改', Math.abs(split.tin - split.mIn) < 1e-9 && Math.abs(split.tout - split.mOut) < 1e-9);
ok('分叉后老的 tan 字段退役', split.legacy == null, String(split.legacy));
ok('状态栏说的是左臂', /左臂/.test(split.status), split.status);

/* 「两侧同值」把分叉收回一条直线 */
const sameBtn = await page.evaluate(() => [...document.querySelectorAll('.curve-ops button, button')].some((b) => b.textContent.trim() === '两侧同值'));
ok('分叉时出现「两侧同值」按钮', sameBtn);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '两侧同值')?.click());
await wait(400);
const merged = await page.evaluate(() => {
  const k = window.__track().keys[1];
  return { tan: k.tan ? k.tan.body && k.tan.body.ty : null,
    tin: k.tanIn ? 1 : null, tout: k.tanOut ? 1 : null,
    split: window.__curveHit().split };
});
ok('「两侧同值」把 tan 写回来并清掉单侧', merged.tan != null && merged.tin == null && merged.tout == null && !merged.split,
  JSON.stringify(merged));

await page.evaluate(() => window.__selKey(0));
await wait(500);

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

/* ── 总览：同一根骨骼的所有通道一起画 ──
 * 换到右臂 rz：jump 里右臂有 rx/rz/bend 三条轴，总览才有东西可看
 * （body 只有一条 ty，测出来图例只有一项，等于没测） */
await page.evaluate(() => {
  const s = document.querySelector('.curve-head select');
  s.value = 'rarm.rz';
  s.dispatchEvent(new Event('change', { bubbles: true }));
});
await wait(400);
const hSingle = await hash();
await page.evaluate(() => {
  const lab = [...document.querySelectorAll('.curve-head label.check')].find((x) => x.textContent.includes('总览'));
  const i = lab.querySelector('input');
  if (!i.checked) i.click();
});
await wait(500);
const all = await page.evaluate(() => {
  const h = window.__curveHit();
  return { all: h?.all, chips: (h?.chips || []).map((c) => c.axis), key: h?.key };
});
ok('勾上总览后画布进入总览模式', all.all === true);
ok('图例列出了这根骨骼的多条轴（含 X/Y/Z 之类）', all.chips.length >= 2, JSON.stringify(all.chips));
ok('总览时不画单帧的方块与手柄（会和别的轴叠成一团）', all.key === null);
const hAll = await hash();
ok('总览的画面和单通道不一样', hAll !== hSingle, `${hSingle} → ${hAll}`);

/* 点图例切轴：颜色是唯一线索，不能点等于没做 */
const chipTarget = await page.evaluate(() => {
  const cv = document.querySelector('canvas.curve');
  const r = cv.getBoundingClientRect();
  const h = window.__curveHit();
  const c = h.chips[h.chips.length - 1];
  return { x: r.left + (c.x0 + c.x1) / 2, y: r.top + 7, axis: c.axis };
});
await page.mouse.click(chipTarget.x, chipTarget.y);
await wait(500);
const afterChip = await page.evaluate(() => {
  const s = document.querySelector('.curve-head select');
  return { value: s.value, status: document.querySelector('.status')?.textContent || '' };
});
ok('点图例切到了那条轴', afterChip.value.endsWith('.' + chipTarget.axis), `${chipTarget.axis} → ${afterChip.value}`);
ok('切过去的轴确实在那根骨骼上', afterChip.value.startsWith('rarm.'), afterChip.value);

/* 切回单通道，确认方块与手柄回来 */
await page.evaluate(() => {
  const lab = [...document.querySelectorAll('.curve-head label.check')].find((x) => x.textContent.includes('总览'));
  const i = lab.querySelector('input');
  if (i.checked) i.click();
});
await wait(400);
ok('取消总览后选中帧的方块回来了', await page.evaluate(() => !!window.__curveHit()?.key));

/* ── 框选：拖一个矩形，把里面的帧圈起来，然后整批抬 ── */
await page.evaluate(() => {
  const s = document.querySelector('.curve-head select');
  s.value = 'body.ty';
  s.dispatchEvent(new Event('change', { bubbles: true }));
});
await wait(400);
const boxGeom = await page.evaluate(() => {
  const cv = document.querySelector('canvas.curve');
  const r = cv.getBoundingClientRect();
  const h = window.__curveHit();
  const t = window.__track();
  /* 用第 1、2 帧的实际像素位置当框的两个角，向左上留一点余量 */
  const pts = t.keys.slice(0, 3).map((k) => {
    const v = (k.pose.body && k.pose.body.ty) || 0;
    return { x: h.X(k.t), y: h.Y(v) };
  });
  return { left: r.left, top: r.top, w: r.width, h: r.height, pts, hasX: typeof h.X === 'function' };
});
ok('画布把像素换算交给测试（hit.X/hit.Y）', boxGeom.hasX === true);
const p0 = boxGeom.pts[0], p1 = boxGeom.pts[1];
/* 框的角必须落在画布里面：key0 的 x 只有 padL≈6，再往外减 10 就按到画布外面去了
 * （第一版就是这么空的——指针事件根本没进 canvas） */
const bx0 = Math.max(1, Math.min(p0.x, p1.x) - 8), bx1 = Math.min(boxGeom.w - 1, Math.max(p0.x, p1.x) + 8);
const by0 = Math.max(1, Math.min(p0.y, p1.y) - 8), by1 = Math.min(boxGeom.h - 1, Math.max(p0.y, p1.y) + 8);
await page.mouse.move(boxGeom.left + bx0, boxGeom.top + by0);
await page.mouse.down();
await page.mouse.move(boxGeom.left + bx1, boxGeom.top + by1, { steps: 8 });
await page.mouse.up();
await wait(400);
const picked = await page.evaluate(() => ({ sel: window.__curveSel(), status: document.querySelector('.status')?.textContent || '' }));
ok('拖出一个框之后有帧被选中', Array.isArray(picked.sel) && picked.sel.length >= 2, JSON.stringify(picked.sel));
ok('状态栏说了框到几帧', /框到 \d+ 帧/.test(picked.status), picked.status);
ok('框里的帧就是前两帧', picked.sel.includes(0) && picked.sel.includes(1), JSON.stringify(picked.sel));

const beforeMul = await page.evaluate(() => window.__track().keys.map((k) => (k.pose.body && k.pose.body.ty) || 0));
/* 抓住被选中的第一帧往上拖：整批一起动 */
const grab = boxGeom.pts[0];
await page.mouse.move(boxGeom.left + grab.x, boxGeom.top + grab.y);
await page.mouse.down();
await page.mouse.move(boxGeom.left + grab.x, boxGeom.top + grab.y - 14, { steps: 6 });
await page.mouse.up();
await wait(500);
const afterMul = await page.evaluate(() => window.__track().keys.map((k) => (k.pose.body && k.pose.body.ty) || 0));
const d0 = afterMul[0] - beforeMul[0], d1 = afterMul[1] - beforeMul[1], d2 = afterMul[2] - beforeMul[2];
ok('抓一帧拖，框里的帧一起动（同一位移）', Math.abs(d0) > 0.01 && Math.abs(d0 - d1) < 1e-6, `${d0.toFixed(3)} / ${d1.toFixed(3)}`);
ok('框外的帧没被带走', Math.abs(d2) < 1e-9, String(d2));

/* 抬/压优先用曲线选区 */
const preN = await page.evaluate(() => window.__track().keys.map((k) => (k.pose.body && k.pose.body.ty) || 0));
await page.evaluate(() => [...document.querySelectorAll('.curve-ops button')].find((b) => b.textContent === '抬')?.click());
await wait(400);
const postN = await page.evaluate(() => window.__track().keys.map((k) => (k.pose.body && k.pose.body.ty) || 0));
ok('框选之后「抬」动的是框里的帧', Math.abs(postN[0] - (preN[0] + 0.05)) < 1e-6 && Math.abs(postN[2] - preN[2]) < 1e-6,
  JSON.stringify([preN.map((x) => +x.toFixed(2)), postN.map((x) => +x.toFixed(2))]));

/* 总览的图单独留一张：图例是这版的重点 */
await page.evaluate(() => document.querySelector('canvas.curve').scrollIntoView({ block: 'center' }));
await wait(200);
const cvRect = await page.evaluate(() => {
  const e = document.querySelector('canvas.curve').getBoundingClientRect();
  return { x: Math.max(0, Math.floor(e.x) - 2), y: Math.max(0, Math.floor(e.y) - 2), width: Math.ceil(e.width) + 4, height: Math.ceil(e.height) + 4 };
});
await page.evaluate(() => {
  const lab = [...document.querySelectorAll('.curve-head label.check')].find((x) => x.textContent.includes('总览'));
  const i = lab.querySelector('input');
  if (!i.checked) i.click();
});
await wait(500);
await page.screenshot({ path: path.join(OUT, 'curve-all.png'), clip: cvRect });
await page.evaluate(() => {
  const lab = [...document.querySelectorAll('.curve-head label.check')].find((x) => x.textContent.includes('总览'));
  const i = lab.querySelector('input');
  if (i.checked) i.click();
});
await wait(300);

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
