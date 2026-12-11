/* EntityStudio · WebGL2 版：真 3D 骨架 + boxUV 贴图 + 片段/行为机驱动
 * 贴图放在 public/entity/<kind>.png（从 client.jar 解出来，不进仓库）
 * 盔甲：equipment 资产（humanoid / humanoid_leggings）+ 纹饰蒙版运行时调色，
 *       见 scripts/bake-armor.mjs 与 _devdocs/research/2026-12-11-armor-entity.md
 */
//    GitHub@StarsailsClover
import { rigFor, HUMANOID, mapPose } from './parts.js';
import { VILLAGER_NO_HAT, BABY_VILLAGER_NO_HAT, VILLAGER_DEFAULT, VILLAGER_TYPES, VILLAGER_PROFESSIONS, VILLAGER_LEVELS, villagerOverlaySpecs } from './villager.js';
import { buildRig, RIG_ROOT } from './rig.js';
import { poseAt, blendPose } from './anim.js';
import { CLIPS } from './clips.js';
import { simulate, MOBS } from './ai.js';
import { TRIM_HEX, TRIM_PATTERNS, trimHex } from '../shared/trim.js';

const cv = document.getElementById('cv');
const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true, antialias: true, alpha: false });
const sel = document.getElementById('clip');
const slider = document.getElementById('time');
const hud = document.getElementById('hud');
const aiBox = document.getElementById('ai');
const mobSel = document.getElementById('mob');
const armorSel = document.getElementById('armor');
const trimMatSel = document.getElementById('trim');
const trimPatSel = document.getElementById('trimpat');
const dyeInput = document.getElementById('dye');
const vtypeSel = document.getElementById('vtype');
const vprofSel = document.getElementById('vprof');
const vlevelSel = document.getElementById('vlevel');
const vbabyBox = document.getElementById('vbaby');

for (const [k, m] of Object.entries(MOBS)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = m.name || k;
  mobSel.appendChild(o);
}
/* 盔甲架不是 mob，没有 AI/片段，只借 EntityStudio 的骨架与盔甲层 */
const ARMOR_STAND_MOB = { name: '盔甲架', speed: 0, sight: 0, clips: { idle: 'idle' } };
const mobInfo = (k) => (k === 'armor_stand' ? ARMOR_STAND_MOB : MOBS[k] || MOBS.zombie);
{
  const o = document.createElement('option');
  o.value = 'armor_stand'; o.textContent = ARMOR_STAND_MOB.name;
  mobSel.appendChild(o);
}
for (const k of Object.keys(CLIPS)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = k;
  sel.appendChild(o);
}
/* 26.4 equipment/humanoid 里的材质（leather_overlay 不是独立材质，跳过） */
const ARMOR_MATS = ['leather', 'chainmail', 'copper', 'diamond', 'gold', 'iron', 'netherite', 'turtle_scute'];
/* 26.4 里只有人形怪挂 HumanoidArmorLayer；村民/苦力怕没有盔甲层 */
const ARMOR_MOBS = new Set(['zombie', 'husk', 'drowned', 'skeleton', 'stray', 'wither_skeleton', 'armor_stand']);
for (const k of ARMOR_MATS) {
  const o = document.createElement('option');
  o.value = k; o.textContent = k;
  armorSel.appendChild(o);
}
for (const v of VILLAGER_TYPES) vtypeSel.appendChild(new Option(v.name, v.id));
for (const v of VILLAGER_PROFESSIONS) vprofSel.appendChild(new Option(v.name, v.id));
for (const v of VILLAGER_LEVELS) vlevelSel.appendChild(new Option(`${v.n} · ${v.name}`, v.n));
for (const k of Object.keys(TRIM_HEX)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = k;
  trimMatSel.appendChild(o);
}
for (const k of TRIM_PATTERNS) {
  const o = document.createElement('option');
  o.value = k; o.textContent = k;
  trimPatSel.appendChild(o);
}

/* ---------- 管线 ---------- */
const VS = `#version 300 es
in vec3 aPos; in vec2 aUV; uniform mat4 uMVP; out vec2 vUV;
void main(){ vUV = aUV; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const FS = `#version 300 es
precision mediump float; in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec4 uTint;
void main(){ vec4 c = texture(uTex, vUV); if (c.a < 0.1) discard; o = vec4(c.rgb * uTint.rgb, c.a * uTint.a); }`;
const mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
const prog = gl.createProgram();
gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS));
gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(prog); gl.useProgram(prog);

const uMVP = gl.getUniformLocation(prog, 'uMVP');
const uTint = gl.getUniformLocation(prog, 'uTint');
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
const vbo = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);

const NP = () => {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
};
const newTex = () => {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 90, 120, 255]));
  NP();
  return t;
};
const tex = newTex();
const putImage = (t, img) => {
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  NP();
};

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
let baseFaces = 0;
let vbuf = new Float32Array(42 * 30);

/* 把面列表打成一串顶点；tw/th 是这张贴图的尺寸（盔甲 64×32，人形贴图可能 64×64） */
function packFaces(rig, tw, th) {
  if (vbuf.length < rig.length * 30) vbuf = new Float32Array(rig.length * 30);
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
      return [u0 + un * (u1 - u0), v0 + vn * (v1 - v0)].map((v, i) => (i ? v / th : v / tw));
    };
    const q = f.uvs ? f.uvs.map(([u, v]) => [u / tw, v / th]) : cs.map(uvOf);
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const c = cs[k];
      data[o++] = c[0] * S; data[o++] = TY - c[1] * S; data[o++] = c[2] * S;
      data[o++] = q[k][0]; data[o++] = q[k][1];
    }
  }
  return data.subarray(0, o);
}

function upload(pose) {
  const baby = mobSel.value === 'villager' && villager.baby;
  const rig = buildRig(rigFor(mobSel.value, { baby }), mapPose(mobSel.value, pose));
  const buf = packFaces(rig, texW, texH);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, buf, gl.DYNAMIC_DRAW);
  baseFaces = rig.length;
  return rig.length * 6;
}

/* ---------- 盔甲 ---------- */
/* 26.4 的盔甲模型是给 humanoid 盒子整体外扩：头/胸/靴 +1 texel，护腿 +0.5。
 * 骨骼和姿势直接复用 HUMANOID，只把盒子长胖，UV 仍在 64×32 的老布局上。 */
const ARMOR_PIECES = [
  /* 头盔同时保留 head 的 hat 子节点：hat 自己再 +0.5，原版 createMesh 里就是 deformation.extend(0.5) */
  { key: 'helmet', parts: ['head', 'hat'], grow: 1, leggings: false },
  { key: 'chest', parts: ['body', 'right_arm', 'left_arm'], grow: 1, leggings: false },
  { key: 'leggings', parts: ['body', 'right_leg', 'left_leg'], grow: 0.5, leggings: true },
  { key: 'boots', parts: ['right_leg', 'left_leg'], grow: 1, leggings: false },
];
function armorFaces(piece, pose, extra = 0) {
  const g = piece.grow + extra;
  const stand = mobSel.value === 'armor_stand';
  const parts = HUMANOID.filter((p) => piece.parts.includes(p.name)).map((p) => {
    const [x, y, z, w, h, d] = p.box;
    const gg = g + (p.name === 'hat' ? 0.5 : 0);
    /* 盔甲架的盔甲层用 humanoid 的盒子，但头的 pivot 在 y=1、腿在 y=11（ArmorStandArmorModel） */
    let pose = p.pose;
    if (stand && p.name === 'head') pose = [0, 1, 0];
    if (stand && (p.name === 'right_leg' || p.name === 'left_leg')) pose = [p.name === 'left_leg' ? 1.9 : -1.9, 11, 0];
    return { ...p, pose, box: [x - gg, y - gg, z - gg, w + 2 * gg, h + 2 * gg, d + 2 * gg], uvBox: { w, h, d } };
  });
  return buildRig(parts, pose);
}

const armorTex = {};       // material -> WebGLTexture（64×32）
const armorLegsTex = {};
const trimTex = {};        // "<pattern>__<trimMat>__<armorMat>" -> WebGLTexture
const overlayTex = {};     // leather_overlay 第二层
const imgCache = {};
const loadImg = (src) => new Promise((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = rej;
  img.src = src;
});
const ensureImage = (src) => (imgCache[src] ||= loadImg(src).then((img) => img).catch(() => null));

/* 纹饰蒙版是 8 级灰，按 trim_material 的 8 色调色板逐像素上色 */
const MASK_LEVELS = [224, 192, 160, 128, 96, 64, 32, 0];
function tintMask(img, material, armorMat) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const pal = trimHex(material, armorMat).map((h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]);
  for (let i = 0; i < d.data.length; i += 4) {
    if (!d.data[i + 3]) continue;
    const v = d.data[i];
    let best = 0, bd = 1e9;
    for (let k = 0; k < MASK_LEVELS.length; k++) {
      const dd = Math.abs(v - MASK_LEVELS[k]);
      if (dd < bd) { bd = dd; best = k; }
    }
    d.data[i] = pal[best][0]; d.data[i + 1] = pal[best][1]; d.data[i + 2] = pal[best][2];
  }
  g.putImageData(d, 0, 0);
  return c;
}

const gear = { mat: '', trim: '', pattern: '', dye: '#a06540' };
const villager = { ...VILLAGER_DEFAULT };
async function prepareGear() {
  const jobs = [];
  if (gear.mat) {
    if (!armorTex[gear.mat]) jobs.push(ensureImage(`/entity/armor/${gear.mat}.png`).then((img) => {
      if (img) { const t = newTex(); putImage(t, img); armorTex[gear.mat] = t; }
    }));
    if (!armorLegsTex[gear.mat]) jobs.push(ensureImage(`/entity/armor/${gear.mat}_leggings.png`).then((img) => {
      if (img) { const t = newTex(); putImage(t, img); armorLegsTex[gear.mat] = t; }
    }));
    /* 皮革第二层：leather_overlay（缝线），不参与染色 */
    if (gear.mat === 'leather') {
      for (const leggings of [false, true]) {
        const k = leggings ? 'l' : 'm';
        if (overlayTex[k]) continue;
        jobs.push(ensureImage(`/entity/armor/leather_overlay${leggings ? '_leggings' : ''}.png`).then((img) => {
          if (img) { const t = newTex(); putImage(t, img); overlayTex[k] = t; }
        }));
      }
    }
  }
  if (gear.trim && gear.pattern) {
    for (const leggings of [false, true]) {
      const key = `${gear.pattern}__${gear.trim}__${gear.mat}${leggings ? '_l' : ''}`;
      if (trimTex[key]) continue;
      const src = `/entity/trim/${gear.pattern}${leggings ? '_leggings' : ''}.png`;
      jobs.push(ensureImage(src).then((img) => {
        if (img) { const t = newTex(); putImage(t, tintMask(img, gear.trim, gear.mat)); trimTex[key] = t; }
      }));
    }
  }
  if (jobs.length) { await Promise.all(jobs); if (!dragging) draw(); }
}

/* ---------- 绘制 ---------- */
let texW = 64, texH = 64;
let cur = CLIPS.idle, curT = 0, aiT = 0, last = performance.now();
/* 换片段时从上一姿势淡入 0.15s，避免硬切 */
const FADE = 0.15;
let fromPose = null, fadeT = FADE;
let dragging = false;
function setClip(c) {
  if (!c || c === cur) return;
  fromPose = poseAt(cur, curT);
  cur = c;
  fadeT = 0;
}

function drawMesh(rig, texture, tw, th, blend, tint = WHITE) {
  const buf = packFaces(rig, tw, th);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, buf, gl.DYNAMIC_DRAW);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform4f(uTint, tint[0], tint[1], tint[2], tint[3]);
  if (blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); }
  gl.drawArrays(gl.TRIANGLES, 0, rig.length * 6);
  if (blend) gl.disable(gl.BLEND);
}

const WHITE = [1, 1, 1, 1];
/* 皮革盔甲在 26.4 是可染色层，未染色时的 color_when_undyed = -6265536 = #a06540 */
const hexTint = (hex) => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255, 1];
const LEATHER_UNDYED = hexTint('#a06540');
function draw() {
  dragging = true;
  let pose = mobSel.value === 'armor_stand' ? {} : poseAt(cur, curT);
  if (mobSel.value !== 'armor_stand' && fromPose && fadeT < FADE) { pose = blendPose(fromPose, pose, Math.min(1, fadeT / FADE)); fadeT += 1 / 60; }
  const n = upload(pose);
  gl.useProgram(prog);
  gl.uniformMatrix4fv(uMVP, false, mvp());
  gl.viewport(0, 0, cv.width, cv.height);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0.07, 0.08, 0.11, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.bindVertexArray(vao);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  /* 上一帧画盔甲会把 uTint 留在皮革染色等值上；裸模型必须显式复位，否则乘 0 变黑剪影 */
  gl.uniform4f(uTint, 1, 1, 1, 1);
  if (!NOBASE) gl.drawArrays(gl.TRIANGLES, 0, n);

  for (const layer of mobLayers) {
    const baby = mobSel.value === 'villager' && villager.baby;
    const base = layer.info.noHat && mobSel.value === 'villager'
      ? (baby ? BABY_VILLAGER_NO_HAT : VILLAGER_NO_HAT)
      : rigFor(mobSel.value, { baby });
    const rig = buildRig(base.map((p) => growPart(p, layer.info.grow)), mapPose(mobSel.value, pose));
    drawMesh(rig, layer.tex, layer.info.tw, layer.info.th, false);
  }

  /* 盔甲：先装备本体，再叠纹饰；纹饰比本体再外扩 0.2 texel，避免共面 z-fighting。
   * 苦力怕不是人形骨架，不穿盔甲。 */
  if (ARMOR_MOBS.has(mobSel.value) && gear.mat) {
    for (const piece of ARMOR_PIECES) {
      const t = piece.leggings ? armorLegsTex[gear.mat] : armorTex[gear.mat];
      if (!t) continue;
      const pieced = piece.leggings || piece.key === 'boots' ? -0.1 : 0;   // 腿部盒子比人形瘦 0.1
      const tint = gear.mat === 'leather' ? (gear.dye && gear.dye !== '#a06540' ? hexTint(gear.dye) : LEATHER_UNDYED) : WHITE;
      drawMesh(armorFaces(piece, pose, pieced), t, 64, 32, false, tint);
      if (gear.mat === 'leather' && overlayTex[piece.leggings ? 'l' : 'm']) {
        drawMesh(armorFaces(piece, pose, pieced), overlayTex[piece.leggings ? 'l' : 'm'], 64, 32, false);
      }
      if (gear.trim && gear.pattern) {
        const tt = trimTex[`${gear.pattern}__${gear.trim}__${gear.mat}${piece.leggings ? '_l' : ''}`];
        if (tt) drawMesh(armorFaces(piece, pose, 0.2), tt, 64, 32, true);
      }
    }
  }
  dragging = false;
  return n;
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

let texSerial = 0;
function loadTex(kind) {
  const serial = ++texSerial;
  if (kind === 'label') {
    const c = labelSheet();
    texW = 64; texH = 64;
    putImage(tex, c);
    draw();
    return;
  }
  const i = new Image();
  i.onload = () => {
    if (serial !== texSerial) return;
    texW = i.naturalWidth || 64; texH = i.naturalHeight || 64;   // 骷髅是 64x32
    putImage(tex, i);
    draw();
  };
  const file = kind === 'armor_stand' ? 'armorstand'
    : kind === 'villager' && villager.baby ? 'villager_baby' : kind;
  i.onerror = () => { if (serial === texSerial) { hud.textContent = `缺 public/entity/${file}.png`; draw(); } };
  i.src = `/entity/${file}.png`;
  loadMobLayer(kind);
}

/* 26.4 的额外层：流浪者破布衣、溺尸外套、村民类型长袍。
 * 都复用同一骨架；前两个外扩 0.25，村民类型层只偏 0.02 防共面。 */
const MOB_LAYERS = {
  stray: { src: '/entity/stray_overlay.png', grow: 0.25, tw: 64, th: 32 },
  drowned: { src: '/entity/drowned_outer_layer.png', grow: 0.25, tw: 64, th: 64 },
  villager: { src: '/entity/villager_type_plains.png', grow: 0.02, tw: 64, th: 64 },
};
let mobLayers = [];
let layerSerial = 0;
const loadLayerImage = (src) => new Promise((res) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => res(null);
  img.src = src;
});

function clearMobLayers() {
  for (const layer of mobLayers) gl.deleteTexture(layer.tex);
  mobLayers = [];
}

function loadMobLayer(kind) {
  const serial = ++layerSerial;
  clearMobLayers();
  if (kind === 'villager') {
    const infos = villagerOverlaySpecs(villager);
    Promise.all(infos.map((info) => loadLayerImage(info.src))).then((imgs) => {
      if (serial !== layerSerial) return;
      mobLayers = infos.map((info, i) => (imgs[i] ? { info, tex: newTex() } : null)).filter(Boolean);
      for (const l of mobLayers) putImage(l.tex, imgs[infos.indexOf(l.info)]);
      draw();
    });
    return;
  }
  const info = MOB_LAYERS[kind];
  if (!info) return;
  loadLayerImage(info.src).then((img) => {
    if (serial !== layerSerial || !img) return;
    const t = newTex();
    putImage(t, img);
    mobLayers = [{ info, tex: t }];
    draw();
  });
}

function growPart(p, grow) {
  const growOne = (b) => {
    if (!b.box) return b;
    const [x, y, z, w, h, d] = b.box;
    return { ...b, box: [x - grow, y - grow, z - grow, w + grow * 2, h + grow * 2, d + grow * 2], uv: b.uv || { w, h, d } };
  };
  return { ...p, boxes: p.boxes ? p.boxes.map(growOne) : [growOne({ tex: p.tex, box: p.box })] };
}
/* URL 参数：?mob=skeleton&clip=wave&yaw=3.4&armor=diamond&trim=gold&pattern=coast */
const q = new URLSearchParams(location.search);
if (q.get('mob') && (MOBS[q.get('mob')] || q.get('mob') === 'armor_stand')) mobSel.value = q.get('mob');
if (q.get('clip') && CLIPS[q.get('clip')]) { cur = CLIPS[q.get('clip')]; sel.value = q.get('clip'); }
const NOBASE = q.get('nobase') === '1';
if (q.get('yaw')) cam.yaw = +q.get('yaw');
if (q.get('pitch')) cam.pitch = +q.get('pitch');
if (q.get('t')) { curT = Math.max(0, +q.get('t')); slider.value = curT; }
if (ARMOR_MATS.includes(q.get('armor'))) { gear.mat = q.get('armor'); armorSel.value = gear.mat; }
if (TRIM_HEX[q.get('trim')]) { gear.trim = q.get('trim'); trimMatSel.value = gear.trim; }
if (TRIM_PATTERNS.includes(q.get('pattern'))) { gear.pattern = q.get('pattern'); trimPatSel.value = gear.pattern; }
if (/^[0-9a-f]{6}$/i.test(q.get('dye') || '')) { gear.dye = '#' + q.get('dye'); dyeInput.value = gear.dye; }
if (VILLAGER_TYPES.some((v) => v.id === q.get('vtype'))) villager.type = q.get('vtype');
if (VILLAGER_PROFESSIONS.some((v) => v.id === q.get('vprof'))) villager.profession = q.get('vprof');
if (VILLAGER_LEVELS.some((v) => v.n === +q.get('vlevel'))) villager.level = +q.get('vlevel');
if (q.get('baby') === '1') villager.baby = true;
vtypeSel.value = villager.type; vprofSel.value = villager.profession; vlevelSel.value = String(villager.level);
vbabyBox.checked = villager.baby;
loadTex(q.get('tex') || q.get('mob') || 'zombie');
prepareGear();

/* 盔甲面数：每件是 parts.length 个盒子 × 6 面；纹饰/皮革 overlay 复用同一几何，不另计。 */
const armorFaceCount = () => {
  if (!ARMOR_MOBS.has(mobSel.value) || !gear.mat) return 0;
  let n = 0;
  for (const piece of ARMOR_PIECES) {
    const t = piece.leggings ? armorLegsTex[gear.mat] : armorTex[gear.mat];
    if (t) n += piece.parts.length * 6;
  }
  return n;
};

const label = (extra = '') => {
  const m = mobInfo(mobSel.value);
  const g = gear.mat ? ` · ${gear.mat}${gear.trim ? `/${gear.pattern}/${gear.trim}` : ''}` : '';
  const armor = armorFaceCount();
  const total = baseFaces + armor;
  const baby = mobSel.value === 'villager' && villager.baby ? ' · 幼年' : '';
  hud.textContent = `${m.name}${baby} · ${total} 面${armor ? `（含盔甲 ${armor}）` : ''} · ${cur.length}s · t=${curT.toFixed(2)}${g}${extra}`;
};

function syncVillagerControls() {
  const on = mobSel.value === 'villager';
  vtypeSel.disabled = !on;
  vprofSel.disabled = !on || villager.baby;
  vlevelSel.disabled = !on || villager.baby || villager.profession === 'none' || villager.profession === 'nitwit';
  vbabyBox.disabled = !on;
  vbabyBox.checked = !!villager.baby;
}
syncVillagerControls();
vtypeSel.onchange = () => { villager.type = vtypeSel.value; if (mobSel.value === 'villager') loadMobLayer('villager'); };
vbabyBox.onchange = () => {
  villager.baby = vbabyBox.checked;
  syncVillagerControls();
  if (mobSel.value === 'villager') loadTex('villager');
};
vprofSel.onchange = () => {
  villager.profession = vprofSel.value;
  syncVillagerControls();
  if (mobSel.value === 'villager') loadMobLayer('villager');
};
vlevelSel.onchange = () => { villager.level = +vlevelSel.value; if (mobSel.value === 'villager') loadMobLayer('villager'); };
window.__villager = () => ({ ...villager });

mobSel.onchange = () => { loadTex(mobSel.value); syncVillagerControls(); };
sel.onchange = () => { setClip(CLIPS[sel.value]); slider.max = cur.length; slider.value = 0; curT = 0; };
slider.oninput = () => { curT = +slider.value; };

const gearChanged = async () => {
  gear.mat = armorSel.value;
  gear.trim = trimMatSel.value;
  gear.pattern = trimPatSel.value;
  gear.dye = dyeInput.value;
  await prepareGear();
  draw(); label();
};
armorSel.onchange = gearChanged;
trimMatSel.onchange = gearChanged;
trimPatSel.onchange = gearChanged;
dyeInput.oninput = () => { gear.dye = dyeInput.value; draw(); };

/* 无头脚本钩子：window.__armor('diamond','gold','coast')，空串表示卸下 */
window.__armor = async (mat = '', trim = '', pattern = '', dye = '') => {
  gear.mat = ARMOR_MATS.includes(mat) ? mat : '';
  gear.trim = TRIM_HEX[trim] ? trim : '';
  gear.pattern = TRIM_PATTERNS.includes(pattern) ? pattern : '';
  if (/^#[0-9a-f]{6}$/i.test(dye)) { gear.dye = dye; dyeInput.value = dye; }
  armorSel.value = gear.mat; trimMatSel.value = gear.trim; trimPatSel.value = gear.pattern;
  await prepareGear();
  draw(); label();
  return { ...gear };
};
window.__gear = () => ({ ...gear, humanoid: ARMOR_MOBS.has(mobSel.value) });

/* AI 演示：每帧推进行为机，姿势与贴图都跟着状态走 */
const perf = { n: 0, sum: 0, worst: 0, min: 1e9 };
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  const t0 = performance.now();
  last = now;
  if (aiBox && aiBox.checked) {
    aiT += dt;
    const r = simulate(mobInfo(mobSel.value), aiT % 24);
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
  return { faces: baseFaces, armorFaces: armorFaceCount(), totalFaces: baseFaces + armorFaceCount(), fg, tot, ratio: +(fg / tot).toFixed(3), colors: hit.size };
};
