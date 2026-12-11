/* ItemStudio 的 WebGL2 绘制层：一份顶点色网格 + 一份线框（包围盒 / 悬停 / 选中）
 * 体素自带颜色，不采样贴图——所以没有 texture、没有 atlas uniform。
 */
//    GitHub@StarsailsClover

export const mat4 = {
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
  ortho(l, r, b, t, n, f) {
    return new Float32Array([
      2 / (r - l), 0, 0, 0,
      0, 2 / (t - b), 0, 0,
      0, 0, -2 / (f - n), 0,
      -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1,
    ]);
  },
  lookAt(eye, center, up) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const z = norm(sub(eye, center)), x = norm(cross(up, z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  },
  invert(m) {
    const o = new Float32Array(16);
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    const a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1 / det;
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  },
};

const VS_MODEL = `#version 300 es
in vec3 aPos; in vec3 aCol; in float aShade;
uniform mat4 uVP; uniform float uFlat;
out vec3 vCol; out vec3 vPos;
void main(){ vCol = aCol * mix(aShade, 1.0, uFlat); vPos = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS_MODEL = `#version 300 es
precision highp float;
in vec3 vCol; in vec3 vPos;
uniform float uGlint; uniform float uTime;
out vec4 o;
void main(){
  vec3 c = vCol;
  /* 附魔光效：沿对角线滚动的紫色脉冲，编辑器里用颜色近似，不叠贴图 */
  if (uGlint > 0.5) {
    float w = 0.5 + 0.5 * sin(uTime * 2.4 + dot(vPos, vec3(0.55, 0.75, 0.4)) * 1.7);
    c += vec3(0.50, 0.32, 0.78) * (0.08 + 0.22 * w);
  }
  o = vec4(c, 1.0);
}`;

const VS_TEX = `#version 300 es
in vec3 aPos; in vec2 aUv; in float aShade;
uniform mat4 uVP; uniform float uFlat;
out vec2 vUv; out float vShade; out vec3 vPos;
void main(){ vUv = aUv; vShade = mix(aShade, 1.0, uFlat); vPos = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS_TEX = `#version 300 es
precision highp float;
in vec2 vUv; in float vShade; in vec3 vPos;
uniform sampler2D uTex;
uniform float uGlint; uniform float uTime;
out vec4 o;
void main(){
  vec4 c = texture(uTex, vUv); if (c.a < 0.02) discard;
  vec3 rgb = c.rgb * vShade;
  if (uGlint > 0.5) {
    float w = 0.5 + 0.5 * sin(uTime * 2.4 + dot(vPos, vec3(0.55, 0.75, 0.4)) * 1.7);
    rgb += vec3(0.50, 0.32, 0.78) * (0.08 + 0.22 * w);
  }
  o = vec4(rgb, c.a);
}`;

const VS_LINE = `#version 300 es
in vec3 aPos; uniform mat4 uVP;
void main(){ gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS_LINE = `#version 300 es
precision highp float;
uniform vec4 uCol; out vec4 o;
void main(){ o = uCol; }`;

export class ItemRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: true, preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: false,
    });
    if (!gl) throw new Error('WebGL2 不可用');
    this.gl = gl;
    this.progM = this.program(VS_MODEL, FS_MODEL);
    this.progL = this.program(VS_LINE, FS_LINE);
    this.progT = this.program(VS_TEX, FS_TEX);
    this.loc = new WeakMap();      // program → Map(name → location)，不能按名字全局缓存
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  program(vs, fs) {
    const gl = this.gl;
    const sh = (t, src) => {
      const s = gl.createShader(t);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  u(prog, name) {
    let m = this.loc.get(prog);
    if (!m) { m = new Map(); this.loc.set(prog, m); }
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(prog, name));
    return m.get(name);
  }

  /* 顶点色网格 */
  setMesh(data) {
    const gl = this.gl;
    if (!this.vao) {
      this.vao = gl.createVertexArray();
      this.vbo = gl.createBuffer();
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      const S = 28;
      [['aPos', 3, 0], ['aCol', 3, 12], ['aShade', 1, 24]].forEach(([n, sz, off]) => {
        const l = gl.getAttribLocation(this.progM, n);
        gl.enableVertexAttribArray(l);
        gl.vertexAttribPointer(l, sz, gl.FLOAT, false, S, off);
      });
      gl.bindVertexArray(null);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.count = data.length / 7;
    this.quadCount = 0;
  }

  /* 纸片资产：每层一张独立贴图（图集里裁出来），后面的层关深度写入盖上去。
   * layers = [{ data: Float32Array, tex: {W,H,data} }, ...] */
  setQuads(layers) {
    const gl = this.gl;
    const list = Array.isArray(layers) ? layers : [];
    /* 纸片模式取代体素网格：不清 count 会把上一个方块的 mesh 叠在卡片后面 */
    this.count = 0;
    if (!list.length) { this.qsets = []; this.count = 0; return; }
    if (!this.qsets) this.qsets = [];
    list.forEach((L, i) => {
      let q = this.qsets[i];
      if (!q) {
        const vao = gl.createVertexArray();
        const vbo = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        const S = 24;
        [['aPos', 3, 0], ['aUv', 2, 12], ['aShade', 1, 20]].forEach(([n, sz, off]) => {
          const loc = gl.getAttribLocation(this.progT, n);
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, S, off);
        });
        gl.bindVertexArray(null);
        q = { vao, vbo, tex: null, texImg: null, count: 0 };
        this.qsets[i] = q;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, q.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, L.data, gl.DYNAMIC_DRAW);
      q.count = L.data.length / 6;
      if (L.tex && L.tex !== q.texImg) {
        if (!q.tex) q.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, q.tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, L.tex.W, L.tex.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(L.tex.data));
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        q.texImg = L.tex;
      }
    });
    this.qsets.length = list.length;
    this.count = 0;
  }

  /* 线框：传 Float32Array([x,y,z, ...])，按 LINES 画 */
  setLines(data) {
    const gl = this.gl;
    if (!data || !data.length) { this.lineCount = 0; return; }
    if (!this.lvao) {
      this.lvao = gl.createVertexArray();
      this.lvbo = gl.createBuffer();
      gl.bindVertexArray(this.lvao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lvbo);
      const l = gl.getAttribLocation(this.progL, 'aPos');
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 12, 0);
      gl.bindVertexArray(null);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lvbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.lineCount = data.length / 3;
  }

  /* 相机：正交（icon）/ 透视（studio） */
  view(o) {
    const W = this.canvas.width, H = this.canvas.height;
    const aspect = W / H;
    const t = o.target || [8, 8, 8];
    if (o.ortho) {
      const span = o.span || 16;
      const halfH = span / 2, halfW = halfH * aspect;
      const eye = [t[0], t[1], t[2] + (o.dist || 64)];
      const view = mat4.lookAt(eye, t, [0, 1, 0]);
      const proj = mat4.ortho(-halfW, halfW, -halfH, halfH, 0.1, 400);
      return mat4.mul(proj, view);
    }
    const yaw = o.yaw || 0, pitch = o.pitch || 0, dist = o.dist || 40;
    const cp = Math.cos(pitch);
    const eye = [
      t[0] + Math.sin(yaw) * cp * dist,
      t[1] + Math.sin(pitch) * dist,
      t[2] + Math.cos(yaw) * cp * dist,
    ];
    const proj = mat4.perspective(o.fov || 0.7, aspect, 0.5, 400);
    const view = mat4.lookAt(eye, t, [0, 1, 0]);
    return mat4.mul(proj, view);
  }

  draw(o = {}) {
    const gl = this.gl;
    const W = this.canvas.width, H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    if (o.clear !== false) {
      const c = o.bg || [0, 0, 0, 0];
      gl.clearColor(c[0], c[1], c[2], c[3]);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }
    const vp = this.view(o);
    this.vp = vp;

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);          // 体素壳两面都要看，直接关剔除
    if (this.count) {
      gl.useProgram(this.progM);
      gl.uniformMatrix4fv(this.u(this.progM, 'uVP'), false, vp);
      gl.uniform1f(this.u(this.progM, 'uFlat'), o.flat ? 1 : 0);
      gl.uniform1f(this.u(this.progM, 'uGlint'), o.glint ? 1 : 0);
      gl.uniform1f(this.u(this.progM, 'uTime'), o.time || 0);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.count);
      gl.bindVertexArray(null);
    }
    if (this.qsets && this.qsets.length) {
      gl.useProgram(this.progT);
      gl.uniformMatrix4fv(this.u(this.progT, 'uVP'), false, vp);
      gl.uniform1f(this.u(this.progT, 'uFlat'), o.flat ? 1 : 0);
      gl.uniform1f(this.u(this.progT, 'uGlint'), o.glint ? 1 : 0);
      gl.uniform1f(this.u(this.progT, 'uTime'), o.time || 0);
      gl.uniform1i(this.u(this.progT, 'uTex'), 0);
      gl.depthFunc(gl.LEQUAL);   // 图案层和布面同深度，不能再按 LESS 判
      this.qsets.forEach((q, i) => {
        if (!q.count) return;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, q.tex);
        if (i > 0) gl.depthMask(false);
        gl.bindVertexArray(q.vao);
        gl.drawArrays(gl.TRIANGLES, 0, q.count);
      });
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.bindVertexArray(null);
    }
    if (this.lineCount) {
      gl.useProgram(this.progL);
      gl.uniformMatrix4fv(this.u(this.progL, 'uVP'), false, vp);
      gl.uniform4fv(this.u(this.progL, 'uCol'), o.line || [0.48, 0.64, 0.97, 0.9]);
      gl.bindVertexArray(this.lvao);
      gl.drawArrays(gl.LINES, 0, this.lineCount);
      gl.bindVertexArray(null);
    }
  }

  /* 屏幕坐标（CSS 像素，相对 canvas）→ 世界射线 */
  ray(sx, sy) {
    const gl = this.gl;
    const r = this.canvas.getBoundingClientRect();
    const nx = ((sx / r.width) * 2 - 1), ny = 1 - (sy / r.height) * 2;
    const inv = mat4.invert(this.vp);
    if (!inv) return null;
    const un = (x, y, z) => {
      const w = inv[3] * x + inv[7] * y + inv[11] * z + inv[15];
      return [(inv[0] * x + inv[4] * y + inv[8] * z + inv[12]) / w,
        (inv[1] * x + inv[5] * y + inv[9] * z + inv[13]) / w,
        (inv[2] * x + inv[6] * y + inv[10] * z + inv[14]) / w];
    };
    const a = un(nx, ny, -1), b = un(nx, ny, 1);
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d) || 1;
    void gl;
    return { o: a, d: [d[0] / l, d[1] / l, d[2] / l] };
  }
}
