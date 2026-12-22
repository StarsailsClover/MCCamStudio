/* UI 冒烟断言：把「看截图」换成可执行的检查
 *
 * 每个工作区跑同一套模板：切过去 → 等它就绪 → 量元素/尺寸/画布像素 → 留一张图。
 * 断言只写真正会坏的东西：编辑器在不在、区域头是不是 26、控件是不是 20、侧栏是不是 240、
 * 画布有没有真的画东西（透明像素比例）。风格差异不在这里管，那是 ui-audit 的事。
 *
 * 用法：node scripts/ui-assert.mjs [--keep]
 *   需要 npx vite build；--keep 保留 out/ws-*.png，默认也保留（追查问题要用）。
 */
//    GitHub@StarsailsClover
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve('dist');

/* 测试用 WAV：五个短脉冲，足够让 findOnsets 切出音节，不依赖外部素材 */
function writeTestWav(file) {
  const sr = 44100, secs = 2, n = sr * secs;
  const data = Buffer.alloc(n * 2);
  for (const at of [0.2, 0.55, 0.9, 1.3, 1.7]) {
    const i = Math.floor(at * sr);
    for (let j = 0; j < 2200 && i + j < n; j++) {
      const v = Math.sin(2 * Math.PI * 440 * j / sr) * Math.exp(-j / 700) * 0.8;
      data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), (i + j) * 2);
    }
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}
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
  protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
/* 3D 视口截图计数：动画工作区的引擎画布 toDataURL/createImageBitmap 会拿到空白（合成器里其实有画面），
 * 以用户实际看到的截图为准确认「视口真的画了东西」。只数中心 80% 的亮像素，避开 HUD。 */
async function shotPixels(sel) {
  const box = await page.evaluate((q) => {
    const el = document.querySelector(q);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, sel);
  if (!box || box.w < 8 || box.h < 8) return -1;
  const clip = { x: Math.round(box.x + box.w * 0.1), y: Math.round(box.y + box.h * 0.1), width: Math.round(box.w * 0.8), height: Math.round(box.h * 0.8) };
  const b64 = await page.screenshot({ clip, encoding: 'base64' });
  return await page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 150) n++;
    return n;
  }, b64);
}
const pageErrs = [];
page.on('pageerror', (e) => pageErrs.push(e.message));
/* 旧世界页会请求一个不入库的可选 entity/atlas.png；这是资源 404，不是脚本错误 */
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) pageErrs.push(m.text().slice(0, 120)); });
await page.setViewport({ width: 1280, height: 800 });
await page.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world().stats', { timeout: 180000 });

/* 每个工作区：必须存在的选择器 + 量出来的指标（在页面里算好，带回来判断） */
const CASES = [
  {
    ws: '布局',
    ready: 'window.__ready && window.__ready()',
    need: ['.vp canvas', '.ol-row', '.panel-hd', '.tl-track'],
  },
  {
    ws: '动画',
    ready: 'window.__shot && document.querySelector(".graph-body svg")',
    need: ['.graph-body svg', '.vp-path canvas', '.tl-ruler'],
  },
  {
    ws: '渲染',
    ready: 'window.__ready && window.__ready()',
    need: ['.vp canvas', '.vp-frame'],
  },
  {
    /* 物品列表在 Popover 里，默认不挂载；这里断言面板本身和预览画布 */
    ws: '物品',
    ready: 'document.querySelector(".item-panel") && window.__itemHost && window.__itemHost.names && window.__itemHost.names().length > 0',
    need: ['.item-panel', '.item-vp canvas', '.seg-row'],
  },
  {
    ws: '结构',
    ready: 'window.__struct && window.__struct.ready',
    need: ['.struct-stage canvas', '.struct-item', '.struct-gen'],
  },
  {
    ws: '模型',
    ready: 'window.__modelHost && window.__modelHost.ready()',
    need: ['.model-stage canvas', '.model-rail', '.model-edit', '.model-cube', '.model-tex'],
  },
  {
    ws: '实体',
    ready: 'window.__entity && document.querySelector(".entity-stage canvas")',
    need: ['.entity-panel', '.entity-stage canvas', '.entity-rail', '.entity-scrub input'],
  },
  {
    /* 原生 WorldNative 直接持 WorldScene；舞台画布 + 252px 右栏 */
    ws: '世界',
    ready: 'window.__worldNative && window.__worldNative().ready',
    need: ['.world-panel', '.wn-stage canvas', '.wn-rail', '.wn-btn'],
  },
  {
    /* HUDStudio：资产浏览器 + 像素预览 + 属性/组合栏 */
    ws: '界面',
    ready: 'document.querySelector(".hud-studio .hud-item")',
    need: ['.hud-rail', '.hud-stage', '.hud-props', '.hud-preview img', '.hud-compose'],
  },
];

let bad = 0;
const rows = [];
for (const c of CASES) {
  await page.evaluate((n) => window.__ws(n), c.ws);
  const t0 = Date.now();
  await page.waitForFunction(c.ready, { timeout: 180000, polling: 500 }).catch(() => {});
  console.log(`  · ${c.ws} 就绪 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  /* 云层/着色器首次编译会拖慢切区后的第一帧；给足一帧时间，别把「还没画」当成「画不出来」 */
  await new Promise((r) => setTimeout(r, 1200));

  const res = await page.evaluate(async (need) => {
    const one = (s) => document.querySelector(s);
    const h = (s) => { const e = one(s); return e ? Math.round(e.getBoundingClientRect().height) : -1; };
    const w = (s) => { const e = one(s); return e ? Math.round(e.getBoundingClientRect().width) : -1; };
    const painted = (s) => {
      const cv = one(s);
      if (!cv || !cv.width) return 0;
      try {
        const g = cv.getContext('2d');
        if (!g) return -1;                 // WebGL 画布没有 2d 上下文
        const d = g.getImageData(0, 0, cv.width, cv.height).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 16) if (d[i] > 8) n++;
        return n;
      } catch { return -1; }
    };
    /* 画布像素：不直接 readPixels。WebGL 默认不保留绘制缓冲，合成之后读到的是空的；
       WebGPU 更是没有 readPixels。createImageBitmap 拿的是「屏幕上那一帧」，两种后端都适用。 */
    const pixelsOf = async (sel) => {
      const cv = one(sel);
      if (!cv || !cv.width) return -1;
      try {
        const bmp = await createImageBitmap(cv);
        const c = document.createElement('canvas');
        c.width = 64; c.height = 64;
        const g = c.getContext('2d');
        g.drawImage(bmp, 0, 0, 64, 64);
        bmp.close?.();
        const d = g.getImageData(0, 0, 64, 64).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
        return n;
      } catch { return -1; }
    };
    const glPixels = async () => {
      const cv = one('.vp canvas');
      if (!cv || !cv.width) return -1;
      try {
        const bmp = await createImageBitmap(cv);
        const c = document.createElement('canvas');
        c.width = 64; c.height = 64;
        const g = c.getContext('2d');
        g.drawImage(bmp, 0, 0, 64, 64);
        bmp.close?.();
        const d = g.getImageData(0, 0, 64, 64).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
        return n;
      } catch { return -1; }
    };
    return {
      missing: need.filter((s) => !one(s)),
      hd: [...document.querySelectorAll('.area-hd')].map((e) => Math.round(e.getBoundingClientRect().height)),
      olRowH: h('.ol-row'),
      panelHdH: h('.panel-hd'),
      graphH: h('.graph-body'),
      graphListW: w('.graph-list'),
      graphRows: document.querySelectorAll('.graph-list .gl-row').length,
      graphEyes: document.querySelectorAll('.graph-list .gl-eye').length,
      graphPaths: document.querySelectorAll('.graph-body path').length,
      mapPainted: painted('.vp-path canvas'),
      itemW: w('.item-panel'),
      segRows: document.querySelectorAll('.seg-row').length,
      itemRows: document.querySelectorAll('.item-panel .row').length,
      itemCanvas: painted('.item-vp canvas'),
      itemCanvasH: h('.item-vp canvas'),
      /* 批量图标走真实渲染器：47 个物品 → 8 列拼图。64px 档是 512×(64+38)×6 */
      itemSheet: await (async () => {
        if (!window.__itemHost?.sheet) return null;
        const url = await window.__itemHost.sheet(64);
        if (!url) return null;
        const img = new Image();
        img.src = url;
        await img.decode();
        return { w: img.naturalWidth, h: img.naturalHeight, bytes: url.length };
      })(),
      structRailW: w('.struct-rail'),
      structItems: document.querySelectorAll('.struct-item').length,
      structCanvasH: h('.struct-stage canvas'),
      structStats: window.__struct && window.__struct.stats ? window.__struct.stats() : null,
      entityRailW: w('.entity-rail'),
      entityRows: document.querySelectorAll('.entity-row').length,
      entityCanvasH: h('.entity-stage canvas'),
      entityPixels: await pixelsOf('.entity-stage canvas'),
      entityStats: (() => { const s = window.__entity?.(); if (!s) return null; const { view, ...rest } = s; return rest; })(),
      entityGearFields: document.querySelectorAll('.entity-gear .entity-field').length,
      entityArmorRow: !!document.querySelector('.entity-gear select'),
      worldScene: !!window.__worldNative?.().scene,
      worldRailW: w('.wn-rail'),
      worldViewW: w('.wn-stage canvas'),
      worldHostW: w('.world-native'),
      hudItems: document.querySelectorAll('.hud-item').length,
      hudCats: document.querySelectorAll('.hud-cat').length,
      hudRailW: w('.hud-rail'),
      hudPropsW: w('.hud-props'),
      hudPreviewW: w('.hud-preview img'),
      hudCanvasH: h('.hud-canvas'),
      hudExports: document.querySelectorAll('.hud-export').length,
      hudSliders: document.querySelectorAll('.hud-compose-fields:not(.hud-widget-fields) input[type="range"]').length,
      hudStatus: (() => {
        const cv = document.querySelector('.hud-status-canvas');
        if (!cv) return null;
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        let px = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i]) px++;
        return { w: cv.width, h: cv.height, px };
      })(),
      hudStatusEffects: document.querySelectorAll('.hud-status-effect option').length,
      worldBackend: window.__worldNative?.().backend || '',
      worldSections: document.querySelectorAll('.wn-sec').length,
      worldLegacy: !!document.querySelector('.world-legacy'),
      worldVideoInput: !!document.querySelector('.wn-file input[accept="video/*"]'),
      worldVoiceInput: !!document.querySelector('.wn-file input[accept="audio/*"]'),
      worldActionSection: [...document.querySelectorAll('.wn-sec h4')].some((x) => x.textContent.includes('动作')),
      frameCount: document.querySelectorAll('.vp-frame').length,
      glPixels: await glPixels(),
    };
  }, c.need);

  const fails = [];
  if (res.missing.length) fails.push(`缺元素 ${res.missing.join(', ')}`);
  if (res.hd.length && res.hd.some((x) => x !== 26)) fails.push(`区域头高 ${res.hd.join('/')}≠26`);
  const gl3d = ['布局', '动画', '渲染'].includes(c.ws);
  if (gl3d && res.glPixels <= 0) res.glPixels = await shotPixels('.vp');
  if (gl3d && res.glPixels <= 0) fails.push(`3D 视口无像素 (${res.glPixels})`);

  if (c.ws === '布局') {
    if (res.olRowH !== 20) fails.push(`大纲行高 ${res.olRowH}≠20`);
    if (res.panelHdH !== 23) fails.push(`面板头 ${res.panelHdH}≠23`);

    /* N 侧栏：条目 / 工具 / 视图三页，工具和叠加层都要真接线 */
    const np = await page.evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const hdBtn = [...document.querySelectorAll('.area-hd button')].find((b) => (b.title || '').includes('侧栏'));
      hdBtn?.click();
      await sleep(180);
      const panel = document.querySelector('.vp-npanel');
      const w = panel ? Math.round(panel.getBoundingClientRect().width) : -1;
      const grip = panel?.querySelector('.np-grip');
      const gr = grip?.getBoundingClientRect();
      const tabs = [...document.querySelectorAll('.np-tab')].map((e) => e.textContent.trim());
      [...document.querySelectorAll('.np-tab')].find((e) => e.textContent.includes('工具'))?.click();
      await sleep(160);
      const tools = [...document.querySelectorAll('.np-tool')];
      tools.find((e) => e.textContent.includes('移动'))?.click();
      await sleep(120);
      const toolOn = document.querySelector('.vp-tools .area-icon.on')?.title || '';
      [...document.querySelectorAll('.np-tab')].find((e) => e.textContent.includes('视图'))?.click();
      await sleep(160);
      const panels = document.querySelectorAll('.np-body .panel').length;
      const statsBefore = !!document.querySelector('.vp-stats');
      const firstToggle = document.querySelector('.np-body .panel:nth-of-type(2) label.row span');
      firstToggle?.click();
      await sleep(140);
      const statsAfter = !!document.querySelector('.vp-stats');
      firstToggle?.click();
      await sleep(100);
      return {
        w, tabs, tools: tools.length, toolOn, panels, statsBefore, statsAfter,
        grip: gr ? { x: gr.x + gr.width / 2, y: gr.y + gr.height / 2 } : null,
      };
    });
    if (np.w !== 252) fails.push(`N 侧栏宽 ${np.w}≠252`);
    if (np.tabs.join('/') !== '条目/工具/视图') fails.push(`N 侧栏页签 ${np.tabs.join('/')}`);
    if (np.tools !== 4) fails.push(`N 工具格 ${np.tools}≠4`);
    if (!np.toolOn.includes('移动')) fails.push(`N 工具未切到移动（${np.toolOn}）`);
    if (np.panels < 2) fails.push(`N 视图面板 ${np.panels}<2`);
    if (!np.statsBefore || np.statsAfter) fails.push(`N 叠加层未关掉统计（${np.statsBefore}/${np.statsAfter}）`);
    if (!np.grip) fails.push('N 侧栏没有调宽把手');
    else {
      await page.mouse.move(np.grip.x, np.grip.y);
      await page.mouse.down();
      await page.mouse.move(np.grip.x - 40, np.grip.y, { steps: 10 });
      await page.mouse.up();
      await new Promise((r) => setTimeout(r, 160));
      const wide = await page.evaluate(() => Math.round(document.querySelector('.vp-npanel')?.getBoundingClientRect().width || -1));
      if (wide < np.w + 24) fails.push(`N 侧栏拖宽失败 ${np.w}→${wide}`);
    }
    const closed = await page.evaluate(async () => {
      document.querySelector('.np-close')?.click();
      await new Promise((r) => setTimeout(r, 140));
      return !document.querySelector('.vp-npanel');
    });
    if (!closed) fails.push('N 侧栏关不掉');

    /* 区域角：拖出去分割，Ctrl 拖回来合并 */
    const beforeAreas = await page.evaluate(() => document.querySelectorAll('.area').length);
    const corner = await page.evaluate(() => {
      const area = document.querySelector('.vp')?.closest('.area');
      const c = area?.querySelector('.area-corner');
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    if (!corner) fails.push('视口没有区域角');
    else {
      await page.mouse.move(corner.x, corner.y);
      await page.mouse.down();
      await page.mouse.move(corner.x - 90, corner.y, { steps: 12 });
      await page.mouse.up();
      await new Promise((r) => setTimeout(r, 300));
      const afterAreas = await page.evaluate(() => document.querySelectorAll('.area').length);
      if (afterAreas <= beforeAreas) fails.push(`区域角未分割 ${beforeAreas}→${afterAreas}`);
      const joinCorner = await page.evaluate(() => {
        const area = document.querySelector('.vp')?.closest('.area');
        const c = area?.querySelector('.area-corner');
        if (!c) return null;
        const r = c.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
      if (!joinCorner) fails.push('分割后没有区域角');
      else {
        await page.keyboard.down('Control');
        await page.mouse.move(joinCorner.x, joinCorner.y);
        await page.mouse.down();
        await page.mouse.move(joinCorner.x - 40, joinCorner.y, { steps: 10 });
        await page.mouse.up();
        await page.keyboard.up('Control');
        await new Promise((r) => setTimeout(r, 300));
        const joined = await page.evaluate(() => document.querySelectorAll('.area').length);
        if (joined >= afterAreas) fails.push(`Ctrl 区域角未合并 ${afterAreas}→${joined}`);
      }
      await page.evaluate(() => window.__ws('布局'));
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  if (c.ws === '动画') {
    if (res.graphPaths < 4) fails.push(`曲线路径 ${res.graphPaths}<4`);
    if (res.mapPainted <= 400) fails.push(`小地图像素 ${res.mapPainted}≤400`);
    if (res.graphH < 260) fails.push(`曲线区高 ${res.graphH}<260`);
    if (res.graphListW !== 112) fails.push(`通道列表宽 ${res.graphListW}≠112`);
    if (res.graphRows !== 4) fails.push(`通道行 ${res.graphRows}≠4`);
    if (res.graphEyes !== 4) fails.push(`通道显隐按钮 ${res.graphEyes}≠4`);
    const toggle = await page.evaluate(async () => {
      const row = document.querySelector('.gl-row.act');
      const name = row?.querySelector('.gl-name')?.textContent || '';
      row?.querySelector('.gl-eye')?.click();
      await new Promise((r) => setTimeout(r, 120));
      const after = document.querySelector('.gl-row.act .gl-name')?.textContent || '';
      const off = !!row?.classList.contains('off');
      [...document.querySelectorAll('.gl-row')].find((r) => r.querySelector('.gl-name')?.textContent === name)?.click();
      await new Promise((r) => setTimeout(r, 120));
      return { name, after, off };
    });
    if (toggle.after === toggle.name) fails.push(`隐藏当前通道后仍停在同一通道（${toggle.name}）`);
    if (!toggle.off) fails.push('隐藏通道没有置灰');
  }
  if (c.ws === '渲染' && res.frameCount !== 1) fails.push(`相机遮幅 ${res.frameCount} 个`);
  if (c.ws === '物品') {
    if (res.itemW !== 240) fails.push(`侧栏 ${res.itemW}≠240`);
    if (res.itemRows < 6) fails.push(`面板行 ${res.itemRows}<6`);
    if (res.itemCanvas === -1) { /* WebGL 画布：改用尺寸和 gl 像素判 */ }
    else if (res.itemCanvas <= 500) fails.push(`物品预览像素 ${res.itemCanvas}≤500`);
    if (res.itemCanvasH < 120) fails.push(`预览画布高 ${res.itemCanvasH}<120`);
    if (!res.itemSheet) fails.push('物品批量图未生成');
    else {
      if (res.itemSheet.w !== 512 || res.itemSheet.h !== 612) fails.push(`物品批量图 ${res.itemSheet.w}×${res.itemSheet.h}≠512×612`);
      if (res.itemSheet.bytes < 20000) fails.push(`物品批量图 ${res.itemSheet.bytes}B 过小`);
    }
  }
  if (c.ws === '结构') {
    if (res.structItems !== 6) fails.push(`样本 ${res.structItems}≠6`);
    if (res.structRailW !== 168) fails.push(`样本条 ${res.structRailW}≠168`);
    if (!res.structStats || !(res.structStats.quads > 100)) fails.push(`结构面数 ${res.structStats?.quads}`);
    if (!res.structStats || !(res.structStats.blocks > 20)) fails.push(`结构方块 ${res.structStats?.blocks}`);
    if (res.structCanvasH < 200) fails.push(`结构画布高 ${res.structCanvasH}<200`);
  }
  if (c.ws === '实体') {
    if (res.entityRailW !== 252) fails.push(`实体右栏 ${res.entityRailW}≠252`);
    if (res.entityRows < 11) fails.push(`实体列表行 ${res.entityRows}<11`);
    if (res.entityCanvasH < 300) fails.push(`实体画布高 ${res.entityCanvasH}<300`);
    if (res.entityPixels <= 200) fails.push(`实体画布像素 ${res.entityPixels}≤200`);
    if (!res.entityStats || res.entityStats.faces !== 42) fails.push(`实体面数 ${res.entityStats?.faces}≠42`);
    if (!res.entityStats || res.entityStats.texOk !== true) fails.push(`实体贴图未就绪 ${res.entityStats?.texOk}`);
    if (!res.entityArmorRow || res.entityGearFields < 3) fails.push(`实体盔甲控件 ${res.entityGearFields}<3`);
  }
  if (c.ws === '界面') {
    if (res.hudCats !== 5) fails.push(`HUD 分类 ${res.hudCats}≠5`);
    if (res.hudItems < 80) fails.push(`HUD 资产行 ${res.hudItems}<80`);
    if (res.hudRailW !== 236) fails.push(`HUD 左栏 ${res.hudRailW}≠236`);
    if (res.hudPropsW !== 286) fails.push(`HUD 右栏 ${res.hudPropsW}≠286`);
    if (res.hudPreviewW !== 364) fails.push(`HUD 预览宽 ${res.hudPreviewW}≠364`);
    if (res.hudCanvasH < 300) fails.push(`HUD 画布高 ${res.hudCanvasH}<300`);
    if (res.hudExports !== 4) fails.push(`HUD 导出按钮 ${res.hudExports}≠4`);
    if (res.hudSliders !== 7) fails.push(`HUD 组合滑杆 ${res.hudSliders}≠7`);
    if (!res.hudStatus || res.hudStatus.w !== 182 || res.hudStatus.h !== 52) fails.push(`HUD 状态条画布 ${res.hudStatus?.w}×${res.hudStatus?.h}≠182×52`);
    else if (res.hudStatus.px < 1200) fails.push(`HUD 状态条有效像素 ${res.hudStatus.px}<1200`);
    if (res.hudStatusEffects !== 5) fails.push(`HUD 心形变体 ${res.hudStatusEffects}≠5`);
    const hudCrop = await page.evaluate(async () => {
      const ok = window.__hudStudio?.select('mccs:gui/container/inventory');
      await new Promise((r) => setTimeout(r, 350));
      return { ok, slots: window.__hudStudio?.slots(), w: Math.round(document.querySelector('.hud-shot')?.getBoundingClientRect().width || 0) };
    });
    if (!hudCrop.ok) fails.push('HUD 槽位用例选不中 inventory');
    if (hudCrop.slots !== 46) fails.push(`HUD inventory 槽位 ${hudCrop.slots}≠46`);
    if (hudCrop.w !== 352) fails.push(`HUD 裁切宽 ${hudCrop.w}≠352`);
    const hudChest = await page.evaluate(async () => {
      const ok = window.__hudStudio?.select('mccs:gui/container/generic_54');
      await new Promise((r) => setTimeout(r, 120));
      return { ok, slots: window.__hudStudio?.slots(), h: Math.round(document.querySelector('.hud-shot')?.getBoundingClientRect().height || 0) };
    });
    if (!hudChest.ok) fails.push('HUD 槽位用例选不中 generic_54');
    if (hudChest.slots !== 90) fails.push(`HUD generic_54 槽位 ${hudChest.slots}≠90`);
    if (hudChest.h !== 444) fails.push(`HUD generic_54 裁切高 ${hudChest.h}≠444`);
    const hudScreens = await page.evaluate(async () => {
      const cases = [
        ['mccs:gui/container/hopper', 41, 176, 133],
        ['mccs:gui/container/beacon', 37, 230, 219],
        ['mccs:gui/container/villager', 39, 276, 166],
        ['mccs:gui/container/blast_furnace', 39, 176, 166],
        ['mccs:gui/container/shulker_box', 63, 176, 167],
        ['mccs:gui/container/horse', 53, 176, 166],
        ['mccs:gui/container/nautilus', 38, 176, 166],
      ];
      const out = [];
      for (const [id, n, w, h] of cases) {
        const ok = window.__hudStudio?.select(id);
        await new Promise((r) => setTimeout(r, 120));
        out.push({ id, ok, n, w, h, got: window.__hudStudio?.layout() });
      }
      return out;
    });
    for (const c of hudScreens) {
      if (!c.ok) { fails.push(`HUD 容器用例选不中 ${c.id}`); continue; }
      if (c.got?.slots !== c.n) fails.push(`HUD ${c.id} 槽位 ${c.got?.slots}≠${c.n}`);
      if (c.got?.w !== c.w || c.got?.h !== c.h) fails.push(`HUD ${c.id} 尺寸 ${c.got?.w}×${c.got?.h}≠${c.w}×${c.h}`);
    }
    const hudLayoutPick = await page.evaluate(async () => {
      const out = {};
      window.__hudStudio?.select('mccs:gui/container/generic_54');
      await new Promise((r) => setTimeout(r, 120));
      out.chest3 = window.__hudStudio?.selectLayout('chest_3');
      await new Promise((r) => setTimeout(r, 120));
      out.chest3Layout = window.__hudStudio?.layout();
      window.__hudStudio?.select('mccs:gui/container/dispenser');
      await new Promise((r) => setTimeout(r, 120));
      out.dropper = window.__hudStudio?.selectLayout('dropper');
      await new Promise((r) => setTimeout(r, 120));
      out.dropperLayout = window.__hudStudio?.layout();
      return out;
    });
    if (!hudLayoutPick.chest3) fails.push('HUD 布局选择器选不中 chest_3');
    if (hudLayoutPick.chest3Layout?.slots !== 63) fails.push(`HUD chest_3 槽位 ${hudLayoutPick.chest3Layout?.slots}≠63`);
    if (hudLayoutPick.chest3Layout?.h !== 168) fails.push(`HUD chest_3 高 ${hudLayoutPick.chest3Layout?.h}≠168`);
    if (!hudLayoutPick.dropper) fails.push('HUD 布局选择器选不中 dropper');
    if (hudLayoutPick.dropperLayout?.slots !== 45) fails.push(`HUD dropper 槽位 ${hudLayoutPick.dropperLayout?.slots}≠45`);
    const hudContainerState = await page.evaluate(async () => {
      const out = {};
      window.__hudStudio?.select('mccs:gui/container/furnace');
      await new Promise((r) => setTimeout(r, 220));
      out.furnace = {
        state: window.__hudStudio?.containerState?.(),
        lit: document.querySelector('.hud-progress-lit img')?.naturalWidth || 0,
        burn: document.querySelector('.hud-progress-burn img')?.naturalWidth || 0,
        section: !!document.querySelector('.hud-container-fields'),
      };
      window.__hudStudio?.select('mccs:gui/container/horse');
      await new Promise((r) => setTimeout(r, 220));
      out.horse5 = window.__hudStudio?.slots();
      const range = document.querySelector('.hud-container-fields input[type=range]');
      if (range) {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        set.call(range, '0');
        range.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 220));
      }
      out.horse0 = window.__hudStudio?.slots();
      out.storage = window.__hudStudio?.containerState?.().storageColumns;
      return out;
    });
    if (!hudContainerState.furnace.section) fails.push('HUD 容器状态控件没挂上');
    if (hudContainerState.furnace.lit !== 14) fails.push(`HUD 火焰 sprite ${hudContainerState.furnace.lit}≠14`);
    if (hudContainerState.furnace.burn !== 24) fails.push(`HUD 烧炼 sprite ${hudContainerState.furnace.burn}≠24`);
    if (hudContainerState.horse5 !== 53) fails.push(`HUD 马 5 列槽位 ${hudContainerState.horse5}≠53`);
    if (hudContainerState.horse0 !== 38) fails.push(`HUD 马 0 列槽位 ${hudContainerState.horse0}≠38`);
    if (hudContainerState.storage !== 0) fails.push(`HUD 储物列 ${hudContainerState.storage}≠0`);

    const hudWidget = await page.evaluate(async () => {
      const ok = window.__hudStudio?.select('minecraft:widget/button');
      await new Promise((r) => setTimeout(r, 1000));
      const cv = document.querySelector('.hud-widget-canvas');
      if (!cv) return { ok, exists: false };
      const g = cv.getContext('2d');
      const d = g ? g.getImageData(0, 0, cv.width, cv.height).data : [];
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
      return { ok, exists: true, w: cv.width, h: cv.height, painted: n, state: window.__hudStudio?.widgetState?.() };
    });
    if (!hudWidget.exists) fails.push('HUD 控件预览没挂上');
    else if (hudWidget.w !== 640 || hudWidget.h !== 480) fails.push(`HUD 控件预览 ${hudWidget.w}×${hudWidget.h}≠640×480`);
    else if (hudWidget.painted < 1000) fails.push(`HUD 控件预览像素 ${hudWidget.painted}<1000`);

    const hudNine = await page.evaluate(async () => {
      const ok = window.__hudStudio?.select('minecraft:widget/button');
      await new Promise((r) => setTimeout(r, 450));
      const cv = document.querySelector('.hud-nine');
      if (!cv) return { ok, exists: false };
      const g = cv.getContext('2d');
      const d = g ? g.getImageData(0, 0, cv.width, cv.height).data : [];
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
      return { ok, exists: true, w: cv.width, h: cv.height, painted: n };
    });
    if (!hudNine.exists) fails.push('HUD 九宫格画布没挂上');
    else if (hudNine.w !== 280 || hudNine.h !== 76) fails.push(`HUD 九宫格画布 ${hudNine.w}×${hudNine.h}≠280×76`);
    else if (hudNine.painted < 1000) fails.push(`HUD 九宫格像素 ${hudNine.painted}<1000`);

    /* 资源包导出走真实 fetch：选中 hotbar 应能读 PNG 并打出一个 zip */
    const hudPack = await page.evaluate(async () => {
      try {
        const out = await window.__hudStudio?.exportSelected?.();
        return out ? { ok: true, ...out } : { ok: false, why: 'no hook' };
      } catch (e) { return { ok: false, why: String(e?.message || e) }; }
    });
    if (!hudPack.ok) fails.push(`HUD 资源包导出失败：${hudPack.why}`);
    else if (hudPack.count !== 1 || hudPack.bytes < 200) fails.push(`HUD 资源包 ${hudPack.count} 项 / ${hudPack.bytes}B 太小`);

    /* 动画资产不再只看首帧：canvas 高度应是单帧高，且循环播放 */
    const hudAnim = await page.evaluate(async () => {
      const ok = window.__hudStudio?.select('minecraft:hud/locator_bar_arrow_down');
      await new Promise((r) => setTimeout(r, 350));
      const cv = document.querySelector('.hud-anim');
      return { ok, exists: !!cv, w: cv?.width || 0, h: cv?.height || 0 };
    });
    if (!hudAnim.ok || !hudAnim.exists) fails.push('HUD 动画预览没挂上');
    else if (hudAnim.w !== 28 || hudAnim.h !== 20) fails.push(`HUD 动画画布 ${hudAnim.w}×${hudAnim.h}≠28×20`);

    /* 上游新增的 41 个状态效果图标要进同一个浏览器，不另开孤岛页 */
    const hudEffect = await page.evaluate(async () => {
      const cat = [...document.querySelectorAll('.hud-cat')].find((b) => b.textContent.includes('效果'));
      cat?.click();
      await new Promise((r) => setTimeout(r, 300));
      const count = document.querySelectorAll('.hud-item').length;
      const ok = window.__hudStudio?.select('minecraft:mob_effect/speed');
      await new Promise((r) => setTimeout(r, 300));
      const img = document.querySelector('.hud-preview img');
      return { ok, count, sel: window.__hudStudio?.selected(), w: img?.naturalWidth || 0, h: img?.naturalHeight || 0 };
    });
    if (!hudEffect.ok) fails.push('HUD 效果分类选不中 speed');
    else if (hudEffect.count < 40) fails.push(`HUD 效果图标 ${hudEffect.count}<40`);
    else if (hudEffect.w !== 18 || hudEffect.h !== 18) fails.push(`HUD 效果预览 ${hudEffect.w}×${hudEffect.h}≠18×18`);

    /* 全屏叠层：四个开关 + 真实 sprite 版式，关掉 Toast 必须立刻消失 */
    const hudOverlay = await page.evaluate(async () => {
      await new Promise((r) => setTimeout(r, 300));
      const toggles = [...document.querySelectorAll('.hud-ov-toggle')];
      const demo = !!document.querySelector('.hud-overlay-demo');
      const boss = document.querySelector('.hud-ov-boss-bar > img')?.naturalWidth || 0;
      const toast = document.querySelector('.hud-ov-toast-bg')?.naturalWidth || 0;
      const fx = document.querySelector('.hud-ov-effect-icon')?.naturalWidth || 0;
      const toastBtn = toggles.find((b) => b.textContent.includes('Toast'));
      toastBtn?.click();
      await new Promise((r) => setTimeout(r, 200));
      const toastOff = !document.querySelector('.hud-ov-toast');
      toastBtn?.click();
      for (const name of ['工具提示', '玩家列表', '跳跃条', '旁观者']) {
        [...document.querySelectorAll('.hud-ov-toggle')].find((b) => b.textContent.includes(name))?.click();
      }
      await new Promise((r) => setTimeout(r, 800));
      const tipCanvas = document.querySelector('.hud-ov-tooltip-canvas');
      const tooltip = { w: tipCanvas?.width || 0, h: tipCanvas?.height || 0, kind: '' };
      const kindSelect = document.querySelector('.hud-ov-tooltip-kind');
      const kindSet = window.__hudStudio?.setTooltipKind?.('enchanted') === true;
      await new Promise((r) => setTimeout(r, 700));
      tooltip.kind = window.__hudStudio?.overlayState?.().tooltipKind || '';
      const enchanted = !!document.querySelector('.hud-ov-enchanted-canvas');
      const activeBtn = [...document.querySelectorAll('.hud-ov-toggle')].find((b) => b.textContent.includes('活跃玩家'));
      activeBtn?.click();
      await new Promise((r) => setTimeout(r, 1200));
      const activeCanvas = document.querySelector('.hud-ov-activeplayers-canvas');
      const active = { w: activeCanvas?.width || 0, h: activeCanvas?.height || 0, on: window.__hudStudio?.overlayState?.().active === true };
      const bundleBtn = [...document.querySelectorAll('.hud-ov-toggle')].find((b) => b.textContent.includes('收纳袋'));
      bundleBtn?.click();
      await new Promise((r) => setTimeout(r, 1600));
      const bundleCanvas = document.querySelector('.hud-ov-bundle-canvas');
      const bundle = { w: bundleCanvas?.width || 0, h: bundleCanvas?.height || 0, state: document.querySelector('.hud-ov-bundle-state')?.textContent || '' };
      bundleBtn?.click();
      await new Promise((r) => setTimeout(r, 200));
      const h42 = {
        players: document.querySelectorAll('.hud-ov-player').length,
        hearts: document.querySelectorAll('.hud-ov-hp img').length,
        heartW: document.querySelector('.hud-ov-hp img')?.naturalWidth || 0,
        jump: document.querySelector('.hud-ov-jump > img')?.naturalWidth || 0,
        spectator: document.querySelector('.hud-ov-sp-hotbar')?.naturalWidth || 0,
      };
      return { toggles: toggles.length, demo, boss, toast, fx, toastOff, h42, tooltip, kindSet, kindValue: kindSelect?.value || '', enchanted, active, bundle };
    });
    if (hudOverlay.toggles !== 10) fails.push(`HUD 叠层开关 ${hudOverlay.toggles}≠10`);
    if (!hudOverlay.demo) fails.push('HUD 叠层预览没挂上');
    if (hudOverlay.boss !== 182) fails.push(`Boss 条宽 ${hudOverlay.boss}≠182`);
    if (hudOverlay.toast !== 160) fails.push(`Toast 宽 ${hudOverlay.toast}≠160`);
    if (hudOverlay.fx !== 18) fails.push(`效果图标 ${hudOverlay.fx}≠18`);
    if (!hudOverlay.toastOff) fails.push('HUD Toast 开关没生效');
    if (!hudOverlay.kindSet) fails.push('HUD 工具提示样式钩子不可用');
    if (hudOverlay.kindValue !== 'enchanted') fails.push(`HUD 工具提示下拉 ${hudOverlay.kindValue}≠enchanted`);
    if (hudOverlay.tooltip.kind !== 'enchanted') fails.push(`HUD 工具提示样式 ${hudOverlay.tooltip.kind}≠enchanted`);
    if (hudOverlay.tooltip.w < 80 || hudOverlay.tooltip.h < 40) fails.push(`HUD 附魔工具提示裁切 ${hudOverlay.tooltip.w}×${hudOverlay.tooltip.h} 过小`);
    if (!hudOverlay.enchanted) fails.push('HUD 附魔文本预览没切过去');
    if (hudOverlay.active.w < 60 || hudOverlay.active.h < 30) fails.push(`HUD 活跃玩家画布 ${hudOverlay.active.w}×${hudOverlay.active.h} 过小`);
    if (!hudOverlay.active.on) fails.push('HUD 活跃玩家开关没生效');
    if (hudOverlay.h42.players !== 3) fails.push(`HUD 玩家列表 ${hudOverlay.h42.players}≠3`);
    if (hudOverlay.h42.hearts !== 30) fails.push(`HUD 玩家列表心形 ${hudOverlay.h42.hearts}≠30`);
    if (hudOverlay.h42.heartW !== 9) fails.push(`HUD 玩家列表心形宽 ${hudOverlay.h42.heartW}≠9`);
    if (hudOverlay.h42.jump !== 182) fails.push(`HUD 跳跃条宽 ${hudOverlay.h42.jump}≠182`);
    if (hudOverlay.h42.spectator !== 182) fails.push(`HUD 旁观者快捷栏 ${hudOverlay.h42.spectator}≠182`);
    if (hudOverlay.bundle.w !== 120 || hudOverlay.bundle.h !== 117) fails.push(`HUD 收纳袋画布 ${hudOverlay.bundle.w}×${hudOverlay.bundle.h}≠120×117`);
    if (hudOverlay.bundle.state) fails.push(`HUD 收纳袋状态 ${hudOverlay.bundle.state}`);

    /* 创造物品栏：真实 14 tab / 54 槽 / 拖放进快捷栏；拖完关掉弹层 */
    const creative = await page.evaluate(async () => {
      document.querySelector('.hud-creative-open')?.click();
      await new Promise((r) => setTimeout(r, 1800));
      const tabs = document.querySelectorAll('.hud-creative-tab').length;
      const slots = document.querySelectorAll('.hud-creative-slot').length;
      const before = window.__hudCreative?.hotbar?.[8] || null;
      const src = document.querySelector('.hud-creative-slot[data-slot="creative.0.0"] .hud-creative-drag');
      const dst = document.querySelector('.hud-creative-slot[data-slot="hotbar.8"]');
      let after = before;
      if (src && dst) {
        const dt = new DataTransfer();
        src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        await new Promise((r) => setTimeout(r, 120));
        dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
        dst.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
        await new Promise((r) => setTimeout(r, 200));
        after = window.__hudCreative?.hotbar?.[8] || null;
      }
      const wasOpen = !!document.querySelector('.hud-creative-modal');
      document.querySelector('.hud-creative-tab[title="Inventory"]')?.click();
      await new Promise((r) => setTimeout(r, 350));
      const invSlots = document.querySelectorAll('.hud-creative-slot').length;
      const skinW = document.querySelector('.hud-creative-skin')?.width || 0;
      document.querySelector('.hud-creative-x')?.click();
      await new Promise((r) => setTimeout(r, 200));
      return { tabs, slots, before, after, wasOpen, invSlots, skinW, closed: !document.querySelector('.hud-creative-modal') };
    });
    if (!creative.wasOpen) fails.push('HUD 创造物品栏没打开');
    if (creative.tabs !== 14) fails.push(`创造物品栏 tab ${creative.tabs}≠14`);
    if (creative.slots !== 54) fails.push(`创造物品栏槽位 ${creative.slots}≠54`);
    if (!creative.before || creative.after === creative.before) fails.push(`创造物品栏拖动没改快捷栏 ${creative.before}->${creative.after}`);
    if (creative.invSlots !== 41) fails.push(`创造物品栏 Inventory tab ${creative.invSlots}≠41`);
    if (creative.skinW !== 50) fails.push('Inventory tab 缺玩家皮肤预览');
    if (!creative.closed) fails.push('HUD 创造物品栏没关闭');
    await page.evaluate(() => window.__hudStudio?.select('minecraft:hud/hotbar'));
  }
  if (c.ws === '世界') {
    if (!res.worldScene) fails.push('WorldScene 没挂上');
    if (res.worldRailW !== 252) fails.push(`世界右栏 ${res.worldRailW}≠252`);
    if (res.worldViewW < 600) fails.push(`世界舞台宽 ${res.worldViewW}<600`);
    if (!(res.worldViewW + res.worldRailW >= res.worldHostW * 0.95)) fails.push(`世界视口 ${res.worldViewW}+${res.worldRailW}/${res.worldHostW} 没铺满`);
    if (res.worldSections !== 8) fails.push(`世界工具区 ${res.worldSections}≠8`);
    if (res.worldBackend !== 'webgl2' && res.worldBackend !== 'webgpu') fails.push(`世界后端 ${res.worldBackend} 未就绪`);
    if (res.worldLegacy) fails.push('世界页仍挂着旧 WorldApp 入口（已停止支持）');
    if (!res.worldVideoInput || !res.worldVoiceInput) fails.push('世界动作区缺视频/语音入口');
    if (!res.worldActionSection) fails.push('世界动作区没挂上');

    /* 原生操控：载入世界后进入 play，控制器要真的挂上并推动角色；退出后要清理 */
    await page.evaluate(() => {
      if (!window.__worldNative?.().stats) {
        [...document.querySelectorAll('.wn-btn')].find((b) => b.textContent.includes('载入世界'))?.click();
      }
    });
    await page.waitForFunction('window.__worldNative && window.__worldNative().stats', { timeout: 120000 });
    const play = await page.evaluate(async () => {
      const btn = document.querySelector('.wn-play-btn');
      if (!btn || btn.disabled) return { ok: false };
      btn.click();
      await new Promise((r) => setTimeout(r, 700));
      const pad = window.__wnPad;
      const a = pad?.body?.pos?.slice?.() || null;
      /* E 打开统一外壳内的背包屏；打开时控制器暂停，Esc 关闭后恢复 */
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', bubbles: true }));
      await new Promise((r) => setTimeout(r, 900));
      const invOpen = !!document.querySelector('.wn-stage .inv-overlay');
      const invCanvas = !!document.querySelector('.wn-stage .inv-canvas');
      const paused = !!pad?.paused;
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
      await new Promise((r) => setTimeout(r, 350));
      const invClosed = !document.querySelector('.wn-stage .inv-overlay') && !pad?.paused;
      pad?.setKey('KeyW', true);
      await new Promise((r) => setTimeout(r, 420));
      pad?.setKey('KeyW', false);
      const b = pad?.body?.pos?.slice?.() || null;
      const state = {
        ok: true, play: window.__worldNative?.().play, pad: !!pad,
        slots: document.querySelectorAll('.wn-stage .hb-slot').length,
        cross: !!document.querySelector('.wn-crosshair'),
        moved: a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0,
        invOpen, invCanvas, invPaused: paused, invClosed,
      };
      btn.click();
      await new Promise((r) => setTimeout(r, 250));
      return { ...state, disposed: !window.__wnPad, off: window.__worldNative?.().play };
    });
    if (!play.ok) fails.push('世界操控按钮不可用');
    else {
      if (!play.play || !play.pad) fails.push(`世界操控未挂控制器 play=${play.play} pad=${play.pad}`);
      if (play.slots !== 9) fails.push(`操控快捷栏 ${play.slots}≠9`);
      if (!play.cross) fails.push('操控准星没挂上');
      if (play.moved < 0.2) fails.push(`W 键位移 ${play.moved.toFixed(2)}<0.2`);
      if (!play.invOpen || !play.invCanvas) fails.push(`世界背包屏未打开 open=${play.invOpen} canvas=${play.invCanvas}`);
      if (!play.invPaused || !play.invClosed) fails.push(`世界背包暂停/关闭失败 paused=${play.invPaused} closed=${play.invClosed}`);
      if (!play.disposed || play.off) fails.push(`退出操控未清理 pad=${play.disposed} off=${play.off}`);
    }
    writeTestWav('out/test-voice.wav');
    const voiceInput = await page.$('.wn-file input[accept="audio/*"]');
    if (voiceInput) {
      await voiceInput.uploadFile(path.resolve('out/test-voice.wav'));
      await new Promise((r) => setTimeout(r, 700));
      const voiceState = await page.evaluate(() => window.__worldNative?.().voice || null);
      if (!voiceState || voiceState.n < 3) fails.push(`语音解码音节 ${voiceState?.n ?? 0}<3`);
      const speakOn = await page.evaluate(() => {
        const sec = [...document.querySelectorAll('.wn-sec')].find((s) => s.querySelector('h4')?.textContent.includes('动作'));
        const box = sec?.querySelector('.wn-check input');
        box?.click();
        return !!box?.checked;
      });
      if (!speakOn) fails.push('语音驱动开关点不亮');
    }

    /* BVH 导入：原生动作区要能接世界页同一套 parse/retarget，不是只能去旧页 */
    const bvhInput = await page.$('input[accept=".bvh,text/plain"]');
    if (!bvhInput) {
      fails.push('世界动作区缺 BVH 入口');
    } else {
      await bvhInput.uploadFile(path.resolve('scripts/fixtures/wave.bvh'));
      await new Promise((r) => setTimeout(r, 1400));
      const bvh = await page.evaluate(() => {
        const w = window.__worldNative?.();
        return { open: !!w?.trackOpen, keys: w?.trackData?.keys?.length || 0, name: w?.trackData?.name || '' };
      });
      if (!bvh.open || bvh.keys < 2) fails.push(`BVH 轨道 ${bvh.keys} 帧 / open=${bvh.open}`);
    }

    /* 动作轨道：视频追踪的曲线要能在世界页直接打开、选通道、拖播放头和播放 */
    await page.evaluate(() => {
      const keys = [
        { t: 0, pose: { body: { ty: 0 }, head: { rx: 0, ry: 0 }, rarm: { rx: 0.8 }, larm: { rx: -0.7 } }, face: { gaze: { x: 0, y: 0 }, blinkL: 0.1 } },
        { t: 0.5, pose: { body: { ty: 0.12 }, head: { rx: 0.18, ry: 0.35 }, rarm: { rx: 1.25 }, larm: { rx: -0.4 } }, face: { gaze: { x: 0.4, y: 0.15 }, blinkL: 0.8 } },
        { t: 1, pose: { body: { ty: 0 }, head: { rx: 0, ry: 0 }, rarm: { rx: 0.8 }, larm: { rx: -0.7 } }, face: { gaze: { x: 0, y: 0 }, blinkL: 0.1 } },
      ];
      window.__worldNative?.().setTrack({ id: 'assert', name: 'assert_track', duration: 1, loop: true, keys });
    });
    await new Promise((r) => setTimeout(r, 350));
    const wt = await page.evaluate(() => {
      const panel = document.querySelector('.wt');
      const box = panel?.getBoundingClientRect();
      const status = document.querySelector('.statusbar')?.getBoundingClientRect();
      const canvas = document.querySelector('.wt-curve canvas');
      const scrub = document.querySelector('.wt-scrub input');
      const chans = [...document.querySelectorAll('.wt-ch')];
      return {
        open: !!panel,
        h: box ? Math.round(box.height) : 0,
        bottom: box ? Math.round(box.bottom) : 0,
        statusTop: status ? Math.round(status.top) : 0,
        channels: chans.length,
        first: chans[0]?.textContent.trim() || '',
        canvasW: canvas ? Math.round(canvas.getBoundingClientRect().width) : 0,
        canvasH: canvas ? Math.round(canvas.getBoundingClientRect().height) : 0,
        scrubW: scrub ? Math.round(scrub.getBoundingClientRect().width) : 0,
        title: document.querySelector('.wt-hd')?.textContent || '',
        state: window.__worldNative?.().trackOpen,
      };
    });
    if (!wt.open || !wt.state) fails.push('世界动作轨道没打开');
    if (wt.channels < 6) fails.push(`轨道通道 ${wt.channels}<6`);
    if (wt.canvasW < 300 || wt.canvasH < 80) fails.push(`轨道曲线 ${wt.canvasW}×${wt.canvasH} 太小`);
    if (wt.scrubW < 200) fails.push(`轨道播放头宽 ${wt.scrubW}<200`);
    if (wt.h < 170) fails.push(`轨道面板高 ${wt.h}<170`);
    if (wt.bottom > wt.statusTop + 1) fails.push(`轨道面板 ${wt.bottom} 压到状态栏 ${wt.statusTop}`);
    if (!wt.title.includes('assert_track')) fails.push('轨道头没有显示轨道名');
    await page.evaluate(() => document.querySelectorAll('.wt-ch')[1]?.click());
    await new Promise((r) => setTimeout(r, 120));
    const chSel = await page.evaluate(() => document.querySelector('.wt-ch.on')?.title || '');
    if (!chSel) fails.push('轨道通道点不亮');
    await page.evaluate(() => {
      const i = document.querySelector('.wt-scrub input');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(i, '0.5'); i.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await new Promise((r) => setTimeout(r, 160));
    const seekT = await page.evaluate(() => window.__worldNative?.().time ?? -1);
    if (Math.abs(seekT - 0.5) > 0.06) fails.push(`轨道 scrub ${seekT.toFixed(2)}≠0.50`);
    await page.evaluate(() => document.querySelector('.wt-hd button[title^="播放"]')?.click());
    await new Promise((r) => setTimeout(r, 180));
    const playOn = await page.evaluate(() => window.__worldNative?.().playing);
    if (!playOn) fails.push('轨道播放按钮没启动');
    await page.evaluate(() => document.querySelector('.wt-hd button[title^="暂停"]')?.click());
    await new Promise((r) => setTimeout(r, 120));
  }

  rows.push({ ws: c.ws, fails });
  await page.screenshot({ path: `out/ws-${c.ws}.png` });
}

/* 状态栏性能面板：点开要有曲线、要有分位数字，Esc 要能收掉 */
await page.evaluate(() => window.__ws('动画'));
await new Promise((r) => setTimeout(r, 700));
await page.evaluate(() => document.querySelector('.status-perf')?.click());
await new Promise((r) => setTimeout(r, 900));
const perf = await page.evaluate(() => {
  const host = document.querySelector('.perf-pop');
  const line = document.querySelector('.perf-spark .perf-line');
  const box = host ? host.closest('.pop').getBoundingClientRect() : null;
  return {
    open: !!host,
    dLen: (line?.getAttribute('d') || '').length,
    w: box ? Math.round(box.width) : 0,
    meta: (document.querySelector('.perf-meta')?.innerText || '').replace(/\s+/g, ' ').trim(),
  };
});
await page.keyboard.press('Escape');
await new Promise((r) => setTimeout(r, 200));
const perfClosed = await page.evaluate(() => !document.querySelector('.perf-pop'));
const perfFails = [];
if (!perf.open) perfFails.push('性能面板没打开');
if (perf.dLen < 80) perfFails.push(`曲线路径 ${perf.dLen}<80`);
if (perf.w !== 264) perfFails.push(`面板宽 ${perf.w}≠264`);
if (!/P50/.test(perf.meta) || !/P95/.test(perf.meta)) perfFails.push('分位数字缺失');
if (!perfClosed) perfFails.push('Esc 没关掉');
rows.push({ ws: '性能', fails: perfFails });

/* 操作表：新加项必须都在表里，且菜单得真的能打开（顶栏 overflow 裁掉菜单的坑） */
const ops = await page.evaluate(() => window.__ops());
const opIds = new Set();
const opFails = [];
let dup = 0;
for (const o of ops) {
  if (opIds.has(o.id)) dup++;
  opIds.add(o.id);
  if (!o.label) opFails.push(`${o.id} 无标题`);
}
if (dup) opFails.push(`重复 id ${dup} 个`);
if (ops.length < 40) opFails.push(`操作数 ${ops.length}<40`);
if (!opIds.has('edit.undo') || !opIds.has('edit.redo')) opFails.push('编辑菜单缺少撤销/重做');
const undoOp = ops.find((o) => o.id === 'edit.undo');
if (undoOp && undoOp.key !== 'Ctrl+Z') opFails.push('撤销操作缺少 Ctrl+Z');
const MENUS = ['文件', '编辑', '视图', '渲染', '动画', '物品', '帮助', '选择', '添加'];
const stray = ops.filter((o) => !MENUS.includes(o.menu));
if (stray.length) opFails.push(`未知菜单 ${stray.slice(0, 2).map((o) => o.menu).join('/')}`);

/* 顶栏「视图」：高度要完整、中心点命中菜单本身 */
await page.evaluate(() => window.__ws('动画'));
await new Promise((r) => setTimeout(r, 600));
await page.click('[data-menu="视图"]');
await new Promise((r) => setTimeout(r, 400));
const menu = await page.evaluate(() => {
  const pop = document.querySelector('.pop');
  if (!pop) return { open: false };
  const r = pop.getBoundingClientRect();
  const el = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(50, r.height / 2));
  return { open: true, h: Math.round(r.height), inside: !!el?.closest('.pop'), text: (el?.textContent || '').slice(0, 16) };
});
if (!menu.open) opFails.push('视图菜单没打开');
else {
  if (menu.h < 300) opFails.push(`视图菜单高 ${menu.h}<300（被裁？）`);
  if (!menu.inside) opFails.push(`菜单被遮挡（命中「${menu.text}」）`);
}
await page.keyboard.press('Escape');
await new Promise((r) => setTimeout(r, 200));

/* 勾选项要真的改状态：相机遮幅 1 → 0 → 1 */
const frameCount = () => page.evaluate(() => document.querySelectorAll('.vp-frame').length);
const fBefore = await frameCount();
await page.evaluate(() => window.__op('view.o.frame'));
await new Promise((r) => setTimeout(r, 200));
const fOff = await frameCount();
await page.evaluate(() => window.__op('view.o.frame'));
await new Promise((r) => setTimeout(r, 200));
const fBack = await frameCount();
if (!(fBefore === 1 && fOff === 0 && fBack === 1)) opFails.push(`遮幅开关 ${fBefore}/${fOff}/${fBack}≠1/0/1`);

/* 大纲漏斗：相机/物体过滤要真的移除行，而不是把行调暗 */
const olFails = [];
const olNames = () => page.evaluate(() => [...document.querySelectorAll('.ol-row .nm')].map((x) => x.textContent));
const olBefore = await olNames();
await page.evaluate(() => document.querySelector('button[title="只显示相机"]')?.click());
await new Promise((r) => setTimeout(r, 250));
const olCam = await olNames();
if (!olCam.includes('相机')) olFails.push('大纲相机过滤后没有相机行');
if (olCam.includes('角色') || olCam.includes('太阳')) olFails.push(`大纲相机过滤后仍露其他物体（${olCam.join('/')}）`);
await page.evaluate(() => document.querySelector('button[title="只显示相机"]')?.click());
await new Promise((r) => setTimeout(r, 250));
const olObjOn = await page.evaluate(() => { const b = document.querySelector('button[title="只显示物体"]'); b?.click(); return !!b; });
await new Promise((r) => setTimeout(r, 250));
const olObj = await olNames();
if (olObj.some((n) => /^r\./.test(n))) olFails.push(`大纲物体过滤后仍露区块（${olObj.join('/')}）`);
await page.evaluate(() => document.querySelector('button[title="只显示物体"]')?.click());
await new Promise((r) => setTimeout(r, 250));
const olBack = await olNames();
if (olBack.length !== olBefore.length) olFails.push(`大纲过滤复位 ${olBack.length}≠${olBefore.length}`);
if (!olObjOn) olFails.push('大纲物体过滤按钮没找到');
rows.push({ ws: '大纲过滤', fails: olFails });

/* F3：搜「遮幅」应唯一命中并被高亮，回车执行；再打开时「最近」里排第一 */
await page.keyboard.press('F3');
await new Promise((r) => setTimeout(r, 300));
await page.keyboard.type('遮幅', { delay: 40 });
await new Promise((r) => setTimeout(r, 300));
const hit = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.sr')];
  return {
    n: rows.length,
    text: rows[0]?.innerText.replace(/\s+/g, ' ').trim() || '',
    mark: rows[0]?.querySelector('mark')?.textContent || '',
    icon: !!rows[0]?.querySelector('.ico svg'),
    foot: !!document.querySelector('.search-foot'),
  };
});
if (hit.n !== 1) opFails.push(`搜「遮幅」命中 ${hit.n} 项≠1`);
if (!hit.text.includes('相机遮幅')) opFails.push(`首项不是相机遮幅（${hit.text}）`);
if (hit.mark !== '遮幅') opFails.push(`高亮「${hit.mark}」≠遮幅`);
if (!hit.icon) opFails.push('F3 结果行没有 Lucide 类别图标');
if (!hit.foot) opFails.push('F3 搜索框没有键盘提示栏');
await page.keyboard.press('Enter');
await new Promise((r) => setTimeout(r, 300));
const fSearchOff = await frameCount();
if (fSearchOff !== 0) opFails.push(`回车没执行（遮幅 ${fSearchOff}≠0）`);

await page.keyboard.press('F3');
await new Promise((r) => setTimeout(r, 300));
const recent = await page.evaluate(() => {
  const sg = [...document.querySelectorAll('.sg')].map((x) => x.textContent);
  const first = document.querySelector('.sr')?.innerText.replace(/\s+/g, ' ').trim() || '';
  return { sg, first };
});
if (recent.sg[0] !== '最近') opFails.push(`首组是「${recent.sg[0]}」≠最近`);
if (!recent.first.includes('相机遮幅')) opFails.push(`最近首项是「${recent.first}」`);
await page.keyboard.press('Escape');
await new Promise((r) => setTimeout(r, 200));
await page.evaluate(() => window.__op('view.o.frame'));
await new Promise((r) => setTimeout(r, 200));
if ((await frameCount()) !== 1) opFails.push('遮幅没恢复');
rows.push({ ws: '操作表', fails: opFails });

/* 动作轨道：外壳里的“动作预览”面板能复制内置动作、长出可编辑的骨骼树 */
const animFails = [];
await page.evaluate(() => window.__ws('动画'));
await new Promise((r) => setTimeout(r, 1200));
await page.click('button[title="物体"]');
await new Promise((r) => setTimeout(r, 500));
const animPicked = await page.evaluate(() => {
  const sel = [...document.querySelectorAll('.props select')].find((s) => [...s.options].some((o) => o.value === 'wave'));
  if (!sel) return false;
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(sel, 'wave'); sel.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
});
await new Promise((r) => setTimeout(r, 700));
const animCopied = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('复制为可编辑'));
  if (!btn || btn.disabled) return false;
  btn.click(); return true;
});
await new Promise((r) => setTimeout(r, 800));
const animUi = await page.evaluate(() => ({
  bones: !!document.querySelector('.anim-bones'),
  groups: document.querySelectorAll('.bone-group').length,
  face: !!document.querySelector('.anim-face'),
  faceRows: document.querySelectorAll('.anim-face .row').length,
  curve: !!document.querySelector('.curve'),
  curveHead: !!document.querySelector('.curve-head .curve-ico'),
  curveHint: !!document.querySelector('.curve-hint'),
  curveKeys: window.__curve?.()?.keys?.length ?? -1,
  text: document.querySelector('.props')?.innerText || '',
  keys: window.__animKeyCount?.(),
  dragHint: [...document.querySelectorAll('.tl-lane .key')].some((k) => (k.title || '').includes('左右拖改时间')),
  curveZoomHint: (document.querySelector('.curve-hint .curve-zoom')?.textContent || '').includes('滚轮缩放'),
  copyPasteButtons: [...document.querySelectorAll('.props button')].filter((b) => /复制帧|粘贴帧/.test(b.textContent)).length,
  curveZoomBox: (() => {
    const z = document.querySelector('.curve-hint .curve-zoom');
    const h = document.querySelector('.curve-hint');
    if (!z || !h) return null;
    const zr = z.getBoundingClientRect(), hr = h.getBoundingClientRect();
    return { x: zr.x, right: zr.right, hx: hr.x, hright: hr.right, w: zr.width, h: hr.width };
  })(),
}));
if (!animPicked) animFails.push('动作预览里没有“挥手”');
if (!animCopied) animFails.push('复制为可编辑按钮没启用');
if (!animUi.bones) animFails.push('动作轨道没有骨骼树');
if (!animUi.curve) animFails.push('动作轨道没有曲线视图');
if (!animUi.curveHead) animFails.push('曲线视图没有 Lucide 通道图标');
if (!animUi.curveHint) animFails.push('曲线视图没有操作提示');
if (!(animUi.curveKeys > 0)) animFails.push(`曲线视图没有关键帧（${animUi.curveKeys}）`);
if (animUi.groups !== 6) animFails.push(`骨骼树 ${animUi.groups} 组≠6`);
if (!animUi.face) animFails.push('动作轨道没有面部通道树');
if (animUi.faceRows !== 8) animFails.push(`面部通道 ${animUi.faceRows}≠8`);
if (!(animUi.keys > 0)) animFails.push(`复制后轨道没有关键帧（${animUi.keys}）`);
if (!animUi.text.includes('正在编辑第')) animFails.push('动作轨道状态行没有“正在编辑第”');
if (!animUi.dragHint) animFails.push('角色关键帧没有“左右拖改时间”提示');
if (!animUi.curveZoomHint) animFails.push('曲线视图没有滚轮缩放提示');
if (animUi.copyPasteButtons < 2) animFails.push(`动作面板缺复制/粘贴按钮（${animUi.copyPasteButtons}<2）`);
const clipSize = await page.evaluate(() => window.__clip?.() || 0);
if (clipSize !== 0) animFails.push(`动画剪贴板初始应为空（${clipSize}）`);
if (!animUi.curveZoomBox) animFails.push('曲线缩放提示不在 DOM');
else if (animUi.curveZoomBox.w < 20 || animUi.curveZoomBox.x < animUi.curveZoomBox.hx - 1 || animUi.curveZoomBox.right > animUi.curveZoomBox.hright + 1) {
  animFails.push(`曲线缩放提示被裁（${JSON.stringify(animUi.curveZoomBox)}）`);
}
/* 时间线 Shift 多选 + 整组平移：两个选中帧必须拿到同一个 Δ */
const multiKeys = await page.evaluate(() => {
  const first = document.querySelector('.tl-lane .key');
  if (!first) return null;
  const lane = first.closest('.tl-lane');
  const ks = [...lane.querySelectorAll('.key')].slice(0, 2);
  return ks.map((k) => {
    const r = k.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, i: +k.dataset.i, t: +window.__anim().track.keys[+k.dataset.i].t };
  });
});
if (!multiKeys || multiKeys.length < 2) animFails.push('时间线没有两个可多选的关键帧');
else {
  await page.mouse.click(multiKeys[0].x, multiKeys[0].y);
  await page.keyboard.down('Shift');
  await page.mouse.click(multiKeys[1].x, multiKeys[1].y);
  await page.keyboard.up('Shift');
  await new Promise((r) => setTimeout(r, 250));
  const pickedMulti = await page.evaluate(() => window.__anim().multi || []);
  if (!(pickedMulti.length >= 2)) animFails.push(`Shift 多选没有生效（${pickedMulti.length}）`);
  const multiBadge = await page.evaluate(() => document.querySelector('.tl-multi')?.textContent || '');
  if (!multiBadge.includes(`多选 ${pickedMulti.length}`)) animFails.push(`时间线没有多选计数（“${multiBadge}”）`);
  const beforeMulti = await page.evaluate((ids) => ids.map((i) => +window.__anim().track.keys[i].t), [multiKeys[0].i, multiKeys[1].i]);
  await page.mouse.move(multiKeys[0].x, multiKeys[0].y);
  await page.mouse.down();
  await page.mouse.move(multiKeys[0].x + 20, multiKeys[0].y, { steps: 6 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 300));
  const afterMulti = await page.evaluate((ids) => ids.map((i) => +window.__anim().track.keys[i].t), [multiKeys[0].i, multiKeys[1].i]);
  const d0 = +(afterMulti[0] - beforeMulti[0]).toFixed(3);
  const d1 = +(afterMulti[1] - beforeMulti[1]).toFixed(3);
  if (!(d0 > 0.005)) animFails.push(`多选整组没有平移（${beforeMulti[0]}→${afterMulti[0]}）`);
  if (Math.abs(d0 - d1) > 0.011) animFails.push(`多选整组位移不一致（${d0} vs ${d1}）`);
  /* 一次拖动仍应是一步撤销；撤销后回到组拖前 */
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => (b.title || '').includes('撤销动画编辑') && !b.disabled), null, { timeout: 1500 }).catch(() => {});
  await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => (x.title || '').includes('撤销动画编辑'))?.click());
  await new Promise((r) => setTimeout(r, 300));
  const undoneMulti = await page.evaluate((ids) => ids.map((i) => +window.__anim().track.keys[i].t), [multiKeys[0].i, multiKeys[1].i]);
  if (Math.abs(undoneMulti[0] - beforeMulti[0]) > 0.011) animFails.push(`多选整组撤销没有恢复（${undoneMulti[0]}≠${beforeMulti[0]}）`);
}
/* 曲线滚轮缩放：窗口必须变窄，点“全览”必须回到整条轨道 */
const curveBox = await page.evaluate(() => {
  const c = document.querySelector('.curve');
  if (!c) return null;
  const r = c.getBoundingClientRect();
  const v = window.__curve?.();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, span: (v?.t1 ?? 0) - (v?.t0 ?? 0) };
});
if (!curveBox) animFails.push('没有曲线画布');
else {
  await page.evaluate(({ x, y }) => {
    const c = document.querySelector('.curve');
    c?.dispatchEvent(new WheelEvent('wheel', { deltaY: -260, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  }, curveBox);
  await new Promise((r) => setTimeout(r, 300));
  const zoomed = await page.evaluate(() => { const v = window.__curve?.(); return { span: (v?.t1 ?? 0) - (v?.t0 ?? 0), fit: !!document.querySelector('.curve-fit') }; });
  if (!(zoomed.span < curveBox.span * 0.95)) animFails.push(`曲线滚轮没有缩小窗口（${curveBox.span}→${zoomed.span}）`);
  if (!zoomed.fit) animFails.push('曲线缩放后没有“全览”按钮');
  if (zoomed.fit) {
    await page.click('.curve-fit');
    await new Promise((r) => setTimeout(r, 250));
    const fit = await page.evaluate(() => { const v = window.__curve?.(); return (v?.t1 ?? 0) - (v?.t0 ?? 0); });
    if (fit < curveBox.span * 0.95) animFails.push(`“全览”没有恢复整条轨道（${fit}）`);
  }
}
/* 角色关键帧拖动：取第一条角色通道的第一个菱形，水平拖 40px，时间必须真的变 */
const keyDrag = await page.evaluate(() => {
  const k = document.querySelector('.tl-lane .key');
  if (!k) return null;
  const r = k.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, i: +k.dataset.i, t: +window.__anim().track.keys[+k.dataset.i].t };
});
let dragged = keyDrag?.t ?? 0;
if (!keyDrag) animFails.push('时间线没有角色关键帧菱形');
else {
  await page.mouse.move(keyDrag.x, keyDrag.y);
  await page.mouse.down();
  await page.mouse.move(keyDrag.x + 40, keyDrag.y, { steps: 8 });
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, 350));
  dragged = await page.evaluate((i) => +window.__anim().track.keys[i].t, keyDrag.i);
  if (Math.abs(dragged - keyDrag.t) < 0.01) animFails.push(`角色关键帧拖动无效（${keyDrag.t}→${dragged}）`);
  /* Blender 式撤销/重做：拖动后按钮必须可用，点一次回到拖动前，再点恢复 */
  const undoState = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.title || '').includes('撤销动画编辑'));
    const r = [...document.querySelectorAll('button')].find((x) => (x.title || '').includes('重做动画编辑'));
    return { undo: b ? !b.disabled : false, redo: r ? !r.disabled : false, undoTitle: b?.title || '', redoTitle: r?.title || '' };
  });
  if (!undoState.undo) animFails.push('拖动后撤销按钮仍不可用');
  if (!undoState.undoTitle.includes('Ctrl+Z')) animFails.push('撤销按钮缺少 Ctrl+Z 提示');
  if (!undoState.redoTitle.includes('Ctrl+Shift+Z')) animFails.push('重做按钮缺少 Ctrl+Shift+Z 提示');
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.title || '').includes('撤销动画编辑'));
    return !!b && !b.disabled;
  }, null, { timeout: 1500 }).catch(() => {});
  const histBefore = await page.evaluate(() => window.__animHist());
  await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => (x.title || '').includes('撤销动画编辑'))?.click());
  await new Promise((r) => setTimeout(r, 300));
  const undone = await page.evaluate((i) => +window.__anim().track.keys[i].t, keyDrag.i);
  const histAfter = await page.evaluate(() => window.__animHist());
  if (Math.abs(undone - keyDrag.t) > 0.01) animFails.push(`撤销没有恢复关键帧时间（${undone}≠${keyDrag.t} hist ${JSON.stringify(histBefore)}->${JSON.stringify(histAfter)} t ${undone}）`);
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.title || '').includes('重做动画编辑'));
    return !!b && !b.disabled;
  }, null, { timeout: 1500 }).catch(() => {});
  await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => (x.title || '').includes('重做动画编辑'))?.click());
  await new Promise((r) => setTimeout(r, 300));
  const redone = await page.evaluate((i) => +window.__anim().track.keys[i].t, keyDrag.i);
  if (Math.abs(redone - dragged) > 0.01) animFails.push(`重做没有恢复关键帧时间（${redone}≠${dragged}）`);
  /* 时间线 Delete：Shift 选两帧后一次删掉，再撤销恢复 */
  const delBefore = await page.evaluate(() => window.__animKeyCount());
  const delKeys = await page.evaluate(() => {
    const first = document.querySelector('.tl-lane .key');
    if (!first) return null;
    const lane = first.closest('.tl-lane');
    return ['3', '4'].map((i) => lane.querySelector(`[data-i="${i}"]`)).filter(Boolean).map((k) => {
      const r = k.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
  });
  if (!delKeys || delKeys.length < 2) animFails.push('Delete 测试没有两个关键帧');
  else {
    await page.mouse.click(delKeys[0].x, delKeys[0].y);
    await page.keyboard.down('Shift');
    await page.mouse.click(delKeys[1].x, delKeys[1].y);
    await page.keyboard.up('Shift');
    const delState = await page.evaluate(() => ({ multi: window.__anim().multi, sel: window.__anim().sel }));
    if (delState.multi?.length !== 2) animFails.push(`Delete 前多选数 ${delState.multi?.length}≠2`);
    await page.keyboard.press('Delete');
    await new Promise((r) => setTimeout(r, 350));
    const delAfter = await page.evaluate(() => window.__animKeyCount());
    if (delAfter !== delBefore - 2) animFails.push(`Delete 没有删掉 2 帧（${delBefore}→${delAfter} multi ${JSON.stringify(delState)}）`);
    await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => (x.title || '').includes('撤销动画编辑'))?.click());
    await new Promise((r) => setTimeout(r, 300));
    const delUndone = await page.evaluate(() => window.__animKeyCount());
    if (delUndone !== delBefore) animFails.push(`Delete 撤销没有恢复（${delUndone}≠${delBefore}）`);
  }
}
rows.push({ ws: '动作轨道', fails: animFails });

/* 物品选择器：分组、搜索、回车、最近 */
await page.evaluate(() => window.__ws('物品'));
await new Promise((r) => setTimeout(r, 1200));
await page.click('.item-pick');
await new Promise((r) => setTimeout(r, 400));
const pick = await page.evaluate(() => {
  const gs = [...document.querySelectorAll('.item-group')].map((x) => x.innerText.replace(/\s+/g, ' ').trim());
  return { gs, cells: document.querySelectorAll('.item-cell').length, first: gs[0] || '' };
});
const pickFails = [];
if (pick.cells !== 47) pickFails.push(`物品格 ${pick.cells}≠47`);
if (!pick.gs.includes('方块 12')) pickFails.push(`方块组「${pick.gs.find((x) => x.startsWith('方块')) || '缺'}」`);
if (!pick.gs.includes('工具 12')) pickFails.push(`工具组「${pick.gs.find((x) => x.startsWith('工具')) || '缺'}」`);
await page.keyboard.type('剑', { delay: 40 });
await new Promise((r) => setTimeout(r, 300));
const swordN = await page.evaluate(() => document.querySelectorAll('.item-cell').length);
if (swordN !== 6) pickFails.push(`搜「剑」${swordN}≠6`);
await page.keyboard.press('Enter');
await new Promise((r) => setTimeout(r, 400));
const chosen = await page.evaluate(() => ({
  label: document.querySelector('.item-pick')?.innerText.replace(/\s+/g, ' ').trim() || '',
  open: !!document.querySelector('.item-grid'),
}));
if (!chosen.label.includes('钻石剑')) pickFails.push(`没换成钻石剑（${chosen.label}）`);
if (chosen.open) pickFails.push('选完没关面板');
await page.click('.item-pick');
await new Promise((r) => setTimeout(r, 400));
const recentFirst = await page.evaluate(() => {
  const g = document.querySelector('.item-group');
  return { t: g?.innerText.replace(/\s+/g, ' ').trim() || '', cell: document.querySelector('.item-cell.on span')?.textContent || '' };
});
if (!recentFirst.t.startsWith('最近')) pickFails.push(`首组「${recentFirst.t}」≠最近`);
if (recentFirst.cell !== '钻石剑') pickFails.push(`最近首项「${recentFirst.cell}」`);
await page.keyboard.press('Escape');
rows.push({ ws: '物品选择器', fails: pickFails });

/* 结构样本条：缩略图、分组、过滤、批量出图 */
await page.evaluate(() => window.__ws('结构'));
/* 上一轮循环里已经挂过结构工作区，__struct.ready 会留在全局；先等新一版 DOM 真的在 */
await page.waitForSelector('.struct-rail', { timeout: 60000 });
await new Promise((r) => setTimeout(r, 400));
await page.waitForFunction('window.__struct && window.__struct.ready', { timeout: 120000 });
const structFails = [];
try {
  await page.waitForFunction('Object.keys(window.__struct.thumbs()).length === 6', { timeout: 120000 });
} catch {
  structFails.push('缩略图没齐');
}
const rail = await page.evaluate(() => ({
  w: Math.round(document.querySelector('.struct-rail').getBoundingClientRect().width),
  groups: [...document.querySelectorAll('.struct-group')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()),
  items: document.querySelectorAll('.struct-item').length,
  thumbs: document.querySelectorAll('.struct-item .si-thumb img').length,
}));
if (rail.w !== 168) structFails.push(`样本条 ${rail.w}≠168`);
if (rail.items !== 6) structFails.push(`样本行 ${rail.items}≠6`);
if (rail.thumbs !== 6) structFails.push(`缩略图 ${rail.thumbs}≠6`);
if (!rail.groups.includes('建筑 2')) structFails.push(`建筑组「${rail.groups.join('/')}」`);
if (!rail.groups.includes('遗迹 3')) structFails.push(`遗迹组「${rail.groups.join('/')}」`);

await page.click('.struct-find input');
await page.keyboard.type('tower', { delay: 40 });
await new Promise((r) => setTimeout(r, 250));
const filtered = await page.evaluate(() => document.querySelectorAll('.struct-item').length);
if (filtered !== 2) structFails.push(`过滤 tower 剩 ${filtered}≠2`);
await page.evaluate(() => {
  const i = document.querySelector('.struct-find input');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(i, '');
  i.dispatchEvent(new Event('input', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 250));

const sheet = await page.evaluate(() => window.__struct.sheet(192));
if (!sheet || !sheet.startsWith('data:image/png')) structFails.push('批量图没生成');
else {
  const dim = await page.evaluate((u) => new Promise((res) => {
    const i = new Image();
    i.onload = () => res([i.width, i.height]);
    i.onerror = () => res(null);
    i.src = u;
  }), sheet);
  if (!dim || dim[0] !== 576 || dim[1] !== 436) structFails.push(`批量图尺寸 ${dim?.join('×')}≠576×436`);
}
rows.push({ ws: '结构样本条', fails: structFails });

/* 内嵌完整 ItemStudio / CubeStudio：这是其他线新增的大块 UI，必须真的挂进外壳 */
await page.evaluate(() => window.__ws('物品'));
await new Promise((r) => setTimeout(r, 900));
const embedFails = [];
try {
  await page.click('button[title^="打开 CubeStudio"]');
  await page.waitForSelector('.mccs-studio .row', { timeout: 60000 });
  await new Promise((r) => setTimeout(r, 1800));
  const emb = await page.evaluate(async () => {
    const host = document.querySelector('.mccs-studio');
    const cv = document.querySelector('.is-view canvas');
    const pix = await (async () => {
      if (!cv || !cv.width) return -1;
      try {
        const bmp = await createImageBitmap(cv);
        const c = document.createElement('canvas'); c.width = 64; c.height = 64;
        const g = c.getContext('2d'); g.drawImage(bmp, 0, 0, 64, 64); bmp.close?.();
        const d = g.getImageData(0, 0, 64, 64).data; let n = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 8) n++;
        return n;
      } catch { return -1; }
    })();
    return {
      host: !!host,
      rows: document.querySelectorAll('.mccs-studio .row').length,
      title: document.querySelector('.mccs-studio .is-left h1')?.textContent || '',
      status: document.querySelector('.mccs-studio .statusline')?.textContent || '',
      canvasW: cv ? Math.round(cv.getBoundingClientRect().width) : -1,
      rightW: Math.round(document.querySelector('.mccs-studio .is-right')?.getBoundingClientRect().width || 0),
      pix,
    };
  });
  if (!emb.host) embedFails.push('编辑器宿主没挂上');
  if (emb.rows < 30) embedFails.push(`目录行 ${emb.rows}<30`);
  if (!emb.title.includes('CubeStudio')) embedFails.push(`标题 ${emb.title}`);
  if (!emb.status.includes('minecraft:stone')) embedFails.push(`首屏没自动选石头（${emb.status}）`);
  if (emb.canvasW < 300) embedFails.push(`画布宽 ${emb.canvasW}<300`);
  if (emb.rightW < 250) embedFails.push(`工具栏 ${emb.rightW}<250`);
  if (emb.pix <= 0) embedFails.push(`视口无像素 ${emb.pix}`);

  /* 其他线刚加的陶片花纹：special 方块也要能搜到，花纹下拉要真的换材质 */
  await page.click('.mccs-studio .search');
  await page.keyboard.type('decorated_pot', { delay: 20 });
  await new Promise((r) => setTimeout(r, 350));
  await page.evaluate(() => document.querySelector('.mccs-studio .row')?.click());
  await new Promise((r) => setTimeout(r, 1100));
  const pot = await page.evaluate(() => ({
    status: document.querySelector('.mccs-studio .statusline')?.textContent || '',
    label: [...document.querySelectorAll('.mccs-studio .is-right label')].map((x) => x.textContent).find((x) => x.includes('陶片花纹')) || '',
    opts: [...document.querySelectorAll('.mccs-studio .is-right select option')].map((o) => o.value),
  }));
  if (!pot.status.includes('decorated_pot')) embedFails.push(`陶罐没打开（${pot.status}）`);
  if (!pot.label.includes('陶片花纹')) embedFails.push('陶片花纹控件没出现');
  if (!pot.opts.includes('blade')) embedFails.push(`花纹选项 ${pot.opts.length} 个，缺 blade`);
  if (pot.opts.includes('blade')) {
    await page.select('.mccs-studio .is-right select', 'blade');
    await new Promise((r) => setTimeout(r, 900));
    const pat = await page.evaluate(() => document.querySelector('.mccs-studio .statusline')?.textContent || '');
    if (!pat.includes('blade')) embedFails.push(`花纹没换（${pat}）`);
  }

  /* 旗帜图案：换目录时把搜索框写回 white_banner，确认下拉和状态行都换到 creeper */
  await page.evaluate(() => {
    const i = document.querySelector('.mccs-studio .search');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(i, 'white_banner');
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 350));
  await page.evaluate(() => document.querySelector('.mccs-studio .row')?.click());
  await new Promise((r) => setTimeout(r, 1000));
  const banner = await page.evaluate(() => ({
    label: [...document.querySelectorAll('.mccs-studio .is-right label')].map((x) => x.textContent).find((x) => x.includes('旗帜')) || '',
    tintLabel: [...document.querySelectorAll('.mccs-studio .is-right label')].map((x) => x.textContent).find((x) => x.includes('图案颜色')) || '',
    opts: [...document.querySelectorAll('.mccs-studio .is-right select option')].map((o) => o.value),
  }));
  if (!banner.label.includes('旗帜图案')) embedFails.push('旗帜图案控件没出现');
  if (!banner.tintLabel.includes('图案颜色')) embedFails.push('图案颜色控件没出现');
  if (!banner.opts.includes('creeper')) embedFails.push(`旗帜图案选项缺 creeper（${banner.opts.length}）`);
  if (!banner.opts.includes('red')) embedFails.push('图案颜色缺 red');
  /* 图案颜色和旗帜图案各有一个下拉，不能直接按顺序取第一个 */
  const setSelectByLabel = (part, value) => page.evaluate((p, v) => {
    const label = [...document.querySelectorAll('.mccs-studio .is-right label')].find((x) => x.textContent.includes(p));
    const sel = label && label.nextElementSibling && label.nextElementSibling.querySelector('select');
    if (!sel) return false;
    sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); return true;
  }, part, value);
  if (banner.opts.includes('creeper')) {
    await setSelectByLabel('图案颜色', 'red');
    await new Promise((r) => setTimeout(r, 500));
    await setSelectByLabel('旗帜图案', 'creeper');
    await new Promise((r) => setTimeout(r, 700));
    const bs = await page.evaluate(() => document.querySelector('.mccs-studio .statusline')?.textContent || '');
    if (!bs.includes('creeper')) embedFails.push(`旗帜图案没换（${bs}）`);
    if (!bs.includes('全分辨率')) embedFails.push(`横幅没有走全分辨率（${bs}）`);
    const redBanner = await page.evaluate(async () => {
      const cv = document.querySelector('.is-view canvas');
      if (!cv || !cv.width) return -1;
      try {
        const bmp = await createImageBitmap(cv);
        const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
        const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); bmp.close?.();
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] > 8 && d[i] > 80 && d[i + 1] < 60 && d[i + 2] < 60) n++;
        }
        return n;
      } catch { return -1; }
    });
    if (redBanner < 20) embedFails.push(`旗帜图案颜色没有真正上屏（红像素 ${redBanner}）`);
    const ro = await page.evaluate(() => {
      const tools = [...document.querySelectorAll('.mccs-studio .tools button')];
      const note = [...document.querySelectorAll('.mccs-studio .is-right .dim')].map((x) => x.textContent).join(' ');
      return {
        note: note.includes('体素工具已停用'),
        disabled: tools.filter((b) => b.disabled).length,
        range: !!document.querySelector('.mccs-studio .is-right input[type=range]:disabled'),
      };
    });
    if (!ro.note) embedFails.push('全分辨率没有停用提示');
    if (!ro.range) embedFails.push('全分辨率厚度滑杆没禁用');
    if (ro.disabled < 5) embedFails.push(`全分辨率体素按钮只禁用 ${ro.disabled} 个`);
  }

  /* 告示牌：上游 e739fb1 把 sign 也切到方块几何 + 全分辨率，确认外壳里能打开 */
  await page.evaluate(() => {
    const i = document.querySelector('.mccs-studio .search');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(i, 'oak_sign');
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 350));
  const signClicked = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.mccs-studio .row')]
      .find((r) => r.querySelector('.nm')?.textContent === 'oak_sign');
    row?.click();
    return !!row;
  });
  await new Promise((r) => setTimeout(r, 1200));
  const sign = await page.evaluate(() => ({
    status: document.querySelector('.mccs-studio .statusline')?.textContent || '',
    hud: document.querySelector('.mccs-studio .hud')?.textContent || '',
  }));
  if (!signClicked) embedFails.push('告示牌目录里没有 oak_sign');
  if (!sign.status.includes('oak_sign')) embedFails.push(`告示牌没打开（${sign.status}）`);
  if (!sign.status.includes('全分辨率')) embedFails.push(`告示牌没有走全分辨率（${sign.status}）`);
  if (!sign.hud.includes('quad')) embedFails.push(`告示牌没有 quad 统计（${sign.hud}）`);
  /* 告示牌文字：真实文本层，不是图标；验证 textarea 与状态都还在全分辨率外壳里 */
  await page.evaluate(() => { window.__signText('Hello MC\n你好，方块'); window.__signColor('red'); window.__signGlow(true); });
  await new Promise((r) => setTimeout(r, 900));
  const signText = await page.evaluate(() => ({
    value: document.querySelector('.mccs-studio .is-right textarea')?.value || '',
    status: document.querySelector('.mccs-studio .statusline')?.textContent || '',
  }));
  if (!signText.value.includes('Hello MC')) embedFails.push('告示牌文字没写进 textarea');
  if (!signText.status.includes('全分辨率')) embedFails.push(`告示牌文字层没有保持全分辨率（${signText.status}）`);
  await page.evaluate(() => {
    const ta = document.querySelectorAll('.mccs-studio .is-right textarea')[1];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, 'Back side'); ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 700));
  const signBack = await page.evaluate(() => ({
    count: document.querySelectorAll('.mccs-studio .is-right textarea').length,
    values: [...document.querySelectorAll('.mccs-studio .is-right textarea')].map((x) => x.value),
    labels: [...document.querySelectorAll('.mccs-studio .is-right label')].map((x) => x.textContent).join(' '),
  }));
  if (signBack.count < 2) embedFails.push(`告示牌背面文字框没出现（${signBack.count}）`);
  if (!signBack.values.some((v) => v.includes('Back side'))) embedFails.push('告示牌背面文字没写进 textarea');
  if (!signBack.labels.includes('背面颜色')) embedFails.push('告示牌背面颜色控件没出现');
  /* 文字颜色必须真的重传贴图：raw 纹理被 Sampler.get 缓存过，改色后不失效就还是旧色 */
  await page.evaluate(() => window.__signColor('red'));
  await new Promise((r) => setTimeout(r, 800));
  const redText = await page.evaluate(async () => {
    const cv = document.querySelector('.is-view canvas');
    if (!cv || !cv.width) return -1;
    try {
      const bmp = await createImageBitmap(cv);
      const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
      const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); bmp.close?.();
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 8 && d[i] > 90 && d[i + 1] < 60 && d[i + 2] < 60) n++;
      }
      return n;
    } catch { return -1; }
  });
  if (redText < 20) embedFails.push(`告示牌红字没有真正更新（红像素 ${redText}）`);

  /* 悬挂告示牌：alpha.13 起上游支持悬挂文字；UI 不能再显示「暂未接入」 */
  await page.evaluate(() => {
    const i = document.querySelector('.mccs-studio .search');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(i, 'oak_hanging_sign');
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 350));
  const hangClicked = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.mccs-studio .row')]
      .find((r) => r.querySelector('.nm')?.textContent === 'oak_hanging_sign');
    row?.click();
    return !!row;
  });
  await new Promise((r) => setTimeout(r, 1200));
  const hang = await page.evaluate(() => ({
    status: document.querySelector('.mccs-studio .statusline')?.textContent || '',
    textareas: document.querySelectorAll('.mccs-studio .is-right textarea').length,
    labels: [...document.querySelectorAll('.mccs-studio .is-right label')].map((x) => x.textContent).join(' '),
  }));
  if (!hangClicked) embedFails.push('悬挂告示牌目录里没有 oak_hanging_sign');
  if (!hang.status.includes('oak_hanging_sign')) embedFails.push(`悬挂告示牌没打开（${hang.status}）`);
  if (hang.textareas < 2) embedFails.push(`悬挂告示牌没有正/背文字框（${hang.textareas}）`);
  if (!hang.labels.includes('背面颜色')) embedFails.push('悬挂告示牌背面颜色控件没出现');
  /* 悬挂牌 16 档旋转姿态：上游 c02aac5 已让文字跟板面转，UI 不能再把文字框藏起来 */
  const rotSet = await page.evaluate(() => {
    const label = [...document.querySelectorAll('.mccs-studio .is-right label')].find((x) => x.textContent.includes('方块状态'));
    const sel = label?.nextElementSibling?.querySelector('select');
    const opt = sel && [...sel.options].find((o) => /rotation=(?!0\b)/.test(o.value));
    if (!opt) return false;
    sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); return true;
  });
  if (rotSet) {
    await new Promise((r) => setTimeout(r, 800));
    const rot = await page.evaluate(() => ({
      textareas: document.querySelectorAll('.mccs-studio .is-right textarea').length,
      note: [...document.querySelectorAll('.mccs-studio .is-right .dim')].map((x) => x.textContent).join(' '),
      glint: [...document.querySelectorAll('.mccs-studio .is-right label')].some((x) => x.textContent.includes('附魔光效')),
    }));
    if (rot.textareas < 2) embedFails.push(`悬挂牌旋转姿态没有正/背文字框（${rot.textareas}）`);
    if (rot.note.includes('暂不画文字')) embedFails.push(`悬挂牌旋转姿态还留着旧说明（${rot.note}）`);
    if (!rot.glint) embedFails.push('物品编辑器没有附魔光效开关');
  }

  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('返回预览'))?.click());
  await new Promise((r) => setTimeout(r, 500));
  const back = await page.evaluate(() => ({ host: !!document.querySelector('.mccs-studio'), panel: !!document.querySelector('.item-panel') }));
  if (back.host) embedFails.push('返回预览后编辑器没卸载');
  if (!back.panel) embedFails.push('返回预览后原面板没回来');

  /* 物品模式：同一宿主换 mode，首屏应是钻石剑而不是又一颗石头 */
  await page.click('button[title^="打开完整 ItemStudio"]');
  await page.waitForSelector('.mccs-studio .row', { timeout: 60000 });
  await new Promise((r) => setTimeout(r, 1200));
  const itemEmb = await page.evaluate(() => ({
    title: document.querySelector('.mccs-studio .is-left h1')?.textContent || '',
    status: document.querySelector('.mccs-studio .statusline')?.textContent || '',
  }));
  if (!itemEmb.title.includes('ItemStudio')) embedFails.push(`物品编辑标题 ${itemEmb.title}`);
  if (!itemEmb.status.includes('diamond_sword')) embedFails.push(`物品首屏没选钻石剑（${itemEmb.status}）`);
  /* 盔甲纹饰（ce1cf76 / b485651）：物品模式选胸甲，右栏要出现材质/图案两个下拉，
   * 调试钩子切换后标签要跟着走；8 段材料色由 shared/trim.js 供，UI 不再复制一套。 */
  await page.click('.mccs-studio .search');
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.type('diamond_chestplate', { delay: 20 });
  await new Promise((r) => setTimeout(r, 450));
  const armorClicked = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.mccs-studio .row')]
      .find((r) => r.querySelector('.nm')?.textContent === 'diamond_chestplate');
    row?.click(); return !!row;
  });
  await new Promise((r) => setTimeout(r, 1100));
  const trim = await page.evaluate(() => ({
    label: [...document.querySelectorAll('.mccs-studio .is-right label')].find((x) => x.textContent.includes('盔甲纹饰'))?.textContent || '',
    opts: [...document.querySelectorAll('.mccs-studio .is-right select option')].map((o) => o.value),
  }));
  if (!armorClicked) embedFails.push('物品目录里没有 diamond_chestplate');
  if (!trim.label.includes('盔甲纹饰')) embedFails.push('胸甲没有盔甲纹饰控件');
  if (!trim.opts.includes('gold') || !trim.opts.includes('coast')) embedFails.push(`盔甲纹饰选项缺 gold/coast（${trim.opts.length}）`);
  await page.evaluate(() => window.__trim('gold', 'coast'));
  await new Promise((r) => setTimeout(r, 900));
  const trimAfter = await page.evaluate(() => [...document.querySelectorAll('.mccs-studio .is-right label')].find((x) => x.textContent.includes('盔甲纹饰'))?.textContent || '');
  if (!trimAfter.includes('gold')) embedFails.push(`盔甲纹饰材料没更新（${trimAfter}）`);

  /* 头颅状态：地面 16 档旋转 / 墙挂四朝向；最近上游刚加的控件，宿主不能漏 */
  await page.evaluate(() => [...document.querySelectorAll('.mccs-studio .chips button')].find((b) => b.textContent.trim() === '方块')?.click());
  await new Promise((r) => setTimeout(r, 350));
  await page.click('.mccs-studio .search');
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.type('wither_skeleton_skull', { delay: 20 });
  await new Promise((r) => setTimeout(r, 450));
  const skullClicked = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.mccs-studio .row')]
      .find((r) => r.querySelector('.nm')?.textContent === 'wither_skeleton_skull');
    row?.click(); return !!row;
  });
  await new Promise((r) => setTimeout(r, 1100));
  const skull = await page.evaluate(() => ({
    status: document.querySelector('.mccs-studio .statusline')?.textContent || '',
    labels: [...document.querySelectorAll('.mccs-studio .is-right label')].map((x) => x.textContent).join(' '),
    opts: [...document.querySelectorAll('.mccs-studio .is-right select option')].map((o) => o.value),
    values: [...document.querySelectorAll('.mccs-studio .is-right select')].map((s) => s.value),
  }));
  if (!skullClicked) embedFails.push('目录里没有 wither_skeleton_skull');
  if (!skull.status.includes('wither_skeleton_skull')) embedFails.push(`头颅没打开（${skull.status}）`);
  if (!skull.labels.includes('头颅状态')) embedFails.push('头颅状态控件没出现');
  if (!skull.opts.includes('floor') || !skull.opts.includes('wall')) embedFails.push(`头颅状态选项缺地面/墙挂（${skull.opts.length}）`);
  await page.evaluate(() => window.__skullState?.(true, 0, 'east'));
  await new Promise((r) => setTimeout(r, 900));
  const skullWall = await page.evaluate(() => ({
    labels: [...document.querySelectorAll('.mccs-studio .is-right label')].map((x) => x.textContent).join(' '),
    values: [...document.querySelectorAll('.mccs-studio .is-right select')].map((s) => s.value),
  }));
  if (!skullWall.labels.includes('墙挂')) embedFails.push(`头颅墙挂状态没更新（${skullWall.labels}）`);
  if (!skullWall.values.includes('east')) embedFails.push('头颅墙挂朝向没更新');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('返回预览'))?.click());
  await new Promise((r) => setTimeout(r, 400));
} catch (e) {
  embedFails.push(`编辑器流程异常：${e.message.slice(0, 80)}`);
}
rows.push({ ws: '内嵌编辑器', fails: embedFails });

await browser.close();
srv.close();

for (const r of rows) {
  console.log(`${r.fails.length ? '✗' : '✓'} ${r.ws.padEnd(3)} ${r.fails.join(' · ') || '通过'}`);
  if (r.fails.length) bad++;
}
if (pageErrs.length) {
  console.log('pageerror:', pageErrs.slice(0, 3));
  bad++;
}
console.log(bad ? `\n${bad} 个区域不通过` : `\n${rows.length} 个区域全部通过`);
process.exitCode = bad ? 1 : 0;
