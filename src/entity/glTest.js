/* WebGL2 三步法第 2 步：无贴图盒子
 * 六个面各给一个颜色，开深度测试，从斜角看；读取若干像素判断
 * 是否同时存在多个面、是否互相穿插。
 */
//    GitHub@StarsailsClover
const cv = document.getElementById('c');
const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true });

const VS = `#version 300 es
in vec3 aPos; in vec3 aCol; uniform mat4 uMVP; out vec3 vCol;
void main(){ vCol = aCol; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const FS = `#version 300 es
precision mediump float; in vec3 vCol; out vec4 o;
void main(){ o = vec4(vCol, 1.0); }`;
const mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
const p = gl.createProgram();
gl.attachShader(p, mk(gl.VERTEX_SHADER, VS));
gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(p); gl.useProgram(p);

/* 立方体：每个面两三角，颜色区分面（north 偏红、east 偏绿、up 偏蓝…） */
const F = [
  [[.5,.5,.5],[-.5,.5,.5],[-.5,-.5,.5], [.5,.5,.5],[-.5,-.5,.5],[.5,-.5,.5], [1,0,0]], // south +z
  [[-.5,.5,-.5],[.5,.5,-.5],[.5,-.5,-.5], [-.5,.5,-.5],[.5,-.5,-.5],[-.5,-.5,-.5], [0,1,0]], // north -z
  [[.5,.5,-.5],[.5,.5,.5],[.5,-.5,.5], [.5,.5,-.5],[.5,-.5,.5],[.5,-.5,-.5], [0,0,1]], // east
  [[-.5,.5,.5],[-.5,.5,-.5],[-.5,-.5,-.5], [-.5,.5,.5],[-.5,-.5,-.5],[-.5,-.5,.5], [1,1,0]], // west
  [[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5], [-.5,.5,.5],[.5,.5,-.5],[-.5,.5,-.5], [1,0,1]], // up
  [[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5], [-.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5], [0,1,1]], // down
];
const data = [];
for (const f of F) { const c = f[6]; for (let i = 0; i < 6; i++) data.push(...f[i], ...c); }
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

const mul = (a, b) => a.map((_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[(i & 12) + k] * b[k * 4 + (i & 3)], 0));
const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]); };
function lookAt(e, c, u) {
  let z = [e[0]-c[0], e[1]-c[1], e[2]-c[2]]; const lz = Math.hypot(...z); z = z.map(v => v / lz);
  let x = [u[1]*z[2]-u[2]*z[1], u[2]*z[0]-u[0]*z[2], u[0]*z[1]-u[1]*z[0]]; const lx = Math.hypot(...x); x = x.map(v => v / lx);
  const y = [z[1]*x[2]-z[2]*x[1], z[2]*x[0]-z[0]*x[2], z[0]*x[1]-z[1]*x[0]];
  return new Float32Array([x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0,
    -(x[0]*e[0]+x[1]*e[1]+x[2]*e[2]), -(y[0]*e[0]+y[1]*e[1]+y[2]*e[2]), -(z[0]*e[0]+z[1]*e[1]+z[2]*e[2]), 1]);
}
const V = lookAt([1.7, 1.4, 1.9], [0, 0, 0], [0, 1, 0]);
const P = persp(50 * Math.PI / 180, cv.width / cv.height, 0.1, 100);
const M = new Float32Array(16);
for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++)
  M[i * 4 + j] = P[i] * V[j * 4] + P[4 + i] * V[j * 4 + 1] + P[8 + i] * V[j * 4 + 2] + P[12 + i] * V[j * 4 + 3];

gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uMVP'), false, M);
gl.enable(gl.DEPTH_TEST);
gl.clearColor(0.05, 0.05, 0.08, 1);
gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
gl.drawArrays(gl.TRIANGLES, 0, 36);

window.__probe = () => {
  const px = new Uint8Array(4);
  const hit = new Set();
  for (let y = 20; y < cv.height; y += 20)
    for (let x = 20; x < cv.width; x += 20) {
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      hit.add(`${px[0]},${px[1]},${px[2]}`);
    }
  gl.readPixels(cv.width >> 1, cv.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return { center: [...px], colors: [...hit] };
};
window.__glErr = gl.getError();
