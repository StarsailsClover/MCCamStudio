/* ItemStudio 预览渲染器：一个物品 = 一小组四边形 + 一到六张贴图
 *
 * 为什么单独一套而不是复用世界渲染器：世界那套吃的是区块里 16³ 的方块、
 * 一张图集、透视相机 + 雾；物品要的是正交相机、透明底、逐张贴图绑定，
 * 硬塞进 chunk 管线只会把两边都弄脏。这一份只有 ~200 行，够用且看得懂。
 *
 *   const v = createItemView(canvas);
 *   v.setItem(item, baseUrl);        // items.json 里的一项
 *   v.view({ az, el, zoom });        // 预览机位
 *   v.mode('preview' | 'icon');      // 图标模式用模型自带的 GUI 变换
 *   v.draw();
 */
const VERT = `#version 300 es
in vec3 aPos; in vec2 aUv; in vec3 aNrm; in vec3 aCol;
uniform mat4 uMvp; uniform mat4 uModel;
out vec2 vUv; out vec3 vNrm; out vec3 vCol;
void main() {
  vUv = aUv;
  vCol = aCol;
  vNrm = aNrm;   // 面光按物体空间算：MC 的明暗是烘在面上的，不随视角转
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv; in vec3 vNrm; in vec3 vCol;
uniform sampler2D uTex;
uniform vec3 uLight;
uniform float uOpacity;
out vec4 o;
void main() {
  vec4 c = texture(uTex, vUv);
  if (c.a < 0.02) discard;
  /* 面光按 MC 的老规矩：顶 1.0、南北 0.8、东西 0.6、底 0.5。
   * 法线为 0 的是平面物品，直接平涂——它们本来就是「正面光」。 */
  float lit = 1.0;
  if (length(vNrm) > 0.001) {
    vec3 n = normalize(vNrm);
    if (n.y > 0.5) lit = 1.0;
    else if (n.y < -0.5) lit = 0.5;
    else if (abs(n.x) > 0.5) lit = 0.6;
    else lit = 0.8;
  }
  o = vec4(c.rgb * lit * vCol, c.a * uOpacity);
}`;

/* ── 4×4（列主序） ── */
const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
};
const ortho = (h, aspect, near, far) => {
  const w = h * aspect;
  return new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1]);
};
const lookAt = (eye, at, up) => {
  let zx = eye[0] - at[0], zy = eye[1] - at[1], zz = eye[2] - at[2];
  let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1,
  ]);
};
const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const scaleM = (s) => new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);

export function createItemView(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: false });
  if (!gl) throw new Error('需要 WebGL2');

  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const loc = {
    pos: gl.getAttribLocation(prog, 'aPos'), uv: gl.getAttribLocation(prog, 'aUv'), nrm: gl.getAttribLocation(prog, 'aNrm'),
    col: gl.getAttribLocation(prog, 'aCol'),
    mvp: gl.getUniformLocation(prog, 'uMvp'), model: gl.getUniformLocation(prog, 'uModel'),
    tex: gl.getUniformLocation(prog, 'uTex'), light: gl.getUniformLocation(prog, 'uLight'),
    opacity: gl.getUniformLocation(prog, 'uOpacity'),
  };

  let vao = null, buffers = [], groups = [], textures = [], item = null;
  /* 贴图是异步解码的：批量出图必须等这一批全部到货，否则导出的是洋红占位 */
  let pendingTex = 0, readyResolve = null, texGen = 0;
  const settle = () => {
    if (pendingTex > 0 || !readyResolve) return;
    const r = readyResolve; readyResolve = null; r();
  };
  const state = { az: 0, el: 0, zoom: 0.88, mode: 'preview', light: [0.45, 0.8, 0.55], opacity: 1, pixelated: true };
  let dirty = true;
  const blankTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, blankTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 0, 255, 255]));

  const dispose = () => {
    if (vao) gl.deleteVertexArray(vao);
    buffers.forEach((b) => gl.deleteBuffer(b));
    textures.forEach((t) => gl.deleteTexture(t));
    vao = null; buffers = []; textures = []; groups = []; item = null;
  };

  const upload = (data) => {
    dispose();
    item = data;
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    /* 一份 VBO 装全部四边形，按贴图切成若干段画；属性指针只设一次。
     * （早先每组一个 VBO，索引却用全局偏移，第二组起全是野索引） */
    const byTex = new Map();
    for (const q of data.quads) {
      if (!byTex.has(q.t)) byTex.set(q.t, []);
      byTex.get(q.t).push(q);
    }
    const ordered = [...byTex.entries()].sort((a, b) => a[0] - b[0]).flatMap(([t, qs]) => qs.map((q) => [t, q]));
    const STRIDE = 11;
    const verts = new Float32Array(ordered.length * 4 * STRIDE);
    const idx = new Uint32Array(ordered.length * 6);
    groups = [];

    ordered.forEach(([t, q], i) => {
      for (let v = 0; v < 4; v++) {
        const o = (i * 4 + v) * STRIDE;
        verts[o] = q.p[v * 3]; verts[o + 1] = q.p[v * 3 + 1]; verts[o + 2] = q.p[v * 3 + 2];
        verts[o + 3] = q.u[v * 2]; verts[o + 4] = q.u[v * 2 + 1];
        verts[o + 5] = q.n[0]; verts[o + 6] = q.n[1]; verts[o + 7] = q.n[2];
        const c = q.c || [1, 1, 1];
        verts[o + 8] = c[0]; verts[o + 9] = c[1]; verts[o + 10] = c[2];
      }
      const b = i * 4;
      idx.set([b, b + 1, b + 2, b, b + 2, b + 3], i * 6);
      const last = groups[groups.length - 1];
      if (last && last.t === t) last.count += 6;
      else groups.push({ t, start: i * 6, count: 6 });
    });

    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc.pos); gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(loc.uv); gl.vertexAttribPointer(loc.uv, 2, gl.FLOAT, false, STRIDE * 4, 12);
    gl.enableVertexAttribArray(loc.nrm); gl.vertexAttribPointer(loc.nrm, 3, gl.FLOAT, false, STRIDE * 4, 20);
    gl.enableVertexAttribArray(loc.col); gl.vertexAttribPointer(loc.col, 3, gl.FLOAT, false, STRIDE * 4, 32);
    buffers.push(vb, ib);
    gl.bindVertexArray(null);
    textures = data.texs.map(() => null);
    dirty = true;
  };

  const loadTex = (i, url, gen) => {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 0, 255, 255]));
    textures[i] = tex;
    const img = new Image();
    img.onload = () => {
      if (gen !== texGen) return;        // 这一批已经被下一次 setItem 换掉了
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      const f = state.pixelated ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      dirty = true;
      /* 没有常驻 RAF：贴图到货后必须自己补一帧，不然一直是占位的洋红 */
      draw();
      pendingTex -= 1; settle();
    };
    img.onerror = () => { if (gen === texGen) { pendingTex -= 1; settle(); } };
    img.src = url;
  };

  const size = () => ({ w: canvas.width, h: canvas.height });

  const drawScene = (w, h) => {
    if (!w || !h) return;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!item || !groups.length) return;
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(prog);

    let model;
    let halfH;
    if (state.mode === 'icon') {
      /* MC 的 GUI 变换：方块 rot(30,225,0) scale(0.625)，平面物品就是满格 */
      const g = item.gui;
      /* 顺序是 X 外套 Y：先绕 Y 转到 3/4 角，再整体俯 30°，和 MC 的 GUI 观感一致 */
      model = g
        ? mul(mul(rotX((g.rot[0] * Math.PI) / 180), rotY((g.rot[1] * Math.PI) / 180)), scaleM(g.scale))
        : new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      halfH = item.kind === 'sprite' ? 0.5 : 0.52;
    } else {
      model = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      halfH = 0.95;
    }
    const dist = 4;
    const ce = Math.cos(state.el), se = Math.sin(state.el);
    const eye = [Math.sin(state.az) * ce * dist, se * dist, Math.cos(state.az) * ce * dist];
    const view = lookAt(eye, [0, 0, 0], [0, 1, 0]);
    /* ortho 的 halfH 是竖直方向；图标模式画布是正方形，直接给 halfH */
    const proj = ortho(halfH / state.zoom, w / h, 0.1, 40);
    const mvp = mul(proj, mul(view, model));
    gl.uniformMatrix4fv(loc.mvp, false, mvp);
    gl.uniformMatrix4fv(loc.model, false, model);
    gl.uniform3fv(loc.light, new Float32Array(state.light));
    gl.uniform1f(loc.opacity, state.opacity);
    gl.uniform1i(loc.tex, 0);
    gl.activeTexture(gl.TEXTURE0);

    gl.bindVertexArray(vao);
    for (const g of groups) {
      gl.bindTexture(gl.TEXTURE_2D, textures[g.t] || blankTex);
      gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, g.start * 4);
    }
    gl.bindVertexArray(null);
  };

  const draw = () => drawScene(canvas.width, canvas.height);

  return {
    state,
    /* 返回的 Promise 在这一批贴图全部解码（或失败）后 resolve */
    setItem: (data, baseUrl) => {
      upload(data);
      const gen = ++texGen;
      pendingTex = data.texs.length;
      const p = pendingTex ? new Promise((res) => { readyResolve = res; }) : Promise.resolve();
      data.texs.forEach((t, i) => loadTex(i, `${baseUrl}/${t}.png`, gen));
      return p;
    },
    view: (v) => { Object.assign(state, v); dirty = true; },
    set: (patch) => {
      Object.assign(state, patch);
      if ('pixelated' in patch) {
        textures.forEach((t) => {
          if (!t) return;
          gl.bindTexture(gl.TEXTURE_2D, t);
          const f = state.pixelated ? gl.NEAREST : gl.LINEAR;
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
        });
      }
      dirty = true;
    },
    resize: (w, h) => {
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      dirty = true;
    },
    draw: () => { draw(); dirty = false; },
    get dirty() { return dirty; },
    dispose,
    /* 图标导出：离屏 FBO 里按图标机位画一遍，readPixels 拿原图
     * 不借主画布——改 canvas.width 会把上下文重置，批量导出时尤其不稳 */
    exportPng: async (px, opts = {}) => {
      const w = Math.max(8, Math.round(px));
      const prev = { mode: state.mode, zoom: state.zoom, az: state.az, el: state.el, opacity: state.opacity };
      state.mode = 'icon';
      state.zoom = 1;
      state.opacity = opts.opacity ?? 1;

      const fbo = gl.createFramebuffer();
      const color = gl.createRenderbuffer();
      const depth = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.bindRenderbuffer(gl.RENDERBUFFER, color);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, w);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, w);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);

      drawScene(w, w);
      const buf = new Uint8Array(w * w * 4);
      gl.readPixels(0, 0, w, w, gl.RGBA, gl.UNSIGNED_BYTE, buf);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteRenderbuffer(color);
      gl.deleteRenderbuffer(depth);

      const out = document.createElement('canvas');
      out.width = w; out.height = w;
      const g = out.getContext('2d');
      const img = g.createImageData(w, w);
      for (let y = 0; y < w; y++) {
        const src = (w - 1 - y) * w * 4;
        img.data.set(buf.subarray(src, src + w * 4), y * w * 4);
      }
      g.putImageData(img, 0, 0);

      Object.assign(state, prev);
      draw();
      return out.toDataURL('image/png');
    },
  };
}
