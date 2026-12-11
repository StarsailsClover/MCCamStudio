import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const [skin, rects, t, out] = process.argv.slice(2);
const MIME={'.html':'text/html','.png':'image/png','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.mp4':'video/mp4'};
const root=path.resolve('dist');
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]); if(u==='/')u='/index.html';
 const p=path.join(root,u); fs.readFile(p,(e,b)=>{if(e){r.writeHead(404);r.end('nf');return;}
  r.writeHead(200,{'content-type':MIME[path.extname(p)]||'application/octet-stream','cache-control':'no-store'});r.end(b);});});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:true,
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--font-render-hinting=none']});
const pg=await b.newPage(); await pg.setViewport({width:1280,height:960});
pg.on('pageerror',e=>console.log('PAGEERR:',e.message));
await pg.goto(`http://127.0.0.1:${srv.address().port}/world.html`,{waitUntil:'load'});
await new Promise(r=>setTimeout(r,2200));
const [er,ir]=rects.split('|');
await pg.evaluate(async (u,a,c)=>{ await window.__studio.loadSkin(u); window.__studio.setRects(a,c); }, skin, er, ir);
await new Promise(r=>setTimeout(r,600));
await pg.evaluate((tt)=>{window.__studio.pause(true); window.__studio.seek(tt); window.__studio.draw();}, Number(t));
await new Promise(r=>setTimeout(r,400));
await pg.evaluate(()=>window.__studio.draw());
await new Promise(r=>setTimeout(r,400));
const el=await pg.$('main canvas'); await el.screenshot({path:out});
console.log('ok',out);
await b.close(); srv.close();
