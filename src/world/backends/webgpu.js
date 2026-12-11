/* WebGPU 后端：地形 + 角色 + 天空 + 接地阴影，4× MSAA 解析到交换链
 * 顶点布局与 WebGL2 后端保持逐字节一致，两个后端可以共用同一份网格数据
 */
//    GitHub@StarsailsClover
import { SKY, ZENITH, SUN, wgslVec3 } from '../palette.js';

const SAMPLES = 4;
const UBO_BYTES = 352;

const U_STRUCT = `
struct U {
  vp: mat4x4f,
  model: mat4x4f,
  head: mat4x4f,
  eye: vec4f,
  fogp: vec4f,
  cam: vec4f,
  rightv: vec4f,
  upv: vec4f,
  fwdv: vec4f,
  sunv: vec4f,
  horizonv: vec4f,
  zenithv: vec4f,
  cloudcolv: vec4f,
};
@group(0) @binding(0) var<uniform> u: U;
`;

const WGSL_TERRAIN = `
${U_STRUCT}
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

struct VIn {
  @location(0) pos: vec3f,
  @location(1) uv: vec2f,
  @location(2) shade: f32,
  @location(3) alpha: f32,
  @location(4) tint: vec3f,
  @location(5) light: f32,
};
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) shade: f32,
  @location(2) alpha: f32,
  @location(3) w: vec3f,
  @location(4) tint: vec3f,
  @location(5) light: f32,
};

@vertex fn vs(v: VIn) -> VOut {
  var o: VOut;
  o.clip = u.vp * vec4f(v.pos, 1.0);
  o.uv = v.uv;
  o.shade = v.shade;
  o.alpha = v.alpha;
  o.w = v.pos;
  o.tint = v.tint;
  o.light = v.light;
  return o;
}

fn lightMix(p: f32) -> vec3f {
  let s15 = floor(p / 16.0 + 0.5);
  let b15 = p - s15 * 16.0;
  let s = (0.16 + 0.84 * pow(s15 / 15.0, 1.8)) * u.cam.w;
  let b = 0.16 + 0.84 * pow(b15 / 15.0, 1.8);
  let w = clamp((b - s) / 0.6, 0.0, 1.0) * 0.85;
  let warm = mix(vec3f(1.0), vec3f(1.0, 0.86, 0.67), w);
  return max(s, b) * warm;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  /* uv.x < 0：流体面走纯色 + tint；采样必须在统一控制流里做 */
  let s = textureSample(tex, samp, i.uv);
  var c = select(vec4f(1.0, 1.0, 1.0, 1.0), s, i.uv.x >= 0.0);
  if (c.a < 0.35) { discard; }
  let d = length(i.w - u.eye.xyz);
  let fog = smoothstep(u.fogp.x, u.fogp.y, d) * select(0.9, 0.55, i.uv.x < 0.0);
  var col = c.rgb * i.tint * i.shade * lightMix(i.light);
  col = mix(col, ${wgslVec3(SKY)}, fog);
  return vec4f(col, c.a * i.alpha);
}
`;

const WGSL_CHAR = `
${U_STRUCT}
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

struct VIn {
  @location(0) pos: vec3f,
  @location(1) uv: vec2f,
  @location(2) shade: f32,
  @location(3) part: f32,
  @location(4) overlay: f32,
};
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) shade: f32,
  @location(2) overlay: f32,
  @location(3) w: vec3f,
};

@vertex fn vs(v: VIn) -> VOut {
  var p = vec4f(v.pos, 1.0);
  if (v.part > 0.5) { p = u.head * p; }
  p = u.model * p;
  var o: VOut;
  o.clip = u.vp * p;
  o.uv = v.uv;
  o.shade = v.shade;
  o.overlay = v.overlay;
  o.w = p.xyz;
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let c = textureSample(tex, samp, i.uv);
  if (c.a < 0.05) { discard; }
  let a = mix(1.0, c.a, i.overlay);
  let fog = smoothstep(u.fogp.x, u.fogp.y, length(i.w - u.eye.xyz));
  return vec4f(mix(c.rgb * i.shade, ${wgslVec3(SKY)}, fog * 0.9), a);
}
`;

const WGSL_CLOUD = `
${U_STRUCT}
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) ndc: vec2f,
};
@group(0) @binding(1) var cloudTex: texture_2d<f32>;
@group(0) @binding(2) var cloudSmp: sampler;

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var pts = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.clip = vec4f(pts[i], 0.9999, 1.0);
  o.ndc = pts[i];
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let d = normalize(u.rightv.xyz * (i.ndc.x * u.cam.x * u.cam.y) + u.upv.xyz * (i.ndc.y * u.cam.x) + u.fwdv.xyz);
  if (d.y < 0.02) { discard; }
  let t = (192.0 - u.eye.y) / d.y;
  if (t <= 0.0) { discard; }
  let wxz = u.eye.xz + d.xz * t;
  let c = textureSample(cloudTex, cloudSmp, wxz / 1536.0 + vec2f(u.cam.z * 0.0016, 0.0));
  if (c.a < 0.5) { discard; }
  let dist = length(d.xz) * t;
  let fade = 1.0 - smoothstep(620.0, 1500.0, dist);
  if (fade <= 0.004) { discard; }
  return vec4f(u.cloudcolv.xyz, fade * 0.9);
}
`;

const WGSL_SKY = `
${U_STRUCT}
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) ndc: vec2f,
};

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var pts = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.clip = vec4f(pts[i], 0.9999, 1.0);
  o.ndc = pts[i];
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let d = normalize(u.rightv.xyz * (i.ndc.x * u.cam.x * u.cam.y) + u.upv.xyz * (i.ndc.y * u.cam.x) + u.fwdv.xyz);
  let y = clamp(d.y, 0.0, 1.0);
  var col = mix(u.horizonv.xyz, u.zenithv.xyz, pow(y, 0.6));
  let s = max(dot(d, normalize(u.sunv.xyz)), 0.0);
  col += vec3f(1.0, 0.92, 0.72) * (pow(s, 220.0) * 0.9 + pow(s, 14.0) * 0.10);
  return vec4f(col, 1.0);
}
`;

const WGSL_SHADOW = `
${U_STRUCT}
struct VIn { @location(0) pos: vec3f, @location(1) uv: vec2f };
struct VOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f };

@vertex fn vs(v: VIn) -> VOut {
  var o: VOut;
  o.clip = u.vp * vec4f(v.pos, 1.0);
  o.uv = v.uv;
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let r = length(i.uv);
  let a = (1.0 - smoothstep(0.05, 0.98, r)) * 0.52;
  if (a < 0.004) { discard; }
  return vec4f(0.03, 0.04, 0.06, a);
}
`;

const WGSL_STUDIO = `
${U_STRUCT}
struct VIn { @location(0) pos: vec3f, @location(1) col: vec4f };
struct VOut { @builtin(position) clip: vec4f, @location(0) col: vec4f };

@vertex fn vs(v: VIn) -> VOut {
  var o: VOut;
  o.clip = u.vp * vec4f(v.pos, 1.0);
  o.col = v.col;
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  if (i.col.a < 0.004) { discard; }
  return i.col;
}
`;

const BLEND = {
  color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
};

const DEPTH = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' };

export class WebGpuBackend {
  name = 'webgpu';
  ok = false;

  constructor(canvas) {
    this.canvas = canvas;
    this.chunks = [];
    this.uboData = new Float32Array(UBO_BYTES / 4);
    this.size = [0, 0];
  }

  static async supported() {
    if (typeof navigator === 'undefined' || !navigator.gpu) return false;
    try {
      return !!(await navigator.gpu.requestAdapter());
    } catch { return false; }
  }

  async init() {
    if (!navigator.gpu) throw new Error('navigator.gpu missing');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('WebGPU: no adapter');
    const device = await adapter.requestDevice();
    this.adapter = adapter;
    this.device = device;
    device.lost.then((info) => { this.lost = info; console.error('WebGPU device lost:', info.reason, info.message); });

    const ctx = this.canvas.getContext('webgpu');
    if (!ctx) throw new Error('WebGPU: canvas context unavailable');
    this.ctx = ctx;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format: this.format, alphaMode: 'opaque' });

    /* 冒烟测试：有的环境（无 GPU 的 Linux + SwiftShader）能拿到 adapter 和 device，
     * 但一提交就 lost。先空提交一次等它落地，免得世界载入到一半才发现。 */
    const probeEnc = device.createCommandEncoder();
    device.queue.submit([probeEnc.finish()]);
    await Promise.race([
      device.queue.onSubmittedWorkDone(),
      new Promise((_, rej) => setTimeout(() => rej(new Error('WebGPU: submit timed out (4 s)')), 4000)),
    ]);
    await new Promise((r) => setTimeout(r, 50));
    if (this.lost) throw new Error('WebGPU device lost during init: ' + this.lost.message);

    this.ubo = device.createBuffer({ size: UBO_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampler = device.createSampler({
      magFilter: 'nearest', minFilter: 'nearest',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });

    this.pipeTerrain = await this.pipeline(WGSL_TERRAIN, {
      buffers: [{
        arrayStride: 44,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x2' },
          { shaderLocation: 2, offset: 20, format: 'float32' },
          { shaderLocation: 3, offset: 24, format: 'float32' },
          { shaderLocation: 4, offset: 28, format: 'float32x3' },
          { shaderLocation: 5, offset: 40, format: 'float32' },
        ],
      }],
    }, { depth: true, blend: true });

    this.pipeWater = await this.pipeline(WGSL_TERRAIN, {
      buffers: [{
        arrayStride: 44,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x2' },
          { shaderLocation: 2, offset: 20, format: 'float32' },
          { shaderLocation: 3, offset: 24, format: 'float32' },
          { shaderLocation: 4, offset: 28, format: 'float32x3' },
          { shaderLocation: 5, offset: 40, format: 'float32' },
        ],
      }],
    }, { depth: true, blend: true, noDepthWrite: true });

    this.pipeChar = await this.pipeline(WGSL_CHAR, {
      buffers: [{
        arrayStride: 32,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x2' },
          { shaderLocation: 2, offset: 20, format: 'float32' },
          { shaderLocation: 3, offset: 24, format: 'float32' },
          { shaderLocation: 4, offset: 28, format: 'float32' },
        ],
      }],
    }, { depth: true, blend: true });

    this.pipeSky = await this.pipeline(WGSL_SKY, null, { depth: true, blend: false, sky: true });
    this.pipeCloud = await this.pipeline(WGSL_CLOUD, null, { depth: true, blend: true, sky: true });
    this.pipeStudio = await this.pipeline(WGSL_STUDIO, {
      buffers: [{
        arrayStride: 28,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x4' },
        ],
      }],
    }, { depth: true, blend: true });

    this.pipeShadow = await this.pipeline(WGSL_SHADOW, {
      buffers: [{
        arrayStride: 20,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x2' },
        ],
      }],
    }, { depth: true, blend: true, bias: true });

    this.bgSky = device.createBindGroup({
      layout: this.pipeSky.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.ubo } }],
    });
    this.bgShadow = device.createBindGroup({
      layout: this.pipeShadow.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.ubo } }],
    });
    this.bgStudio = device.createBindGroup({
      layout: this.pipeStudio.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.ubo } }],
    });
    this.studioBuf = device.createBuffer({ size: 7 * 4096 * 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.studioCap = 7 * 4096;
    this.shadowBuf = device.createBuffer({ size: 6 * 20, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.syncSize();
    this.ok = true;
    return this;
  }

  async pipeline(code, vertex, opts = {}) {
    const device = this.device;
    const module = device.createShaderModule({ code });
    const info = await module.getCompilationInfo?.();
    if (info?.messages?.length) {
      const err = info.messages.filter((m) => m.type === 'error');
      if (err.length) throw new Error('WGSL: ' + err.map((m) => `${m.lineNum}:${m.message}`).join('; '));
    }
    return device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vs', buffers: vertex?.buffers || [] },
      fragment: { module, entryPoint: 'fs', targets: [{ format: this.format, blend: opts.blend ? BLEND : undefined }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: opts.sky
        ? { ...DEPTH, depthWriteEnabled: false, depthCompare: 'always' }
        : opts.bias
          ? { ...DEPTH, depthWriteEnabled: false, depthBias: -2, depthBiasSlopeScale: -4 }
          : opts.noDepthWrite
            ? { ...DEPTH, depthWriteEnabled: false }
            : DEPTH,
      multisample: { count: SAMPLES },
    });
  }

  info() {
    const a = this.adapter;
    const i = a?.info || {};
    const L = this.device.limits;
    return {
      backend: 'webgpu',
      label: 'WebGPU',
      renderer: [i.vendor, i.architecture, i.device, i.description].filter(Boolean).join(' · ') || 'adapter',
      vendor: i.vendor || '',
      version: this.format,
      limits: {
        maxBuffer: L.maxBufferSize,
        maxTexture: L.maxTextureDimension2D,
        maxBindGroups: L.maxBindGroups,
        maxBufferSize: L.maxBufferSize,
      },
      features: { msaa: SAMPLES, timestampQuery: a?.features?.has('timestamp-query') || false },
      extensions: a ? a.features.size : 0,
    };
  }

  syncSize() {
    const [w, h] = [this.canvas.width, this.canvas.height];
    if (this.size[0] === w && this.size[1] === h && this.msaa) return;
    this.size = [w, h];
    const device = this.device;
    this.msaa?.destroy();
    this.depth?.destroy();
    this.msaa = device.createTexture({
      size: [w, h], sampleCount: SAMPLES, format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.depth = device.createTexture({
      size: [w, h], sampleCount: SAMPLES, format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    this.msaaView = this.msaa.createView();
    this.depthView = this.depth.createView();
  }

  textureFromImage(img) {
    const device = this.device;
    const tex = device.createTexture({
      size: [img.width, img.height, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture({ source: img }, { texture: tex }, [img.width, img.height]);
    return tex;
  }

  setAtlas(img) {
    const tex = this.textureFromImage(img);
    this.atlas?.destroy();
    this.atlas = tex;
    this.bgTerrain = this.device.createBindGroup({
      layout: this.pipeTerrain.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.ubo } },
        { binding: 1, resource: tex.createView() },
        { binding: 2, resource: this.sampler },
      ],
    });
    this.bgWater = this.device.createBindGroup({
      layout: this.pipeWater.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.ubo } },
        { binding: 1, resource: tex.createView() },
        { binding: 2, resource: this.sampler },
      ],
    });
  }

  uploadChunk(data) {
    const buf = this.device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(buf, 0, data);
    return { buf, n: data.length / 11, bytes: data.byteLength };
  }

  setSkin(bytes) {
    const device = this.device;
    const tex = device.createTexture({
      size: [64, 64, 1], format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture({ texture: tex }, bytes, { bytesPerRow: 64 * 4, rowsPerImage: 64 }, [64, 64, 1]);
    this.skin?.destroy();
    this.skin = tex;
    this.bgChar = device.createBindGroup({
      layout: this.pipeChar.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.ubo } },
        { binding: 1, resource: tex.createView() },
        { binding: 2, resource: this.sampler },
      ],
    });
  }

  setCharGeometry(data) {
    this.charBuf?.destroy();
    this.charBuf = this.device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.charBuf, 0, data);
    this.charCount = data.length / 8;
  }

  /* 云贴图：单独一张 REPEAT 纹理，跟图集分开，免得重复采样被 clamp 到边 */
  setClouds({ data, size }) {
    const device = this.device;
    const tex = device.createTexture({
      size: [size, size],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture({ texture: tex }, data, { bytesPerRow: size * 4, rowsPerImage: size }, [size, size]);
    const smp = device.createSampler({
      magFilter: 'nearest', minFilter: 'nearest',
      addressModeU: 'repeat', addressModeV: 'repeat',
    });
    this.cloudTex?.destroy();
    this.cloudTex = tex;
    this.bgCloud = device.createBindGroup({
      layout: this.pipeCloud.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.ubo } },
        { binding: 1, resource: tex.createView() },
        { binding: 2, resource: smp },
      ],
    });
  }

  /* 把这些字节写进 UBO —— 偏移必须与 WGSL 结构对齐一致 */
  writeUniform(s) {
    const u = this.uboData;
    u.set(s.vp, 0);
    u.set(s.model, 16);
    u.set(s.head, 32);
    u[48] = s.eye[0]; u[49] = s.eye[1]; u[50] = s.eye[2]; u[51] = 0;
    u[52] = s.fog[0]; u[53] = s.fog[1]; u[54] = 0; u[55] = 0;
    u[56] = s.sky.tan; u[57] = s.sky.aspect; u[58] = s.t || 0; u[59] = s.atm ? s.atm.skyK : 1;
    u[60] = s.sky.right[0]; u[61] = s.sky.right[1]; u[62] = s.sky.right[2]; u[63] = 0;
    u[64] = s.sky.up[0]; u[65] = s.sky.up[1]; u[66] = s.sky.up[2]; u[67] = 0;
    u[68] = s.sky.fwd[0]; u[69] = s.sky.fwd[1]; u[70] = s.sky.fwd[2]; u[71] = 0;
    const sun = s.atm ? s.atm.sun : SUN;
    const hor = s.atm ? s.atm.horizon : SKY;
    const zen = s.atm ? s.atm.zenith : ZENITH;
    u[72] = sun[0]; u[73] = sun[1]; u[74] = sun[2]; u[75] = 0;
    u[76] = hor[0]; u[77] = hor[1]; u[78] = hor[2]; u[79] = 0;
    u[80] = zen[0]; u[81] = zen[1]; u[82] = zen[2]; u[83] = 0;
    const cl = s.atm ? s.atm.cloud : [1, 1, 1];
    u[84] = cl[0]; u[85] = cl[1]; u[86] = cl[2]; u[87] = 0;
    this.device.queue.writeBuffer(this.ubo, 0, u);
  }

  render(s) {
    if (this.lost) throw new Error('WebGPU device lost: ' + this.lost.message);
    this.syncSize();
    this.writeUniform(s);

    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [{
        view: this.msaaView,
        resolveTarget: this.ctx.getCurrentTexture().createView(),
        clearValue: { r: SKY[0], g: SKY[1], b: SKY[2], a: 1 },
        loadOp: 'clear',
        storeOp: 'discard',
      }],
      depthStencilAttachment: {
        view: this.depthView,
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });

    pass.setBindGroup(0, this.bgSky);
    pass.setPipeline(this.pipeSky);
    pass.draw(3);

    if (this.bgCloud && s.clouds !== false) {
      pass.setPipeline(this.pipeCloud);
      pass.setBindGroup(0, this.bgCloud);
      pass.draw(3);
    }

    if (this.bgTerrain && s.chunks.length) {
      pass.setPipeline(this.pipeTerrain);
      pass.setBindGroup(0, this.bgTerrain);
      for (const c of s.chunks) {
        pass.setVertexBuffer(0, c.buf);
        pass.draw(c.n);
      }
    }

    if (this.bgWater && s.water && s.water.length) {
      pass.setPipeline(this.pipeWater);
      pass.setBindGroup(0, this.bgWater);
      for (const c of s.water) {
        pass.setVertexBuffer(0, c.buf);
        pass.draw(c.n);
      }
    }

    if (s.studio && s.studio.length) {
      if (s.studio.length > this.studioCap) {
        this.studioBuf.destroy();
        this.studioCap = s.studio.length;
        this.studioBuf = this.device.createBuffer({
          size: this.studioCap * 4,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
      }
      this.device.queue.writeBuffer(this.studioBuf, 0, s.studio);
      pass.setPipeline(this.pipeStudio);
      pass.setBindGroup(0, this.bgStudio);
      pass.setVertexBuffer(0, this.studioBuf);
      pass.draw(s.studio.length / 7);
    }

    if (s.shadow) {
      this.device.queue.writeBuffer(this.shadowBuf, 0, s.shadow);
      pass.setPipeline(this.pipeShadow);
      pass.setBindGroup(0, this.bgShadow);
      pass.setVertexBuffer(0, this.shadowBuf);
      pass.draw(6);
    }

    if (this.charBuf && this.bgChar) {
      pass.setPipeline(this.pipeChar);
      pass.setBindGroup(0, this.bgChar);
      pass.setVertexBuffer(0, this.charBuf);
      pass.draw(this.charCount);
    }

    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  dispose() {
    try { this.cloudTex?.destroy(); } catch { /* already gone */ }
    try { this.device?.destroy(); } catch { /* already gone */ }
    this.ok = false;
  }
}
