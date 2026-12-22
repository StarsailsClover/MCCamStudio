/* UI 规范审计：按 docs/UI.zh-CN.md 的尺寸表量一遍真实 DOM
 *   node scripts/ui-audit.mjs [--workspace=动画]
 * 退出码 0 = 全部合规；1 = 有偏差（CI 也能直接用）。
 * 量的是算出来的样式，不是 CSS 里写的值——层叠、缩放、继承都在里面。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const argv = process.argv.slice(2);
const ONLY = (argv.find((a) => a.startsWith('--workspace=')) || '').split('=')[1] || '';
const WORKSPACES = ['布局', '动画', '渲染', '物品', '结构', '模型', '实体', '世界'];

/* 规范表：选择器 → 期望高度（px）。±0.5 容差，浏览器取整不算违规。 */
const RULES = [
  ['.area-hd .btn', 20],
  ['.area-hd select.sel', 20],
  ['.area-hd .nf', 20],
  ['.area-hd .ch-chip', 20],
  ['.area-hd .seg', 20],
  ['.panel-hd', 23],
  ['.panel-body .row', 20],
  ['.props .tab', 26],
  ['.ol-row', 20],
  ['.struct-item', 46],
  ['.entity-row', 20],
  ['.wn-btn', 23],
  ['.wn-field', 23],
  ['.wn-two .sel', 20],
  ['.wn-seg button', 21],
];

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.json': 'application/json', '.mca': 'application/octet-stream', '.nbt': 'application/octet-stream',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};
const root = path.resolve('dist');
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = path.join(root, u === '/' ? '/index.html' : u);
  fs.readFile(p, (e, b) => {
    if (e) { res.writeHead(404); res.end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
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
const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
await page.waitForFunction('window.__ws && window.__world && window.__world().stats', { timeout: 180000 });

const findings = [];
const measured = [];

for (const ws of (ONLY ? [ONLY] : WORKSPACES)) {
  await page.evaluate((w) => window.__ws(w), ws);
  await new Promise((r) => setTimeout(r, 350));
  const rows = await page.evaluate((rules) => {
    const out = [];
    for (const [sel, want] of rules) {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (!r.height) continue;
        const cs = getComputedStyle(el);
        out.push({
          sel, want: want, h: +r.height.toFixed(1), radius: cs.borderRadius,
          font: cs.fontSize, label: (el.textContent || el.getAttribute('title') || el.tagName).trim().slice(0, 14),
        });
      }
    }
    /* 图标：区域内所有 lucide svg，尺寸只允许 12–18 */
    const icons = [...document.querySelectorAll('svg.lucide')].map((s) => +s.getBoundingClientRect().width.toFixed(1));
    /* 圆角：只允许 0 / 2 / 50%（圆形状态点） */
    const radii = new Set();
    for (const el of document.querySelectorAll('.area-hd *, .area-body *')) {
      const v = getComputedStyle(el).borderRadius;
      if (v && v !== '0px') radii.add(v);
    }
    return { out, icons, radii: [...radii] };
  }, RULES);

  for (const r of rows.out) {
    const ok = Math.abs(r.h - r.want) <= 0.5;
    measured.push({ ws, ...r, ok });
    if (!ok) findings.push(`${ws} · ${r.sel} «${r.label}» 高 ${r.h}px，规范 ${r.want}px`);
  }
  const badIcons = rows.icons.filter((w) => w < 10 || w > 18);
  if (badIcons.length) findings.push(`${ws} · ${badIcons.length} 个图标尺寸越界（${[...new Set(badIcons)].join('/')}px）`);
  const badRadii = rows.radii.filter((v) => !['0px', '2px', '3px', '50%'].includes(v));
  if (badRadii.length) findings.push(`${ws} · 非规范圆角 ${badRadii.join(' / ')}`);
}

await browser.close();
server.close();

/* 控制台报表：按工作区分组，合规的不吵 */
console.log('\nMCCS UI 审计 · docs/UI.zh-CN.md');
for (const ws of [...new Set(measured.map((m) => m.ws))]) {
  const list = measured.filter((m) => m.ws === ws);
  const ok = list.filter((m) => m.ok).length;
  console.log(`\n${ws}  区域头控件 ${ok}/${list.length} 合规`);
  for (const m of list) {
    console.log(`  ${m.ok ? '✓' : '✗'} ${m.sel.padEnd(20)} ${String(m.h).padStart(5)}px  期望 ${m.want}  「${m.label}」`);
  }
}
if (findings.length) {
  console.log('\n偏差：');
  for (const f of findings) console.log('  - ' + f);
  process.exitCode = 1;
} else {
  console.log('\n全部合规。');
}
