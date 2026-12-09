/* Minecraft 风格眼珠 + 四条肌肉带（绕眼球版）
   由用户提供的单文件模型抽出，去掉自带 RAF / 事件，改成可被外部逐帧驱动。 */
/* ---- 向量 / 矩阵工具 ---- */
function vSub(a,b){return [a[0]-b[0],a[1]-b[1],a[2]-b[2]];}
function vCross(a,b){return [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];}
function vDot(a,b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
function vNorm(a){var l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l];}
function vLen(a){return Math.hypot(a[0],a[1],a[2]);}
function m4Perspective(fovy,asp,n,f){var t=1/Math.tan(fovy/2);return new Float32Array([t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]);}
function m4LookAt(e,c,u){var z=vNorm(vSub(e,c));var x=vNorm(vCross(u,z));var y=vCross(z,x);
 var tx=-vDot(x,e),ty=-vDot(y,e),tz=-vDot(z,e);
 return new Float32Array([x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, tx,ty,tz,1]);}
/* 由正交基 + 中心 + 半extent 生成盒模型矩阵（列主序） */
function m4Box(ux,uy,uz,c,h){return new Float32Array([
 ux[0]*h[0],ux[1]*h[0],ux[2]*h[0],0,
 uy[0]*h[1],uy[1]*h[1],uy[2]*h[1],0,
 uz[0]*h[2],uz[1]*h[2],uz[2]*h[2],0,
 c[0],c[1],c[2],1]);}
/* 仅旋转部分（法线用） */
function m4Rot(ux,uy,uz){return new Float32Array([ux[0],ux[1],ux[2],0, uy[0],uy[1],uy[2],0, uz[0],uz[1],uz[2],0, 0,0,0,1]);}
function hexToRgb(hex){var h=String(hex).replace('#','');if(h.length===3){h=h[0]+h[0]+h[1]+h[1]+h[2]+h[2];}var n=parseInt(h,16);return [(n>>16&255)/255,(n>>8&255)/255,(n&255)/255];}
function clamp(v,a,b){return v<a?a:(v>b?b:v);}
/* ---- 单位立方体几何（逐面法线，硬边平面着色） ---- */
var CUBE=(function(){
 var faces=[
  {n:[1,0,0],v:[[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]]},
  {n:[-1,0,0],v:[[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,-1,-1]]},
  {n:[0,1,0],v:[[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1]]},
  {n:[0,-1,0],v:[[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]]},
  {n:[0,0,1],v:[[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]},
  {n:[0,0,-1],v:[[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1]]}];
 var pos=[],nor=[],idx=[];
 for(var i=0;i<faces.length;i++){var f=faces[i];var b=i*4;
  for(var k=0;k<4;k++){pos.push(f.v[k][0],f.v[k][1],f.v[k][2]);nor.push(f.n[0],f.n[1],f.n[2]);}
  idx.push(b,b+1,b+2,b,b+2,b+3);}
 return {pos:new Float32Array(pos),nor:new Float32Array(nor),idx:new Uint16Array(idx)};
})();
var EYE_DEFAULTS={
 scleraTop:'#bcd9ea', scleraBottom:'#f2f4f5',
 irisSplit:false, irisTop:'#2e6f9c', irisBottom:'#2fb9c9',
 irisProtrude:true,
 gazeX:0, gazeY:0,
 stretchTop:0, stretchBottom:0, stretchLeft:0, stretchRight:0,
 muscleColor:'#d4574a'
};

class MinecraftEye{
 constructor(canvas,opts){
  opts=opts||{};
  this.canvas=canvas;
  var gl=canvas.getContext('webgl',{antialias:true,preserveDrawingBuffer:true})||canvas.getContext('experimental-webgl');
  if(!gl){throw new Error('当前环境不支持 WebGL');}
  this.gl=gl;
  this.state=Object.assign({},EYE_DEFAULTS);
  this.view={yaw:-0.65,pitch:0.32,dist:9};
  this._initGL();
  if(opts.events){this._bindEvents();}
  if(opts.loop){
   var self=this;
   this._loop=function(){self._resize();self.render();self._raf=requestAnimationFrame(self._loop);};
   this._raf=requestAnimationFrame(this._loop);
  }
 }
 /* ---- 公共 API ---- */
 setScleraColors(top,bottom){this.state.scleraTop=top;this.state.scleraBottom=bottom;return this;}
 setIrisColor(c){this.state.irisTop=c;this.state.irisBottom=c;return this;}
 setIrisSplitColors(top,bottom){this.state.irisTop=top;this.state.irisBottom=bottom;return this;}
 setIrisSplit(on){this.state.irisSplit=!!on;return this;}
 setIrisProtrude(on){this.state.irisProtrude=!!on;return this;}
 setGaze(x,y){this.state.gazeX=clamp(x,-1,1);this.state.gazeY=clamp(y,-1,1);return this;}
 setMuscleStretch(side,t){var v=clamp(t,0,1);
  if(side==='top')this.state.stretchTop=v;
  else if(side==='bottom')this.state.stretchBottom=v;
  else if(side==='left')this.state.stretchLeft=v;
  else if(side==='right')this.state.stretchRight=v;
  return this;}
 setMuscleColor(c){this.state.muscleColor=c;return this;}
 reset(){this.state=Object.assign({},EYE_DEFAULTS);this.view={yaw:-0.65,pitch:0.32,dist:9};return this;}
 dispose(){if(this._raf)cancelAnimationFrame(this._raf);this._unbindEvents();}
 /* ---- 内部：GL 初始化 ---- */
 _initGL(){
  var gl=this.gl;
  var vs='attribute vec3 aPos;attribute vec3 aNormal;uniform mat4 uProj;uniform mat4 uView;uniform mat4 uModel;uniform mat4 uModelRot;varying vec3 vN;'+
   'void main(){vN=(uModelRot*vec4(aNormal,0.0)).xyz;gl_Position=uProj*uView*uModel*vec4(aPos,1.0);}';
  var fs='precision mediump float;uniform vec3 uColor;varying vec3 vN;'+
   'void main(){vec3 L=normalize(vec3(0.45,0.75,0.55));float d=max(dot(normalize(vN),L),0.0);vec3 c=uColor*(0.46+0.62*d);gl_FragColor=vec4(c,1.0);}';
  function sh(type,src){var s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
   if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){throw new Error(gl.getShaderInfoLog(s));}return s;}
  var prog=gl.createProgram();
  gl.attachShader(prog,sh(gl.VERTEX_SHADER,vs));
  gl.attachShader(prog,sh(gl.FRAGMENT_SHADER,fs));
  gl.linkProgram(prog);
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS)){throw new Error(gl.getProgramInfoLog(prog));}
  this.prog=prog;gl.useProgram(prog);
  this.loc={aPos:gl.getAttribLocation(prog,'aPos'),aNormal:gl.getAttribLocation(prog,'aNormal'),
   uProj:gl.getUniformLocation(prog,'uProj'),uView:gl.getUniformLocation(prog,'uView'),
   uModel:gl.getUniformLocation(prog,'uModel'),uModelRot:gl.getUniformLocation(prog,'uModelRot'),
   uColor:gl.getUniformLocation(prog,'uColor')};
  this.bufPos=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.bufPos);gl.bufferData(gl.ARRAY_BUFFER,CUBE.pos,gl.STATIC_DRAW);
  this.bufNor=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.bufNor);gl.bufferData(gl.ARRAY_BUFFER,CUBE.nor,gl.STATIC_DRAW);
  this.bufIdx=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.bufIdx);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,CUBE.idx,gl.STATIC_DRAW);
  this.bufMPos=gl.createBuffer();this.bufMNor=gl.createBuffer();this.bufMIdx=gl.createBuffer();
  gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);
  gl.clearColor(0.114,0.137,0.169,1);
 }
 /* ---- 内部：视角交互 ---- */
 _bindEvents(){
  var self=this,cv=this.canvas;
  this._pd=function(e){self._drag={x:e.clientX,y:e.clientY,id:e.pointerId};cv.setPointerCapture(e.pointerId);};
  this._pm=function(e){if(!self._drag||e.pointerId!==self._drag.id)return;
   var dx=e.clientX-self._drag.x,dy=e.clientY-self._drag.y;self._drag.x=e.clientX;self._drag.y=e.clientY;
   self.view.yaw+=dx*0.008;self.view.pitch=clamp(self.view.pitch+dy*0.008,-1.25,1.25);};
  this._pu=function(e){if(self._drag&&e.pointerId===self._drag.id)self._drag=null;};
  this._wh=function(e){e.preventDefault();self.view.dist=clamp(self.view.dist+e.deltaY*0.01,5,16);};
  cv.addEventListener('pointerdown',this._pd);
  cv.addEventListener('pointermove',this._pm);
  cv.addEventListener('pointerup',this._pu);
  cv.addEventListener('pointercancel',this._pu);
  cv.addEventListener('wheel',this._wh,{passive:false});
 }
 _unbindEvents(){
  var cv=this.canvas;
  cv.removeEventListener('pointerdown',this._pd);
  cv.removeEventListener('pointermove',this._pm);
  cv.removeEventListener('pointerup',this._pu);
  cv.removeEventListener('pointercancel',this._pu);
  cv.removeEventListener('wheel',this._wh);
 }
 _resize(){
  var cv=this.canvas,dpr=Math.min(window.devicePixelRatio||1,2);
  var w=Math.max(1,Math.round(cv.clientWidth*dpr)),h=Math.max(1,Math.round(cv.clientHeight*dpr));
  if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;}
 }
 /* ---- 内部：场景装配（眼白 / 眼眸 / 肌肉 / 锚点端板） ---- */
 _buildBoxes(){
  var s=this.state,boxes=[];
  var X=[1,0,0],Y=[0,1,0],Z=[0,0,1];
  /* 眼白：上下两半硬分界 */
  boxes.push({ux:X,uy:Y,uz:Z,c:[0,-0.5,0],h:[1,0.5,1],color:s.scleraBottom});
  boxes.push({ux:X,uy:Y,uz:Z,c:[0,0.5,0],h:[1,0.5,1],color:s.scleraTop});
  /* 眼眸面板：正面(+Z)滑移；微凸开关控制 z */
  var gx=s.gazeX*0.40, gy=s.gazeY*0.30;
  var zc=s.irisProtrude?1.045:1.002;
  if(s.irisSplit){
   boxes.push({ux:X,uy:Y,uz:Z,c:[gx,gy+0.325,zc],h:[0.55,0.325,0.06],color:s.irisTop});
   boxes.push({ux:X,uy:Y,uz:Z,c:[gx,gy-0.325,zc],h:[0.55,0.325,0.06],color:s.irisBottom});
  }else{
   boxes.push({ux:X,uy:Y,uz:Z,c:[gx,gy,zc],h:[0.55,0.65,0.06],color:s.irisTop});
  }
  /* 肌肉：虹膜端连接整条虹膜边（宽=该边长）；每条只在离眼球远、偏后的位置折一次；
     上/下/左三条起点并到眼球后方 P；右侧保持直连固定端板 */
  var P=[0,0,-2.20];
  var RA=[3.0+s.stretchRight*1.6,0,0.0];
  var HT=0.30;   /* 肌肉带半厚：0.05 → 0.30，总厚 0.60（原 0.10 的 6x） */
  function vAdd(a,b){return [a[0]+b[0],a[1]+b[1],a[2]+b[2]];}
  function vMul(a,k){return [a[0]*k,a[1]*k,a[2]*k];}
  function makeRibbon(rings,color,opt){
   opt=opt||{};
   var cs=[],pos=[],nor=[],idx=[];
   for(var i=0;i<rings.length;i++){
    var r=rings[i],pv=rings[Math.max(0,i-1)].c,nx=rings[Math.min(rings.length-1,i+1)].c;
    var d=vNorm(vSub(nx,pv));
    var u=r.u;
    if(!r.n){var dp=vDot(u,d);u=vNorm(vSub(u,vMul(d,dp)));}
    var n=r.n?r.n:vNorm(vCross(u,d));
    var ht=(r.ht===undefined?HT:r.ht);
    cs.push([vAdd(r.c,vAdd(vMul(u,r.hw),vMul(n,ht))),
             vAdd(r.c,vAdd(vMul(u,-r.hw),vMul(n,ht))),
             vAdd(r.c,vAdd(vMul(u,-r.hw),vMul(n,-ht))),
             vAdd(r.c,vAdd(vMul(u,r.hw),vMul(n,-ht)))]);
   }
   function quad(p0,p1,p2,p3,ref){
    var nrm=vNorm(vCross(vSub(p1,p0),vSub(p3,p0)));
    var qc=vMul(vAdd(vAdd(p0,p1),vAdd(p2,p3)),0.25);
    if(vDot(nrm,vSub(qc,ref))<0){nrm=vMul(nrm,-1);}
    var b=pos.length/3,q=[p0,p1,p2,p3];
    for(var j=0;j<4;j++){pos.push(q[j][0],q[j][1],q[j][2]);nor.push(nrm[0],nrm[1],nrm[2]);}
    idx.push(b,b+1,b+2,b,b+2,b+3);
   }
   for(var m=0;m<cs.length-1;m++){
    var segMid=vMul(vAdd(rings[m].c,rings[m+1].c),0.5);
    for(var k=0;k<4;k++){
     var a1=cs[m][k],b1=cs[m][(k+1)%4],c1=cs[m+1][(k+1)%4],d1=cs[m+1][k];
     var qc=vMul(vAdd(vAdd(a1,b1),vAdd(c1,d1)),0.25);
     quad(a1,b1,c1,d1,vAdd(segMid,vMul(vSub(qc,segMid),0.5)));
    }
   }
   var L=cs.length-1;
   var d0=vNorm(vSub(rings[1].c,rings[0].c)),dL=vNorm(vSub(rings[L].c,rings[L-1].c));
   if(opt.capA!==false)quad(cs[0][0],cs[0][3],cs[0][2],cs[0][1],vAdd(rings[0].c,vMul(d0,0.1)));
   if(opt.capB!==false)quad(cs[L][0],cs[L][1],cs[L][2],cs[L][3],vAdd(rings[L].c,vMul(dL,-0.1)));
   boxes.push({kind:'mesh',mesh:{pos:new Float32Array(pos),nor:new Float32Array(nor),idx:new Uint16Array(idx)},color:color});
  }
  var arms=[
   {B:[gx,gy+0.65,1.0], T:[gx,1.55,-1.05],  st:s.stretchTop,    u:[1,0,0], W:1.10},
   {B:[gx,gy-0.65,1.0], T:[gx,-1.55,-1.05], st:s.stretchBottom, u:[1,0,0], W:1.10},
   {B:[gx-0.55,gy,1.0], T:[-1.65,gy,-1.05], st:s.stretchLeft,   u:[0,1,0], W:1.30}];
  var GAP=1.10/20;      /* 虹膜端中缝宽：1/20 虹膜宽 */
  function splitArm(B,T,u,WB,WT,mid,nEnd,gap,t){
   gap=(gap===undefined?GAP:gap);
   t=(t===undefined?0.5:t);
   var M=vAdd(B,vMul(vSub(T,B),t)), WM=WB+(WT-WB)*t;
   /* 主带：M → T(→ 后方) */
   var band=[{c:M,u:u,hw:WM/2},{c:T,u:u,hw:WT/2}];
   if(mid)band.push({c:mid,u:u,hw:WT/2});
   makeRibbon(band,s.muscleColor,{capA:false});
   /* 两条叉：B → M，中缝从 0 渐开到 GAP */
   var Bs=nEnd?[B[0],B[1],1.002-HT]:B;   /* 虹膜端环整体退到 z=0.952，端面 1.002，避免与眼白共面闪烁 */
   for(var sg=-1;sg<=1;sg+=2){
    var hwB=(WB-gap)/4, offB=sg*(gap/2+hwB);
    var hwM=WM/4, offM=sg*hwM;
    var rB={c:vAdd(Bs,vMul(u,offB)),u:u,hw:hwB};
    if(nEnd)rB.n=nEnd;
    makeRibbon([rB,{c:vAdd(M,vMul(u,offM)),u:u,hw:hwM}],s.muscleColor,{capB:false});
   }
  }
  for(var ai=0;ai<arms.length;ai++){
   var ar=arms[ai], pk=[P[0],P[1],P[2]-ar.st*1.6];
   splitArm(ar.B,ar.T,ar.u,ar.W,0.55,pk,[0,0,1]);
  }
  /* 右侧：直连，不折；同样在端板到虹膜的中点分叉 */
  splitArm([gx+0.55,gy,1.0],RA,[0,1,0],1.30,0.55,null,[0,0,1],0.60,0.75);
  /* 端板：眼球后方公共起点一块（三条共用） + 右侧固定端一块 */
  boxes.push({ux:[1,0,0],uy:[0,1,0],uz:[0,0,1],c:P,h:[0.30,0.30,0.05],color:'#c9ced2'});
  var rz=vNorm(vSub([gx+0.55,gy,1.0],RA));
  var rref=Math.abs(rz[1])>0.9?[1,0,0]:[0,1,0];
  var rx=vNorm(vCross(rref,rz)), ry=vCross(rz,rx);
  boxes.push({ux:rx,uy:ry,uz:rz,c:RA,h:[0.30,0.30,0.05],color:'#c9ced2'});
  return boxes;
 }
 /* ---- 渲染一帧 ---- */
 render(){
  var gl=this.gl;
  gl.viewport(0,0,this.canvas.width,this.canvas.height);
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  var asp=this.canvas.width/this.canvas.height;
  var proj=m4Perspective(0.9,asp,0.1,60);
  var v=this.view;
  var eye=[Math.cos(v.pitch)*Math.sin(v.yaw)*v.dist, Math.sin(v.pitch)*v.dist, Math.cos(v.pitch)*Math.cos(v.yaw)*v.dist];
  var view=m4LookAt(eye,[0,0,0],[0,1,0]);
  this.lastProj=proj;this.lastView=view;
  gl.useProgram(this.prog);
  gl.uniformMatrix4fv(this.loc.uProj,false,proj);
  gl.uniformMatrix4fv(this.loc.uView,false,view);
  gl.bindBuffer(gl.ARRAY_BUFFER,this.bufPos);gl.enableVertexAttribArray(this.loc.aPos);gl.vertexAttribPointer(this.loc.aPos,3,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,this.bufNor);gl.enableVertexAttribArray(this.loc.aNormal);gl.vertexAttribPointer(this.loc.aNormal,3,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.bufIdx);
  var boxes=this._buildBoxes();
  var ident=m4Rot([1,0,0],[0,1,0],[0,0,1]);
  for(var i=0;i<boxes.length;i++){
   var b=boxes[i];
   var c=hexToRgb(b.color);
   gl.uniform3f(this.loc.uColor,c[0],c[1],c[2]);
   if(b.kind==='mesh'){
    gl.uniformMatrix4fv(this.loc.uModel,false,ident);
    gl.uniformMatrix4fv(this.loc.uModelRot,false,ident);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.bufMPos);gl.bufferData(gl.ARRAY_BUFFER,b.mesh.pos,gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(this.loc.aPos,3,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.bufMNor);gl.bufferData(gl.ARRAY_BUFFER,b.mesh.nor,gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(this.loc.aNormal,3,gl.FLOAT,false,0,0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.bufMIdx);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,b.mesh.idx,gl.DYNAMIC_DRAW);
    gl.drawElements(gl.TRIANGLES,b.mesh.idx.length,gl.UNSIGNED_SHORT,0);
    continue;
   }
   gl.uniformMatrix4fv(this.loc.uModel,false,m4Box(b.ux,b.uy,b.uz,b.c,b.h));
   gl.uniformMatrix4fv(this.loc.uModelRot,false,m4Rot(b.ux,b.uy,b.uz));
   gl.bindBuffer(gl.ARRAY_BUFFER,this.bufPos);gl.vertexAttribPointer(this.loc.aPos,3,gl.FLOAT,false,0,0);
   gl.bindBuffer(gl.ARRAY_BUFFER,this.bufNor);gl.vertexAttribPointer(this.loc.aNormal,3,gl.FLOAT,false,0,0);
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.bufIdx);
   gl.drawElements(gl.TRIANGLES,CUBE.idx.length,gl.UNSIGNED_SHORT,0);
  }
 }
}

export { MinecraftEye, EYE_DEFAULTS };
