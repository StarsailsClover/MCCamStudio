/* ModelStudio 的 WebGL2 绘制层（ModelDoc 网格 + 选中线框）
 * 纯相机函数 modelCamera() / cameraRay() 可在 node 里测；
 * 渲染器复用 src/item/render.js 的 mat4，贴图逐层上传（UNPACK_FLIP_Y=false，v 向下，和 mesh.js 的 UV 对应）。
 */
//    GitHub@StarsailsClover

import { mat4 } from '../item/render.js';
import { VERTEX_STRIDE } from './mesh.js';

/* 相机：cam = { yaw, pitch, dist, target:[x,y,z], ortho, span, fov }
 * 球坐标 eye = target + [sin(yaw)·cos(pitch)·dist, sin(pitch)·dist, cos(yaw)·cos(pitch)·dist] */
export function modelCamera(cam = {}, aspect = 1) {
  const target = cam.target || [0, 8, 0];
  const yaw = cam.yaw ?? 0.62;
  const pitch = cam.pitch ?? 0.32;
  const dist = cam.dist ?? 46;
  const fov = cam.fov ?? 0.68;
  const span = cam.span ?? 26;
  const cp = Math.cos(pitch);
  const eye = [
    target[0] + Math.sin(yaw) * cp * dist,
    target[1] + Math.sin(pitch) * dist,
    target[2] + Math.cos(yaw) * cp * dist,
  ];
  const view = mat4.lookAt(eye, target, [0, 1, 0]);
  let proj;
  if (cam.ortho) {
    const halfH = span / 2, halfW = halfH * Math.max(0.01, aspect);
    proj = mat4.ortho(-halfW, halfW, -halfH, halfH, 0.1, 800);
  } else {
    proj = mat4.perspective(fov, Math.max(0.01, aspect), 0.1, 800);
  }
  return { eye, target, yaw, pitch, dist, fov, span, ortho: !!cam.ortho, view, proj, vp: mat4.mul(proj, view) };
}

/* 屏幕 NDC（-1..1，y 向上）→ 世界射线 { o, d } */
export function cameraRay(info, ndcX, ndcY) {
  const inv = mat4.invert(info.vp);
  if (!inv) return null;
  const un = (x, y, z) => {
    const w = inv[3] * x + inv[7] * y + inv[11] * z + inv[15] || 1;
    return [
      (inv[0] * x + inv[4] * y + inv[8] * z + inv[12]) / w,
      (inv[1] * x + inv[5] * y + inv[9] * z + inv[13]) / w,
      (inv[2] * x + inv[6] * y + inv[10] * z + inv[14]) / w,
    ];
  };
  const a = un(ndcX, ndcY, -1), b = un(ndcX, ndcY, 1);
  return { o: a, d: [b[0] - a[0], b[1] - a[1], b[2] - a[2]] };
}

/* 世界点 → 画布 CSS 像素（左上原点），给拖拽 / 覆盖层用 */
export function projectPoint(info, p, w, h) {
  const m = info.vp;
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const ww = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15] || 1;
  return [(x / ww * 0.5 + 0.5) * w, (1 - (y / ww * 0.5 + 0.5)) * h, ww];
}

const VS_MESH = `#version 300 es
in vec3 aPos; in vec2 aUv; in float aShade;
uniform mat4 uVP;
out vec2 vUv; out float vShade; out vec3 vWorld;
void main(){ vUv = aUv; vShade = aShade; vWorld = aPos; gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS_MESH = `#version 300 es
precision highp float;
in vec2 vUv; in float vShade; in vec3 vWorld;
uniform sampler2D uTex;
uniform vec3 uTint;
uniform vec4 uClip;
uniform float uClipOn;
out vec4 o;
void main(){
  if (uClipOn > 0.5 && (vWorld.x < uClip.x || vWorld.y < uClip.y || vWorld.x > uClip.z || vWorld.y > uClip.w)) discard;
  vec4 c = texture(uTex, vUv);
  if (c.a < 0.02) discard;
  o = vec4(c.rgb * vShade * uTint, c.a);
}`;

const VS_LINE = `#version 300 es
in vec3 aPos; uniform mat4 uVP;
void main(){ gl_Position = uVP * vec4(aPos, 1.0); }`;

const FS_LINE = `#version 300 es
precision highp float;
uniform vec4 uColor; out vec4 o;
void main(){ o = uColor; }`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
  return s;
}

function link(gl, vsSrc, fsSrc) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('program: ' + gl.getProgramInfoLog(p));
  return p;
}

function whiteCanvas() {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 1, 1);
  return c;
}

function checkerCanvas() {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    g.fillStyle = ((x >> 2) + (y >> 2)) & 1 ? '#8b93a1' : '#5d6470';
    g.fillRect(x, y, 1, 1);
  }
  return c;
}

export class ModelRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 不可用');
    this.gl = gl;
    this.progMesh = link(gl, VS_MESH, FS_MESH);
    this.progLine = link(gl, VS_LINE, FS_LINE);
    this.uMesh = {
      vp: gl.getUniformLocation(this.progMesh, 'uVP'),
      tex: gl.getUniformLocation(this.progMesh, 'uTex'),
      tint: gl.getUniformLocation(this.progMesh, 'uTint'),
      clip: gl.getUniformLocation(this.progMesh, 'uClip'),
      clipOn: gl.getUniformLocation(this.progMesh, 'uClipOn'),
    };
    this.uLine = {
      vp: gl.getUniformLocation(this.progLine, 'uVP'),
      color: gl.getUniformLocation(this.progLine, 'uColor'),
    };
    this.checker = checkerCanvas();
    this.white = whiteCanvas();
    this.texCache = new Map();     // key → { tex, source }
    this.refTexCache = new Map();
    this.layers = [];              // { key, vao, vbo, count, tex, tint }
    this.refLayers = [];
    this.refMesh = null;
    this.lineVao = gl.createVertexArray();
    this.lineVbo = gl.createBuffer();
    this.lineCount = 0;
    this.mesh = null;
  }

  /* mesh.layers: [{ key, texKey?, tint?, data }]；imageMap: Map key → CanvasImageSource（缺省用棋盘格）
   * tint 图层（key=`uuid|tint:i`）先按 key 找帧动画 canvas，再按 texKey 找原贴图；没染色保持老行为。 */
  setMesh(mesh, imageMap) {
    const gl = this.gl;
    for (const l of this.layers) { gl.deleteVertexArray(l.vao); gl.deleteBuffer(l.vbo); }
    this.layers = [];
    this.mesh = mesh;
    if (!mesh) return;
    this.layers = this._buildLayers(mesh, imageMap, this.texCache, '', this.checker);
  }

  /* 展示模式参考物：单独一组层，画在主模型之前；缺贴图的实体参考用白色剪影 + tint */
  setReference(mesh, imageMap) {
    const gl = this.gl;
    for (const l of this.refLayers) { gl.deleteVertexArray(l.vao); gl.deleteBuffer(l.vbo); }
    this.refLayers = [];
    this.refMesh = mesh || null;
    if (!mesh) return;
    this.refLayers = this._buildLayers(mesh, imageMap, this.refTexCache, 'ref:', this.white);
  }

  _buildLayers(mesh, imageMap, cache, prefix, fallback) {
    const gl = this.gl;
    const out = [];
    for (const layer of mesh.layers) {
      if (!layer.data || !layer.data.length) continue;
      const isSolid = !!layer.solid || !layer.texKey;
      const src = isSolid ? fallback : ((imageMap && (imageMap.get(layer.key) || (layer.texKey && imageMap.get(layer.texKey)))) || fallback);
      const key = prefix + layer.key;
      const tex = this._textureIn(cache, key, src);
      const tint = Array.isArray(layer.tint) && layer.tint.length === 3 ? layer.tint.map((v) => Math.max(0, Math.min(1, Number(v) || 0))) : [1, 1, 1];
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, layer.data, gl.STATIC_DRAW);
      const stride = VERTEX_STRIDE * 4;
      const aPos = gl.getAttribLocation(this.progMesh, 'aPos');
      const aUv = gl.getAttribLocation(this.progMesh, 'aUv');
      const aShade = gl.getAttribLocation(this.progMesh, 'aShade');
      gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(aShade); gl.vertexAttribPointer(aShade, 1, gl.FLOAT, false, stride, 20);
      gl.bindVertexArray(null);
      out.push({ key: layer.key, vao, vbo, count: layer.data.length / VERTEX_STRIDE, tex, tint });
    }
    return out;
  }

  _textureIn(cache, key, source) {
    const gl = this.gl;
    const hit = cache.get(key);
    if (hit && hit.source === source) return hit.tex;
    let tex = hit ? hit.tex : gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    cache.set(key, { tex, source });
    return tex;
  }

  _texture(key, source) { return this._textureIn(this.texCache, key, source); }

  /* 选中线框：Float32Array（每 3 个 float 一个顶点，线段两两成对） */
  setLines(data) {
    const gl = this.gl;
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVbo);
    if (data && data.length) {
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      this.lineCount = data.length / 3;
    } else {
      this.lineCount = 0;
    }
    const aPos = gl.getAttribLocation(this.progLine, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /* width/height 为画布像素尺寸；cam 同 modelCamera 的 cam；clip=[minX,minY,maxX,maxY] 世界裁剪（GUI 16×16） */
  draw({ width, height, cam, lineColor = [1, 0.82, 0.35, 0.95], bg = null, clip = null, flipWinding = false }) {
    const gl = this.gl;
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    gl.viewport(0, 0, width, height);
    if (bg) { gl.clearColor(bg[0], bg[1], bg[2], bg[3]); } else { gl.clearColor(0, 0, 0, 0); }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.frontFace(gl.CCW);
    const info = modelCamera(cam, width / Math.max(1, height));
    gl.useProgram(this.progMesh);
    gl.uniformMatrix4fv(this.uMesh.vp, false, info.vp);
    gl.uniform1i(this.uMesh.tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(this.uMesh.clipOn, 0);
    /* 参考物先画（深度测试保留，主模型仍按深度遮挡/被遮挡）
     * Blockbench refModel 的材质是 transparent:true：皮肤外层（帽子/外套/袖子）的透明像素要混合。 */
    if (this.refLayers.length) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    for (const l of this.refLayers) {
      gl.uniform3fv(this.uMesh.tint, l.tint);
      gl.bindTexture(gl.TEXTURE_2D, l.tex);
      gl.bindVertexArray(l.vao);
      gl.drawArrays(gl.TRIANGLES, 0, l.count);
    }
    if (this.refLayers.length) gl.disable(gl.BLEND);
    if (clip && clip.length === 4) {
      gl.uniform1f(this.uMesh.clipOn, 1);
      gl.uniform4f(this.uMesh.clip, clip[0], clip[1], clip[2], clip[3]);
    }
    /* display mirror 用负 scale 在 JS 里翻顶点，会反转三角形绕序；负行列式时切到 CW 保持正面 */
    if (flipWinding) gl.frontFace(gl.CW);
    for (const l of this.layers) {
      gl.uniform3fv(this.uMesh.tint, l.tint);
      gl.bindTexture(gl.TEXTURE_2D, l.tex);
      gl.bindVertexArray(l.vao);
      gl.drawArrays(gl.TRIANGLES, 0, l.count);
    }
    if (flipWinding) gl.frontFace(gl.CCW);
    gl.uniform1f(this.uMesh.clipOn, 0);
    if (this.lineCount) {
      gl.useProgram(this.progLine);
      gl.uniformMatrix4fv(this.uLine.vp, false, info.vp);
      gl.uniform4fv(this.uLine.color, lineColor);
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(this.lineVao);
      gl.drawArrays(gl.LINES, 0, this.lineCount);
    }
    gl.bindVertexArray(null);
    return info;
  }
}