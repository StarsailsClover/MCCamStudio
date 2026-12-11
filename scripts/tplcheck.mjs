import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const MIME={'.html':'text/html','.png':'image/png','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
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
await new Promise(r=>setTimeout(r,2000));
const out = await pg.evaluate(async ()=>{
  const s=window.__studio;
  await s.loadSkin('/dissociate-skin.png');
  s.setRects({x:8,y:13,w:8,h:2},{x:10,y:13,w:1,h:2});
  await new Promise(r=>setTimeout(r,120));
  const pat = await s.loadTemplate('/template-skin.png');
  s.useTemplate('adapt');
  await new Promise(r=>setTimeout(r,150));
  return 'ok';
});
console.log('tpl',out);
await new Promise(r=>setTimeout(r,800));
const el=await pg.$('main canvas'); await el.screenshot({path:'out/TPL_UI.png'});
console.log('shot ok');
await b.close(); srv.close();
