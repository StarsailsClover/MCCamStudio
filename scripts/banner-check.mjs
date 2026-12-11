/* 旗帜：染色布面 + 图案叠加，选图案后布面必须变
//    GitHub@StarsailsClover
*/
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = process.cwd() + '/dist';
const srv = http.createServer((q, r) => {
  const p = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  const f = fs.existsSync(p) && fs.statSync(p).isDirectory() ? p + '/index.html' : p;
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end('x'); }
  const M = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png' };
  r.writeHead(200, { 'content-type': M[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
}).listen(4196);
const b = await puppeteer.launch({ executablePath: '/usr/local/bin/chromium', headless: 'new', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
await pg.setViewport({ width: 1000, height: 720 });
const errs = []; pg.on('pageerror', (e) => errs.push(String(e)));
await pg.goto('http://127.0.0.1:4196/cube.html?block=blue_banner', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 3500));
await pg.screenshot({ path: 'out/banner-plain.png' });
await pg.evaluate(() => { window.__itemBannerPattern('creeper'); return 0; });
await new Promise((r) => setTimeout(r, 800));
await pg.evaluate(() => { window.__itemBannerTint('white'); return 0; });
await new Promise((r) => setTimeout(r, 1500));
await pg.screenshot({ path: 'out/banner-creeper2.png' });
await pg.screenshot({ path: 'out/banner-zoom.png', clip: { x: 340, y: 150, width: 360, height: 300 } });
await pg.screenshot({ path: process.argv[2] || 'out/banner-creeper.png' });
const same = fs.readFileSync('out/banner-plain.png').equals(fs.readFileSync(process.argv[2] || 'out/banner-creeper.png'));
const hdr = await pg.evaluate(() => document.body.innerText.slice(0, 80).replace(/\s+/g, ' '));
const diag = await pg.evaluate(() => ({ hdr0: document.body.innerText.slice(0,80).replace(/\s+/g,' '), sample: (() => { try { const sm=window.__catalog.sampler; const n=sm.compose('tp','entity/banner/cloth_blue','entity/banner/creeper'); const o=sm.get(n); const rr=sm.raw[n]; const px=(yy,xx)=>{const i=(yy*rr.W+xx)*4;return [rr.data[i],rr.data[i+1],rr.data[i+2],rr.data[i+3]].join(',');}; const pxs=[[20,5],[25,10],[20,30],[16,3]]; const rawpx=pxs.map(([y,x])=>[x,y,px(y,x)]); const p=sm.get('entity/banner/creeper'); const arr2=[]; for (const [u,v] of [[5,20],[10,25],[30,20]]) arr2.push([u,v,sm.at(p,u,v).join(',')]); const arr=[]; for (const [u,v] of [[2,2],[18,2],[5,20],[18,38],[10,10]]) arr.push([u,v,sm.at(o,u,v).join(',')]); return {W:o.W,H:o.H,arr,rawpx,pat:[p.W,p.H,arr2]}; } catch(e){ return 'ERR '+e.message; } })(),
  hist: (() => { const g=window.__item.grid(); if(!g) return 'quads'; const m=new Map(); const c=g.color; for(let i=0;i<c.length;i+=4){ if(!c[i+3])continue; const k=[c[i],c[i+1],c[i+2]].join(','); m.set(k,(m.get(k)||0)+1);} return [...m.entries()].sort((a,b)=>b[1]-a[1]).slice(0,6); })(),
  card: (() => { const c=window.__card; if(!c) return null; const d=c.layers?c.layers[0].data:null; return { span:c.span, center:c.center, layers:c.layers&&c.layers.map(l=>[l.tex,l.data.length]) , first:d?Array.from(d.slice(0,12)):null }; })(),
  clothFaces: (() => { const d=window.__catalog.blocks['minecraft:blue_banner']; return d.faces.filter(f=>/cloth_/.test(f.tex)).map(f=>[f.dir, f.uv, f.corners]); })(),
  texs: (() => { try { const d = window.__catalog.blocks['minecraft:blue_banner'] || window.__catalog.blocks['blue_banner']; return d ? [...new Set(d.faces.map((f) => f.tex))] : 'none'; } catch (e) { return 'ERR'; } })(),
  compose: (() => { try { return window.__catalog.sampler.compose('t1','entity/banner/cloth_blue','entity/banner/creeper'); } catch (e) { return 'ERR ' + e.message; } })(), hook: typeof window.__itemBannerPattern, uv: !!(window.__catalog && window.__catalog.uv['entity/banner/creeper']), cloth: !!(window.__catalog && window.__catalog.uv['entity/banner/cloth_blue']), tex: (window.__item && window.__catalog) ? null : null }));
const stats = await pg.evaluate(() => window.__item.stats());
console.log(JSON.stringify({ identicalScreens: same, stats, diag, errs }));
await b.close(); srv.close();
