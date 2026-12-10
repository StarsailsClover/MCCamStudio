import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const MIME={'.html':'text/html','.png':'image/png','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const root=path.resolve('dist');
const server=http.createServer((req,res)=>{let u=decodeURIComponent(req.url.split('?')[0]); if(u==='/')u='/index.html';
 const p=path.join(root,u); fs.readFile(p,(e,b)=>{if(e){res.writeHead(404);res.end('nf');return;}
  res.writeHead(200,{'content-type':MIME[path.extname(p)]||'application/octet-stream','cache-control':'no-store'});res.end(b);});});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
//    GitHub@StarsailsClover
const b=await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:true,
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--font-render-hinting=none']});
const pg=await b.newPage(); await pg.setViewport({width:1600,height:1000});
pg.on('pageerror',e=>console.log('ERR',e.message));
await pg.goto(`http://127.0.0.1:${server.address().port}/?irisLock=${process.env.IRISLOCK ?? 1}&irisGap=${process.env.IRISGAP ?? 1}`,{waitUntil:'load'});
await pg.waitForFunction('window.__studio', {timeout:20000});
const skinArg = process.argv[2];
if (skinArg) {
  fs.copyFileSync(path.resolve(skinArg), path.join(root, path.basename(skinArg)));
  const rect = (s) => { const [x, y, w, h] = s.split(',').map(Number); return { x, y, w, h }; };
  const eye = process.argv[3] ? rect(process.argv[3]) : null;
  const iris = process.argv[4] ? rect(process.argv[4]) : null;
  await pg.evaluate((u, e2, i2) => window.__studio.loadSkin(u, 'skin', e2, i2), '/' + path.basename(skinArg), eye, iris);
  await new Promise((r) => setTimeout(r, 250));
  if (eye && iris) await pg.evaluate((e2, i2) => window.__studio.setRects(e2, i2), eye, iris);
  if (process.env.DBGDUMP) console.log('DBGDUMP', JSON.stringify(await pg.evaluate(() => { const d = window.__studio.dbg(); return d; })));
}
await new Promise(r=>setTimeout(r,1500));
await pg.evaluate(()=>{window.__studio.pause();window.__studio.seek(3.2);});
await pg.screenshot({path:'out/ui.png'});
const el=await pg.$('main canvas'); await el.screenshot({path:'out/frame_palsy.png'});
await pg.evaluate(()=>window.__studio.seek(0.15));
await el.screenshot({path:'out/frame_neutral.png'});
const b64=await pg.evaluate(async()=>{
  const {blob, ms} = await window.__studio.encode(8);
  const buf=new Uint8Array(await blob.arrayBuffer());
  let s=''; const CH=0x8000;
  for(let i=0;i<buf.length;i+=CH) s+=String.fromCharCode.apply(null,buf.subarray(i,i+CH));
  return {b64:btoa(s), ms};
});
fs.mkdirSync('out',{recursive:true});
fs.writeFileSync(process.env.OUT || 'out/trochlear_slide.mp4', Buffer.from(b64.b64,'base64'));
console.log('mp4', (fs.statSync('out/trochlear_slide.mp4').size/1024).toFixed(0)+'KB', 'encode', (b64.ms/1000).toFixed(1)+'s');
await b.close(); server.close();
