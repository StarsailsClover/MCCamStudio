import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const MIME={'.html':'text/html','.png':'image/png','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const root=path.resolve('dist');
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]); if(u==='/')u='/index.html';
 const p=path.join(root,u); fs.readFile(p,(e,b)=>{if(e){r.writeHead(404);r.end('nf');return;}
  r.writeHead(200,{'content-type':MIME[path.extname(p)]||'application/octet-stream','cache-control':'no-store'});r.end(b);});});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const b=await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:true,
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const pg=await b.newPage(); await pg.setViewport({width:1280,height:960});
await pg.goto(`http://127.0.0.1:${srv.address().port}/world.html`,{waitUntil:'load'});
await new Promise(r=>setTimeout(r,2000));
const r = await pg.evaluate(async ()=>{
  const s=window.__studio; s.pause();
  const N=240, t0=performance.now();
  for(let i=0;i<N;i++){ s.draw(i/30); }
  // 强制 GPU 同步：读 1 像素
  const c=document.querySelector('main canvas'); const gl=c.getContext('webgl2')||c.getContext('webgl');
  if(gl){const px=new Uint8Array(4); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);}
  const drawMs=performance.now()-t0;
  const t1=performance.now(); const st=await s.encode(2);
  const encMs=performance.now()-t1;
  return {drawMs, frames:N, fps:N/(drawMs/1000), encode2s:encMs, encodeMsReported:st.ms};
});
console.log(JSON.stringify(r,null,1));
await b.close(); srv.close();
