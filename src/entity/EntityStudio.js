/* EntityStudio · WebGL2 版：真 3D 骨架 + boxUV 贴图 + 片段/行为机驱动
 * 贴图放在 public/entity/<kind>.png（从 client.jar 解出来，不进仓库）
 */
//    GitHub@StarsailsClover
import { rigFor } from './parts.js';
import { buildRig, RIG_ROOT } from './rig.js';
import { poseAt, blendPose } from './anim.js';
import { CLIPS } from './clips.js';
import { simulate, MOBS } from './ai.js';

const cv = document.getElementById('cv');
const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true, antialias: true, alpha: false });
const sel = document.getElementById('clip');
const slider = document.getElementById('time');
const hud = document.getElementById('hud');
const aiBox = document.getElementById('ai');
const mobSel = document.getElementById('mob');

for (const [k, m] of Object.entries(MOBS)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = m.name || k;
  mobSel.appendChild(o);
}
for (const k of Object.keys(CLIPS)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = k;
  sel.appendChild(o);
}

/* ---------- 管线 ---------- */
const VS = `#version 300 es
in vec3 aPos; in vec2 aUV; uniform mat4 uMVP; out vec2 vUV;
void main(){ vUV = aUV; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const FS = `#version 300 es
precision mediump float; in vec2 vUV; out vec4 o; uniform sampler2D uTex;
void main(){ vec4 c = texture(uTex, vUV); if (c.a < 0.1) discard; o = c; }`;
const mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
const prog = gl.createProgram();
gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS));
gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(prog); gl.useProgram(prog);

const uMVP = gl.getUniformLocation(prog, 'uMVP');
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
const vbo = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);

const tex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, tex);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 90, 120, 255]));
const NP = () => { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); };
NP();

/* ---------- 相机 ---------- */
const cam = { yaw: Math.PI, pitch: -0.08, dist: 4.0, target: [0, 0.95, 0] };
let drag = null;
cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointerup', () => { drag = null; });
cv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  cam.yaw -= (e.clientX - drag.x) * 0.01;
  cam.pitch = Math.max(-1.2, Math.min(1.2, cam.pitch - (e.clientY - drag.y) * 0.01));
  drag = { x: e.clientX, y: e.clientY };
});
cv.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = Math.max(1.6, Math.min(12, cam.dist + e.deltaY * 0.002)); }, { passive: false });

function mvp() {
  const [tx, ty, tz] = cam.target;
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const eye = [tx + cam.dist * cp * Math.sin(cam.yaw), ty + cam.dist * sp, tz + cam.dist * cp * Math.cos(cam.yaw)];
  const z = norm([eye[0] - tx, eye[1] - ty, eye[2] - tz]);
  const x = norm(cross([0, 1, 0], z));
  const y = cross(z, x);
  const V = new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  const asp = cv.width / cv.height, f = 1 / Math.tan(0.36), n = 0.05, ff = 100;
  const P = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (ff + n) / (n - ff), -1, 0, 0, 2 * ff * n / (n - ff), 0]);
  const M = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      M[c * 4 + r] = P[r] * V[c * 4] + P[4 + r] * V[c * 4 + 1] + P[8 + r] * V[c * 4 + 2] + P[12 + r] * V[c * 4 + 3];
  return M;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/* ---------- 骨架 → 顶点 ---------- */
const S = RIG_ROOT.scale, TY = RIG_ROOT.translate[1];
let faces = 0;
let vbuf = new Float32Array(42 * 30);
function upload(pose) {
  const rig = buildRig(rigFor(mobSel.value), pose);
  if (vbuf.length < rig.length * 30) vbuf = new Float32Array(rig.length * 30);   // 复用，别每帧新建
  const data = vbuf;
  let o = 0;
  for (const f of rig) {
    const [u0, v0, u1, v1] = f.uv;
    const cs = f.corners;
    const xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]), zs = cs.map((c) => c[2]);
    const mnx = Math.min(...xs), mxx = Math.max(...xs);
    const mny = Math.min(...ys), mxy = Math.max(...ys);
    const mnz = Math.min(...zs), mxz = Math.max(...zs);
    /* 按「从盒子外面看」的方向定 u：贴图左边 = 视线的左手边；v 永远顺着模型 y（向下） */
    const uvOf = (c) => {
      const [x, y, z] = c;
      let un = 0, vn = (y - mny) / (mxy - mny || 1);
      switch (f.dir) {
        case 'north': un = (mxx - x) / (mxx - mnx || 1); break;
        case 'south': un = (x - mnx) / (mxx - mnx || 1); break;
        case 'east': un = (z - mnz) / (mxz - mnz || 1); break;
        case 'west': un = (mxz - z) / (mxz - mnz || 1); break;
        case 'up': un = (x - mnx) / (mxx - mnx || 1); vn = (z - mnz) / (mxz - mnz || 1); break;
        case 'down': un = (x - mnx) / (mxx - mnx || 1); vn = (mxz - z) / (mxz - mnz || 1); break;
      }
      return [u0 + un * (u1 - u0), v0 + vn * (v1 - v0)].map((v, i) => (i ? v / texH : v / texW));
    };
    const q = cs.map(uvOf);
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const c = cs[k];
      data[o++] = c[0] * S; data[o++] = TY - c[1] * S; data[o++] = c[2] * S;
      data[o++] = q[k][0]; data[o++] = q[k][1];
    }
  }
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.DYNAMIC_DRAW);
  faces = rig.length;
  return rig.length * 6;
}

let texW = 64, texH = 64;
let cur = CLIPS.idle, curT = 0, aiT = 0, last = performance.now();
/* 换片段时从上一姿势淡入 0.15s，避免硬切 */
const FADE = 0.15;
let fromPose = null, fadeT = FADE;
function setClip(c) {
  if (!c || c === cur) return;
  fromPose = poseAt(cur, curT);
  cur = c;
  fadeT = 0;
}

function draw() {
  let pose = poseAt(cur, curT);
  if (fromPose && fadeT < FADE) { pose = blendPose(fromPose, pose, Math.min(1, fadeT / FADE)); fadeT += 1 / 60; }
  const n = upload(pose);
  gl.useProgram(prog);
  gl.uniformMatrix4fv(uMVP, false, mvp());
  gl.viewport(0, 0, cv.width, cv.height);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.07, 0.08, 0.11, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, n);
}

function labelSheet() {                 // 自检用：在 64x64 上把 F/E/U 画进对应 UV 区
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#334'; g.fillRect(0, 0, 64, 64);
  const mark = (x, y, ch, col) => {
    g.fillStyle = col; g.fillRect(x, y, 8, 8);
    g.fillStyle = '#fff'; g.font = 'bold 8px monospace'; g.textBaseline = 'top';
    g.fillText(ch, x + 1, y);
  };
  mark(8, 8, 'F', '#a33');    // head north
  mark(16, 8, 'E', '#3a3');   // head east
  mark(0, 8, 'W', '#33a');    // head west
  mark(8, 16, 'U', '#aa3');   // head up
  return c;
}

function loadTex(kind) {
  if (kind === 'label') {
    const c = labelSheet();
    texW = 64; texH = 64;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    NP();
    draw();
    return;
  }
  const i = new Image();
  i.onload = () => {
    texW = i.naturalWidth || 64; texH = i.naturalHeight || 64;   // 骷髅是 64x32
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, i);
    NP();
    draw();
  };
  i.onerror = () => { hud.textContent = `缺 public/entity/${kind}.png`; draw(); };
  i.src = `/entity/${kind}.png`;
}
/* URL 参数：?mob=skeleton&clip=wave&yaw=3.4 —— 方便截图和分享某个视角 */
const q = new URLSearchParams(location.search);
if (q.get('mob') && MOBS[q.get('mob')]) mobSel.value = q.get('mob');
if (q.get('clip') && CLIPS[q.get('clip')]) { cur = CLIPS[q.get('clip')]; sel.value = q.get('clip'); }
if (q.get('yaw')) cam.yaw = +q.get('yaw');
if (q.get('pitch')) cam.pitch = +q.get('pitch');
loadTex(q.get('tex') || q.get('mob') || 'zombie');

const label = (extra = '') => {
  const m = MOBS[mobSel.value] || MOBS.zombie;
  hud.textContent = `${m.name} · ${faces} 面 · ${cur.length}s · t=${curT.toFixed(2)}${extra}`;
};

mobSel.onchange = () => { loadTex(mobSel.value); };
sel.onchange = () => { setClip(CLIPS[sel.value]); slider.max = cur.length; slider.value = 0; curT = 0; };
slider.oninput = () => { curT = +slider.value; };

/* AI 演示：每帧推进行为机，姿势与贴图都跟着状态走 */
const perf = { n: 0, sum: 0, worst: 0, min: 1e9 };
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  const t0 = performance.now();
  last = now;
  if (aiBox && aiBox.checked) {
    aiT += dt;
    const r = simulate(MOBS[mobSel.value] || MOBS.zombie, aiT % 24);
    setClip(CLIPS[r.clip] || CLIPS.idle);
    curT = r.time % cur.length;
    sel.value = r.clip;
    slider.max = cur.length; slider.value = curT;
    draw();
    label(` · ${r.state} · ${r.dist.toFixed(1)} 格`);
  } else {
    draw();
    label();
  }
  const cost = performance.now() - t0;
  perf.n++; perf.sum += cost; perf.worst = Math.max(perf.worst, cost); perf.min = Math.min(perf.min, cost);
  requestAnimationFrame(frame);
}
window.__perf = (reset) => {
  const r = { frames: perf.n, avgMs: +(perf.sum / Math.max(1, perf.n)).toFixed(2), worstMs: +perf.worst.toFixed(2), minMs: +perf.min.toFixed(2) };
  if (reset) { perf.n = 0; perf.sum = 0; perf.worst = 0; perf.min = 1e9; }
  return r;
};
requestAnimationFrame(frame);

/* 无头探针：非背景像素占比与颜色数，用来确认真的画出了东西 */
window.__dbg = () => {
  const buf = new Float32Array(gl.getBufferParameter(gl.ARRAY_BUFFER, gl.BUFFER_SIZE) / 4);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.getBufferSubData(gl.ARRAY_BUFFER, 0, buf);
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < buf.length; i += 5) for (let k = 0; k < 3; k++) {
    mn[k] = Math.min(mn[k], buf[i + k]); mx[k] = Math.max(mx[k], buf[i + k]);
  }
  return { floats: buf.length, verts: buf.length / 5, mn, mx,
    viewport: [...gl.getParameter(gl.VIEWPORT)], canvas: [cv.width, cv.height],
    err: gl.getError(), sample: [buf[0], buf[1], buf[2], buf[3], buf[4]] };
};

window.__stats = () => {
  const px = new Uint8Array(4);
  const hit = new Set();
  let fg = 0, tot = 0;
  for (let y = 2; y < cv.height; y += 4)
    for (let x = 2; x < cv.width; x += 4) {
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      tot++;
      if (!(px[0] === 18 && px[1] === 20 && px[2] === 28)) { fg++; hit.add(`${px[0]},${px[1]},${px[2]}`); }
    }
  return { faces, fg, tot, ratio: +(fg / tot).toFixed(3), colors: hit.size };
};
