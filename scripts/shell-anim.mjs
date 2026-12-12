/* 外壳（unified shell）里的动作预览
 *
 * 这是「动画面板搬进外壳」的第一块：以前 `/` 只有头部正弦摆动，人物不会做动作；
 * 现在属性栏能选内置动作，时间锁在当前帧，拖时间轴就是逐帧看。
 * 判据不看截图，看喂给渲染器的那一份 pose —— 也就是 __pose()。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const out = path.resolve(process.argv[2] || 'out');
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    const ct = u.endsWith('.js') ? 'text/javascript' : u.endsWith('.css') ? 'text/css'
      : u.endsWith('.png') ? 'image/png' : u.endsWith('.json') ? 'application/json'
        : (u.endsWith('.woff2') || u.endsWith('.task')) ? 'application/octet-stream' : 'text/html';
    r.writeHead(200, { 'content-type': ct });
    r.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium', headless: true, protocolTimeout: 900000,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 900 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

await page.goto(`http://127.0.0.1:${server.address().port}/?gpu=webgl2&world=off`, { waitUntil: 'load', timeout: 300000 });
await page.waitForFunction("typeof window.__pose === 'function'", { timeout: 300000 });
await page.waitForFunction("window.__world?.().scene?.backendName", { timeout: 300000 });
await new Promise((r) => setTimeout(r, 800));

/* 外壳的皮肤是手动取的（打开时只有阴影，没有角色）——测试先把它穿上 */
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('取皮肤'))?.click());
await page.waitForFunction("window.__world?.().scene?.lastSkin", { timeout: 60000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 600));

/* 面板里得有这个选择器 */
/* 属性栏默认停在「渲染」页，动作下拉在「物体」页里 */
await page.evaluate(() => [...document.querySelectorAll('.props .tabs button')].find((b) => b.title === '物体')?.click());
await new Promise((r) => setTimeout(r, 400));
ok('属性栏有动作下拉（含 wave）', await page.evaluate(() => [...document.querySelectorAll('select')].some((s) => [...s.options].some((o) => o.value === 'wave'))));

const pose0 = await page.evaluate(() => window.__pose());
ok('外壳每帧喂的是整副骨架（不再是两条正弦）', !!pose0.pose && typeof pose0.pose.rarm?.rz === 'number');
ok('面部通道也在（眨眼/视线）', !!pose0.face && typeof pose0.face.blinkL === 'number');

/* 选 wave，钉在第 20 帧 */
await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'wave'));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, 'wave'); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.evaluate(() => window.__frame(20));
await new Promise((r) => setTimeout(r, 700));
const wave = await page.evaluate(() => window.__pose());
ok('挥手那一下右臂真的抬起来了', Math.abs(wave.pose.rarm.rz) > 0.8, String(wave.pose.rarm.rz));
ok('和待机不是同一个姿态', Math.abs(wave.pose.rarm.rz - (pose0.pose.rarm.rz || 0)) > 0.8);

/* 导出/单帧那条路径必须同源：视口在挥手，F12 出来的也必须是挥手 */
const exp = await page.evaluate(() => window.__poseAt(20));
ok('导出走的是同一副姿态（所见即所得）', Math.abs(exp.pose.rarm.rz - wave.pose.rarm.rz) < 1e-6,
  `${exp.pose.rarm.rz} vs ${wave.pose.rarm.rz}`);

/* 同一帧再取一次必须一模一样：时间锁在帧上，不是自由运行的时钟 */
const again = await page.evaluate(() => window.__pose());
ok('同一帧两次求值完全一致（时间锁在帧上）', Math.abs(again.pose.rarm.rz - wave.pose.rarm.rz) < 1e-6);

/* 换帧姿态要跟着变 */
await page.evaluate(() => window.__frame(30));
await new Promise((r) => setTimeout(r, 500));
const f30 = await page.evaluate(() => window.__pose());
ok('换一帧手臂角度不一样', Math.abs(f30.pose.rarm.rz - wave.pose.rarm.rz) > 0.05, `${wave.pose.rarm.rz} → ${f30.pose.rarm.rz}`);

/* ── 编辑：复制成轨道、拖一根骨、打关键帧 ── */
{
  const btn = async (t) => page.evaluate((txt) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === txt)?.click(), t);
  await page.evaluate(() => window.__frame(20));
  await new Promise((r) => setTimeout(r, 300));
  await btn('复制为可编辑');
  await new Promise((r) => setTimeout(r, 500));
  const a1 = await page.evaluate(() => window.__anim());
  ok('复制出了可编辑轨道', !!a1.track && a1.track.keys.length > 0, JSON.stringify({ keys: a1.track?.keys.length }));
  ok('复制之后动作名还是挥手', a1.action === 'wave', a1.action);

  const before = await page.evaluate(() => window.__pose().pose.rarm.rz);
  /* 骨骼树是 NumberField：合成指针按下/抬起进入输入态。
     点坐标不可靠——面板会滚、底部时间轴还会盖住下半截。 */
  const opened = await page.evaluate(() => {
    const root = document.querySelector('.anim-bones:not(.anim-face)');
    if (root) root.open = true;   /* 根 details 关着时里面的输入框拿不到焦点 */
    const g = [...document.querySelectorAll('.anim-bones .bone-group')].find((x) => x.querySelector('.bone-name')?.textContent === 'rarm');
    if (!g) return false;
    g.open = true;
    const row = [...g.querySelectorAll('.row')].find((r) => r.querySelector('label')?.textContent === 'rz');
    const nf = row?.querySelector('.nf');
    if (!nf) return false;
    nf.setPointerCapture = () => {};
    const ev = (type) => new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: 10, clientY: 10, button: 0 });
    nf.dispatchEvent(ev('pointerdown'));
    nf.dispatchEvent(ev('pointerup'));
    return true;
  });
  await new Promise((r) => setTimeout(r, 300));
  const isEditing = await page.evaluate(() => !!document.querySelector('.nf.editing input'));
  ok('骨骼数字字段进入输入态', opened && isEditing, String(isEditing));
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.type('0.90');
  await page.keyboard.press('Enter');
  await new Promise((r) => setTimeout(r, 500));
  const after = await page.evaluate(() => window.__pose().pose.rarm.rz);
  ok('拖滑杆确实改了画面', Math.abs(after - before) > 0.8, `${before} → ${after}`);
  const a2 = await page.evaluate(() => window.__anim());
  const k = a2.track.keys[a2.sel];
  ok('写进的是轨道里第 ' + (a2.sel + 1) + ' 帧', Math.abs((k.pose.rarm?.rz || 0) - 0.9) < 1e-6, JSON.stringify(k.pose.rarm));

  /* 拖到这一帧本身：样条穿过关键帧，所以值应该就是 0.9 */
  const keyT = k.t;
  await page.evaluate((f) => window.__frame(f), Math.round(keyT * 30));
  await new Promise((r) => setTimeout(r, 500));
  const atKey = await page.evaluate(() => window.__pose().pose.rarm.rz);
  /* 容差 0.05：待机呼吸还叠在上面（约 ±0.03 弧度），轨道只写「和静止姿态的差」 */
  ok('在这一帧上读到的是刚改的值', Math.abs(atKey - 0.9) < 0.05, String(atKey));
  const exp0 = await page.evaluate((f) => window.__poseAt(f), Math.round(keyT * 30));
  ok('导出同帧同值（所见即所得）', Math.abs(exp0.pose.rarm.rz - atKey) < 1e-6, `${exp0.pose.rarm.rz} vs ${atKey}`);

  /* 换一帧打新的一帧 */
  const n0 = await page.evaluate(() => window.__animKeyCount());
  await page.evaluate(() => window.__frame(50));
  await new Promise((r) => setTimeout(r, 300));
  await btn('打关键帧');
  await new Promise((r) => setTimeout(r, 400));
  const n1 = await page.evaluate(() => window.__animKeyCount());
  ok('第 50 帧打了一帧新的关键帧', n1 === n0 + 1, `${n0} → ${n1}`);

  /* 新加的这一帧也要能读到 */
  const at50 = await page.evaluate(() => window.__pose().pose.rarm.rz);
  ok('第 50 帧有姿态（不是空帧）', Number.isFinite(at50), String(at50));
}

/* ── 时间轴：角色通道行 + 点行切换曲线 ── */
{
  const rows = await page.evaluate(() => [...document.querySelectorAll('.tl-name.anim-row')].map((n) => n.dataset.ch));
  ok('时间轴列出角色通道', rows.length >= 3, rows.join(','));
  const hasRz = rows.includes('rarm.rz');
  ok('骨骼通道里有 rarm.rz', hasRz, rows.join(','));

  const other = rows.find((id) => id !== 'rarm.rz');
  await page.evaluate((id) => document.querySelector(`.tl-name.anim-row[data-ch="${id}"]`)?.click(), other);
  await new Promise((r) => setTimeout(r, 300));
  const picked = await page.evaluate(() => ({ ch: window.__anim().ch, curve: window.__curve().ch }));
  ok('点通道行 → 曲线切过去', picked.ch && `${picked.ch.bone}.${picked.ch.axis}` === other && picked.curve === other, JSON.stringify({ ...picked, other }));

  const kt = await page.evaluate(() => window.__anim().track.keys[3]?.t);
  await page.evaluate(() => document.querySelector('.tl-lane[data-ch="rarm.rz"] .key[data-i="3"]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 })));
  await new Promise((r) => setTimeout(r, 300));
  const jumped = await page.evaluate(() => ({ frame: window.__frameNow(), sel: window.__anim().sel, ch: window.__anim().ch }));
  ok('点菱形 → 跳到那一帧并选中', jumped.frame === Math.round(kt * 30) && jumped.sel === 3, JSON.stringify({ ...jumped, want: Math.round(kt * 30) }));
  await page.evaluate(() => document.querySelector('.tl-name.anim-row[data-ch="rarm.rz"]')?.click());
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: 'out/shell-timeline-anim.png' });
}

/* ── 曲线视图：拖方块改值、拖手柄改切线 ── */
{
  const cv = await page.evaluate(() => window.__curve?.());
  ok('曲线视图挂出来了', !!cv && cv.keys.length >= 3, JSON.stringify({ ch: cv?.ch, n: cv?.keys.length }));
  /* 打开骨骼树后输入框会把属性栏滚下去，量画布前先把它滚回视野 */
  const box = await page.evaluate(() => {
    const c = document.querySelector('canvas.curve');
    const body = c.closest('.props')?.querySelector('.body');
    if (body) body.scrollTop += c.getBoundingClientRect().top - body.getBoundingClientRect().top - 80;
    const r = c.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  ok('画布有尺寸', box.w > 100 && box.h > 60, JSON.stringify(box));

  const ch = cv.ch.split('.');
  const [bone, axis] = ch;
  const mid = cv.keys[Math.floor(cv.keys.length / 2)];
  const before = mid.v;
  await page.mouse.move(box.x + mid.x, box.y + mid.y);
  await page.mouse.down();
  await page.mouse.move(box.x + mid.x, box.y + mid.y - 22, { steps: 6 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 400));
  const a = await page.evaluate(() => window.__anim());
  const got = (a.track.keys[mid.i].pose?.[bone]?.[axis]) || 0;
  const span = Math.abs(cv.hi - cv.lo) || 1;
  ok('拖方块真的改了那一帧的值', Math.abs(got - before) > span * 0.08, `${before.toFixed(3)} → ${got.toFixed(3)} (span ${span.toFixed(2)})`);

  const after = await page.evaluate(() => window.__curve());
  const k2 = after.keys.find((k) => k.i === mid.i);
  ok('拖完关键帧落在新的位置', Math.abs(k2.v - before) > span * 0.08, `${k2.v.toFixed(3)}`);

  /* 拖右手柄：切线被钉住（pinnedOut = true） */
  await page.mouse.move(box.x + k2.hOut.x, box.y + k2.hOut.y);
  await page.mouse.down();
  await page.mouse.move(box.x + k2.hOut.x, box.y + k2.hOut.y - 16, { steps: 6 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 400));
  const a3 = await page.evaluate(() => window.__anim());
  const key3 = a3.track.keys[mid.i];
  const pinned = key3.tanOut && key3.tanOut[bone] && typeof key3.tanOut[bone][axis] === 'number';
  ok('拖手柄把切线钉住了', !!pinned, JSON.stringify(key3.tanOut));

  /* ── 双击空白打一帧、Delete 删掉 ── */
  const pre = await page.evaluate(() => ({ n: window.__anim().track.keys.length, cv: window.__curve() }));
  let best = null;
  for (let i = 0; i < pre.cv.keys.length - 1; i++) {
    const a = pre.cv.keys[i], b = pre.cv.keys[i + 1];
    if (!best || b.t - a.t > best.dt) best = { dt: b.t - a.t, x: (a.x + b.x) / 2, tA: a.t, tB: b.t };
  }
  ok('有可以插帧的空档', !!best && best.dt > 0.05, best && best.dt.toFixed(3));
  await page.mouse.click(box.x + best.x, box.y + box.h * 0.72, { clickCount: 2 });
  await new Promise((r) => setTimeout(r, 400));
  const post = await page.evaluate(() => ({ n: window.__anim().track.keys.length, sel: window.__anim().sel, anim: window.__anim() }));
  ok('双击空白多出一帧', post.n === pre.n + 1, `${pre.n} → ${post.n}`);
  const mt = post.anim.track.keys[post.sel]?.t;
  ok('新帧落在空档中间', mt > best.tA + 0.005 && mt < best.tB - 0.005, `t=${mt} ∈ (${best.tA}, ${best.tB})`);
  ok('选中的就是新帧', post.anim.track.keys[post.sel]?.t === mt, `sel=${post.sel}`);

  await page.keyboard.press('Delete');
  await new Promise((r) => setTimeout(r, 400));
  const after2 = await page.evaluate(() => ({ n: window.__anim().track.keys.length, ts: window.__anim().track.keys.map((k) => k.t) }));
  ok('Delete 删掉选中的那一帧', after2.n === pre.n, `${post.n} → ${after2.n}`);
  ok('删掉的正是刚打的那一帧', !after2.ts.some((t) => Math.abs(t - mt) < 0.005), `t=${mt}`);

  /* ── 面部通道：数字字段写入 → 曲线下拉里出现 → 拖它能改回去 ── */
  await page.evaluate(() => { const d = document.querySelector('.anim-face'); if (d) d.open = true; });
  await new Promise((r) => setTimeout(r, 200));
  const fr = await page.evaluate(() => {
    const d = document.querySelector('.anim-face');
    if (d) d.open = true;
    const row = [...document.querySelectorAll('.anim-face .row')].find((r) => r.textContent.includes('嘴形'));
    const nf = row?.querySelector('.nf');
    if (!nf) return null;
    nf.setPointerCapture = () => {};
    const ev = (type) => new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: 10, clientY: 10, button: 0 });
    nf.dispatchEvent(ev('pointerdown'));
    nf.dispatchEvent(ev('pointerup'));
    return true;
  });
  await new Promise((r) => setTimeout(r, 300));
  ok('面部数字字段进入输入态', fr === true && await page.evaluate(() => !!document.querySelector('.nf.editing input')));
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.type('0.6');
  await page.keyboard.press('Enter');
  await new Promise((r) => setTimeout(r, 400));
  const fa = await page.evaluate(() => {
    const a = window.__anim();
    return { mouth: a.track.keys[a.sel]?.face?.mouth || 0, sel: a.sel };
  });
  ok('面部数字字段写进了当前帧', Math.abs(fa.mouth - 0.6) < 1e-6, String(fa.mouth));

  const opts = await page.evaluate(() => [...document.querySelectorAll('.curve-head select option')].map((o) => o.textContent));
  ok('曲线下拉列出面部通道', opts.some((t) => t.includes('面部 嘴形')), opts.join(' | '));

  const mouthVal = await page.evaluate(() => [...document.querySelectorAll('.curve-head select option')].find((o) => o.textContent.includes('面部 嘴形'))?.value);
  await page.select('.curve-head select', mouthVal);
  await new Promise((r) => setTimeout(r, 300));
  const fc = await page.evaluate(() => window.__curve());
  ok('切到面部后画布有曲线', fc.ch === 'face.mouth' && fc.keys.length >= 2, JSON.stringify({ ch: fc.ch, n: fc.keys?.length }));
  const fk = fc.keys[fc.keys.length - 1];
  const fbox = await page.evaluate(() => {
    const c = document.querySelector('canvas.curve');
    const body = c.closest('.props')?.querySelector('.body');
    if (body) body.scrollTop += c.getBoundingClientRect().top - body.getBoundingClientRect().top - 80;
    const r = c.getBoundingClientRect();
    return { x: r.x, y: r.y };
  });
  await page.mouse.move(fbox.x + fk.x, fbox.y + fk.y);
  await page.mouse.down();
  await page.mouse.move(fbox.x + fk.x, fbox.y + fk.y + 20, { steps: 6 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 400));
  const fpost = await page.evaluate((i) => {
    const a = window.__anim();
    return { mouth: a.track.keys[i]?.face?.mouth || 0, ch: window.__curve().ch };
  }, fk.i);
  ok('拖面部关键帧改了嘴形', Math.abs(fpost.mouth - 0.6) > 0.05, String(fpost.mouth));
  await page.evaluate(() => {
    const d = document.querySelector('.anim-face');
    if (!d) return;
    d.open = true;
    const body = d.closest('.props')?.querySelector('.body');
    if (body) body.scrollTop += d.getBoundingClientRect().top - body.getBoundingClientRect().top - 90;
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: 'out/shell-face-tree.png' });
  await page.screenshot({ path: 'out/shell-curve-face.png' });
  const firstVal = await page.evaluate(() => document.querySelector('.curve-head select option')?.value);
  await page.select('.curve-head select', firstVal);

  await page.screenshot({ path: 'out/shell-curve.png' });

  /* ── 动作拼接：接到末尾，接缝是可编辑的过渡 ── */
  const preS = await page.evaluate(() => {
    const a = window.__anim();
    return { n: a.track.keys.length, dur: a.track.duration, lastT: a.track.keys[a.track.keys.length - 1].t };
  });
  await page.select('[data-act="segment"]', 'talk');
  await new Promise((r) => setTimeout(r, 200));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '拼到末尾')?.click());
  await new Promise((r) => setTimeout(r, 600));
  const postS = await page.evaluate(() => {
    const a = window.__anim();
    const k = a.track.keys[a.sel];
    return {
      n: a.track.keys.length, dur: a.track.duration, sel: a.sel,
      seamT: k?.t, nextT: a.track.keys[a.sel + 1]?.t, ease: k?.ease, loop: a.track.loop,
      chans: [...new Set([...document.querySelectorAll('.curve-head select option')].map((o) => o.textContent))],
    };
  });
  ok('拼接后帧数增加', postS.n > preS.n, `${preS.n} → ${postS.n}`);
  ok('拼接后时长变长', postS.dur > preS.dur, `${preS.dur} → ${postS.dur}`);
  ok('选中落在接缝那一帧', Math.abs(postS.seamT - preS.lastT) < 0.006, `sel t=${postS.seamT}, seam=${preS.lastT}`);
  ok('接缝被改成可编辑的 smooth', postS.ease === 'smooth', String(postS.ease));
  ok('成片不循环', postS.loop === false, String(postS.loop));
  ok('拼接带来新的面部通道', postS.chans.some((t) => t.includes('面部')), postS.chans.join(' | '));

  /* 接缝这一段必须正好是面板给的过渡秒数：这就是「过渡曲线」的载体 */
  ok('接缝跨度 = 0.35s', Math.abs((postS.nextT - postS.seamT) - 0.35) < 0.006, `${postS.seamT} → ${postS.nextT}`);
  const seamMove = await page.evaluate((t) => {
    const flat = (p) => {
      const out = {};
      for (const [b, ax] of Object.entries(p.pose || {})) for (const [k, v] of Object.entries(ax)) out[`${b}.${k}`] = v;
      return out;
    };
    const a = flat(window.__poseAt(Math.round(t * 30)));
    const b = flat(window.__poseAt(Math.round((t + 0.5) * 30)));
    let d = 0;
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) d = Math.max(d, Math.abs((a[k] || 0) - (b[k] || 0)));
    return { a, b, d };
  }, preS.lastT);
  /* 这一段在接缝之后由 B 自己继续动；用来兜底「拼完根本没接上」 */
  ok('拼接后角色继续动', seamMove.d > 0.01, `maxΔ=${seamMove.d.toFixed(3)}`);

  /* ── 接缝预演：高亮带 + 只循环那一段 ── */
  const band = await page.evaluate(() => ({
    bands: document.querySelectorAll('.tl-seam').length,
    seams: window.__anim().track.keys.filter((k) => k.seam).length,
  }));
  ok('时间轴画出接缝带', band.bands === 1 && band.seams === 1, JSON.stringify(band));

  const f0 = Math.round(preS.lastT * 30);
  const f1 = Math.round(postS.nextT * 30);
  const tapBand = () => page.evaluate(() => {
    const el = document.querySelector('.tl-seam');
    if (!el) return;
    el.setPointerCapture = () => {};
    const ev = (t) => new PointerEvent(t, { bubbles: true, pointerId: 1, clientX: 0, clientY: 0, button: 0 });
    el.dispatchEvent(ev('pointerdown'));
    el.dispatchEvent(ev('pointerup'));
  });
  await tapBand();
  await new Promise((r) => setTimeout(r, 250));
  const run = await page.evaluate(() => ({ loop: window.__seam(), frame: window.__frameNow(), playing: window.__playing() }));
  ok('点接缝带 → 跳到接缝并开始播放', run.playing && run.loop?.from === f0 && run.frame >= f0 && run.frame <= f1,
    JSON.stringify({ ...run, f0, f1 }));

  await new Promise((r) => setTimeout(r, 900));
  const later = await page.evaluate(() => ({ loop: window.__seam(), frame: window.__frameNow(), playing: window.__playing() }));
  ok('预演只在接缝区间内循环', !!later.loop && later.playing && later.frame >= f0 && later.frame <= f1,
    JSON.stringify({ ...later, f0, f1 }));

  await page.screenshot({ path: 'out/shell-seam-band.png' });   /* 正在预演：带子是选中色 */
  await tapBand();
  await new Promise((r) => setTimeout(r, 200));
  const stopped = await page.evaluate(() => ({ loop: window.__seam(), playing: window.__playing() }));
  ok('再点一次退出并暂停', !stopped.loop && !stopped.playing, JSON.stringify(stopped));

  /* 拖接缝带：过渡变长，接缝还在原来那一帧 */
  const bandBox = await page.evaluate(() => {
    const r = document.querySelector('.tl-seam').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const gapBefore = postS.nextT - postS.seamT;
  await page.mouse.move(bandBox.x, bandBox.y);
  await page.mouse.down();
  await page.mouse.move(bandBox.x + 22, bandBox.y, { steps: 6 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 400));
  const retimed = await page.evaluate(() => {
    const a = window.__anim();
    const i = a.track.keys.findIndex((k) => k.seam);
    return { gap: a.track.keys[i + 1].t - a.track.keys[i].t, seams: a.track.keys.filter((k) => k.seam).length, dur: a.track.duration };
  });
  ok('拖接缝带把过渡拉长', retimed.gap > gapBefore + 0.05, `${gapBefore.toFixed(2)} → ${retimed.gap.toFixed(2)}`);
  ok('拖动后接缝仍在原帧', retimed.seams === 1);
  ok('拖动后时长变长', retimed.dur > postS.dur, `${postS.dur} → ${retimed.dur}`);

  /* ── 角色关键帧可拖：时间变了，接缝标记跟着走 ── */
  const dragInfo = await page.evaluate(() => {
    const a = window.__anim();
    const i = a.track.keys.findIndex((k) => k.seam);
    const lane = document.querySelector('.tl-lane[data-ch="rarm.rz"]');
    const key = lane?.querySelector(`.key[data-i="${i}"]`);
    const tr = document.querySelector('.tl-track').getBoundingClientRect();
    const [st, en] = window.__shot().range;
    const t = a.track.keys[i].t;
    const x = tr.left + ((t * 30 - st) / Math.max(1, en - st)) * tr.width;
    key.setPointerCapture = () => {};
    const ev = (type, cx) => new PointerEvent(type, { bubbles: true, pointerId: 2, clientX: cx, clientY: tr.top + 50, button: 0 });
    key.dispatchEvent(ev('pointerdown', x));
    key.dispatchEvent(ev('pointermove', x + 18));
    key.dispatchEvent(ev('pointerup', x + 18));
    return { i, t };
  });
  await new Promise((r) => setTimeout(r, 400));
  const movedKey = await page.evaluate((i) => {
    const a = window.__anim();
    return { t: a.track.keys[i].t, seam: a.track.keys[i].seam === true, sel: a.sel };
  }, dragInfo.i);
  ok('拖角色关键帧改的是时间', movedKey.t > dragInfo.t + 0.03, `${dragInfo.t.toFixed(2)} → ${movedKey.t.toFixed(2)}`);
  ok('接缝标记跟着帧走', movedKey.seam === true);
  ok('拖完选中这一帧', movedKey.sel === dragInfo.i, String(movedKey.sel));

  /* ── 逐段裁剪：只接前半段 ── */
  const beforeTrim = await page.evaluate(() => window.__anim().track.duration);
  await page.select('[data-act="trim"]', 'first');
  await new Promise((r) => setTimeout(r, 150));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '拼到末尾')?.click());
  await new Promise((r) => setTimeout(r, 500));
  const trimmed = await page.evaluate(() => ({ dur: window.__anim().track.duration, seams: window.__anim().track.keys.filter((k) => k.seam).length }));
  const delta = trimmed.dur - beforeTrim;
  ok('前半段接进 3 秒（与末尾重叠，不再额外等过渡）', Math.abs(delta - 3.0) < 0.08, `+${delta.toFixed(2)}s`);
  ok('第二次拼接多一条接缝', trimmed.seams === 2, String(trimmed.seams));
  await page.evaluate(() => { const b = document.querySelector('.props .body'); if (b) b.scrollTop = 0; });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: 'out/shell-stitch.png' });

  /* ── 曲线缩放 / 平移 ── */
  const wheel = async (dx, dy, shift = false) => {
    return page.evaluate(({ dx, dy, shift }) => {
      const c = document.querySelector('canvas.curve');
      const r = c.getBoundingClientRect();
      c.dispatchEvent(new WheelEvent('wheel', {
        deltaY: dy, deltaX: dx, shiftKey: shift, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
        bubbles: true, cancelable: true,
      }));
      return true;
    }, { dx, dy, shift });
  };
  const full = await page.evaluate(() => ({ ...window.__curve(), dur: window.__anim().track.duration }));
  /* 先选中最靠近画布中心的一帧：缩放后它还在中间，截图里能看到方块和手柄 */
  const cbox = await page.evaluate(() => { const r = document.querySelector('canvas.curve').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; });
  const nearMid = await page.evaluate((mid) => {
    const c = window.__curve();
    return c.keys.filter((k) => k.t >= c.t0 && k.t <= c.t1).sort((a, b) => Math.abs(a.x - mid) - Math.abs(b.x - mid))[0] || null;
  }, cbox.w / 2);
  if (nearMid) {
    await page.mouse.click(cbox.x + nearMid.x, cbox.y + nearMid.y);
    await new Promise((r) => setTimeout(r, 200));
  }
  for (let i = 0; i < 6; i++) await wheel(0, -120);
  await new Promise((r) => setTimeout(r, 250));
  const zoomed = await page.evaluate(() => window.__curve());
  ok('滚轮放大到局部视窗', zoomed.t0 > 0.05 && zoomed.t1 < full.dur - 0.05 && zoomed.t1 - zoomed.t0 < full.dur * 0.55,
    `${full.t0?.toFixed(2)}–${full.t1?.toFixed(2)} → ${zoomed.t0?.toFixed(2)}–${zoomed.t1?.toFixed(2)}`);
  const cvEl = await page.$('.curve-wrap');
  if (cvEl) await cvEl.screenshot({ path: 'out/shell-curve-zoom.png' });
  await wheel(0, 80, true);
  await new Promise((r) => setTimeout(r, 250));
  const panned = await page.evaluate(() => window.__curve());
  ok('Shift 滚轮平移视窗', Math.abs(panned.t0 - zoomed.t0) > 0.01 && Math.abs((panned.t1 - panned.t0) - (zoomed.t1 - zoomed.t0)) < 0.01,
    `${zoomed.t0?.toFixed(2)} → ${panned.t0?.toFixed(2)}`);
  await page.evaluate(() => document.querySelector('.curve-fit')?.click());
  await new Promise((r) => setTimeout(r, 250));
  const reset = await page.evaluate(() => window.__curve());
  ok('全览回到整条轨道', reset.t0 === 0 && Math.abs(reset.t1 - full.dur) < 1e-6, `${reset.t0}–${reset.t1}`);

  /* ── 多选关键帧：Shift 点选 / 框选 / 批量拖值 / 批量删 ── */
  await page.evaluate(() => document.querySelector('.tl-name.anim-row[data-ch="rarm.rz"]')?.click());
  await new Promise((r) => setTimeout(r, 250));
  const mbox = await page.evaluate(() => {
    const c = document.querySelector('canvas.curve');
    c.scrollIntoView({ block: 'center' });
    const r = c.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const mkeys = await page.evaluate(() => window.__curve().keys.filter((k) => k.visible));
  const ka = mkeys[1], kb = mkeys[Math.min(mkeys.length - 1, 7)];
  await page.mouse.click(mbox.x + ka.x, mbox.y + ka.y);
  await new Promise((r) => setTimeout(r, 150));
  await page.keyboard.down('Shift');
  await page.mouse.click(mbox.x + kb.x, mbox.y + kb.y);
  await page.keyboard.up('Shift');
  await new Promise((r) => setTimeout(r, 200));
  const msel = await page.evaluate(() => window.__anim());
  ok('Shift 点选选中两帧', msel.multi?.length === 2 && msel.multi.includes(ka.i) && msel.multi.includes(kb.i),
    JSON.stringify({ multi: msel.multi, a: ka.i, b: kb.i }));

  const timeAt = (i) => page.evaluate((i) => window.__anim().track.keys[i]?.t || 0, i);
  const ta0 = await timeAt(ka.i), tb0 = await timeAt(kb.i);
  const dia = await page.evaluate((i) => {
    const el = document.querySelector(`.tl-lane[data-ch="rarm.rz"] .key[data-i="${i}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, ka.i);
  if (dia) {
    await page.mouse.move(dia.x, dia.y);
    await page.mouse.down();
    await page.mouse.move(dia.x + 24, dia.y, { steps: 4 });
    await page.mouse.up();
    await new Promise((r) => setTimeout(r, 300));
  }
  const ta1 = await timeAt(ka.i), tb1 = await timeAt(kb.i);
  ok('拖时间轴上的帧带动整组', !!dia && ta1 - ta0 > 0.02 && Math.abs((tb1 - tb0) - (ta1 - ta0)) < 1e-6,
    `${ta0.toFixed(2)}→${ta1.toFixed(2)} / ${tb0.toFixed(2)}→${tb1.toFixed(2)}`);
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await new Promise((r) => setTimeout(r, 250));
  ok('整组平移一步撤销', Math.abs((await timeAt(ka.i)) - ta0) < 1e-6 && Math.abs((await timeAt(kb.i)) - tb0) < 1e-6);

  const valAt = (i) => page.evaluate((i) => window.__anim().track.keys[i]?.pose?.rarm?.rz || 0, i);
  const av0 = await valAt(ka.i), bv0 = await valAt(kb.i);
  await page.mouse.move(mbox.x + ka.x, mbox.y + ka.y);
  await page.mouse.down();
  await page.mouse.move(mbox.x + ka.x, mbox.y + ka.y - 14, { steps: 4 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 300));
  const av1 = await valAt(ka.i), bv1 = await valAt(kb.i);
  const dvA = av1 - av0, dvB = bv1 - bv0;
  ok('拖一帧带动整组', Math.abs(dvA) > 0.03 && Math.abs(dvB - dvA) < 0.02, `${av0.toFixed(3)}→${av1.toFixed(3)} / ${bv0.toFixed(3)}→${bv1.toFixed(3)}`);
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await new Promise((r) => setTimeout(r, 250));
  ok('批量拖值一步撤销', Math.abs((await valAt(ka.i)) - av0) < 0.002 && Math.abs((await valAt(kb.i)) - bv0) < 0.002);

  const empty = await page.evaluate(() => {
    const el = document.querySelector('canvas.curve');
    const w = el.getBoundingClientRect().width;
    const h = el.getBoundingClientRect().height;
    const keys = window.__curve().keys.filter((k) => k.visible);
    let best = { x: 4, y: h - 4 }, bd = -1;
    for (let x = 4; x <= w - 4; x += 3) {
      for (const y of [4, h - 4]) {
        const d = Math.min(...keys.map((k) => Math.hypot(k.x - x, k.y - y)), 999);
        if (d > bd) { bd = d; best = { x, y }; }
      }
    }
    return { ...best, d: bd };
  });
  await page.mouse.move(mbox.x + empty.x, mbox.y + empty.y);
  await page.mouse.down();
  await page.mouse.move(mbox.x + 4, mbox.y + 6, { steps: 5 });
  const shooting = await page.screenshot();
  fs.writeFileSync(path.join(out, 'shell-anim-marquee.png'), shooting);
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 250));
  const boxed = await page.evaluate(() => window.__anim());
  ok('空白拖框选到一组帧', (boxed.multi?.length || 0) >= 3, String(boxed.multi?.length));
  const multiEl = await page.$('.curve-wrap');
  if (multiEl) await multiEl.screenshot({ path: 'out/shell-anim-multi.png' });
  const beforeDel = await page.evaluate(() => window.__anim().track.keys.length);
  const wantDel = boxed.multi.length;
  await page.keyboard.press('Delete');
  await new Promise((r) => setTimeout(r, 300));
  const afterDel = await page.evaluate(() => window.__anim().track.keys.length);
  ok('Delete 一次删掉整组', afterDel === beforeDel - wantDel, `${beforeDel} - ${wantDel} = ${afterDel}`);
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await new Promise((r) => setTimeout(r, 250));
  const restored = await page.evaluate(() => window.__anim().track.keys.length);
  ok('批量删也能一步撤销', restored === beforeDel, `${restored} vs ${beforeDel}`);

  /* ── 多选整组数值偏移 ── */
  const multiIds = await page.evaluate(() => (window.__anim().multi || []).slice(0, 2));
  const fieldBox = await page.evaluate(() => {
    const el = document.querySelector('.multi-adjust .nf');
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  if (multiIds.length > 1 && fieldBox) {
    const before = await page.evaluate((ids) => ids.map((i) => window.__anim().track.keys[i]?.pose?.rarm?.rz || 0), multiIds);
    await new Promise((r) => setTimeout(r, 250));
    const fb = await page.evaluate(() => { const r = document.querySelector('.multi-adjust .nf').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.move(fb.x, fb.y);
    await page.mouse.down();
    await page.mouse.move(fb.x + 18, fb.y, { steps: 4 });
    await page.mouse.up();
    await new Promise((r) => setTimeout(r, 300));
    const after = await page.evaluate((ids) => ids.map((i) => window.__anim().track.keys[i]?.pose?.rarm?.rz || 0), multiIds);
    const d0 = after[0] - before[0], d1 = after[1] - before[1];
    ok('整组 Δ 字段拖动加到每一帧', Math.abs(d0) > 0.05 && Math.abs(d1 - d0) < 0.005, `${before.map((v) => v.toFixed(2))} → ${after.map((v) => v.toFixed(2))}`);
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
    await new Promise((r) => setTimeout(r, 250));
    const back = await page.evaluate((ids) => ids.map((i) => window.__anim().track.keys[i]?.pose?.rarm?.rz || 0), multiIds);
    ok('整组 Δ 一步撤销', back.every((v, n) => Math.abs(v - before[n]) < 0.002), JSON.stringify(back));
    const propsEl = await page.$('.props');
    if (propsEl) await propsEl.screenshot({ path: 'out/shell-multi-delta.png' });
  }

  /* ── 时间轴框选关键帧 ── */
  const rowBox = await page.evaluate(() => {
    const el = document.querySelector('.tl-lane[data-ch="rarm.rz"]');
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  if (rowBox) {
    await new Promise((r) => setTimeout(r, 250));
    await page.mouse.move(rowBox.x + 2, rowBox.y + 2);
    await page.mouse.down();
    await page.mouse.move(rowBox.x + rowBox.w * 0.8, rowBox.y + rowBox.h - 2, { steps: 5 });
    await new Promise((r) => setTimeout(r, 200));
    const tlShot = await page.screenshot();
    fs.writeFileSync(path.join(out, 'shell-tl-marq.png'), tlShot);
    await page.mouse.up();
    await new Promise((r) => setTimeout(r, 250));
    const tlSel = await page.evaluate(() => window.__anim());
    ok('时间轴空白拖框选到一组帧', (tlSel.multi?.length || 0) >= 3, String(tlSel.multi?.length));
    await page.mouse.click(rowBox.x + 2, rowBox.y + 2);
    await new Promise((r) => setTimeout(r, 200));
    const tlCleared = await page.evaluate(() => window.__anim().multi?.length || 0);
    ok('时间轴点空白清空多选', tlCleared === 0, String(tlCleared));
  }

  /* ── 复制 / 粘贴整组关键帧 ── */
  /* 先精确选两帧：点一帧清空，再 Shift 加一帧 */
  await page.evaluate(() => document.querySelector('.tl-name.anim-row[data-ch="rarm.rz"]')?.click());
  await new Promise((r) => setTimeout(r, 250));
  const cbox2 = await page.evaluate(() => {
    const c = document.querySelector('canvas.curve');
    if (!c) return null;
    c.scrollIntoView({ block: 'center' });
    const r = c.getBoundingClientRect();
    return { x: r.x, y: r.y };
  });
  await new Promise((r) => setTimeout(r, 350));
  const cbox3 = await page.evaluate(() => {
    const c = document.querySelector('canvas.curve');
    const r = c.getBoundingClientRect();
    return { x: r.x, y: r.y };
  });
  const ckeys = cbox3 ? await page.evaluate(() => window.__curve().keys.filter((k) => k.visible)) : [];
  if (ckeys.length > 3) {
    /* 先点空白清空上一组框选，否则点到已选帧会直接开始整组拖动 */
    await page.mouse.click(cbox3.x + empty.x, cbox3.y + empty.y);
    await new Promise((r) => setTimeout(r, 150));
    await page.mouse.click(cbox3.x + ckeys[1].x, cbox3.y + ckeys[1].y);
    await new Promise((r) => setTimeout(r, 150));
    await page.keyboard.down('Shift');
    await page.mouse.click(cbox3.x + ckeys[3].x, cbox3.y + ckeys[3].y);
    await page.keyboard.up('Shift');
    await new Promise((r) => setTimeout(r, 250));
  }
  /* Ctrl+C/V 只在「动画」工作区接管；前面的拼接/框选都还在布局页，
     这里先切过去，否则按键会被浏览器原生复制吃掉。 */
  await page.evaluate(() => window.__ws?.('动画'));
  await new Promise((r) => setTimeout(r, 900));
  const clipSel = await page.evaluate(() => window.__anim());
  const clipIds = (clipSel.multi || []).slice(0, Math.min(2, clipSel.multi?.length || 0));
  if (clipIds.length) {
    const clipT = await page.evaluate((ids) => ids.map((i) => window.__anim().track.keys[i]?.t), clipIds);
    const clipV = await page.evaluate((ids) => ids.map((i) => window.__anim().track.keys[i]?.pose?.rarm?.rz || 0), clipIds);
    await page.keyboard.down('Control'); await page.keyboard.press('c'); await page.keyboard.up('Control');
    await new Promise((r) => setTimeout(r, 150));
    const clipN = await page.evaluate(() => window.__clip());
    ok('Ctrl+C 复制选中帧', clipN === clipIds.length, `${clipN} / ${clipIds.length}`);
    await page.evaluate(() => window.__frame(180));
    await new Promise((r) => setTimeout(r, 150));
    const prePaste = await page.evaluate((t) => {
      const k = window.__anim().track.keys.find((x) => Math.abs(x.t - t) < 0.02);
      return k ? (k.pose?.rarm?.rz || 0) : null;
    }, 6);
    await page.keyboard.down('Control'); await page.keyboard.press('v'); await page.keyboard.up('Control');
    await new Promise((r) => setTimeout(r, 300));
    const pasted = await page.evaluate(({ t0, ids, vals }) => {
      const a = window.__anim();
      const at = 6, dt0 = t0[0];
      const hits = ids.map((_, n) => a.track.keys.find((k) => Math.abs(k.t - (at + t0[n] - dt0)) < 0.02));
      return { n: a.multi?.length || 0, ok: hits.every((k, n) => k && Math.abs((k.pose?.rarm?.rz || 0) - vals[n]) < 0.002) };
    }, { t0: clipT, ids: clipIds, vals: clipV });
    ok('Ctrl+V 粘到播放头并选中', pasted.n === clipIds.length && pasted.ok, JSON.stringify(pasted));
    await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
    await new Promise((r) => setTimeout(r, 250));
    const afterUndo = await page.evaluate((t) => {
      const k = window.__anim().track.keys.find((x) => Math.abs(x.t - t) < 0.02);
      return k ? (k.pose?.rarm?.rz || 0) : null;
    }, 6);
    ok('粘贴一步撤销', Math.abs((afterUndo ?? 0) - (prePaste ?? 0)) < 0.002, `${prePaste} → ${afterUndo}`);
  }

  /* ── 撤销 / 重做 ── */
  const histBefore = await page.evaluate(() => window.__animHist());
  ok('编辑之后有可撤销的步骤', histBefore.undo > 0, JSON.stringify(histBefore));
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await new Promise((r) => setTimeout(r, 350));
  const undone = await page.evaluate(() => ({ dur: window.__anim().track.duration, seams: window.__anim().track.keys.filter((k) => k.seam).length }));
  const histUndo = await page.evaluate(() => window.__animHist());
  ok('Ctrl+Z 撤掉第二次拼接', undone.seams === 1 && undone.dur < trimmed.dur, `${trimmed.dur.toFixed(2)} → ${undone.dur.toFixed(2)} seams ${undone.seams}`);
  ok('撤销栈少了一步', histUndo.undo === histBefore.undo - 1 && histUndo.redo === histBefore.redo + 1, JSON.stringify({ a: histBefore, b: histUndo }));
  await page.keyboard.down('Control'); await page.keyboard.down('Shift'); await page.keyboard.press('z');
  await page.keyboard.up('Shift'); await page.keyboard.up('Control');
  await new Promise((r) => setTimeout(r, 350));
  const redone = await page.evaluate(() => ({ dur: window.__anim().track.duration, seams: window.__anim().track.keys.filter((k) => k.seam).length }));
  ok('Ctrl+Shift+Z 重做回来', redone.seams === trimmed.seams && Math.abs(redone.dur - trimmed.dur) < 0.01, `${redone.seams} ${redone.dur.toFixed(2)}`);

  /* 曲线拖动 = 恰好一步撤销（不能被 pointermove 拆成多步） */
  await page.evaluate(() => document.querySelector('.tl-name.anim-row[data-ch="rarm.rz"]')?.click());
  await new Promise((r) => setTimeout(r, 250));
  const cvD = await page.evaluate(() => window.__curve());
  const readCh = (i) => page.evaluate(({ i, chId }) => {
    const k = window.__anim().track.keys[i];
    const [b, ax] = chId.split('.');
    return k.pose?.[b]?.[ax] || 0;
  }, { i, chId: cvD.ch });
  const pick = await page.evaluate(() => {
    const c = window.__curve();
    return c.keys.find((k, idx) => Math.abs(k.v) > 0.4
      && (idx === 0 || k.x - c.keys[idx - 1].x > 12)
      && (idx === c.keys.length - 1 || c.keys[idx + 1].x - k.x > 12)) || c.keys[Math.floor(c.keys.length / 2)];
  });
  const boxD = await page.evaluate(() => {
    const c = document.querySelector('canvas.curve');
    c.scrollIntoView({ block: 'center' });
    const b = c.getBoundingClientRect();
    return { x: b.left, y: b.top };
  });
  const histD = await page.evaluate(() => window.__animHist());
  await page.mouse.move(boxD.x + pick.x, boxD.y + pick.y);
  await page.mouse.down();
  const grabbed = await page.evaluate(() => {
    const a = window.__anim();
    const k = window.__curve().keys.find((q) => q.i === a.sel);
    return { i: a.sel, v: k ? k.v : 0 };
  });
  await page.mouse.move(boxD.x + pick.x, boxD.y + pick.y - 18, { steps: 4 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 300));
  const vDragged = await readCh(grabbed.i);
  ok('曲线拖动改了值', Math.abs(vDragged - grabbed.v) > 0.05, `${grabbed.i} ${grabbed.v.toFixed(3)} → ${vDragged.toFixed(3)}`);
  await page.keyboard.down('Control'); await page.keyboard.press('z'); await page.keyboard.up('Control');
  await new Promise((r) => setTimeout(r, 300));
  const histD2 = await page.evaluate(() => window.__animHist());
  const vBack = await readCh(grabbed.i);
  ok('拖动一次 = 一步撤销', Math.abs(vBack - grabbed.v) < 0.002, `${grabbed.v.toFixed(3)} → ${vDragged.toFixed(3)} → ${vBack.toFixed(3)}`);
  ok('拖动只消耗一步', histD2.undo === histD.undo, JSON.stringify({ a: histD, b: histD2 }));
}

const shot = async (name) => {
  await new Promise((r) => setTimeout(r, 900));
  const b = await page.screenshot();
  fs.writeFileSync(path.join(out, name), b);
  return crypto.createHash('md5').update(b).digest('hex').slice(0, 10);
};

await page.evaluate(() => window.__frame(20));
const hWave = await shot('shell-anim-wave.png');

/* 回待机：应该回到接近静止 */
await page.evaluate(() => {
  const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'wave'));
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  set.call(s, 'idle'); s.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 700));
const back = await page.evaluate(() => window.__pose());
ok('切回待机手臂放下', Math.abs(back.pose.rarm.rz) < 0.2, String(back.pose.rarm.rz));
const hIdle = await shot('shell-anim-idle.png');
ok('两张截图不同（不是只在数据里改了）', hWave !== hIdle);

/* 头部滑杆还得活着：待机时它仍要影响 pose */
const beforeHead = await page.evaluate(() => window.__pose().pose.head.rx);
await page.evaluate(() => {
  const el = [...document.querySelectorAll('input')].find((i) => i.type === 'range' && i.max === '0.3');
  if (el) { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, '0.3'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
});
await new Promise((r) => setTimeout(r, 600));
const afterHead = await page.evaluate(() => window.__pose().pose.head.rx);
ok('待机时「头部动作」滑杆仍然影响姿态', Math.abs(afterHead - beforeHead) > 0.01 || Math.abs(afterHead) > 0.05, `${beforeHead} → ${afterHead}`);

ok('页面没有异常', errs.length === 0, errs.slice(0, 2).join(' | '));

console.log(`\nshell-anim: ${pass} pass / ${fail} fail`);
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
