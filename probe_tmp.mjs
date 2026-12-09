import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const MIME={'.html':'text/html','.png':'image/png','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const root=path.resolve('dist');
const server=http.createServer((req,res)=>{let u=decodeURIComponent(req.url.split('?')[0]); if(u==='/')u='/index.html';
 const p=path.join(root,u); fs.readFile(p,(e,b)=>{if(e){res.writeHead(404);res.end('nf');return;}
  res.writeHead(200,{'content-type':MIME[path.extname(p)]||'application/octet-stream','cache-control':'no-store'});res.end(b);});});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:true,
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--font-render-hinting=none']});
const pg=await b.newPage(); await pg.setViewport({width:1600,height:1000});
pg.on('pageerror',e=>console.log('ERR',e.message));
pg.on('console',m=>console.log('PAGE',m.text()));
await pg.goto(`http://127.0.0.1:${server.address().port}/?blink=${process.env.BLINK||''}`,{waitUntil:'load'});
await pg.waitForFunction('window.__studio',{timeout:20000});
if (process.env.SKIN) {
  const fs2=await import('node:fs');
  fs2.copyFileSync(process.env.SKIN, path.join(root,'probe.png'));
  const r=(q)=>{const [x,y,w,h]=q.split(',').map(Number);return{x,y,w,h};};
  const [e,i]=process.env.RECTS.split('|');
  await pg.evaluate((u,e2,i2)=>window.__studio.loadSkin(u,'probe',e2,i2),'/probe.png',r(e),r(i));
  await new Promise(r2=>setTimeout(r2,900));
}
await pg.evaluate(()=>window.__studio.pause());
if (process.env.DBG) console.log('DBG', JSON.stringify(await pg.evaluate(()=>window.__studio.dbg())));
const el=await pg.$('main canvas');
for (const t of process.argv.slice(2)) {
  await pg.evaluate((x)=>window.__studio.seek(x), Number(t));
  await new Promise(r=>setTimeout(r,120));
  await el.screenshot({path:`out/blink_${t}.png`});
  console.log('shot',t);
}
await b.close(); server.close();
