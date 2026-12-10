/* 世界场景渲染器：一个 WebGL2 上下文里画地形 + 角色（共用深度缓冲）
 * 地形走图集 + 烘焙 AO；角色复用 studio 的方块模型几何
 */
//    GitHub@StarsailsClover
import { loadAssets } from './blocks.js';
import { loadWorld } from './world.js';
import { meshChunk } from './mesher.js';
import { buildCharGeometry } from '../lib/charGeom.js';

const SKY = [0.79, 0.86, 0.96];
const ZENITH = [0.42, 0.63, 0.93];
const SUN = [0.42, 0.78, 0.46];

/* ── 着色器 ── */
const VS_TERRAIN = `#version 300 es
in vec3 aPos; in vec2 aUV; in float aShade; in float aAlpha; in vec3 aTint;
uniform mat4 uVP;
out vec2 vUV; out float vShade; out float vAlpha; out vec3 vW; out vec3 vTint;
void main(){ vUV=aUV; vShade=aShade; vAlpha=aAlpha; vW=aPos; vTint=aTint; gl_Position=uVP*vec4(aPos,1.0); }`;

const FS_TERRAIN = `#version 300 es
precision highp float;
in vec2 vUV; in float vShade; in float vAlpha; in vec3 vW; in vec3 vTint;
uniform sampler2D uTex; uniform vec3 uEye; uniform vec2 uFog;
out vec4 o;
void main(){
  vec4 c = texture(uTex, vUV);
  if (c.a < 0.35) discard;
  float d = length(vW - uEye);
  float fog = smoothstep(uFog.x, uFog.y, d);
  vec3 col = c.rgb * vTint * vShade;
  col = mix(col, vec3(${SKY.join(',')}), fog * 0.9);
  o = vec4(col, c.a * vAlpha);
}`;

const VS_CHAR = `#version 300 es
in vec3 aPos; in vec2 aUV; in float aShade; in float aPart; in float aOverlay;
uniform mat4 uVP, uModel, uHead;
out vec2 vUV; out float vShade; out float vOverlay; out vec3 vW;
void main(){
  vec4 p = vec4(aPos,1.0);
  if (aPart > 0.5) p = uHead * p;
  p = uModel * p;
  vW = p.xyz;
  gl_Position = uVP * p;
  vUV = aUV; vShade = aShade; vOverlay = aOverlay;
}`;

const FS_CHAR = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec3 uEye; uniform vec2 uFog;
in vec2 vUV; in float vShade; in float vOverlay; in vec3 vW;
out vec4 o;
void main(){
  vec4 c = texture(uTex, vUV);
  /* 两层都按 alpha 裁：老皮肤背面可能是空的，别画成黑块 */
  if (c.a < 0.05) discard;
  float a = mix(1.0, c.a, vOverlay);
  float fog = smoothstep(uFog.x, uFog.y, length(vW - uEye));
  o = vec4(mix(c.rgb * vShade, vec3(${SKY.join(',')}), fog * 0.9), a);
}`;

const VS_SKY = `#version 300 es
in vec2 aPos; out vec2 vNdc;
void main(){ vNdc=aPos; gl_Position=vec4(aPos,0.9999,1.0); }`;

const FS_SKY = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform vec3 uRight, uUp, uFwd, uSun; uniform float uTan, uAspect;
out vec4 o;
void main(){
  vec3 d = normalize(uRight * (vNdc.x * uTan * uAspect) + uUp * (vNdc.y * uTan) + uFwd);
  float y = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(vec3(${SKY.join(',')}), vec3(${ZENITH.join(',')}), pow(y, 0.6));
  float s = max(dot(d, normalize(uSun)), 0.0);
  col += vec3(1.0, 0.92, 0.72) * (pow(s, 220.0) * 0.9 + pow(s, 14.0) * 0.10);
  o = vec4(col, 1.0);
}`;

const VS_SHADOW = `#version 300 es
in vec3 aPos; in vec2 aUv; uniform mat4 uVP;
out vec2 vUv;
void main(){ vUv=aUv; gl_Position=uVP*vec4(aPos,1.0); }`;

const FS_SHADOW = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
void main(){
  float r = length(vUv);
  float a = (1.0 - smoothstep(0.05, 0.98, r)) * 0.52;
  if (a < 0.004) discard;
  o = vec4(0.03, 0.04, 0.06, a);
}`;

/* ── 矩阵 ── */
export const mat = {
  ident: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  },
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  },
  lookAt(eye, center, up) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const z = norm(sub(eye, center)), x = norm(cross(up, z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  },
  /* 平移 · Y 轴旋转 · 均匀缩放 */
  trs(t, yaw, s) {
    const c = Math.cos(yaw), n = Math.sin(yaw);
    return new Float32Array([c * s, 0, -n * s, 0, 0, s, 0, 0, n * s, 0, c * s, 0, t[0], t[1], t[2], 1]);
  },
  /* 绕枢轴 (px,py,pz) 的 X/Z 小角度旋转（点头/转头用） */
  pivot(pv, rx, ry) {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry);
    const Ry = [cy, 0, sy, 0, 0, 1, 0, 0, -sy, 0, cy, 0, 0, 0, 0, 1];
    const Rx = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1];
    const R = mat.mul(Ry, Rx);
    R[12] = pv[0] - (R[0] * pv[0] + R[4] * pv[1] + R[8] * pv[2]);
    R[13] = pv[1] - (R[1] * pv[0] + R[5] * pv[1] + R[9] * pv[2]);
    R[14] = pv[2] - (R[2] * pv[0] + R[6] * pv[1] + R[10] * pv[2]);
    return R;
  },
};

/* ── 渲染器 ── */
export class WorldScene {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.progT = this.program(VS_TERRAIN, FS_TERRAIN);
    this.progC = this.program(VS_CHAR, FS_CHAR);
    this.progSky = this.program(VS_SKY, FS_SKY);
    this.progSh = this.program(VS_SHADOW, FS_SHADOW);
    /* 全屏三角形 */
    this.skyVao = gl.createVertexArray();
    gl.bindVertexArray(this.skyVao);
    const skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    {
      const l = gl.getAttribLocation(this.progSky, 'aPos');
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);
    /* 阴影网格：每帧按地形高度重建，贴在地面上而不是悬空 */
    this.shVao = gl.createVertexArray();
    gl.bindVertexArray(this.shVao);
    this.shBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(6 * 5), gl.DYNAMIC_DRAW);
    {
      const lp = gl.getAttribLocation(this.progSh, 'aPos');
      const lu = gl.getAttribLocation(this.progSh, 'aUv');
      gl.enableVertexAttribArray(lp);
      gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(lu);
      gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 20, 12);
    }
    gl.bindVertexArray(null);
    this.chunks = [];
    this.quads = 0;
    this.vertBytes = 0;
    this.time = 0;

    this.skyTex = null;
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(SKY[0], SKY[1], SKY[2], 1);
    this.fog = [60, 150];
  }

  program(vsSrc, fsSrc) {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  /* ── 载入：资源 → 区块 → 逐区块网格与上传（每块让出主线程） ── */
  async load({ base = 'world', radius = 4, regions = ['r.0.0', 'r.0.-1', 'r.-1.0'], onProgress } = {}) {
    const t0 = performance.now();
    const assets = await loadAssets(base);
    const world = await loadWorld({ base, regions, radius });
    if (!world.chunks.size) throw new Error('no chunks in radius ' + radius);
    world.palette = assets.palette;
    this.world = world;
    this.assets = assets;
    const loadMs = performance.now() - t0;

    const t1 = performance.now();
    const list = [...world.chunks.values()];
    let done = 0;
    for (const c of list) {
      const m = meshChunk(c, world);
      if (m.data.length) this.chunks.push(this.uploadChunk(m.data));
      this.quads += m.quads;
      done++;
      if (onProgress) onProgress(done / list.length, `网格 ${done}/${list.length} 区块`);
      if ((done & 3) === 0) await new Promise((r) => setTimeout(r, 0));
    }
    this.meshMs = performance.now() - t1;
    this.loadMs = loadMs;
    this.tex = this.texture(assets.atlas);
    /* 视距边缘要藏进雾里，否则会看到世界的「切面」 */
    const far = radius * 16;
    this.fog = [far * 0.30, far * 0.88];
    this.stats = { chunks: list.length, quads: this.quads, loadMs, meshMs: this.meshMs, mb: this.vertBytes / 1048576 };
    return this.stats;
  }

  uploadChunk(data) {
    const gl = this.gl;
    const prog = this.progT;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const loc = (n) => gl.getAttribLocation(prog, n);
    const S = 40;
    [[loc('aPos'), 3, 0], [loc('aUV'), 2, 12], [loc('aShade'), 1, 20], [loc('aAlpha'), 1, 24], [loc('aTint'), 3, 28]]
      .forEach(([l, sz, off]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, S, off); });
    gl.bindVertexArray(null);
    this.vertBytes += data.byteLength;
    const n = data.length / 10;
    /* 包围盒（世界坐标），用于视锥剔除 */
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (let i = 0; i < data.length; i += 10) {
      const x = data[i], y = data[i + 1], z = data[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    return { vao, n, box: [x0, y0, z0, x1, y1, z1] };
  }

  texture(img) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /* ── 角色 ── */
  setSkin(pixels) {
    const gl = this.gl;
    if (!this.charProgReady) this.initChar();
    if (this.skinTex) gl.deleteTexture(this.skinTex);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer || pixels));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.skinTex = tex;
    this.charData = buildCharGeometry(pixels, 0.02);
    this.charCount = this.charData.length / 8;
    this.rebuildCharMesh();
  }

  rebuildCharMesh() {
    const gl = this.gl;
    const prog = this.progC;
    if (this.charVao) gl.deleteVertexArray(this.charVao);
    if (this.charVbo) gl.deleteBuffer(this.charVbo);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.charData, gl.STATIC_DRAW);
    const loc = (n) => gl.getAttribLocation(prog, n);
    [[loc('aPos'), 3, 0], [loc('aUV'), 2, 12], [loc('aShade'), 1, 20], [loc('aPart'), 1, 24], [loc('aOverlay'), 1, 28]]
      .forEach(([l, sz, off]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, 32, off); });
    gl.bindVertexArray(null);
    this.charVao = vao;
    this.charVbo = vbo;
  }

  initChar() {
    this.charProgReady = true;
  }

  /* ── 渲染 ── */
  render({ eye, target, fov = 0.9, charPos = [0.5, 64, 0.5], charYaw = Math.PI, headPitch = 0, headYaw = 0, t = 0 }) {
    const gl = this.gl;
    const W = this.canvas.width, H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = W / H;
    const proj = mat.perspective(fov, aspect, 0.08, 600);
    const view = mat.lookAt(eye, target, [0, 1, 0]);
    const vp = mat.mul(proj, view);

    /* 天空：按视线方向做渐变，跟相机朝向一致 */
    {
      const fwd = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
      const fl = Math.hypot(...fwd) || 1;
      const f = fwd.map((v) => v / fl);
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const r0 = cross(f, [0, 1, 0]);
      const rl = Math.hypot(...r0) || 1;
      const r = r0.map((v) => v / rl);
      const u = cross(r, f);
      const p = this.progSky;
      gl.useProgram(p);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.uniform3fv(gl.getUniformLocation(p, 'uRight'), r);
      gl.uniform3fv(gl.getUniformLocation(p, 'uUp'), u);
      gl.uniform3fv(gl.getUniformLocation(p, 'uFwd'), f);
      gl.uniform3fv(gl.getUniformLocation(p, 'uSun'), SUN);
      gl.uniform1f(gl.getUniformLocation(p, 'uTan'), Math.tan(fov / 2));
      gl.uniform1f(gl.getUniformLocation(p, 'uAspect'), aspect);
      gl.bindVertexArray(this.skyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }

    /* 地形 */
    if (this.tex) {
      const p = this.progT;
      gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uVP'), false, vp);
      gl.uniform3fv(gl.getUniformLocation(p, 'uEye'), eye);
      gl.uniform2fv(gl.getUniformLocation(p, 'uFog'), this.fog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1i(gl.getUniformLocation(p, 'uTex'), 0);
      for (const c of this.chunks) {
        if (!this.inView(c.box, vp)) continue;
        gl.bindVertexArray(c.vao);
        gl.drawArrays(gl.TRIANGLES, 0, c.n);
      }
      gl.bindVertexArray(null);
    }

    /* 接地阴影：贴着地面走的软圆斑 */
    if (this.world) this.drawShadow(vp, charPos);

    /* 角色 */
    if (this.charVao && this.skinTex) {
      const p = this.progC;
      gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uVP'), false, vp);
      gl.uniform3fv(gl.getUniformLocation(p, 'uEye'), eye);
      gl.uniform2fv(gl.getUniformLocation(p, 'uFog'), this.fog);
      const model = mat.trs(charPos, charYaw, 1 / 16);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uModel'), false, model);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uHead'), false, mat.pivot([0, 24, 0], headPitch, headYaw));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.skinTex);
      gl.uniform1i(gl.getUniformLocation(p, 'uTex'), 0);
      gl.bindVertexArray(this.charVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.charCount);
      gl.bindVertexArray(null);
    }
    this.time = t;
  }

  /* 每帧重建的阴影四边形：四角各自贴地 */
  drawShadow(vp, charPos) {
    const gl = this.gl;
    const R = 0.68;
    const [cx, cy, cz] = charPos;
    const base = cy + 0.02;
    /* 四角各自贴地，但台阶落差超过半格就压平，免得阴影顺着悬崖垂下去 */
    const gy = (x, z) => {
      const y = this.world.topSolid(Math.floor(x), Math.floor(z));
      if (y == null) return base;
      const h = y + 1 + 0.02;
      return Math.abs(h - base) > 0.55 ? base : h;
    };
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
      const x = cx + u * R, z = cz + v * R;
      return [x, gy(x, z), z, u, v];
    });
    const data = new Float32Array(30);
    corners.forEach((c, i) => data.set(c, i * 5));
    const p = this.progSh;
    gl.useProgram(p);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uVP'), false, vp);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-2, -4);
    gl.depthMask(false);
    gl.bindVertexArray(this.shVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  /* AABB 视锥剔除：把 8 个角投到裁剪空间，全部在同一侧外就丢 */
  inView(b, vp) {
    let out = 0x3f;
    const [x0, y0, z0, x1, y1, z1] = b;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? x1 : x0, y = i & 2 ? y1 : y0, z = i & 4 ? z1 : z0;
      const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
      const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
      const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      if (cx < -cw) out &= ~1; if (cx > cw) out &= ~2;
      if (cy < -cw) out &= ~4; if (cy > cw) out &= ~8;
      // 近/远平面先不管（区块贴地，人数级场景不会因为这点误差出问题）
      if (!out) return false;
    }
    return true;
  }
}
