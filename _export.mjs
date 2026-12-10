import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const root = path.resolve('dist');
const MIME = { '.js':'text/javascript','.css':'text/css','.png':'image/png','.json':'application/json','.mca':'application/octet-stream','.nbt':'application/octet-stream' };
const srv = http.createServer((q,r)=>{const p=path.join(root,q.url.split('?')[0]==='/'?'/index.html':q.url.split('?')[0]);fs.readFile(p,(e,b)=>{if(e){r.writeHead(404);r.end();return;}r.writeHead(200,{'content-type':MIME[path.extname(p)]||'text/html'});r.end(b);});});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const b = await puppeteer.launch({ executablePath:'/usr/local/bin/chromium', headless:true, args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const pg = await b.newPage();
const errs=[]; pg.on('pageerror',e=>errs.push(e.message)); pg.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,120));});
await pg.setViewport({ width:1440, height:900 });
const cdp = await pg.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior:'allow', downloadPath: path.resolve('out'), eventsEnabled: true });
await pg.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil:'load' });
await pg.waitForFunction('window.__ws && window.__world().stats', { timeout:180000 });
await pg.evaluate(()=>window.__ws('动画')); await new Promise(r=>setTimeout(r,1200));
const t0 = Date.now();
await pg.evaluate(()=>window.__export());
// 等下载落地
const target = path.resolve('out/mccam_world.mp4');
for (let i=0;i<240;i++) {
  await new Promise(r=>setTimeout(r,2000));
  if (fs.existsSync(target) && fs.statSync(target).size > 1000000) {
    const s1 = fs.statSync(target).size; await new Promise(r=>setTimeout(r,1500));
    if (fs.statSync(target).size === s1) break;
  }
  if (i % 15 === 0) console.log('waiting', ((Date.now()-t0)/1000).toFixed(0)+'s');
}
console.log('elapsed', ((Date.now()-t0)/1000).toFixed(1)+'s', 'exists', fs.existsSync(target), fs.existsSync(target)?fs.statSync(target).size:0, 'errors', errs.slice(0,2));
await b.close(); srv.close();
