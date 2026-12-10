import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [url, outDir, N, W, H] = [process.argv[2], process.argv[3], +(process.argv[4]||60), +(process.argv[5]||1280), +(process.argv[6]||800)];
fs.mkdirSync(outDir, { recursive: true });
const b=await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:true,
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const pg=await b.newPage(); await pg.setViewport({width:W,height:H});
await pg.goto(url,{waitUntil:'load'});
await pg.waitForFunction('window.__ready && window.__ready()',{timeout:60000});
const y0 = -0.9;
for (let i=0;i<N;i++){
  const yaw = y0 + (i/N)*Math.PI*1.15;
  await pg.evaluate((y)=>window.__setCam(y,0.34,52,74), yaw);
  await new Promise(r=>setTimeout(r,140));
  await pg.screenshot({path:`${outDir}/f${String(i).padStart(3,'0')}.png`});
}
console.log('frames',N);
await b.close();
