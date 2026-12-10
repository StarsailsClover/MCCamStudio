import puppeteer from 'puppeteer-core';
const url = process.argv[2] || 'http://127.0.0.1:4180/';
const out = process.argv[3] || 'out_world.png';
const wait = +(process.argv[4] || 9000);
const b=await puppeteer.launch({executablePath:'/usr/local/bin/chromium',headless:true,
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const pg=await b.newPage(); await pg.setViewport({width:1280,height:800});
pg.on('pageerror',e=>console.log('PAGEERR:',e.stack||e.message));
pg.on('requestfailed',r=>console.log('REQFAIL',r.url()));
pg.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url());});
pg.on('console',m=>{ if(m.type()==='error') console.log('CONSOLE:',m.text()); });
await pg.goto(url,{waitUntil:'load'});
await new Promise(r=>setTimeout(r,wait));
console.log(await pg.evaluate(()=>JSON.stringify({w:window.__world&&{chunks:__world.chunks,quads:__world.quads,mats:__world.mats,loadMs:Math.round(__world.loadMs),meshMs:Math.round(__world.meshMs)}})));
await pg.screenshot({path:out});
console.log('shot',out);
await b.close();
