/* EntityStudio 的渲染内核：把远端的单页脚本拆成可挂载的类
 *   new EntityView(canvas, { mob, clip, texture })
 *   setMob / setClip / setTime / setAi / stats / dispose
 * 贴图优先走 public/entity/<kind>.png；仓库里没有这些图时回退角色皮肤，
 * 骨架、UV、片段、AI 仍然是真的，方便先把第六工作区接起来。
 */
//    GitHub@StarsailsClover
import { rigFor } from './parts.js';
import { buildRig, RIG_ROOT } from './rig.js';
import { poseAt } from './anim.js';
import { CLIPS } from './clips.js';
import { MOBS, simulate } from './ai.js';

const VS = `#version 300 es
in vec3 aPos; in vec2 aUV; uniform mat4 uMVP; out vec2 vUV;
void main(){ vUV = aUV; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const FS = `#version 300 es
precision mediump float; in vec2 vUV; out vec4 o; uniform sampler2D uTex;
void main(){ vec4 c = texture(uTex, vUV); if (c.a < 0.1) discard; o = c; }`;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export const ENTITY_TEXTURES = {
  zombie: '/entity/zombie.png',
  skeleton: '/entity/skeleton.png',
  villager: '/entity/villager.png',
  player: '/skins/character.png',
};

export const ENTITY_MOBS = [
  { id: 'zombie', name: '僵尸' },
  { id: 'skeleton', name: '骷髅' },
  { id: 'villager', name: '村民' },
  { id: 'player', name: '玩家' },
];

export class EntityView {
  constructor(canvas, { mob = 'zombie', clip = 'idle', texture = ENTITY_TEXTURES[mob] || ENTITY_TEXTURES.zombie, ai = false, yaw, pitch, dist } = {}) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: true, alpha: false });
    if (!this.gl) throw new Error('EntityView: WebGL2 unavailable');
    this.state = { mob, clip, time: 0, ai, tex: texture };
    this.cam = { yaw: yaw ?? Math.PI, pitch: pitch ?? -0.08, dist: dist ?? 4.0, target: [0, 0.95, 0] };
    this.texW = 64; this.texH = 64;
    this.faces = 0;
    this.vbuf = new Float32Array(42 * 30);
    this.last = performance.now();
    this.aiT = 0;
    this.clipDef = CLIPS[clip] || CLIPS.idle;
    this._initGL();
    this._bindCamera();
    this._loadTexture(texture);
    this._loop = this._loop.bind(this);
    this.raf = requestAnimationFrame(this._loop);
  }

  _initGL() {
    const gl = this.gl;
    const mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    this.prog = prog;
    this.uMVP = gl.getUniformLocation(prog, 'uMVP');
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([110, 100, 130, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.enable(gl.DEPTH_TEST);
  }

  _bindCamera() {
    const cv = this.canvas;
    let drag = null;
    this._down = (e) => { drag = { x: e.clientX, y: e.clientY }; cv.setPointerCapture?.(e.pointerId); };
    this._up = () => { drag = null; };
    this._move = (e) => {
      if (!drag) return;
      this.cam.yaw -= (e.clientX - drag.x) * 0.01;
      this.cam.pitch = Math.max(-1.2, Math.min(1.2, this.cam.pitch - (e.clientY - drag.y) * 0.01));
      drag = { x: e.clientX, y: e.clientY };
    };
    this._wheel = (e) => { e.preventDefault(); this.cam.dist = Math.max(1.6, Math.min(12, this.cam.dist + e.deltaY * 0.002)); };
    cv.addEventListener('pointerdown', this._down);
    cv.addEventListener('pointerup', this._up);
    cv.addEventListener('pointermove', this._move);
    cv.addEventListener('wheel', this._wheel, { passive: false });
  }

  _loadTexture(url, fallback = true) {
    const gl = this.gl;
    const i = new Image();
    i.onload = () => {
      this.texW = i.naturalWidth || 64;
      this.texH = i.naturalHeight || 64;
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, i);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this.texOk = true;
    };
    i.onerror = () => {
      if (fallback && url !== ENTITY_TEXTURES.player) { this._loadTexture(ENTITY_TEXTURES.player, false); return; }
      this.texOk = false;
    };
    this.texOk = undefined;
    i.src = url;
  }

  setMob(id) {
    this.state.mob = id;
    this.state.time = 0;
    this.state.tex = ENTITY_TEXTURES[id] || ENTITY_TEXTURES.zombie;
    this._loadTexture(this.state.tex);
    this.aiT = 0;
    this.clipDef = CLIPS[this.state.clip] || CLIPS.idle;
  }

  setClip(name) {
    if (!CLIPS[name]) return;
    this.state.clip = name;
    this.clipDef = CLIPS[name];
    this.state.time = 0;
  }

  setTime(t) {
    this.state.time = Math.max(0, Math.min(this.clipDef.length, t));
  }

  setAi(on) { this.state.ai = !!on; this.aiT = 0; }

  stats() {
    return {
      mob: this.state.mob, clip: this.state.clip, time: +this.state.time.toFixed(2),
      length: this.clipDef.length, faces: this.faces, texOk: !!this.texOk,
      ai: this.state.ai, aiState: this.aiState || '', aiDist: this.aiDist ?? null,
      angles: this._angles || {},
    };
  }

  _mvp() {
    const cv = this.canvas;
    const [tx, ty, tz] = this.cam.target;
    const cp = Math.cos(this.cam.pitch), sp = Math.sin(this.cam.pitch);
    const eye = [tx + this.cam.dist * cp * Math.sin(this.cam.yaw), ty + this.cam.dist * sp, tz + this.cam.dist * cp * Math.cos(this.cam.yaw)];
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

  _upload(pose) {
    const gl = this.gl;
    const rig = buildRig(rigFor(this.state.mob), pose);
    if (this.vbuf.length < rig.length * 30) this.vbuf = new Float32Array(rig.length * 30);
    const data = this.vbuf;
    const S = RIG_ROOT.scale, TY = RIG_ROOT.translate[1];
    let o = 0;
    for (const f of rig) {
      const [u0, v0, u1, v1] = f.uv;
      const cs = f.corners;
      const xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]), zs = cs.map((c) => c[2]);
      const mnx = Math.min(...xs), mxx = Math.max(...xs);
      const mny = Math.min(...ys), mxy = Math.max(...ys);
      const mnz = Math.min(...zs), mxz = Math.max(...zs);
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
        return [u0 + un * (u1 - u0), v0 + vn * (v1 - v0)].map((v, i) => (i ? v / this.texH : v / this.texW));
      };
      const q = cs.map(uvOf);
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const c = cs[k];
        data[o++] = c[0] * S; data[o++] = TY - c[1] * S; data[o++] = c[2] * S;
        data[o++] = q[k][0]; data[o++] = q[k][1];
      }
    }
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.DYNAMIC_DRAW);
    this.faces = rig.length;
    return o / 5;
  }

  _draw() {
    const gl = this.gl, cv = this.canvas;
    const w = Math.max(1, Math.round(cv.clientWidth * (window.devicePixelRatio || 1)));
    const h = Math.max(1, Math.round(cv.clientHeight * (window.devicePixelRatio || 1)));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const pose = poseAt(this.clipDef, this.state.time);
    this._angles = pose;
    const n = this._upload(pose);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.uMVP, false, this._mvp());
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0.075, 0.085, 0.105, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.drawArrays(gl.TRIANGLES, 0, n);
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.state.ai) {
      this.aiT += dt;
      const base = MOBS[this.state.mob] || MOBS.zombie;
      const r = simulate(base, this.aiT % 24);
      this.aiState = r.state; this.aiDist = r.dist;
      this.state.clip = CLIPS[r.clip] ? r.clip : 'idle';
      this.clipDef = CLIPS[this.state.clip];
      this.state.time = r.time % this.clipDef.length;
    } else if (this.state.time >= this.clipDef.length) {
      this.state.time = 0;
    } else {
      this.state.time = Math.min(this.clipDef.length, this.state.time + dt);
    }
    this._draw();
    this.raf = requestAnimationFrame(this._loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    const cv = this.canvas;
    cv.removeEventListener('pointerdown', this._down);
    cv.removeEventListener('pointerup', this._up);
    cv.removeEventListener('pointermove', this._move);
    cv.removeEventListener('wheel', this._wheel);
    this.gl.deleteTexture(this.tex);
    this.gl.deleteBuffer(this.vbo);
    this.gl.deleteVertexArray(this.vao);
  }
}
