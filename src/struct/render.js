/* Structure 的 WebGL2 绘制层：一份带图集的方块网格 + 一份线框
 * 顶点 10 float：pos3 uv2 shade alpha tint3；uv.x < 0 表示纯色（水/岩浆/占位）
 */
//    GitHub@StarsailsClover
import { mat4 } from '../item/render.js';

const VS = `#version 300 es
in vec3 aPos; in vec2 aUV; in float aShade; in float aAlpha; in vec3 aTint;
uniform mat4 uVP;
out vec2 vUV; out float vShade; out float vAlpha; out vec3 vTint;
void main(){
  vUV = aUV; vShade = aShade; vAlpha = aAlpha; vTint = aTint;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vUV; in float vShade; in float vAlpha; in vec3 vTint;
uniform sampler2D uTex;
out vec4 o;
void main(){
  vec4 c = vec4(1.0);
  if (vUV.x >= 0.0) { c = texture(uTex, vUV); if (c.a < 0.25) discard; }
  o = vec4(c.rgb * vTint * vShade, c.a * vAlpha);
}`;

const VS_LINE = `#version 300 es
in vec3 aPos; uniform mat4 uVP;
void main(){ gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS_LINE = `#version 300 es
precision highp float;
uniform vec4 uCol; out vec4 o;
void main(){ o = uCol; }`;

export class StructRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: true, preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: false,
    });
    if (!gl) throw new Error('WebGL2 不可用');
    this.gl = gl;
    this.prog = this.program(VS, FS);
    this.progL = this.program(VS_LINE, FS_LINE);
    this.loc = new WeakMap();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.count = 0;
    this.lineCount = 0;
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

  setTexture(image) {
    const gl = this.gl;
    if (!this.tex) this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setMesh(data) {
    const gl = this.gl;
    if (!this.vao) {
      this.vao = gl.createVertexArray();
      this.vbo = gl.createBuffer();
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      const S = 40;
      [['aPos', 3, 0], ['aUV', 2, 12], ['aShade', 1, 20], ['aAlpha', 1, 24], ['aTint', 3, 28]]
        .forEach(([n, sz, off]) => {
          const l = gl.getAttribLocation(this.prog, n);
          gl.enableVertexAttribArray(l);
          gl.vertexAttribPointer(l, sz, gl.FLOAT, false, S, off);
        });
      gl.bindVertexArray(null);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.count = data.length / 10;
  }

  lineLayer(layer, data) {
    const gl = this.gl;
    if (!data || !data.length) { layer.count = 0; return; }
    if (!layer.vao) {
      layer.vao = gl.createVertexArray();
      layer.vbo = gl.createBuffer();
      gl.bindVertexArray(layer.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, layer.vbo);
      const l = gl.getAttribLocation(this.progL, 'aPos');
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 12, 0);
      gl.bindVertexArray(null);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    layer.count = data.length / 3;
  }

  setLines(data) {
    if (!this.lines) this.lines = {};
    this.lineLayer(this.lines, data);
    this.lineCount = this.lines.count || 0;
  }

  /* 第二层线框：编辑态的悬停格 / 选区（与包围盒分开画，各自上色） */
  setMark(data) {
    if (!this.marks) this.marks = {};
    this.lineLayer(this.marks, data);
    this.markCount = this.marks.count || 0;
  }

  view(o) {
    const W = this.canvas.width, H = this.canvas.height;
    const aspect = W / H || 1;
    const t = o.target || [0, 0, 0];
    const yaw = o.yaw ?? 0.7, pitch = o.pitch ?? 0.45, dist = o.dist ?? 40;
    const cp = Math.cos(pitch);
    const eye = [t[0] + Math.sin(yaw) * cp * dist, t[1] + Math.sin(pitch) * dist, t[2] + Math.cos(yaw) * cp * dist];
    const proj = mat4.perspective(o.fov || 0.7, aspect, 0.1, 800);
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
    gl.disable(gl.CULL_FACE);
    if (this.count) {
      gl.useProgram(this.prog);
      gl.uniformMatrix4fv(this.u(this.prog, 'uVP'), false, vp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1i(this.u(this.prog, 'uTex'), 0);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.TRIANGLES, 0, this.count);
      gl.bindVertexArray(null);
    }
    if (this.lineCount) {
      gl.useProgram(this.progL);
      gl.uniformMatrix4fv(this.u(this.progL, 'uVP'), false, vp);
      gl.uniform4fv(this.u(this.progL, 'uCol'), o.line || [0.45, 0.62, 0.98, 0.55]);
      gl.bindVertexArray(this.lvao);
      gl.drawArrays(gl.LINES, 0, this.lineCount);
      gl.bindVertexArray(null);
    }
    if (this.marks && this.marks.count) {
      gl.useProgram(this.progL);
      gl.uniformMatrix4fv(this.u(this.progL, 'uVP'), false, vp);
      gl.uniform4fv(this.u(this.progL, 'uCol'), o.mark || [1.0, 0.84, 0.36, 0.95]);
      gl.bindVertexArray(this.marks.vao);
      gl.drawArrays(gl.LINES, 0, this.marks.count);
      gl.bindVertexArray(null);
    }
  }
}

/* 包围盒线框 */
function wire(lo, hi) {
  const p = [
    [lo[0], lo[1], lo[2]], [hi[0], lo[1], lo[2]], [hi[0], lo[1], hi[2]], [lo[0], lo[1], hi[2]],
    [lo[0], hi[1], lo[2]], [hi[0], hi[1], lo[2]], [hi[0], hi[1], hi[2]], [lo[0], hi[1], hi[2]],
  ];
  const e = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  const out = [];
  for (const [a, b] of e) out.push(...p[a], ...p[b]);
  return new Float32Array(out);
}

export function boxLines([sx, sy, sz]) {
  return wire([0, 0, 0], [sx, sy, sz]);
}

/* 选区 / 悬停格线框：两角是格坐标（含端点），pad 外扩一点避免和方块面 z-fight */
export function boxLinesAt(a, b, pad = 0.004) {
  const lo = [Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad, Math.min(a[2], b[2]) - pad];
  const hi = [Math.max(a[0], b[0]) + 1 + pad, Math.max(a[1], b[1]) + 1 + pad, Math.max(a[2], b[2]) + 1 + pad];
  return wire(lo, hi);
}
