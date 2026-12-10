import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('web');
const MIME={'.html':'text/html','.js':'text/javascript','.png':'image/png','.json':'application/json','.mca':'application/octet-stream'};
const srv=http.createServer((q,r)=>{
  let u=decodeURIComponent(q.url.split('?')[0]); if(u==='/')u='/index.html';
  const p=path.join(root,u);
  fs.readFile(p,(e,b)=>{ if(e){r.writeHead(404);r.end('nf');return;}
    r.writeHead(200,{'content-type':MIME[path.extname(p)]||'application/octet-stream','cache-control':'no-store'}); r.end(b); });
});
srv.listen(4180,()=>console.log('http://127.0.0.1:4180'));
