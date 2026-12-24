/* ModelStudio B8 浏览器回归（puppeteer 真实输入/点击/下拉 + WebGL2，需先 npm run build）：
 *   - 父模型 parent：输入写入/导出、同包未附带告警、清空与撤销；
 *   - 方块状态：默认/四向/随机朝向预设、变体键与模型引用/权重 NumberField/X-Y 旋转/uvlock、增删变体与模型项、
 *     重复键警告、zip blockstates 的 weighted 数组与单对象输出；
 *   - 物品模型：单模型 ↔ range_dispatch、property 动态专属字段（normalize/index）、scale/fallback、阈值项增删、
 *     排序导出、zip items/<name>.json、切回单模型；
 *   - .bbmodel 导出包含 mccs.blockstate / mccs.item_definition。
 * 输出：out/model-b8-blockstate.png、out/model-b8-item.png
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');
const outDir = path.resolve('out');
fs.mkdirSync(outDir, { recursive: true });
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
const port = srv.address().port;

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium', headless: true, protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const fails = [];
const ok = (cond, msg) => { console.log((cond ? '  ok  ' : ' FAIL ') + msg); if (!cond) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readZip(bytes) {
  const buf = Buffer.from(bytes);
  const map = new Map();
  for (let i = 0; i < buf.length - 4; i++) {
    if (buf.readUInt32LE(i) !== 0x02014b50) continue;
    const n = buf.readUInt16LE(i + 28), ex = buf.readUInt16LE(i + 30), cm = buf.readUInt16LE(i + 32);
    const name = buf.subarray(i + 46, i + 46 + n).toString('utf8');
    const lho = buf.readUInt32LE(i + 42);
    const ln = buf.readUInt16LE(lho + 26), lex = buf.readUInt16LE(lho + 28);
    const size = buf.readUInt32LE(i + 20);
    map.set(name, buf.subarray(lho + 30 + ln + lex, lho + 30 + ln + lex + size));
    i += 45 + n + ex + cm;
  }
  return map;
}

const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 160)); });
await page.setViewport({ width: 1440, height: 860 });
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world && window.__world().stats', { timeout: 180000 });
await page.evaluate(() => window.__ws('模型'));
await page.waitForSelector('.model-rail', { timeout: 60000 });
await page.waitForFunction('window.__modelHost && window.__modelHost.ready()', { timeout: 60000 });
await sleep(400);

const hostDoc = () => page.evaluate(() => window.__modelHost.doc());
const scrollTo = async (sel, block = 'center') => {
  await page.evaluate((s, b) => document.querySelector(s)?.scrollIntoView({ block: b }), sel, block);
  await sleep(140);
};
const clickSel = async (sel) => {
  const done = await page.evaluate((s) => {
    const el = document.querySelector(s); if (!el) return false;
    el.scrollIntoView({ block: 'center' }); el.click(); return true;
  }, sel);
  await sleep(140);
  return done;
};
/* React 受控输入：原生 setter + input 事件 + 聚焦/失焦（触发 onBlur 断合并） */
const setInput = async (sel, value) => {
  const done = await page.evaluate((s, v) => {
    const el = document.querySelector(s); if (!el) return false;
    el.scrollIntoView({ block: 'center' });
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    el.focus();
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
    return true;
  }, sel, value);
  await sleep(140);
  return done;
};
/* NumberField：真实点击进入编辑，Ctrl+A 输入后 Enter 提交 */
const setNF = async (wrapperSel, value) => {
  await scrollTo(`${wrapperSel} .nf`);
  const box = await page.evaluate((s) => {
    const el = document.querySelector(s + ' .nf'); if (!el) return null;
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, wrapperSel);
  if (!box) return false;
  await page.mouse.click(box.x, box.y);
  try {
    await page.waitForFunction((s) => !!document.querySelector(s + ' .nf.editing input'), { timeout: 2500 }, wrapperSel);
  } catch { return false; }
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type(String(value));
  await page.keyboard.press('Enter');
  await sleep(140);
  return true;
};
const count = (sel) => page.$$eval(sel, (els) => els.length);
const textOf = (sel) => page.$eval(sel, (el) => el.textContent);
const getPack = async (opts = {}) => {
  const p = await page.evaluate((o) => window.__modelHost.pack(o), opts);
  const map = readZip(Buffer.from(p.b64, 'base64'));
  return {
    p, map,
    json: (file) => JSON.parse(map.get(file).toString('utf8')),
  };
};
const packBlockstate = async (opts = {}) => {
  const pk = await getPack(opts);
  return { ...pk, bs: pk.json('assets/mccs/blockstates/b8_leaf.json') };
};
const packItem = async (opts = {}) => {
  const pk = await getPack(opts);
  return { ...pk, item: pk.json('assets/mccs/items/b8_leaf.json') };
};

/* ── 0. 初始工程：空模型 + 一个立方体，工程名 b8_leaf ── */
await page.evaluate(() => { window.__modelHost.newEmpty(); });
await sleep(120);
await page.evaluate(() => window.__modelHost.addCube());
await setInput('.model-name', 'b8_leaf');
let d = await hostDoc();
ok(d.name === 'b8_leaf' && d.elements.length === 1, '初始工程 b8_leaf + 1 立方体');
ok(d.parent === '' && d.blockstate.variants.length === 0 && d.item_definition.type === 'model', '新工程默认 parent/blockstate/item 配置为空');

/* ── 1. parent UI ── */
await scrollTo('.model-parentinp');
await page.focus('.model-parentinp');
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
await page.keyboard.type('minecraft:block/cube_all');
await page.evaluate(() => document.querySelector('.model-parentinp').blur());
await sleep(180);
d = await hostDoc();
ok(d.parent === 'minecraft:block/cube_all', `parent 真实键盘输入写入：${d.parent}`);
ok((await textOf('.model-parenthint')).includes('minecraft:block/cube_all'), 'parenthint 显示解析后的 parent');
let pk = await getPack({ namespace: 'mccs' });
ok(pk.json('assets/mccs/models/block/b8_leaf.json').parent === 'minecraft:block/cube_all', '模型 JSON 导出 parent');
ok(!pk.p.warnings.some((w) => w.includes('父模型')), '原版 parent 无告警');
ok(await setInput('.model-parentinp', 'mccs:block/base'), '改为同包 parent');
d = await hostDoc();
ok(d.parent === 'mccs:block/base', '同包 parent 写入');
pk = await getPack({ namespace: 'mccs' });
ok(pk.p.warnings.some((w) => w.includes('父模型') && w.includes('mccs:block/base')), '同包 parent 未附带时导出告警');
await page.evaluate(() => window.__modelHost.undo());
await sleep(120);
d = await hostDoc();
ok(d.parent === 'minecraft:block/cube_all', 'parent 编辑可撤销回 cube_all');
const cleared = await clickSel('.model-parentclear');
ok(cleared && (await hostDoc()).parent === '', '清空 parent 按钮');
await page.evaluate(() => window.__modelHost.undo());
await sleep(120);
ok((await hostDoc()).parent === 'minecraft:block/cube_all', '清空 parent 可撤销');
ok(!(await page.$eval('.model-parentclear', (el) => el.disabled)), '有 parent 时清空按钮可用');

/* ── 2. blockstate 预设与编辑器 ── */
ok(await clickSel('.model-bs-preset-facing'), '点击四向预设');
d = await hostDoc();
ok(d.blockstate.variants.length === 4 && d.blockstate.variants.map((v) => v.key).join('|') === 'facing=north|facing=east|facing=south|facing=west', '四向预设生成 4 个 facing 变体');
ok(d.blockstate.variants.map((v) => v.entries[0].y).join(',') === '0,90,180,270', '四向预设 y=0/90/180/270');
ok((await textOf('.model-bs-summary')).includes('4 个变体 · 4 个模型项'), '四向 summary 更新');
ok(await clickSel('.model-bs-preset-default'), '点击默认预设');
d = await hostDoc();
ok(d.blockstate.variants.length === 1 && d.blockstate.variants[0].key === '' && d.blockstate.variants[0].entries.length === 1, '默认预设：空键单变体');
ok(await clickSel('.model-bs-preset-random'), '点击随机朝向预设');
await page.waitForSelector('.model-bs-variant[data-v="0"] .model-bs-entry[data-e="3"]', { timeout: 4000 });
d = await hostDoc();
ok(d.blockstate.variants.length === 1 && d.blockstate.variants[0].entries.length === 4, '随机朝向：1 变体 4 个模型项');
ok(d.blockstate.variants[0].entries.map((e) => e.y).join(',') === '0,90,180,270', '随机朝向 y 依次 0/90/180/270');
ok((await textOf('.model-bs-summary')).startsWith('1 个变体 · 4 个模型项 · 权重合计 4'), '随机朝向 summary 权重合计 4');
pk = await packBlockstate();
ok(Array.isArray(pk.bs.variants['']) && pk.bs.variants[''].length === 4, 'zip：空键导出 4 项数组');
ok(pk.bs.variants[''].map((e) => `${e.y || 0}/${e.model}`).join('|') === '0/mccs:block/b8_leaf|90/mccs:block/b8_leaf|180/mccs:block/b8_leaf|270/mccs:block/b8_leaf', 'zip：随机朝向 4 项等权 self 旋转');
ok(pk.p.warnings.length === 0, `纯 self 随机变体无告警（${pk.p.warnings.join(';')}）`);

/* 权重 NumberField：第一项 1 → 3 */
ok(await setNF('.model-bs-entry[data-v="0"][data-e="0"] .model-bs-weightwrap', 3), '权重 NumberField 真实点击输入 3');
d = await hostDoc();
ok(d.blockstate.variants[0].entries[0].weight === 3, `第一项权重写入：${d.blockstate.variants[0].entries[0].weight}`);
ok((await textOf('.model-bs-summary')).includes('权重合计 6'), '权重合计更新为 6');
/* 旋转下拉：第二项 y 90 → 180 */
await scrollTo('.model-bs-entry[data-v="0"][data-e="1"] select.model-bs-y');
await page.select('.model-bs-entry[data-v="0"][data-e="1"] select.model-bs-y', '180');
await sleep(140);
d = await hostDoc();
ok(d.blockstate.variants[0].entries[1].y === 180, 'Y 旋转下拉改 180');
/* uvlock 按钮 */
ok(await clickSel('.model-bs-entry[data-v="0"][data-e="0"] .model-bs-uvlock'), '点击第一项 uvlock');
d = await hostDoc();
ok(d.blockstate.variants[0].entries[0].uvlock === true, 'uvlock 写入');
ok(await page.$eval('.model-bs-entry[data-v="0"][data-e="0"] .model-bs-uvlock', (el) => el.classList.contains('on')), 'uvlock 按钮高亮');
/* 模型引用输入：第二项改为原版方块 */
ok(await setInput('.model-bs-entry[data-v="0"][data-e="1"] .model-bs-model', 'minecraft:block/oak_leaves'), '模型引用输入');
d = await hostDoc();
ok(d.blockstate.variants[0].entries[1].model === 'minecraft:block/oak_leaves', '模型引用写入 doc');
await scrollTo('.model-bs-summary');
await page.screenshot({ path: path.join(outDir, 'model-b8-blockstate.png') });

/* 新增变体 + 重命名键 + 新增模型项 + 重复键警告 */
ok(await clickSel('.model-bs-addv'), '点击新增变体');
d = await hostDoc();
ok(d.blockstate.variants.length === 2 && d.blockstate.variants[1].key === '' && d.blockstate.variants[1].entries.length === 1, '新增变体为默认空键 + self');
ok(await setInput('.model-bs-variant[data-v="1"] .model-bs-key', 'snowy=true'), '变体键输入 snowy=true');
d = await hostDoc();
ok(d.blockstate.variants[1].key === 'snowy=true', '变体键写入 snowy=true');
ok(await clickSel('.model-bs-variant[data-v="1"] .model-bs-adde'), '第二个变体加模型项');
d = await hostDoc();
ok(d.blockstate.variants[1].entries.length === 2, '第二个变体 2 个模型项');
ok(await setInput('.model-bs-entry[data-v="1"][data-e="1"] .model-bs-model', 'block/b8_leaf_snow'), '第二变体第二项引用本地短名');
await sleep(180);
pk = await packBlockstate();
ok(pk.bs.variants['snowy=true'].length === 2 && pk.bs.variants['snowy=true'][1].model === 'mccs:block/b8_leaf_snow', 'zip：snowy=true 导出 2 项数组 + 本地短名解析');
ok(pk.p.warnings.some((w) => w.includes('mccs:block/b8_leaf_snow')), 'zip 告警同包未导出变体模型');
ok((await page.$$('.model-bs-warn')).length === 0, '语法合法时 UI 无告警行');
/* 重复键触发 UI 告警 */
await setInput('.model-bs-variant[data-v="1"] .model-bs-key', '');
await sleep(180);
ok(await page.$eval('.model-bs-warn', (el) => el.textContent.includes('重复')).catch(() => false), '重复变体键触发 UI 告警行');
/* 恢复 snowy=true 并把第二项改成原版模型（消除引用告警） */
await setInput('.model-bs-variant[data-v="1"] .model-bs-key', 'snowy=true');
await setInput('.model-bs-entry[data-v="1"][data-e="1"] .model-bs-model', 'minecraft:block/snow_block');
await sleep(160);
pk = await packBlockstate();
ok(!pk.p.warnings.some((w) => w.includes('b8_leaf_snow')), '改成原版模型后同包引用告警消失');
ok(pk.bs.variants['snowy=true'][1].model === 'minecraft:block/snow_block', '第二变体第二项导出原版 snow_block');
/* 最终加权结果 */
const e0 = pk.bs.variants[''][0];
ok(e0.weight === 3 && e0.uvlock === true && !e0.x && !e0.y, `加权首项：weight=${e0.weight} uvlock=${e0.uvlock} y 省略`);
ok(pk.bs.variants[''][1].model === 'minecraft:block/oak_leaves' && pk.bs.variants[''][1].y === 180, '第二项：oak_leaves + y=180');
/* 删除模型项 / 删除变体 */
ok(await clickSel('.model-bs-entry[data-v="0"][data-e="3"] .model-bs-dele'), '删除空变体第 4 项');
d = await hostDoc();
ok(d.blockstate.variants[0].entries.length === 3, '删除模型项后剩 3 项');
await page.evaluate(() => window.__modelHost.undo());
await sleep(120);
d = await hostDoc();
ok(d.blockstate.variants[0].entries.length === 4, '删除模型项可撤销');
ok(await clickSel('.model-bs-variant[data-v="1"] .model-bs-delv'), '删除第二个变体');
d = await hostDoc();
ok(d.blockstate.variants.length === 1, '删除变体后剩 1 个');
await page.evaluate(() => window.__modelHost.undo());
await sleep(120);
d = await hostDoc();
ok(d.blockstate.variants.length === 2, '删除变体可撤销');
pk = await packBlockstate();
ok(pk.bs.variants[''].length === 4 && pk.bs.variants[''].length > 1, '最终 blockstate：空键 4 项 weighted 数组');

/* ── 3. 物品模型：单模型 ↔ range_dispatch ── */
await scrollTo('.model-itemtype');
await page.select('.model-itemtype', 'range_dispatch');
await sleep(200);
d = await hostDoc();
ok(d.item_definition.type === 'range_dispatch' && d.item_definition.entries.length === 1, '切到 range_dispatch 自动给 1 个默认覆盖项');
ok(d.item_definition.property === 'minecraft:damage', '默认 property = minecraft:damage');
ok((await textOf('.model-item-summary')).startsWith('range_dispatch · damage'), 'item summary 显示 range_dispatch');
ok(!!(await page.$('.model-item-normalize')), 'damage property 显示 normalize 专属字段');
ok(!!(await page.$('.model-item-scale')) && !!await page.$('.model-item-fallback'), 'scale/fallback 控件存在');
/* 关闭 normalize */
ok(await clickSel('.model-item-normalize label > span:first-child'), '点击 normalize 开关（true → false）');
d = await hostDoc();
ok(d.item_definition.normalize === false, 'normalize 写入 false');
/* scale 0.01 */
ok(await setNF('.model-item-scale', 0.01), 'scale NumberField 输入 0.01');
d = await hostDoc();
ok(Math.abs(d.item_definition.scale - 0.01) < 1e-9, `scale 写入 ${d.item_definition.scale}`);
/* fallback 编辑 */
ok(await setInput('.model-item-fallback', 'minecraft:item/bow'), 'fallback 输入 minecraft:item/bow');
d = await hostDoc();
ok(d.item_definition.fallback === 'minecraft:item/bow', 'fallback 写入');
pk = await packItem();
ok(pk.item.model.fallback.model === 'minecraft:item/bow', 'zip fallback 导出 bow');
ok(await setInput('.model-item-fallback', 'self'), 'fallback 改回 self');
/* 覆盖项 1：阈值 0.65 + 模型 minecraft:item/bow_pulling_1 */
ok(await setNF('.model-il-entry[data-e="0"] .model-item-threshold', 0.65), '阈值 NumberField 输入 0.65');
ok(await setInput('.model-il-entry[data-e="0"] .model-item-model', 'minecraft:item/bow_pulling_1'), '覆盖项 1 模型输入');
d = await hostDoc();
ok(Math.abs(d.item_definition.entries[0].threshold - 0.65) < 1e-9 && d.item_definition.entries[0].model === 'minecraft:item/bow_pulling_1', '覆盖项 1 写入');
/* 加覆盖项 2 */
ok(await clickSel('.model-item-addentry'), '点击新增覆盖项');
d = await hostDoc();
ok(d.item_definition.entries.length === 2, '新增覆盖项后 2 项');
ok(Math.abs(d.item_definition.entries[1].threshold - 0.9) < 1e-9, `新阈值递增到 0.9：${d.item_definition.entries[1].threshold}`);
ok(await setNF('.model-il-entry[data-e="1"] .model-item-threshold', 0.95), '第二项阈值输入 0.95');
ok(await setInput('.model-il-entry[data-e="1"] .model-item-model', 'item/b8_leaf_break'), '第二项先用本地短名');
await sleep(160);
pk = await packItem();
ok(pk.p.warnings.some((w) => w.includes('mccs:item/b8_leaf_break')), '本地未导出 item 覆盖模型告警');
ok(await setInput('.model-il-entry[data-e="1"] .model-item-model', 'minecraft:item/bow_pulling_2'), '第二项改为原版 bow_pulling_2');
/* 加第三项再删，验证删除 */
await clickSel('.model-item-addentry');
d = await hostDoc();
ok(d.item_definition.entries.length === 3, '再次新增到 3 项');
ok(await clickSel('.model-il-entry[data-e="2"] .model-item-dele'), '删除第 3 项');
d = await hostDoc();
ok(d.item_definition.entries.length === 2, '删除后回到 2 项');

/* property 切换：custom_model_data 专属 index 字段出现、normalize 消失 */
await page.select('.model-itemprop', 'minecraft:custom_model_data');
await sleep(160);
ok(!(await page.$('.model-item-normalize')) && !!(await page.$('.model-item-index')), 'property 切到 custom_model_data：显示 index，隐藏 normalize');
ok(await setNF('.model-item-index', 2), 'index NumberField 输入 2');
d = await hostDoc();
ok(d.item_definition.property === 'minecraft:custom_model_data' && d.item_definition.index === 2, 'property/index 写入');
pk = await packItem();
ok(pk.item.model.property === 'minecraft:custom_model_data' && pk.item.model.index === 2, 'zip custom_model_data index=2 导出');
ok(!('normalize' in pk.item.model) && Math.abs(pk.item.model.scale - 0.01) < 1e-9, 'custom_model_data 不输出 normalize，scale 0.01 保留');
/* 恢复 damage；之前 normalize:false 仍保留 */
await page.select('.model-itemprop', 'minecraft:damage');
await sleep(160);
d = await hostDoc();
ok(d.item_definition.normalize === false, '切回 damage 保留 normalize=false 配置');
pk = await packItem();
const m = pk.item.model;
ok(m.type === 'minecraft:range_dispatch' && m.property === 'minecraft:damage', 'zip item 根字段 range_dispatch/damage');
ok(m.normalize === false, 'zip item normalize:false');
ok(Math.abs(m.scale - 0.01) < 1e-9, `zip item scale=${m.scale}`);
ok(m.fallback && m.fallback.type === 'minecraft:model' && m.fallback.model === 'mccs:block/b8_leaf', 'zip item fallback=self → mccs:block/b8_leaf');
ok(m.entries.length === 2 && Math.abs(m.entries[0].threshold - 0.65) < 1e-9 && Math.abs(m.entries[1].threshold - 0.95) < 1e-9, 'zip item 阈值升序 0.65/0.95');
ok(m.entries[0].model.type === 'minecraft:model' && m.entries[0].model.model === 'minecraft:item/bow_pulling_1', 'zip entry1 模型对象');
ok(m.entries[1].model.type === 'minecraft:model' && m.entries[1].model.model === 'minecraft:item/bow_pulling_2', 'zip entry2 模型对象');
ok(pk.p.warnings.length === 0, `最终 B8 资源包无告警（${pk.p.warnings.join(';')}）`);

await scrollTo('.model-item-summary');
await page.screenshot({ path: path.join(outDir, 'model-b8-item.png') });

/* 切回单模型验证导出与再切回保留 entries */
await page.select('.model-itemtype', 'model');
await sleep(160);
pk = await packItem();
ok(JSON.stringify(pk.item) === JSON.stringify({ model: { type: 'minecraft:model', model: 'mccs:block/b8_leaf' } }), '切回单模型导出旧格式 items JSON');
ok((await textOf('.model-item-summary')) === '单模型 · minecraft:model', '单模型 summary');
await page.select('.model-itemtype', 'range_dispatch');
await sleep(160);
d = await hostDoc();
ok(d.item_definition.type === 'range_dispatch' && d.item_definition.entries.length === 2, '再切回 range_dispatch 保留 2 个覆盖项');
pk = await packItem();
ok(pk.item.model.type === 'minecraft:range_dispatch' && pk.item.model.entries.length === 2, '再切回后导出仍为 range_dispatch 2 项');

/* ── 4. .bbmodel 配置持久化 ── */
const bbText = await page.evaluate(() => window.__modelHost.exportBbText());
const bb = JSON.parse(bbText);
ok(bb.parent === 'minecraft:block/cube_all', 'bbmodel 根 parent');
ok(bb.mccs && bb.mccs.blockstate.variants.length === 2, 'bbmodel mccs.blockstate 2 个变体');
ok(bb.mccs.blockstate.variants[0].entries.length === 4 && bb.mccs.blockstate.variants[0].entries[0].weight === 3, 'bbmodel blockstate 权重持久化');
ok(bb.mccs && bb.mccs.item_definition && bb.mccs.item_definition.entries.length === 2, 'bbmodel mccs.item_definition 持久化');

/* 导出整包内容文件清单 */
pk = await getPack({ namespace: 'sails' });
ok(pk.map.has('assets/sails/models/block/b8_leaf.json') && pk.map.has('assets/sails/blockstates/b8_leaf.json') && pk.map.has('assets/sails/items/b8_leaf.json'), '命名空间 sails 导出三件 JSON');
ok(pk.json('assets/sails/blockstates/b8_leaf.json').variants[''].length === 4, 'sails blockstate 引用 sails 命名空间');
ok(pk.json('assets/sails/items/b8_leaf.json').model.fallback.model === 'sails:block/b8_leaf', 'sails item fallback 指向 sails:block/b8_leaf');

ok(errs.length === 0, `页面零 JS 错误${errs.length ? '：' + errs.join(' | ') : ''}`);
await browser.close();
srv.close();
if (fails.length) { console.error(`\nmodel-b8-ui-check: ${fails.length} 项失败`); process.exit(1); }
console.log('model-b8-ui-check: 全部通过');