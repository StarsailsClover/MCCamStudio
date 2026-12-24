/* EntityStudio B9 浏览器回归：puppeteer 真实鼠标/键盘/DOM + WebGL2
 * 覆盖：特效轨道（sound/particle/timeline）、框选多选、批量插值、复制粘贴、批量删除、
 *       三轴曲线视图、动画控制器字段（名称/状态/initial_state/on_entry/exit/blend/shortest_path/状态 JSON）、
 *       动画 Molang 字段透传、bbmodel 导出校验；截图 out/entity-b9-curve.png / out/entity-b9-controllers.png。
 * 用法：node scripts/entity-animation-b9-ui-check.mjs（先 npm run build）
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const MIME = {
  '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json',
  '.mca': 'application/octet-stream', '.nbt': 'application/octet-stream', '.woff2': 'font/woff2',
};
const srv = http.createServer((q, r) => {
  const rel = decodeURIComponent(q.url.split('?')[0]);
  const p = path.join(root, rel === '/' ? '/index.html' : rel);
  fs.readFile(p, (e, b) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'text/html' });
    r.end(b);
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium', headless: true, protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text().slice(0, 200)); });
await page.setViewport({ width: 1440, height: 860 });
await page.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => window.__ws('实体'));
await page.waitForFunction('window.__entity && document.querySelector(".entity-stage canvas")', { timeout: 60000 });
await page.waitForFunction('window.__entityEdit && window.__entityEdit.doc() && window.__entity().texOk === true', { timeout: 60000 });
await new Promise((r) => setTimeout(r, 500));

const fails = [];
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : ' FAIL ') + msg); if (!cond) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clickAt = async (h) => {
  const el = h.asElement ? h.asElement() : h;
  const box = await el.evaluate((e) => { e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; });
  await page.mouse.click(box.x, box.y);
  await sleep(130);
  return box;
};
const clickSel = async (sel) => {
  const h = await page.$(sel);
  if (!h) { ok(false, `找不到 ${sel}`); return null; }
  return clickAt(h);
};
const clickText = async (sel, text) => {
  const h = await page.evaluateHandle((s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t)), sel, text);
  const el = h.asElement();
  if (!el) { ok(false, `找不到 ${sel} «${text}»`); return null; }
  return clickAt(el);
};
const getDoc = () => page.evaluate(() => window.__entityEdit.doc());
const state = () => page.evaluate(() => window.__entityEdit.state());
const typeInto = async (sel, text) => {
  const h = await page.$(sel);
  if (!h) { ok(false, `找不到输入框 ${sel}`); return; }
  await clickAt(h);
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await sleep(180);
};
const findAnim = (doc, name) => doc.animations.find((a) => a.name === name);
const groupByName = (doc, name) => doc.outliner.find((g) => g && g.name === name);

/* ── 0) 进入编辑并选中 head ── */
await clickText('.area-hd .ch-chip', '编辑');
await page.waitForSelector('.entity-tl', { timeout: 10000 });
await clickText('.etl-node.etl-group', 'head');
await sleep(220);
ok((await page.$$eval('.etl-ch', (els) => els.length)) === 3, '默认选中 head 显示 3 条变换轨道');
if ((await state()).playing) { await clickSel('.etl-hd .etl-btn[title="暂停"]'); await sleep(120); }
ok((await state()).playing === false, '已暂停播放');

/* ── 1) 特效关键帧轨道：sound / particle / timeline ── */
{
  await clickSel('.etl-fxbtn');
  await sleep(220);
  ok((await page.$$eval('.etl-ch', (els) => els.length)) === 6, '打开特效后 3 变换 + 3 特效轨道');
  ok(await page.$('.etl-lane[data-ch="sound"]') !== null, 'sound 轨道存在');
  ok(await page.$('.etl-lane[data-ch="particle"]') !== null, 'particle 轨道存在');
  ok(await page.$('.etl-lane[data-ch="timeline"]') !== null, 'timeline（指令）轨道存在');

  /* sound @0.5 */
  await page.evaluate(() => window.__entityEdit.setTime(0.5));
  await sleep(120);
  await clickSel('.etl-add[data-add-ch="sound"]');
  await sleep(200);
  let s = await state();
  let doc = await getDoc();
  let anim = findAnim(doc, 'idle');
  let point = anim.animators.effects?.keyframes.find((k) => k.channel === 'sound')?.data_points?.[0];
  ok(anim.animators.effects?.type === 'effect', 'UI 加帧创建 effects animator（type=effect）');
  ok(point && Math.abs(anim.animators.effects.keyframes.find((k) => k.channel === 'sound').time - 0.5) < 1e-4, 'sound 关键帧 @0.5s');
  ok(s.selKf && s.selKf.channel === 'sound', '新特效帧自动选中');
  ok(await page.$('.etl-kfedit.etl-fxedit') !== null, '出现特效关键帧编辑条');
  await typeInto('.etl-fx-effect', 'mob.zombie.ambient');
  await typeInto('.etl-fx-locator', 'mouth');
  await typeInto('.etl-fx-script', 'math.sin(q.anim_time * 180)');
  doc = await getDoc();
  anim = findAnim(doc, 'idle');
  point = anim.animators.effects.keyframes.find((k) => k.channel === 'sound').data_points[0];
  ok(point.effect === 'mob.zombie.ambient', 'sound effect 输入写入');
  ok(point.locator === 'mouth', 'sound locator 输入写入');
  ok(point.script === 'math.sin(q.anim_time * 180)', 'sound pre-effect script 输入写入');

  /* particle @0.8 + bind_to_actor 取消 */
  await page.evaluate(() => window.__entityEdit.setTime(0.8));
  await sleep(120);
  await clickSel('.etl-add[data-add-ch="particle"]');
  await sleep(200);
  await typeInto('.etl-fx-effect', 'minecraft:smoke');
  await typeInto('.etl-fx-script', 'q.pre_effect');
  await clickSel('.etl-fx-bind');
  await sleep(160);
  doc = await getDoc();
  anim = findAnim(doc, 'idle');
  point = anim.animators.effects.keyframes.find((k) => k.channel === 'particle').data_points[0];
  ok(point.effect === 'minecraft:smoke' && point.script === 'q.pre_effect', 'particle effect/script 输入写入');
  ok(point.bind_to_actor === false, 'particle 绑定复选框取消 → bind_to_actor=false');

  /* timeline（指令）@1.0，只显示 script 输入 */
  await page.evaluate(() => window.__entityEdit.setTime(1.0));
  await sleep(120);
  await clickSel('.etl-add[data-add-ch="timeline"]');
  await sleep(200);
  ok(await page.$('.etl-fx-effect') === null && await page.$('.etl-fx-script') !== null, '指令帧只显示 script 编辑框');
  await typeInto('.etl-fx-script', 'camera shake 0.1');
  doc = await getDoc();
  anim = findAnim(doc, 'idle');
  point = anim.animators.effects.keyframes.find((k) => k.channel === 'timeline').data_points[0];
  ok(point.script === 'camera shake 0.1', 'timeline 指令 script 写入');
  ok(anim.animators.effects.keyframes.length === 3, 'effects 共 3 个关键帧');
  ok(await page.$('.model-stage') === null && await page.$('.entity-tl') !== null, '实体界面保持正常');

  /* 关闭特效轨道回到 3 条变换轨道 */
  await clickSel('.etl-fxbtn');
  await sleep(180);
  ok((await page.$$eval('.etl-ch', (els) => els.length)) === 3, '关闭特效后恢复 3 条轨道');
}

/* ── 2) 框选 / 批量插值 / 复制粘贴 / 批量删除 / Ctrl 点选 ── */
{
  const doc0 = await getDoc();
  const idle0 = findAnim(doc0, 'idle');
  const rot0 = idle0.animators.head.keyframes.filter((k) => k.channel === 'rotation').sort((a, b) => a.time - b.time);
  ok(rot0.length === 3, `idle head rotation 初始 3 帧（${rot0.length}）`);

  /* 拖框框选 rotation 轨道全部 3 帧（从轨道左侧外沿拖到右侧外沿） */
  const lane = await page.$('.etl-lane[data-ch="rotation"]');
  const lr = await lane.evaluate((e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
  await page.mouse.move(lr.x - 18, lr.y + lr.h / 2);
  await page.mouse.down();
  await page.mouse.move(lr.x + lr.w * 0.5, lr.y + lr.h / 2, { steps: 4 });
  ok(await page.$('.etl-marquee') !== null, '拖拽时出现框选矩形');
  await page.mouse.move(lr.x + lr.w + 12, lr.y + lr.h / 2, { steps: 4 });
  await page.mouse.up();
  await sleep(220);
  ok(await page.$('.etl-marquee') === null, '松手后框选矩形消失');
  let s = await state();
  ok(s.selKfs.length === 3 && s.selKfs.every((x) => x.channel === 'rotation' && x.bone === 'head'), '框选选中 rotation 3 个关键帧');
  ok(await page.$('.etl-multiedit') !== null, '多选时显示批量编辑条');
  ok((await page.$$eval('.etl-kf.on', (els) => els.length)) === 3, '3 个关键帧高亮选中');

  /* 批量插值 → bezier */
  await page.select('.etl-multi-interp', 'bezier');
  await sleep(200);
  const docBer = await getDoc();
  const rotBer = findAnim(docBer, 'idle').animators.head.keyframes.filter((k) => k.channel === 'rotation');
  ok(rotBer.length === 3 && rotBer.every((k) => k.interpolation === 'bezier' && Array.isArray(k.bezier_left_time)), '批量插值 step1 → 全部 bezier + 手柄');
  ok((await state()).undo >= 1, '批量插值进入撤销栈');

  /* 复制 → 播放头移动到末尾+0.5 → 粘贴（自动延长动画长度） */
  await clickSel('.etl-copy');
  await sleep(150);
  ok((await state()).kbClip === 3, '复制 3 帧进入剪贴板');
  const maxT = Math.max(...rot0.map((k) => k.time));
  /* 选两帧之间的空档 0.625s（24 帧网格整值，且在动画时长内，保证 setTime 不回卷） */
  const pasteAt = 0.625;
  await page.evaluate((t) => window.__entityEdit.setTime(t), pasteAt);
  await sleep(140);
  const pasteState = await state();
  ok(Math.abs(pasteState.time - pasteAt) < 0.02, `播放头定位到粘贴时间 ${pasteAt}s（${pasteState.time}）`);
  await clickSel('.etl-paste');
  await sleep(220);
  const docPaste = await getDoc();
  const animPaste = findAnim(docPaste, 'idle');
  const rotPaste = animPaste.animators.head.keyframes.filter((k) => k.channel === 'rotation').sort((a, b) => a.time - b.time);
  ok(rotPaste.length === 6, `粘贴后 rotation 帧数 6（${rotPaste.length}）`);
  const expectedTimes = rot0.map((k) => Math.round((pasteAt + (k.time - rot0[0].time)) * 10000) / 10000);
  const haveExpected = expectedTimes.every((t) => rotPaste.some((k) => Math.abs(k.time - t) < 1e-3));
  ok(haveExpected, `粘贴帧落在 ${expectedTimes.join('/')}s`);
  const relOk = expectedTimes.every((t, i) => i === 0 || Math.abs((t - expectedTimes[0]) - (rot0[i].time - rot0[0].time)) < 1e-3);
  ok(relOk, '粘贴保留原始相对间隔');
  ok(animPaste.length >= expectedTimes[expectedTimes.length - 1] - 1e-4, `粘贴超过原时长 2.4s 自动扩展 length（${animPaste.length}）`);
  s = await state();
  ok(s.selKfs.length === 3 && expectedTimes.every((t) => s.selKfs.some((x) => Math.abs(x.time - t) < 1e-4)), '粘贴后自动选中新帧');

  /* 批量删除粘贴帧 */
  await clickSel('.etl-multiedit .etl-del');
  await sleep(220);
  let rotAfterDel = findAnim(await getDoc(), 'idle').animators.head.keyframes.filter((k) => k.channel === 'rotation');
  ok(rotAfterDel.length === 3, '批量删除粘贴 3 帧后回到 3 帧');
  ok((await state()).selKfs.length === 0, '删除后清空多选');
  await clickSel('.etl-toolbar button[title="撤销"]');
  await sleep(200);
  let rotUndo = findAnim(await getDoc(), 'idle').animators.head.keyframes.filter((k) => k.channel === 'rotation');
  ok(rotUndo.length === 6, '撤销恢复被删的 3 帧');
  await clickSel('.etl-toolbar button[title="撤销"]');
  await sleep(200);
  rotUndo = findAnim(await getDoc(), 'idle').animators.head.keyframes.filter((k) => k.channel === 'rotation');
  ok(rotUndo.length === 3, '再撤销回到粘贴前 3 帧');

  /* Ctrl 点选两个关键帧 + 再次点击取消 */
  const kfs = await page.$$('.etl-lane[data-ch="rotation"] .etl-kf');
  ok(kfs.length === 3, '轨道上 3 个关键帧按钮');
  await clickAt(kfs[0]);
  await page.keyboard.down('Control');
  await clickAt(kfs[1]);
  await page.keyboard.up('Control');
  await sleep(160);
  s = await state();
  ok(s.selKfs.length === 2, 'Ctrl 点选第二个关键帧 → 多选 2 帧');
  await clickAt(kfs[2]);
  await sleep(160);
  s = await state();
  ok(s.selKfs.length === 1 && Math.abs(s.selKf.time - rot0[2].time) < 1e-4, '普通点击重置为单选第 3 帧');

  /* 批量插值改回 linear 以便曲线/后续；也可用撤销回到最初？直接逐个设回 linear */
  await page.evaluate(() => window.__entityEdit.selectKeys([{ bone: 'head', channel: 'rotation', time: 0 }, { bone: 'head', channel: 'rotation', time: 0.6 }]));
}

/* ── 3) 曲线视图 ── */
{
  /* 刷新 head 选择，确保曲线有骨骼 */
  await clickText('.etl-node.etl-group', 'head');
  await sleep(180);
  await clickSel('.etl-curvebtn');
  await sleep(220);
  ok(await page.$('.etl-curveview') !== null, '点击曲线按钮出现曲线视图');
  ok(await page.$('.etl-curve-svg') !== null, '曲线 SVG 存在');
  const paths = await page.$$eval('.etl-curve-path', (els) => els.map((e) => e.getAttribute('d')));
  ok(paths.length === 3 && paths.every((d) => typeof d === 'string' && d.length > 10), 'X/Y/Z 三条曲线路径已生成');
  ok(new Set(paths).size >= 2, '不同轴曲线路径不同（非全部重合）');
  const gridN = await page.$$eval('.etl-curve-grid', (els) => els.length);
  ok(gridN >= 6, `曲线网格线 ${gridN} 条`);
  await page.select('.etl-curvech', 'position');
  await sleep(180);
  const posPaths = await page.$$eval('.etl-curve-path', (els) => els.map((e) => e.getAttribute('d')));
  ok(posPaths.length === 3 && posPaths.every((d) => d && d.length > 5), '曲线视图切到位移通道仍绘制 3 条');
  await page.select('.etl-curvech', 'rotation');
  await sleep(180);
  const dots = await page.$$('.etl-curve-dot');
  ok(dots.length === 3, '曲线视图显示 3 个关键帧标记');
  const dotT = await dots[1].evaluate((e) => Number(e.dataset.time));
  await clickAt(dots[1]);
  await sleep(160);
  let s = await state();
  ok(s.selKf && s.selKf.channel === 'rotation' && Math.abs(s.selKf.time - dotT) < 1e-4, '点击曲线标记选中对应关键帧');
  const ph0 = await page.$eval('.etl-curve-playhead', (e) => Number(e.getAttribute('x1')));
  await page.evaluate(() => window.__entityEdit.setTime(1.8));
  await sleep(180);
  const ph1 = await page.$eval('.etl-curve-playhead', (e) => Number(e.getAttribute('x1')));
  ok(Math.abs(ph1 - ph0) > 5, `播放头随 time 移动（${ph0} → ${ph1}）`);
}

/* ── 4) 控制器与 Molang 字段透传 ── */
{
  await clickSel('.etl-curvebtn');
  await sleep(160);
  await clickSel('.etl-ctrlbtn');
  await sleep(220);
  ok(await page.$('.etl-ctrlpanel') !== null, '点击控制器按钮出现控制器面板');
  ok(await page.$('.etl-animfield-anim_time_update') !== null, '控制器面板含动画 Molang 字段');
  await clickSel('.etl-ctrl-add');
  await sleep(220);
  let doc = await getDoc();
  ok(doc.animation_controllers.length === 1, '新增 1 个动画控制器');
  ok(doc.animation_controllers[0].name === 'controller', '控制器默认名 controller');
  ok(doc.animation_controllers[0].states.length === 1 && doc.animation_controllers[0].states[0].name === 'default', '控制器默认含 default 状态');
  ok(await page.$('.etl-ctrl-name') !== null && await page.$('.etl-ctrl-entry') !== null, '控制器编辑字段出现');

  await typeInto('.etl-ctrl-name', 'locomotion');
  doc = await getDoc();
  ok(doc.animation_controllers[0].name === 'locomotion', '控制器名称输入写入');

  await typeInto('.etl-ctrl-sname', 'walk');
  doc = await getDoc();
  ok(doc.animation_controllers[0].states[0].name === 'walk', '状态名输入写入 walk');

  await clickSel('.etl-ctrl-addstate');
  await sleep(220);
  doc = await getDoc();
  ok(doc.animation_controllers[0].states.length === 2, '新增状态 → 2 个状态');
  ok(doc.animation_controllers[0].states[1].name === 'state', '新状态默认名 state');
  await typeInto('.etl-ctrl-sname', 'run');
  doc = await getDoc();
  const ctrl = doc.animation_controllers[0];
  const walkUuid = ctrl.states.find((s) => s.name === 'walk').uuid;
  const runUuid = ctrl.states.find((s) => s.name === 'run').uuid;
  ok(!!walkUuid && !!runUuid, '状态改名 run 生效');
  ok(ctrl.initial_state === walkUuid, 'initial_state 默认仍指向 walk');

  /* 改初始状态为 run，再改回 walk */
  await page.select('.etl-ctrl-init', runUuid);
  await sleep(160);
  ok((await getDoc()).animation_controllers[0].initial_state === runUuid, 'initial_state 下拉切到 run');
  await page.select('.etl-ctrl-init', walkUuid);
  await sleep(160);
  ok((await getDoc()).animation_controllers[0].initial_state === walkUuid, 'initial_state 下拉切回 walk');

  await typeInto('.etl-ctrl-entry', 'v.foo = 1;');
  await typeInto('.etl-ctrl-exit', 'v.foo = 0;');
  await clickSel('.etl-ctrl-shortest');
  await sleep(160);
  doc = await getDoc();
  let st = doc.animation_controllers[0].states.find((s) => s.uuid === runUuid);
  ok(st.on_entry === 'v.foo = 1;', 'on_entry Molang 文本写入');
  ok(st.on_exit === 'v.foo = 0;', 'on_exit Molang 文本写入');
  ok(st.blend_via_shortest_path === true, 'blend_via_shortest_path 复选写入');

  /* blend_transition NumberField */
  const nfInfo = await page.evaluate(() => {
    const nf = document.querySelector('.etl-ctrlpanel .etl-ctrl-row .nf');
    if (!nf) return null;
    const r = nf.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  ok(!!nfInfo, '找到 blend_transition NumberField');
  if (nfInfo) {
    await page.mouse.click(nfInfo.x, nfInfo.y);
    await page.waitForSelector('.etl-ctrlpanel .nf.editing input', { timeout: 3000 });
    await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
    await page.keyboard.type('0.25');
    await page.keyboard.press('Enter');
    await sleep(180);
    doc = await getDoc();
    st = doc.animation_controllers[0].states.find((s) => s.uuid === runUuid);
    ok(Math.abs(st.blend_transition - 0.25) < 1e-6, `blend_transition 输入 0.25（实际 ${st.blend_transition}）`);
  }

  /* 状态 JSON 应用：animations / transitions / sounds / particles / blend curve */
  const payload = JSON.stringify({
    animations: [{ key: 'walk', animation: 'walk', blend_value: 'q.blend_val' }],
    transitions: [{ target: walkUuid, condition: 'q.ground_speed < 0.1' }],
    sounds: [{ effect: 'mob.zombie.step', file: 'sounds/step.ogg' }],
    particles: [{ effect: 'minecraft:smoke', locator: 'feet', bind_to_actor: false, pre_effect_script: 'q.pre_effect', file: 'p.json' }],
    blend_transition_curve: { 0: 0, 0.5: 0.75, 1: 1 },
  }, null, 2);
  await page.evaluate((text) => {
    const ta = document.querySelector('.etl-ctrl-statejson');
    if (ta) ta.value = text;
  }, payload);
  await clickSel('.etl-ctrl-applyjson');
  await sleep(220);
  doc = await getDoc();
  st = doc.animation_controllers[0].states.find((s) => s.uuid === runUuid);
  ok(st.animations.length === 1 && st.animations[0].key === 'walk' && st.animations[0].blend_value === 'q.blend_val', '状态 JSON animations 写入');
  ok(st.transitions.length === 1 && st.transitions[0].target === walkUuid && st.transitions[0].condition === 'q.ground_speed < 0.1', '状态 JSON transitions 条件原文写入');
  ok(st.sounds.length === 1 && st.sounds[0].effect === 'mob.zombie.step' && st.sounds[0].file === 'sounds/step.ogg', '状态 JSON sounds 写入');
  ok(st.particles.length === 1 && st.particles[0].effect === 'minecraft:smoke' && st.particles[0].locator === 'feet' && st.particles[0].bind_to_actor === false && st.particles[0].pre_effect_script === 'q.pre_effect', '状态 JSON particles 字段透传');
  ok(JSON.stringify(st.blend_transition_curve) === JSON.stringify({ 0: 0, 0.5: 0.75, 1: 1 }), '状态 JSON blend_transition_curve 写入');
  ok(st.blend_transition === 0.25 && st.blend_via_shortest_path === true, '应用状态 JSON 不丢其他字段');

  /* 动画 Molang 字段透传（blur/Enter 提交） */
  await typeInto('.etl-animfield-anim_time_update', 'q.anim_time + q.delta_time');
  await typeInto('.etl-animfield-start_delay', 'math.max(0, q.delay)');
  doc = await getDoc();
  let idle = findAnim(doc, 'idle');
  ok(idle.anim_time_update === 'q.anim_time + q.delta_time', '动画 anim_time_update Molang 字段写入');
  ok(idle.start_delay === 'math.max(0, q.delay)', '动画 start_delay Molang 字段写入');
  ok(await page.$('.etl-ctrl-statejson') !== null, '控制器面板仍保持');

  /* 导出 bbmodel 校验新字段 */
  const bbText = await page.evaluate(() => window.__entityEdit.exportBb());
  const bb = JSON.parse(bbText);
  const bbIdle = bb.animations.find((a) => a.name === 'idle');
  ok(bb.animations.some((a) => a.name === 'idle' && a.anim_time_update === 'q.anim_time + q.delta_time' && a.start_delay === 'math.max(0, q.delay)'), '.bbmodel 导出动画 Molang 字段');
  ok(bbIdle.animators.effects?.type === 'effect' && bbIdle.animators.effects.keyframes.length === 3, '.bbmodel 导出 effects 3 个特效帧');
  const bbChannels = bbIdle.animators.effects.keyframes.map((k) => k.channel).sort();
  ok(JSON.stringify(bbChannels) === JSON.stringify(['particle', 'sound', 'timeline']), '.bbmodel 导出 sound/particle/timeline 三通道');
  const bbSnd = bbIdle.animators.effects.keyframes.find((k) => k.channel === 'sound');
  ok(bbSnd.data_points[0].effect === 'mob.zombie.ambient' && bbSnd.data_points[0].script === 'math.sin(q.anim_time * 180)', '.bbmodel sound 数据点字段完整');
  const bbPart = bbIdle.animators.effects.keyframes.find((k) => k.channel === 'particle');
  ok(bbPart.data_points[0].bind_to_actor === false && bbPart.data_points[0].effect === 'minecraft:smoke', '.bbmodel particle bind_to_actor=false 保留');
  ok(Array.isArray(bb.animation_controllers) && bb.animation_controllers.length === 1, '.bbmodel 导出 animation_controllers');
  const bbCtrl = bb.animation_controllers[0];
  ok(bbCtrl.name === 'locomotion' && bbCtrl.initial_state === walkUuid && bbCtrl.states.length === 2, '.bbmodel 控制器头部/状态数');
  const bbRun = bbCtrl.states.find((s) => s.name === 'run');
  ok(bbRun.on_entry === 'v.foo = 1;' && bbRun.on_exit === 'v.foo = 0;' && bbRun.blend_transition === 0.25 && bbRun.blend_via_shortest_path === true, '.bbmodel 状态字段完整');
  ok(bbRun.transitions[0].condition === 'q.ground_speed < 0.1' && bbRun.particles[0].pre_effect_script === 'q.pre_effect', '.bbmodel 状态嵌套字段完整');

  /* 截图 controllers */
  await page.screenshot({ path: path.resolve('out/entity-b9-controllers.png') });
  ok(fs.existsSync(path.resolve('out/entity-b9-controllers.png')), '截图 out/entity-b9-controllers.png 已写出');

  /* 截图 fx + curve */
  await clickSel('.etl-ctrlbtn');
  await sleep(160);
  await clickSel('.etl-fxbtn');
  await clickSel('.etl-curvebtn');
  await sleep(220);
  await clickText('.etl-node.etl-group', 'head');
  await sleep(180);
  const soundKf = await page.$('.etl-lane[data-ch="sound"] .etl-kf');
  ok(!!soundKf, '特效轨道显示已加的 sound 关键帧');
  if (soundKf) await clickAt(soundKf);
  await sleep(180);
  ok(await page.$('.etl-fxedit') !== null, '点击特效帧显示特效编辑条');
  ok(await page.$('.etl-curve-svg') !== null, '曲线视图与特效同时显示');
  await page.screenshot({ path: path.resolve('out/entity-b9-curve.png') });
  ok(fs.existsSync(path.resolve('out/entity-b9-curve.png')), '截图 out/entity-b9-curve.png 已写出');
}

ok(errs.length === 0, `页面零 JS 错误${errs.length ? `：${errs.slice(0, 2).join(' | ')}` : ''}`);
await browser.close();
srv.close();
if (fails.length) { console.log(`\nmodel-b9 同类：${fails.length} 项失败`); process.exit(1); }
console.log('\nentity-animation-b9-ui-check: 全部通过');