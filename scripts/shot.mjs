import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const MIME={'.html':'text/html','.png':'image/png','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.mp4':'video/mp4'};
const root=path.resolve('dist');
const server=http.createServer((req,res)=>{let u=decodeURIComponent(req.url.split('?')[0]); if(u==='/')u='/index.html';
 const p=path.join(root,u); fs.readFile(p,(e,b)=>{if(e){res.writeHead(404);res.end('nf');return;}
  res.writeHead(200,{'content-type':MIME[path.extname(p)]||'application/octet-stream','cache-control':'no-store'});res.end(b);});});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:true,
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--font-render-hinting=none']});
const pg=await b.newPage(); await pg.setViewport({width:1600,height:1000});
//   GitHub@StarsailsClover
pg.on('pageerror',e=>console.log('PAGEERR:',e.message));
pg.on('console',m=>{ if(m.type()==='error') console.log('CONSOLE:',m.text()); });
await pg.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'load'});
await new Promise(r=>setTimeout(r,2500));
await pg.screenshot({path:'out_ui.png'});
const el=await pg.$('main canvas');
if(el) await el.screenshot({path:'out_slide.png'});
console.log('shot done');
await b.close(); server.close();
