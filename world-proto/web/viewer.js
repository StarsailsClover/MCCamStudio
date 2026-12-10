/* MCCamStudio · World 预览（WebGL2）
 * 读 .mca → 展开 palette → 面剔除 → 图集贴图 */
import { loadRegion, paletteOf } from './world.js';

const q = new URLSearchParams(location.search);
const RADIUS = +(q.get('r') || 5);          // 以 0,0 为中心的 chunk 半径
const REGIONS = (q.get('regions') || 'r.0.0,r.-1.-1,r.-1.0,r.0.-1').split(',');

const canvas = document.getElementById('c');
const status = document.getElementById('status');
const gl = canvas.getContext('webgl2', { antialias: true });
if (!gl) throw new Error('no webgl2');

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  gl.viewport(0, 0, canvas.width, canvas.height);
}
addEventListener('resize', resize); resize();

/* ---------- 资源 ---------- */
const [defs, atlasImg] = await Promise.all([
  fetch('blocks.json').then((r) => r.json()),
  fetch('atlas.png').then((r) => r.blob()).then(loadImage),
]);
function loadImage(blob) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(blob); });
}

const OPAQUE_SKIP = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']);
const TRANSPARENT = /(water|glass|ice|leaves|_door|_trapdoor|_pane|carpet|flower|grass|fern|sapling|torch|lantern|vine|ladder|rail|_sign|banner|web|sugar_cane|kelp|seagrass|coral|mushroom|button|lever|pressure_plate|_slab)/;

/* 材质表：blockName → { faces, transparent } */
const TINT = [
  [/(^|:)(grass_block|grass|short_grass|tall_grass|fern|bush|azalea|moss)/, [0.57, 0.74, 0.35]],
  [/leaves|vine|lily_pad|sugar_cane|cauliflower/, [0.42, 0.66, 0.22]],
  [/water/, [0.25, 0.46, 0.89]],
  [/(redstone|_lava)/, [1, 1, 1]],
];
const tintOf = (name) => { for (const [re, c] of TINT) if (re.test(name)) return c; return null; };

const mats = [];
const matIndex = new Map();
function matOf(name) {
  if (matIndex.has(name)) return matIndex.get(name);
  const d = defs.blocks[name];
  const idx = mats.length;
  mats.push(d ? { faces: d.faces, transparent: TRANSPARENT.test(name), name, tint: tintOf(name) } : null);
  matIndex.set(name, d ? idx : -1);
  return d ? idx : -1;
}

/* ---------- 世界数据 ---------- */
status.textContent = '加载区块…';
const t0 = performance.now();
const chunks = new Map();
for (const reg of REGIONS) {
  const list = await loadRegion(`region/${reg}.mca`);
  for (const ch of list) {
    const cx = ch.xPos ?? ch.xPos, cz = ch.zPos;
    if (Math.abs(cx) > RADIUS || Math.abs(cz) > RADIUS) continue;
    const secs = new Map();
    for (const s of ch.sections || []) {
      const p = paletteOf(s);
      if (!p) continue;
      // 全空气就跳过
      const any = p.nonAir > 0;
      if (!any) continue;
      secs.set(s.Y, p);
    }
    if (secs.size) chunks.set(`${cx},${cz}`, { cx, cz, secs });
  }
}
function sids(p, i) { return p.ids ? p.ids[i] : 0; }
const loadMs = performance.now() - t0;
status.textContent = `${chunks.size} 区块 · ${loadMs.toFixed(0)} ms`;

/* 取块名 */
const nameCache = new Map();
function solidAt(wx, wy, wz) {
  const nm = blockName(Math.floor(wx / 16), Math.floor(wz / 16), ((wx % 16) + 16) % 16, wy, ((wz % 16) + 16) % 16);
  if (!nm) return 0;
  return TRANSPARENT.test(nm) ? 0 : 1;
}

function blockName(cx, cz, lx, ly, lz) {
  const c = chunks.get(`${cx},${cz}`); if (!c) return null;
  const p = c.secs.get(ly >> 4); if (!p) return null;
  const i = ((ly & 15) * 16 + lz) * 16 + lx;
  const idx = p.ids ? p.ids[i] : 0;
  const nm = p.pal[idx];
  if (!nm || OPAQUE_SKIP.has(nm)) return null;
  return nm;
}

/* ---------- 网格 ---------- */
status.textContent = '构建网格…';
const t1 = performance.now();
const verts = [];   // [x,y,z,u,v,shade, alpha]
const DIRS = [
  { n: [0, 1, 0], shade: 1.00 },
  { n: [0, -1, 0], shade: 0.50 },
  { n: [0, 0, -1], shade: 0.80 },
  { n: [0, 0, 1], shade: 0.80 },
  { n: [-1, 0, 0], shade: 0.62 },
  { n: [1, 0, 0], shade: 0.62 },
];
const NEI = ['up', 'down', 'north', 'south', 'west', 'east'];

let quads = 0;
for (const c of chunks.values()) {
  for (const [Y, p] of c.secs) {
    for (let ly = 0; ly < 16; ly++) {
      const wy = Y * 16 + ly;
      for (let lz = 0; lz < 16; lz++) {
        for (let lx = 0; lx < 16; lx++) {
          const nm = blockName(c.cx, c.cz, lx, wy, lz);
          if (!nm) continue;
          const mi = matOf(nm); if (mi < 0) continue;
          const def = mats[mi];
          const wx = c.cx * 16 + lx, wz = c.cz * 16 + lz;
          for (let f = 0; f < 6; f++) {
            const d = DIRS[f];
            const nx = wx + d.n[0], ny = wy + d.n[1], nz = wz + d.n[2];
            const nb = blockName(Math.floor(nx / 16), Math.floor(nz / 16), ((nx % 16) + 16) % 16, ny, ((nz % 16) + 16) % 16);
            if (nb && !TRANSPARENT.test(nb)) continue;           // 被实心邻居挡住
            if (nb === nm) continue;
            // 找出这个方向的面（模型里一个方块可能有多个同向面，取第一个）
            const face = def.faces.find((x) => x.dir === NEI[f]);
            if (!face) continue;
            const uvRect = defs.uv[face.tex] || [0, 0, 1, 1];
            const [u0, v0, u1, v1] = uvRect;
            const uvs = face.uv;
            const cuv = (u, v) => [u0 + (u / 16) * (u1 - u0), v0 + (v / 16) * (v1 - v0)];
            const cs = face.corners.map((p2) => [wx + p2[0] / 16, wy + p2[1] / 16, wz + p2[2] / 16]);
            const tuv = [cuv(uvs[0], uvs[3]), cuv(uvs[0], uvs[1]), cuv(uvs[2], uvs[1]), cuv(uvs[2], uvs[3])];
            const alpha = def.transparent ? 0.85 : 1;
            const tint = def.tint || [1, 1, 1];
            // 每个角点的 AO
            const na = d.n[0] ? 0 : (d.n[1] ? 1 : 2);
            const ax = [0, 1, 2].filter((a) => a !== na);
            const aoOf = (p2) => {
              const s1 = (p2[ax[0]] / 16 >= 0.5 ? 1 : -1);
              const s2 = (p2[ax[1]] / 16 >= 0.5 ? 1 : -1);
              const b1 = [wx + d.n[0], wy + d.n[1], wz + d.n[2]];
              b1[ax[0]] += s1;
              const b2 = [wx + d.n[0], wy + d.n[1], wz + d.n[2]];
              b2[ax[1]] += s2;
              const bc = [wx + d.n[0], wy + d.n[1], wz + d.n[2]];
              bc[ax[0]] += s1; bc[ax[1]] += s2;
              const A = solidAt(b1[0], b1[1], b1[2]);
              const B = solidAt(b2[0], b2[1], b2[2]);
              const C = solidAt(bc[0], bc[1], bc[2]);
              const occ = (A && B) ? 0 : 3 - (A + B + C);
              return 0.55 + 0.45 * (occ / 3);
            };
            // 两个三角形
            const ao = [aoOf(face.corners[0]), aoOf(face.corners[1]), aoOf(face.corners[2]), aoOf(face.corners[3])];
            for (const k of [0, 1, 2, 0, 2, 3]) {
              verts.push(cs[k][0], cs[k][1], cs[k][2], tuv[k][0], tuv[k][1], d.shade * ao[k], alpha, tint[0], tint[1], tint[2]);
            }
            quads++;
          }
        }
      }
    }
  }
}
const meshMs = performance.now() - t1;
status.textContent = `${chunks.size} 区块 · ${quads} 面 · 网格 ${meshMs.toFixed(0)} ms`;

/* ---------- GL ---------- */
const vs = `#version 300 es
in vec3 aPos; in vec2 aUV; in float aShade; in float aAlpha; in vec3 aTint;
uniform mat4 uVP;
out vec2 vUV; out float vShade; out float vAlpha; out vec3 vW; out vec3 vTint;
void main(){ vUV=aUV; vShade=aShade; vAlpha=aAlpha; vW=aPos; vTint=aTint; gl_Position=uVP*vec4(aPos,1.0); }`;
const fs = `#version 300 es
precision highp float;
in vec2 vUV; in float vShade; in float vAlpha; in vec3 vW; in vec3 vTint;
uniform sampler2D uTex; uniform vec3 uEye;
out vec4 o;
void main(){
  vec4 c = texture(uTex, vUV);
  if (c.a < 0.35) discard;
  float d = length(vW - uEye);
  float fog = smoothstep(80.0, 190.0, d);
  vec3 col = c.rgb * vTint * vShade;
  col = mix(col, vec3(0.74,0.82,0.92), fog * 0.85);
  o = vec4(col, c.a * vAlpha);
}`;
function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
const prog = gl.createProgram();
gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);

const STRIDE = 10 * 4;
const data = new Float32Array(verts);
const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
const vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
const loc = (n) => gl.getAttribLocation(prog, n);
[[loc('aPos'), 3, 0], [loc('aUV'), 2, 12], [loc('aShade'), 1, 20], [loc('aAlpha'), 1, 24], [loc('aTint'), 3, 28]].forEach(([l, sz, off]) => {
  gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, STRIDE, off);
});

const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasImg);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

gl.enable(gl.DEPTH_TEST);
gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
gl.clearColor(0.74, 0.82, 0.92, 1);

/* 相机 */
let yaw = -0.7, pitch = 0.42, dist = 46, cy = 78;
let drag = false, px = 0, py = 0;
canvas.addEventListener('pointerdown', (e) => { drag = true; px = e.clientX; py = e.clientY; });
addEventListener('pointerup', () => (drag = false));
addEventListener('pointermove', (e) => {
  if (!drag) return;
  yaw -= (e.clientX - px) * 0.006; pitch = Math.max(-0.2, Math.min(1.3, pitch + (e.clientY - py) * 0.005));
  px = e.clientX; py = e.clientY;
});
addEventListener('wheel', (e) => { dist = Math.max(6, Math.min(220, dist + e.deltaY * 0.05)); }, { passive: true });

function lookAt(eye, center, up) {
  const z = norm(sub(eye, center)), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

let t = 0;
function frame(dt) {
  t += dt;
  if (!drag) yaw += dt * 0.12;
  const eye = [Math.sin(yaw) * Math.cos(pitch) * dist, cy + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist];
  const view = lookAt(eye, [0, cy - 8, 0], [0, 1, 0]);
  const proj = perspective(0.9, canvas.width / canvas.height, 0.1, 600);
  const vp = mul(proj, view);
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uVP'), false, vp);
  gl.uniform3fv(gl.getUniformLocation(prog, 'uEye'), eye);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, data.length / 10);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.__setCam = (y, pi, di, cyv) => { yaw = y; pitch = pi; dist = di; cy = cyv; drag = true; };
window.__ready = () => !!window.__world;
window.__world = { chunks: chunks.size, quads, mats: mats.length, loadMs, meshMs, data };
status.textContent += ` · ${(data.byteLength / 1048576).toFixed(1)} MB 顶点`;
