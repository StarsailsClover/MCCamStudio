/* UI 截图：起静态服务 → 载入世界 → 按视口尺寸截一张整页图
 *   node scripts/ui-shot.mjs out/ui.png [宽] [高] [--workspace=动画] [--world] [--click=.status-perf] [--key=F3] [--type=遮幅] [--pause=900]
 *   摆设内嵌编辑器：--workspace=物品 --item=oak_hanging_sign --variant='attached=false,rotation=4' --text='你好 ROT'
 *   方块类目录先切分类：--kind=方块（可编辑/平板/方块/其他）；世界工作区要真实场景加 --load-world
 *   面部通道截图：--workspace=动画 --anim-track --face
 * 只给开发时看版式用，不进产品包。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const OUT = argv[0] || 'out/ui.png';
const WIDTH = Number(argv[1] || 1440);
const HEIGHT = Number(argv[2] || 900);
/* 只按第一个 = 切分：选择器里常带 =（如 [data-menu="视图"] 之外的属性选择器） */
const kv = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : '';
};
const WS = kv('workspace');
const STUDIO = argv.includes('--studio');
const TIME = kv('time');
const CLICK = kv('click');
const PAUSE = Number(kv('pause') || 900);
const KEY = kv('key');
const TYPE = kv('type');
const QUERY = kv('query');          // 额外查询串，例：mob=skeleton&clip=wave
const ITEM = kv('item');            // 打开某个方块/物品（自动进内嵌完整编辑器）
const KIND = kv('kind');            // 内嵌 ItemStudio 的分类：可编辑/平板/方块/其他
const VARIANT = kv('variant');      // 方块状态，例：attached=false,rotation=4
const TEXT = kv('text');            // 告示牌文字，例：你好 ROT
const DRAG = Number(kv('drag') || 0);  // 在内嵌编辑器画布上横向拖多少像素
const DRAGY = Number(kv('drag-y') || 0);
const SIGN_COLOR = kv('sign-color');  // 告示牌文字颜色，例：white
const GLINT = argv.includes('--glint'); // 打开附魔光效
const CUBE = argv.includes('--cube');   // 用方块编辑（CubeStudio）而不是 ItemStudio
const EVAL = kv('eval');              // 截图前执行一段页面脚本，用于设置调试钩子
const ANIM_TRACK = argv.includes('--anim-track'); // 打开动作轨道并展开骨骼树
const LOAD_WORLD = argv.includes('--load-world'); // 世界工作区里点「载入/重载」，截真实场景
const FACE = argv.includes('--face'); // 动作轨道里展开面部通道树并滚到可见处
const TRACK_DEMO = argv.includes('--track-demo'); // 世界工作区注入一条可复现的动作轨道
const BVH_DEMO = argv.includes('--bvh'); // 世界工作区导入 fixtures/wave.bvh，截原生 BVH 轨道
/* 默认拍统一外壳；--world 回到旧世界页（动画/皮肤线自己的验收仍用那个入口） */
const WORLD = argv.includes('--world') || argv.includes('--entry=world');

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.json': 'application/json', '.mca': 'application/octet-stream', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};
const root = path.resolve('dist');
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(b);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

function findBrowser() {
  if (process.env.CHROME) return process.env.CHROME;
  const c = [
    '/usr/local/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => fs.existsSync(p));
  if (!c) throw new Error('找不到浏览器，设置 CHROME=<path>');
  return c;
}

const args = ['--no-first-run', '--no-default-browser-check', '--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
if (process.platform !== 'win32') args.push('--no-sandbox', '--disable-dev-shm-usage');
if (process.env.SWIFTSHADER) args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');

const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args, protocolTimeout: 600000 });
const page = await browser.newPage();
await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 400)); });
page.on('response', (r) => {
  if (r.status() < 400) return;
  const u = r.url().replace(/^http:\/\/[^/]+/, '');
  /* 稀疏存档没有 entities/ 目录；这些 404 由 loadEntities 当空数组处理 */
  if (/^\/world\/entities\/.*\.mca$/.test(u)) return;
  console.log('HTTP', r.status(), u);
});

await page.goto(`http://127.0.0.1:${server.address().port}/${WORLD ? 'world.html' : ''}?gpu=${process.env.GPU || 'auto'}${STUDIO ? '&world=off' : ''}${TIME ? `&time=${TIME}` : ''}${QUERY ? `&${QUERY}` : ''}`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready && window.__ready()', { timeout: 240000 });
if (WS && !WORLD) {
  await page.evaluate((w) => window.__ws(w), WS);
  await new Promise((r) => setTimeout(r, 900));
}
await new Promise((r) => setTimeout(r, 1200));
if (LOAD_WORLD && !WORLD) {
  const frame = page.frames().find((f) => f.url().includes('world.html'));
  if (frame) {
    await frame.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('载入')), { timeout: 60000 });
    await frame.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('载入'));
      b?.click();
    });
    await frame.waitForFunction(() => !!window.__world?.().stats, { timeout: 180000 });
  } else {
    /* 原生世界舞台：点「载入世界」，等 WorldScene.load 的 stats 落地 */
    await page.waitForFunction(() => !!window.__worldNative, { timeout: 60000 });
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('.wn-btn')].find((x) => x.textContent.includes('载入世界'));
      b?.click();
    });
    await page.waitForFunction(() => !!window.__worldNative?.().stats, { timeout: 180000, polling: 500 });
  }
  await new Promise((r) => setTimeout(r, 1600));
}
/* BVH 截图：走真实 file input，验证解析→重定向→轨道整条链路 */
if (BVH_DEMO && !WORLD) {
  if (WS !== '世界') {
    await page.evaluate((w) => window.__ws(w), '世界');
    await new Promise((r) => setTimeout(r, 900));
  }
  await page.waitForFunction(() => !!window.__worldNative, { timeout: 60000 });
  const input = await page.$('input[accept=".bvh,text/plain"]');
  if (!input) throw new Error('世界动作区没有 BVH 入口');
  await input.uploadFile(path.resolve('scripts/fixtures/wave.bvh'));
  await page.waitForFunction(() => (window.__worldNative?.().trackData?.keys?.length || 0) >= 2, { timeout: 60000 });
  await new Promise((r) => setTimeout(r, 900));
}
/* 动作轨道截图：没有视频也能复现一条同样的曲线，验证轨道面板和播放头 */
if (TRACK_DEMO && !WORLD) {
  if (WS !== '世界') {
    await page.evaluate((w) => window.__ws(w), '世界');
    await new Promise((r) => setTimeout(r, 900));
  }
  await page.waitForFunction(() => !!window.__worldNative, { timeout: 60000 });
  await page.evaluate(() => {
    const keys = [];
    for (let i = 0; i <= 40; i++) {
      const t = i * 0.05;
      const pose = {
        body: { ty: +(0.12 * Math.sin(t * Math.PI)).toFixed(4) },
        head: { rx: +(0.18 * Math.sin(t * 2.2)).toFixed(4), ry: +(0.35 * Math.sin(t * 1.4)).toFixed(4) },
        rarm: { rx: +(0.8 + 0.45 * Math.sin(t * 2.4)).toFixed(4) },
        larm: { rx: +(-0.7 + 0.3 * Math.sin(t * 2.4 + 1)).toFixed(4) },
      };
      const face = { gaze: { x: +(0.4 * Math.sin(t * 1.6)).toFixed(4), y: +(0.15 * Math.cos(t * 1.2)).toFixed(4) } };
      if (i % 30 === 0) face.blinkL = 0.8;
      keys.push({ t: +t.toFixed(3), pose, face });
    }
    window.__worldNative?.().setTrack({ id: 'demo', name: 'webgpu_track_demo', duration: 2, loop: true, keys });
  });
  await new Promise((r) => setTimeout(r, 700));
}
/* 想拍弹出层就点一下；选择器不存在时直接报错，免得拍出一张「看着正常其实没打开」的图 */
if (ITEM) {
  if (WS !== '物品') {
    await page.evaluate((w) => window.__ws(w), '物品');
    await new Promise((r) => setTimeout(r, 900));
  }
  await page.waitForSelector('.item-panel', { timeout: 60000 });
  const btn = await page.$(CUBE ? 'button[title^="打开 CubeStudio"]' : 'button[title^="打开完整 ItemStudio"]');
  if (btn) await btn.click();
  await page.waitForSelector('.mccs-studio .row', { timeout: 60000 });
  if (KIND) {
    await page.evaluate((label) => {
      [...document.querySelectorAll('.mccs-studio .chips button')].find((b) => b.textContent.trim() === label)?.click();
    }, KIND);
    await new Promise((r) => setTimeout(r, 350));
  }
  /* 目录是虚拟列表，先按名字过滤，别在一屏里硬找 */
  await page.evaluate((id) => {
    const i = document.querySelector('.mccs-studio .search');
    if (!i) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(i, id); i.dispatchEvent(new Event('input', { bubbles: true }));
  }, ITEM);
  await new Promise((r) => setTimeout(r, 450));
  const hit = await page.evaluate((id) => {
    const row = [...document.querySelectorAll('.mccs-studio .row')].find((r) => r.querySelector('.nm')?.textContent === id);
    row?.click();
    return !!row;
  }, ITEM);
  if (!hit) throw new Error(`目录里没有 ${ITEM}`);
  await new Promise((r) => setTimeout(r, 1000));
  if (TEXT) {
    await page.evaluate((t) => window.__signText?.(t), TEXT);
    await new Promise((r) => setTimeout(r, 500));
  }
  if (SIGN_COLOR) {
    await page.evaluate((c) => window.__signColor?.(c), SIGN_COLOR);
    await new Promise((r) => setTimeout(r, 500));
  }
  if (GLINT) {
    await page.evaluate(() => window.__itemGlint?.(true));
    await new Promise((r) => setTimeout(r, 600));
  }
  if (VARIANT) {
    const set = await page.evaluate((v) => {
      const label = [...document.querySelectorAll('.mccs-studio .is-right label')].find((x) => x.textContent.includes('方块状态'));
      const sel = label?.nextElementSibling?.querySelector('select');
      if (!sel || ![...sel.options].some((o) => o.value === v)) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, v); sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, VARIANT);
    if (!set) throw new Error(`方块状态里没有 ${VARIANT}`);
    await new Promise((r) => setTimeout(r, 900));
  }
  if (DRAG || DRAGY) {
    const cv = await page.$('.mccs-studio .is-view canvas');
    if (!cv) throw new Error('内嵌编辑器没有画布');
    const box = await cv.boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5 + DRAG, box.y + box.height * 0.5 + DRAGY, { steps: 20 });
    await page.mouse.up();
    await new Promise((r) => setTimeout(r, 700));
  }
  await new Promise((r) => setTimeout(r, 600));
}
/* 调试钩子：不属于某个内嵌编辑器也能在截图前跑一段，打印返回值 */
if (EVAL) {
  const ret = await page.evaluate((code) => window.eval(code), EVAL);
  console.log('eval', ret);
  await new Promise((r) => setTimeout(r, 900));
}
if (KEY) {
  await page.keyboard.press(KEY);
  await new Promise((r) => setTimeout(r, 250));
}
if (CLICK) {
  /* 必须走真实点击：evaluate 里 el.click() 打不开 React 的弹出层 */
  await page.click(CLICK);
  await new Promise((r) => setTimeout(r, PAUSE));
  const pops = await page.evaluate(() => {
    const p = document.querySelector('.pop');
    if (!p) return null;
    const r = p.getBoundingClientRect();
    const cs = getComputedStyle(p);
    return { n: document.querySelectorAll('.pop').length, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), op: cs.opacity, vis: cs.visibility, z: cs.zIndex, over: cs.overflow };
  });
  console.log('clicked', CLICK, '· popover', JSON.stringify(pops));
}
if (TYPE) {
  await page.keyboard.type(TYPE, { delay: 40 });
  await new Promise((r) => setTimeout(r, 250));
}

  if (ANIM_TRACK) {
    await page.click('button[title="物体"]');
    await new Promise((r) => setTimeout(r, 500));
    const picked = await page.evaluate(() => {
      const sel = [...document.querySelectorAll('.props select')].find((s) => [...s.options].some((o) => o.value === 'wave'));
      if (!sel) return 'no-select';
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, 'wave'); sel.dispatchEvent(new Event('change', { bubbles: true }));
      return 'wave';
    });
    await new Promise((r) => setTimeout(r, 700));
    const copied = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('复制为可编辑'));
      if (!btn || btn.disabled) return 'no-copy';
      btn.click(); return 'ok';
    });
    await new Promise((r) => setTimeout(r, 700));
    await page.evaluate(() => document.querySelector('.anim-bones > summary')?.click());
    await new Promise((r) => setTimeout(r, 300));
    await page.evaluate(() => {
      document.querySelector('.bone-group > summary')?.click();
    });
    await new Promise((r) => setTimeout(r, 400));
    console.log('anim-track', picked, copied);
  }
if (FACE) {
  const face = await page.evaluate(() => {
    const d = document.querySelector('.anim-face');
    d?.querySelector('summary')?.click();
    d?.scrollIntoView({ block: 'center' });
    return { tree: !!d, rows: d ? d.querySelectorAll('.row').length : 0 };
  });
  await new Promise((r) => setTimeout(r, 500));
  console.log('face-tree', JSON.stringify(face));
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await page.screenshot({ path: OUT });
console.log('saved', OUT, WIDTH + 'x' + HEIGHT);
await browser.close();
server.close();
