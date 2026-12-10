import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const MIME={'.html':'text/html','.png':'image/png','.js':'text/javascript','.css':'text/css','.json':'application/json','.mca':'application/octet-stream'};
const root = path.resolve('dist');
const srv = http.createServer((req,res)=>{const u=decodeURIComponent(req.url.split('?')[0]);const p=path.join(root,u==='/'?'/index.html':u);
fs.readFile(p,(e,b)=>{if(e){res.writeHead(404);res.end('nf');return;}res.writeHead(200,{'content-type':MIME[path.extname(p)]||'application/octet-stream'});res.end(b);});});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:true,
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--font-render-hinting=none']});
const pg=await b.newPage(); await pg.setViewport({width:1280,height:960});
pg.on('pageerror',e=>console.log('PAGEERR:',e.message));
await pg.goto(`http://127.0.0.1:${srv.address().port}/index.html`,{waitUntil:'load'});
await pg.waitForFunction('window.__world && window.__world()',{timeout:60000}).catch(()=>{});
await new Promise(r=>setTimeout(r,6000));
const info = await pg.evaluate(()=>({ chunks: document.querySelectorAll('.panel .mono.dim').length, st: [...document.querySelectorAll('.panel .mono.dim')].map(e=>e.textContent).join(' | ').slice(0,160) }));
await pg.screenshot({path:'out/world-after-glass.png'});
console.log(JSON.stringify(info).slice(0,300));
await b.close(); srv.close();
