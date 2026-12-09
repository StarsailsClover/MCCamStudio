/* WebGL2 上下文 + 两套着色器（贴图角色 / 实体光照）+ 基础几何工具 */
export const CANVAS_SIZE = 1024;
//    GitHub@StarsailsClover

const canvas = document.createElement('canvas');
canvas.width = CANVAS_SIZE;
canvas.height = CANVAS_SIZE;

const gl = canvas.getContext('webgl2', {
  alpha: true, premultipliedAlpha: false, antialias: true, preserveDrawingBuffer: false,
});
if (!gl) throw new Error('WebGL2 unavailable');

/* ───────────── 着色器 ───────────── */
const VS_TEX = `#version 300 es
in vec3 aPos; in vec2 aUV; in float aShade; in float aPart; in float aOverlay;
uniform mat4 uProj, uView, uHead;
out vec2 vUV; out float vShade; out float vOverlay;
void main(){
  vec4 p = vec4(aPos,1.0);
  if (aPart > 0.5) p = uHead * p;
  gl_Position = uProj * uView * p;
  vUV = aUV; vShade = aShade; vOverlay = aOverlay;
}`;
const FS_TEX = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUV; in float vShade; in float vOverlay;
out vec4 o;
void main(){
  vec4 c = texture(uTex, vUV);
  if (vOverlay > 0.5 && c.a < 0.05) discard;
  float a = mix(1.0, c.a, vOverlay);
  if (a < 0.02) discard;
  o = vec4(c.rgb * vShade, a);
}`;

const VS_LIT = `#version 300 es
in vec3 aPos; in vec3 aNrm; in vec3 aCol;
uniform mat4 uProj, uView, uModel;
out vec3 vN; out vec3 vC;
void main(){
  vec4 w = uModel * vec4(aPos,1.0);
  gl_Position = uProj * uView * w;
  vN = mat3(uModel) * aNrm;
  vC = aCol;
}`;
const FS_LIT = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vC;
uniform vec3 uLight;
out vec4 o;
void main(){
  vec3 n = normalize(vN);
  float d = max(dot(n, normalize(uLight)), 0.0);
  o = vec4(vC * (0.58 + 0.55 * d), 1.0);
}`;

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function link(vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

const progTex = link(VS_TEX, FS_TEX);
const progLit = link(VS_LIT, FS_LIT);

const texLoc = {
  p: progTex,
  aPos: gl.getAttribLocation(progTex, 'aPos'),
  aUV: gl.getAttribLocation(progTex, 'aUV'),
  aShade: gl.getAttribLocation(progTex, 'aShade'),
  aPart: gl.getAttribLocation(progTex, 'aPart'),
  aOverlay: gl.getAttribLocation(progTex, 'aOverlay'),
  uProj: gl.getUniformLocation(progTex, 'uProj'),
  uView: gl.getUniformLocation(progTex, 'uView'),
  uHead: gl.getUniformLocation(progTex, 'uHead'),
  uTex: gl.getUniformLocation(progTex, 'uTex'),
};
const litLoc = {
  p: progLit,
  aPos: gl.getAttribLocation(progLit, 'aPos'),
  aNrm: gl.getAttribLocation(progLit, 'aNrm'),
  aCol: gl.getAttribLocation(progLit, 'aCol'),
  uProj: gl.getUniformLocation(progLit, 'uProj'),
  uView: gl.getUniformLocation(progLit, 'uView'),
  uModel: gl.getUniformLocation(progLit, 'uModel'),
  uLight: gl.getUniformLocation(progLit, 'uLight'),
};

gl.disable(gl.CULL_FACE);

/* ───────────── 网格 ───────────── */
export function makeTexMesh(data) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
//    GitHub@StarsailsClover
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const S = 8 * 4;
  const A = (loc, n, off) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, n, gl.FLOAT, false, S, off * 4);
  };
  A(texLoc.aPos, 3, 0); A(texLoc.aUV, 2, 3);
  A(texLoc.aShade, 1, 5); A(texLoc.aPart, 1, 6); A(texLoc.aOverlay, 1, 7);
  gl.bindVertexArray(null);
  return { vao, vbo, count: data.length / 8 };
}

export function makeLitMesh(data) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const S = 9 * 4;
  const A = (loc, n, off) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, n, gl.FLOAT, false, S, off * 4);
  };
  A(litLoc.aPos, 3, 0); A(litLoc.aNrm, 3, 3); A(litLoc.aCol, 3, 6);
  gl.bindVertexArray(null);
  return { vao, count: data.length / 9 };
}

export function uploadSkinTexture(pixels) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return t;
}

export function updateTexMesh(mesh, data) {
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  mesh.count = data.length / 8;
}

/* 1×1 纯色贴图：眼睑 / 睫毛这种纯色面用它，省掉贴图坐标 */
export function makeSolidTexture(rgb) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([...rgb, 255]));
  return t;
}

export function setSolid(tex, rgb) {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([rgb[0] | 0, rgb[1] | 0, rgb[2] | 0, 255]));
}

/* 4×1 的睫毛条贴图（左眼 2 texel + 右眼 2 texel） */
export function makeLashTexture(px) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return t;
}

export function makeIrisTexture(px) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return t;
}

export function updateLashTexture(t, px) {
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
}

export function updateSkinTexture(t, pixels) {
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
}

/* ───────────── 矩阵 ───────────── */
export const M = {
  persp(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  },
//    GitHub@StarsailsClover
  look(e, c, up) {
    let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]];
    let l = Math.hypot(...z); z = z.map(v => v / l);
    let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
    l = Math.hypot(...x); x = x.map(v => v / l);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]),
      -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]),
      -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1]);
  },
  mul(a, b) {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
    return o;
  },
  head(rz, rx) {
    const cz = Math.cos(rz), sz = Math.sin(rz), cx = Math.cos(rx), sx = Math.sin(rx);
    const A = new Float32Array([cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const B = new Float32Array([1, 0, 0, 0, 0, cx, -sx, 0, 0, sx, cx, 0, 0, 0, 0, 1]);
    const R = M.mul(A, B);
    const p = [0, 24, 0];
    R[12] = p[0] - (R[0] * p[0] + R[4] * p[1] + R[8] * p[2]);
    R[13] = p[1] - (R[1] * p[0] + R[5] * p[1] + R[9] * p[2]);
    R[14] = p[2] - (R[2] * p[0] + R[6] * p[1] + R[10] * p[2]);
    return R;
  },
  translate(x, y, z) {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  },
  identity() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
  scale(x, y, z) { return new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]); },
};

export function projectPoint(proj, view, model, p) {
  const m = model;
  let q = p;
  if (m) q = [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
//    GitHub@StarsailsClover
              m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
              m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
  const v = view;
  const e = [v[0] * q[0] + v[4] * q[1] + v[8] * q[2] + v[12],
             v[1] * q[0] + v[5] * q[1] + v[9] * q[2] + v[13],
             v[2] * q[0] + v[6] * q[1] + v[10] * q[2] + v[14]];
  const P = proj;
  const cx = P[0] * e[0] + P[4] * e[1] + P[8] * e[2] + P[12];
  const cy = P[1] * e[0] + P[5] * e[1] + P[9] * e[2] + P[13];
  const cw = P[3] * e[0] + P[7] * e[1] + P[11] * e[2] + P[15];
  return [(cx / cw * 0.5 + 0.5) * CANVAS_SIZE, (1 - (cy / cw * 0.5 + 0.5)) * CANVAS_SIZE];
}

/* ───────────── 绘制 ───────────── */
export function beginFrame() {
  gl.viewport(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}

export function drawTexMesh(mesh, { proj, view, head }, texture) {
  gl.useProgram(progTex);
  gl.uniformMatrix4fv(texLoc.uProj, false, proj);
  gl.uniformMatrix4fv(texLoc.uView, false, view);
  gl.uniformMatrix4fv(texLoc.uHead, false, head);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(texLoc.uTex, 0);
  gl.bindVertexArray(mesh.vao);
//    GitHub@StarsailsClover
  gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
}

export function drawLitMesh(mesh, { proj, view, model, light = [0.45, 0.8, 0.55] }) {
  gl.useProgram(progLit);
  gl.uniformMatrix4fv(litLoc.uProj, false, proj);
  gl.uniformMatrix4fv(litLoc.uView, false, view);
  gl.uniformMatrix4fv(litLoc.uModel, false, model || M.identity());
  gl.uniform3fv(litLoc.uLight, light);
  gl.bindVertexArray(mesh.vao);
  gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
}

export { canvas as glCanvas, gl };
