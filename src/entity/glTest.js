/* WebGL2 三步法第 2 步：无贴图盒子
 * 六个面各给一个颜色，开深度测试，从斜角看；读取若干像素判断
 * 是否同时存在多个面、是否互相穿插。
 */
//    GitHub@StarsailsClover
import { buildRig } from './rig.js';
import { faceUV } from './boxUV.js';
import { HUMANOID } from './parts.js';
const cv = document.getElementById('c');
const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true });

const VS = `#version 300 es
in vec3 aPos; in vec2 aUV; uniform mat4 uMVP; out vec2 vUV;
void main(){ vUV = aUV; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const FS = `#version 300 es
precision mediump float; in vec2 vUV; out vec4 o; uniform sampler2D uTex;
void main(){ o = texture(uTex, vUV); }`;
const mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
const p = gl.createProgram();
gl.attachShader(p, mk(gl.VERTEX_SHADER, VS));
gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(p); gl.useProgram(p);

/* 第 3 步：直接吃 buildRig() 的 42 面，用 boxUV 的 texel 矩形采贴图 */
const parts = buildRig(HUMANOID, {});            // T-pose，验证 UV 足够
const data = [];
const S = 0.9375 / 16;
for (const f of parts) {
  const [u0, v0, u1, v1] = f.uv;
  const uvq = faceUV(f.dir, f.corners, [u0, v0, u1, v1]).map(([u, v]) => [u / 64, 1 - v / 64]);
  const c = f.corners;
  for (const k of [0, 1, 2, 0, 2, 3]) data.push(c[k][0] * S, c[k][1] * S, c[k][2] * S, uvq[k][0], uvq[k][1]);
}
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);

const tex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, tex);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 0, 255, 255]));
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
window.__texReady = new Promise((res) => {
  const img = new Image();
  img.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    draw();
    res(true);
  };
  img.onerror = () => res(false);
  img.src = '/entity/zombie.png';
});

const mul = (a, b) => a.map((_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[(i & 12) + k] * b[k * 4 + (i & 3)], 0));
const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]); };
function lookAt(e, c, u) {
  let z = [e[0]-c[0], e[1]-c[1], e[2]-c[2]]; const lz = Math.hypot(...z); z = z.map(v => v / lz);
  let x = [u[1]*z[2]-u[2]*z[1], u[2]*z[0]-u[0]*z[2], u[0]*z[1]-u[1]*z[0]]; const lx = Math.hypot(...x); x = x.map(v => v / lx);
  const y = [z[1]*x[2]-z[2]*x[1], z[2]*x[0]-z[0]*x[2], z[0]*x[1]-z[1]*x[0]];
  return new Float32Array([x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0,
    -(x[0]*e[0]+x[1]*e[1]+x[2]*e[2]), -(y[0]*e[0]+y[1]*e[1]+y[2]*e[2]), -(z[0]*e[0]+z[1]*e[1]+z[2]*e[2]), 1]);
}
const V = lookAt([1.1, 0.2, 1.5], [0, 0.15, 0], [0, -1, 0]);   // 模型 y 向下
const P = persp(38 * Math.PI / 180, cv.width / cv.height, 0.1, 100);

function draw() {
  const M = new Float32Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++)
    M[i * 4 + j] = P[i] * V[j * 4] + P[4 + i] * V[j * 4 + 1] + P[8 + i] * V[j * 4 + 2] + P[12 + i] * V[j * 4 + 3];
  gl.useProgram(p);
  gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uMVP'), false, M);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.05, 0.05, 0.08, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, data.length / 5);
}
draw();

window.__probe = () => {
  const px = new Uint8Array(4);
  const hit = new Map();
  for (let y = 10; y < cv.height; y += 4)
    for (let x = 10; x < cv.width; x += 4) {
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const k = `${px[0]},${px[1]},${px[2]}`;
      hit.set(k, (hit.get(k) || 0) + 1);
    }
  const ent = [...hit].filter(([k]) => k !== '13,13,20');
  gl.readPixels(cv.width >> 1, cv.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return { center: [...px], faces: parts.length, verts: data.length / 5,
    covered: ent.reduce((s, [, n]) => s + n, 0), distinct: ent.length,
    placeholder: hit.get('255,0,255') || 0 };
};
window.__glErr = gl.getError();
