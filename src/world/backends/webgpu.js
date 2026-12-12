/* WebGPU 后端：地形 + 角色 + 天空 + 接地阴影，4× MSAA 解析到交换链
 * 顶点布局与 WebGL2 后端保持逐字节一致，两个后端可以共用同一份网格数据
 */
//    GitHub@StarsailsClover
import { BONE_COUNT, BONE_INDEX, BEND_POINT } from '../../lib/charGeom.js';
import { ONION_ALPHA } from '../../lib/onion.js';

/* 采样数：默认 4× MSAA 解析到交换链；`?samples=1` 强制单采样（排查混合差异用） */
const SAMPLES = (() => {
  const q = new URLSearchParams(location.search).get('samples');
  const n = q ? Number(q) : 4;
  return [1, 2, 4].includes(n) ? n : 4;
})();
/* 布局：vp 0 · model 64 · bones 128（BONE_COUNT×64，6 根 = 384）·
 * 尾部 15 个 vec4（eye/fogp/cam/rightv/upv/fwdv/sunv/charl/skyh/skyz/skyc/
 * bendv/bendy/ghost/ovl）从 128 + BONE_COUNT×64 开始，到 752 结束。
 * 写的时候一律用 t + n，别再出现手算的绝对下标——将来真加骨（挂点之类）时
 * 这里不用改，只要 charGeom 的 BONES 多一条。
 */
/* 尾部 vec4 的个数：eye/fogp/cam/rightv/upv/fwdv/sunv/charl/skyh/skyz/skyc/bendv/bendy/ghost/ovl
 * 不写死总字节数：以后加骨头（BONE_COUNT 变 7）只要这个数对，UBO 和 struct 一起长
 * 本轮 +4：光照贴图的环境光/天光色/方块光色/三系数（lma lms lmb lmf）
 * 再 +3：云的网格原点 / 颜色+透明度 / 雾终点（clo clc clx） */
const UBO_TAIL_VEC4 = 22;
const UBO_BYTES = 128 + BONE_COUNT * 64 + UBO_TAIL_VEC4 * 16;
/* 天体一个 quad 的顶点字节数：6 顶点 × (vec3 位置 + vec2 uv) */
const CEL_STRIDE = 6 * 20;

const U_STRUCT = `
struct U {
  vp: mat4x4f,
  model: mat4x4f,
  bones: array<mat4x4f, ${BONE_COUNT}>,
  eye: vec4f,
  fogp: vec4f,
  cam: vec4f,
  rightv: vec4f,
  upv: vec4f,
  fwdv: vec4f,
  sunv: vec4f,
  charl: vec4f,
  skyh: vec4f,
  skyz: vec4f,
  skyc: vec4f,
  bendv: vec4f,
  bendy: vec4f,
  ghost: vec4f,
  ovl: vec4f,
  lma: vec4f,
  lms: vec4f,
  lmb: vec4f,
  lmf: vec4f,
  clo: vec4f,
  clc: vec4f,
  clx: vec4f,
};
@group(0) @binding(0) var<uniform> u: U;
`;

/* 26.4 lightmap.fsh 的直译：get_brightness + notGamma + 三项相加。
 * 地形用它；角色那条路还是老的 lightMix（工具链的观感是另一套，等主世界收尾再统一） */
const LIGHTMAP_FN = `
fn lmB(l: f32) -> f32 { return l / (4.0 - 3.0 * l); }
fn lmNotGamma(c: vec3f) -> vec3f {
  let m = max(max(c.x, c.y), c.z);
  if (m <= 1e-5) { return vec3f(0.0); }
  let s = 1.0 - pow(1.0 - m, 4.0);
  return c * (s / m);
}
fn lightColour(packed: f32) -> vec3f {
  if (packed >= 1000.0) { return vec3f(1.0); }
  let skyL = floor(packed / 16.0);
  let blkL = packed - skyL * 16.0;
  let b = clamp(blkL / 15.0, 0.0, 1.0);
  let s = clamp(skyL / 15.0, 0.0, 1.0);
  let bb = lmB(b) * u.lmf.y;
  let sb = lmB(s) * u.lmf.x;
  let k = 0.9 * (2.0 * b - 1.0) * (2.0 * b - 1.0);
  let tint = mix(u.lmb.xyz, vec3f(1.0), vec3f(k));
  var c = u.lma.xyz + u.lms.xyz * vec3f(sb) + tint * vec3f(bb);
  c = clamp(c, vec3f(0.0), vec3f(1.0));
  return mix(c, lmNotGamma(c), vec3f(u.lmf.z));
}
`;

const LIGHT_FN = `
fn lightMix(p: f32) -> vec3f {
  /* L5 自发光：p >= 1000 是「满亮」标记，不参与天光/方块光混合 */
  if (p >= 1000.0) { return vec3f(1.0); }
  let s15 = floor(p / 16.0);
  let b15 = p - s15 * 16.0;
  /* sky 那一路乘天光系数（skyh.w = visual/sky_light_factor，夜里 0.24），火把那一路不动。
     以前这里写的是 0.22 + 0.78 * dayL（gameplay/sky_light_level）——那不是光照系数，
     和 GL2 的 uSkyK 差一截，同一帧地形会整体偏亮 */
  let k = clamp(u.skyh.w, 0.0, 1.0);
  let s = (0.16 + 0.84 * pow(s15 / 15.0, 1.8)) * k;
  let b = 0.16 + 0.84 * pow(b15 / 15.0, 1.8);
  let w = clamp((b - s) / 0.6, 0.0, 1.0) * 0.85;
  let warm = mix(vec3f(1.0), vec3f(1.0, 0.86, 0.67), w);
  let night = 1.0 - clamp((k - 0.22) / 0.78, 0.0, 1.0);
  let cool = mix(vec3f(1.0), vec3f(0.74, 0.84, 1.15), night * (1.0 - w) * 0.85);
  return max(s, b) * warm * cool;
}
`;

const WGSL_TERRAIN = `
${U_STRUCT}
${LIGHTMAP_FN}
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

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  /* uv.x < 0：流体面走纯色 + tint。采样必须在统一控制流里做（导数隐式），
     所以照常采一次、再用 select 丢掉结果，别把 textureSample 塞进 if。 */
  let s = textureSample(tex, samp, i.uv);
  var c = select(vec4f(1.0, 1.0, 1.0, 1.0), s, i.uv.x >= 0.0);
  if (c.a < 0.35) { discard; }
  let d = length(i.w - u.eye.xyz);
  let fog = smoothstep(u.fogp.x, u.fogp.y, d) * select(0.9, 0.55, i.uv.x < 0.0);
  /* 原版地形只有 纹理 × 群系色 × 面朝向明暗 × AO × 光照贴图，没有方向性的太阳项 */
  var col = c.rgb * i.tint * i.shade * lightColour(i.light);
  col = mix(col, u.skyh.xyz, fog);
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
  @location(3) bone: f32,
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
  /* v.bone 是骨索引，取该骨的模型空间矩阵（已含绕枢轴的平移） */
  let bi = u32(v.bone + 0.5);
  /* 肢体下半段绕折点折一下，再进骨矩阵——和 GL2 的 VS_CHAR 保持一致 */
  var q = v.pos;
  var ang = 0.0;
  var by = 0.0;
  if (bi == ${BONE_INDEX.rarm}u) { ang = u.bendv.x; by = u.bendy.x; }
  else if (bi == ${BONE_INDEX.larm}u) { ang = u.bendv.y; by = u.bendy.x; }
  else if (bi == ${BONE_INDEX.rleg}u) { ang = u.bendv.z; by = u.bendy.y; }
  else if (bi == ${BONE_INDEX.lleg}u) { ang = u.bendv.w; by = u.bendy.y; }
  /* 肢体不是硬折：折点下方整段按 smoothstep 逐渐加到全角。
   * 过渡半径取「折点到末端」的整段（臂 4 格、腿 6 格）：只留 2～3 格时
   * 下半段还是直的，侧壁看起来就是一根 L 形硬拐。 */
  if (ang != 0.0 && q.y < by) {
    var rng = 4.0;
    if (bi == ${BONE_INDEX.rleg}u || bi == ${BONE_INDEX.lleg}u) { rng = 6.0; }
    let t = clamp((by - q.y) / rng, 0.0, 1.0);
    let a = ang * (t * t * (3.0 - 2.0 * t));
    let d = q - vec3f(0.0, by, 0.0);
    let c = cos(a);
    let sn = sin(a);
    q = vec3f(d.x, c * d.y - sn * d.z, sn * d.y + c * d.z) + vec3f(0.0, by, 0.0);
  }
  var p = u.bones[bi] * vec4f(q, 1.0);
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
  /* 原版 entity.fsh 的 overlay 混合：a 越小越白（苦力怕点火闪白），1 = 原色 */
  let tex = mix(u.ovl.rgb, c.rgb, u.ovl.a);
  let fog = smoothstep(u.fogp.x, u.fogp.y, length(i.w - u.eye.xyz));
  let lum = max(u.charl.x, u.charl.y);
  let warm = mix(vec3f(1.0), vec3f(1.0, 0.86, 0.67), clamp((u.charl.y - u.charl.x) / 0.6, 0.0, 1.0) * 0.85);
  /* 和地形同一项：太阳偏东时朝东的一面亮。系数小一点，皮肤别被拉成两截颜色 */
  var n = normalize(cross(dpdx(i.w), dpdy(i.w)));
  if (dot(n, u.eye.xyz - i.w) < 0.0) { n = -n; }
  let side = n.x * u.sunv.x + n.z * u.sunv.z;
  let sunK = mix(1.0, 1.0 + 0.18 * side, u.skyc.w);
  var col = mix(tex * i.shade * lum * warm * sunK, u.skyh.xyz, fog * 0.9);
  /* 洋葱皮：u.ghost.a 既是透明倍率也是「这是不是叠影」的开关（本体恒为 1） */
  if (u.ghost.a < 0.999) {
    col = mix(col, u.ghost.rgb * (0.38 + 0.50 * i.shade), 0.90);
  }
  return vec4f(col, a * u.ghost.a);
}
`;

/* 眼屏：独立几何 + 顶点色。顶点在头的模型空间，
 * eyeMat 由场景合成 model × headBone，本端每帧只写 64 字节。 */
const WGSL_EYE = `
${U_STRUCT}
@group(1) @binding(0) var<uniform> eyeMat: mat4x4f;

struct EIn {
  @location(0) pos: vec3f,
  @location(1) nor: vec3f,
  @location(2) col: vec3f,
};
struct EOut {
  @builtin(position) clip: vec4f,
  @location(0) nor: vec3f,
  @location(1) col: vec3f,
  @location(2) w: vec3f,
};

@vertex fn vs(v: EIn) -> EOut {
  var o: EOut;
  let p = eyeMat * vec4f(v.pos, 1.0);
  o.clip = u.vp * p;
  o.nor = (eyeMat * vec4f(v.nor, 0.0)).xyz;
  o.w = p.xyz;
  o.col = v.col;
  return o;
}

@fragment fn fs(i: EOut) -> @location(0) vec4f {
  let n = normalize(i.nor);
  let d = max(dot(n, vec3f(0.32, 0.66, 0.72)), 0.0) * 0.55 + 0.45;
  let fog = smoothstep(u.fogp.x, u.fogp.y, length(i.w - u.eye.xyz));
  let lum = max(u.charl.x, u.charl.y);
  let warm = mix(vec3f(1.0), vec3f(1.0, 0.86, 0.67), clamp((u.charl.y - u.charl.x) / 0.6, 0.0, 1.0) * 0.85);
  let col = mix(i.col * d * lum * warm, u.skyh.xyz, fog * 0.9);
  return vec4f(col, 1.0);
}
`;

/* 云：26.4 的云是 12×4×12 的格子方块（CloudRenderer.buildMesh），
 * 顶点 = 相对原点的位置 + 面朝向明暗；颜色来自 CloudColor，透明度按
 * clouds.fsh 的 linear_fog_value(dist, 0, FogCloudsEnd) 线性衰减。 */
const WGSL_CLOUD = `
${U_STRUCT}
struct VIn {
  @location(0) pos: vec3f,
  @location(1) shade: f32,
};
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) shade: f32,
  @location(1) dist: f32,
};

@vertex fn vs(v: VIn) -> VOut {
  var o: VOut;
  let p = v.pos + u.clo.xyz;
  o.shade = v.shade;
  o.dist = length(p - u.eye.xyz);
  o.clip = u.vp * vec4f(p, 1.0);
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let a = u.clc.a * (1.0 - clamp(i.dist / max(u.clx.x, 1.0), 0.0, 1.0));
  if (a < 0.004) { discard; }
  return vec4f(u.clc.rgb * i.shade, a);
}
`;

/* 星野 / 日出日落扇形：自成一个 bind group —— 它要的（rot/eye/color/cut）跟主 UBO 无关，
 * 塞进主 UBO 会把 1600 字节的布局搞乱。几何见 src/world/skymesh.js。 */
const WGSL_SKYEXT = `
struct X {
  vp: mat4x4f,
  rot: mat4x4f,
  eye: vec4f,
  color: vec4f,
  cut: vec4f,
};
@group(0) @binding(0) var<uniform> x: X;

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) a: f32,
};

@vertex fn vs(@location(0) pos: vec3f, @location(1) a: f32) -> VOut {
  var o: VOut;
  o.clip = x.vp * (x.rot * vec4f(pos, 1.0) + vec4f(x.eye.xyz, 0.0));
  o.a = a;
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let a = i.a * x.cut.x;
  if (a < 0.002) { discard; }
  return vec4f(x.color.rgb, a);
}
`;

/* 太阳 / 月亮：带 uv 的四边形 + 贴图，和位置色那份不同，要 sampler。
 * 混合是 OVERLAY（SRC_ALPHA, ONE），所以直接叠亮。 */
const WGSL_CELESTIAL = `
struct X {
  vp: mat4x4f,
  rot: mat4x4f,
  eye: vec4f,
  color: vec4f,
  cut: vec4f,
};
@group(0) @binding(0) var<uniform> x: X;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var tex: texture_2d<f32>;

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
};

@vertex fn vs(@location(0) pos: vec3f, @location(1) uv: vec2f) -> VOut {
  var o: VOut;
  o.clip = x.vp * vec4f(pos + x.eye.xyz, 1.0);
  o.uv = uv;
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let c = textureSample(tex, samp, i.uv);
  if (c.a < 0.004) { discard; }
  return vec4f(c.rgb, c.a * x.cut.x);
}
`;

/* 天气：雨/雪的竖片。顶点 7 float = 位置 xyz + uv + alpha + 打包光照。
 * 与 GL2 的 progRain 逐行对应：alpha 走顶点色，颜色乘光照贴图，纹理 alpha < 0.1 丢片。 */
const WGSL_RAIN = `
${U_STRUCT}
${LIGHTMAP_FN}
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

struct VIn {
  @location(0) pos: vec3f,
  @location(1) uv: vec2f,
  @location(2) alpha: f32,
  @location(3) light: f32,
};
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) a: f32,
  @location(2) w: vec3f,
  @location(3) l: f32,
};

@vertex fn vs(i: VIn) -> VOut {
  var o: VOut;
  o.clip = u.vp * vec4f(i.pos, 1.0);
  o.uv = i.uv;
  o.a = i.alpha;
  o.w = i.pos;
  o.l = i.light;
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  var c0 = textureSample(tex, samp, i.uv);
  c0 = vec4f(c0.rgb, c0.a * i.a);
  if (u.lmf.w > 7.5) {
    let fog0 = smoothstep(u.fogp.x, u.fogp.y, length(i.w - u.eye.xyz)) * 0.9;
    return vec4f(mix(lightColour(i.l), u.skyh.xyz, fog0), 1.0);
  }
  if (u.lmf.w > 6.5) { return vec4f(1.0, 1.0, 1.0, c0.a); }
  if (u.lmf.w > 5.5) { return vec4f(0.0, 0.0, 0.0, 0.03125); }
  if (u.lmf.w > 3.5) {
    /* 按列上色：同一根柱子同一个色，缺片/少层一眼看出来 */
    let q = floor(i.w.xz);
    let h = fract(dot(q, vec2f(0.6180339, 0.3770339)));
    return vec4f(h, 1.0 - h, 0.6, 1.0);
  }
  if (u.lmf.w > 2.5) { return vec4f(textureSample(tex, samp, i.uv).rgb, 1.0); }
  if (u.lmf.w > 1.5) { return vec4f(1.0, 1.0, 1.0, 0.5); }
  if (u.lmf.w > 0.5) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  var c = textureSample(tex, samp, i.uv);
  c = vec4f(c.rgb, c.a * i.a);
  if (c.a < 0.1) { discard; }
  let fog = smoothstep(u.fogp.x, u.fogp.y, length(i.w - u.eye.xyz)) * 0.9;
  let lit = c.rgb * lightColour(i.l);
  return vec4f(mix(lit, u.skyh.xyz, fog), c.a);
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
  var col = mix(u.skyh.xyz, u.skyz.xyz, pow(y, 0.6));
  /* 太阳本体交给 celestial 那一趟画，这里不再画替身光斑 */
  return vec4f(col, 1.0);
}
`;

const WGSL_SHADOW = `
${U_STRUCT}
struct VIn { @location(0) pos: vec3f, @location(1) uv: vec2f, @location(2) alpha: f32 };
struct VOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) alpha: f32 };

@vertex fn vs(v: VIn) -> VOut {
  var o: VOut;
  o.clip = u.vp * vec4f(v.pos, 1.0);
  o.uv = v.uv;
  o.alpha = v.alpha;
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let r = length(i.uv);
  let a = (1.0 - smoothstep(0.28, 1.0, r)) * i.alpha;
  if (a < 0.004) { discard; }
  return vec4f(0.03, 0.04, 0.06, a);
}
`;

/* 破坏裂纹：方块模型上的一层 alpha 贴图（原版 RenderType.destroyStage） */
const WGSL_BREAK = `
${U_STRUCT}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

struct VIn { @location(0) pos: vec3f, @location(1) uv: vec2f };
struct VOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f };

@vertex fn vs(v: VIn) -> VOut {
  var o: VOut;
  o.clip = u.vp * vec4f(v.pos, 1.0);
  o.uv = v.uv;
  return o;
}

@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let c = textureSample(tex, samp, i.uv);
  if (c.a < 0.02) { discard; }
  return vec4f(0.0, 0.0, 0.0, c.a);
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

const IDENT4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
/* 场景没给光照贴图参数时的兜底：等价于「白天、无伽马」，不至于整屏全黑 */
const DEFAULT_LM = {
  ambient: [0, 0, 0], skyColor: [1, 1, 1], blockTint: [1, 1, 1],
  skyFactor: 1, blockFactor: 1.4, brightness: 0,
};

/* 星点是 OVERLAY：叠加，不压暗背后的天空 */
const BLEND_ADD = {
  color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
  alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
};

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
    /* 调试：?raindbg=flat 把雨柱涂成不透明黑，用来把「几何/覆盖」和「着色」分开 */
    /* flat=不透明黑（只看覆盖）/ solid=半透明白（只看混合）/ texonly=只取贴图（只看采样） */
    const rd = new URLSearchParams(location.search).get('raindbg');
    this.rainFlat = rd === 'flat' ? 1 : rd === 'solid' ? 2 : rd === 'texonly' ? 3 : rd === 'index' ? 4 : rd === 'layers' ? 6 : rd === 'alpha' ? 7 : rd === 'lit' ? 8 : 0;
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

    const CHAR_VERTEX = {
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
    };
    this.pipeChar = await this.pipeline(WGSL_CHAR, CHAR_VERTEX, { depth: true, blend: true });

    /* 洋葱皮：和角色同一条 WGSL，只是不写深度。顶点布局必须复用 pipeChar 的，
       否则同一份 VBO 喂不进去。 */
    this.pipeGhost = await this.pipeline(WGSL_CHAR, CHAR_VERTEX, { depth: true, blend: true, overlay: true });

    this.pipeEye = await this.pipeline(WGSL_EYE, {
      buffers: [{
        arrayStride: 36,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32x3' },
        ],
      }],
    }, { depth: true, blend: true });

    const SKYEXT_VERTEX = {
      buffers: [{
        arrayStride: 16,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32' },
        ],
      }],
    };
    this.pipeStars = await this.pipeline(WGSL_SKYEXT, SKYEXT_VERTEX, { depth: true, blend: true, additive: true, sky: true });
    this.pipeFan = await this.pipeline(WGSL_SKYEXT, SKYEXT_VERTEX, { depth: true, blend: true, sky: true });
    this.pipeCel = await this.pipeline(WGSL_CELESTIAL, {
      buffers: [{
        arrayStride: 20,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x2' },
        ],
      }],
    }, { depth: true, blend: true, additive: true, sky: true });
    this.pipeRain = await this.pipeline(WGSL_RAIN, {
      buffers: [{
        arrayStride: 28,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x2' },
          { shaderLocation: 2, offset: 20, format: 'float32' },
          { shaderLocation: 3, offset: 24, format: 'float32' },
        ],
      }],
    }, { depth: true, blend: true, overlay: true });
    this.pipeSky = await this.pipeline(WGSL_SKY, null, { depth: true, blend: false, sky: true });
    this.pipeCloud = await this.pipeline(WGSL_CLOUD, {
      buffers: [{
        arrayStride: 16,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32' },
        ],
      }],
    }, { depth: true, blend: true, sky: true });
    this.pipeShadow = await this.pipeline(WGSL_SHADOW, {
      buffers: [{
        arrayStride: 24,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x2' },
          { shaderLocation: 2, offset: 20, format: 'float32' },
        ],
      }],
    }, { depth: true, blend: true, bias: true });

    this.pipeBreak = await this.pipeline(WGSL_BREAK, {
      buffers: [{
        arrayStride: 20,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x2' },
        ],
      }],
    }, { depth: true, blend: true });

    this.pipeStudio = await this.pipeline(WGSL_STUDIO, {
      buffers: [{
        arrayStride: 28,
        attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x4' },
        ],
      }],
    }, { depth: true, blend: true });

    this.bgSky = device.createBindGroup({
      layout: this.pipeSky.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.ubo } }],
    });
    /* 云只要主 UBO 一个 binding；'auto' 布局按管线各自生成，必须单独建一份 */
    this.bgCloud = device.createBindGroup({
      layout: this.pipeCloud.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.ubo } }],
    });

    /* 天气：重复采样的采样器 + 两张纹理，各自一个 bind group；顶点一个缓冲两段 */
    this.weatherSampler = device.createSampler({
      magFilter: 'nearest', minFilter: 'nearest',
      addressModeU: 'repeat', addressModeV: 'repeat',
    });
    this.rainBuf = device.createBuffer({ size: 4, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.rainCap = 4;
    this.rainCount = 0;
    this.snowCount = 0;
    /* 星野 / 扇形各一份 176 字节的小 UBO：两份分开，一帧里要连着画、参数不同 */
    this.extBuf = [device.createBuffer({ size: 176, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      device.createBuffer({ size: 176, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })];
    this.bgStars = device.createBindGroup({
      layout: this.pipeStars.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.extBuf[0] } }],
    });
    this.bgFan = device.createBindGroup({
      layout: this.pipeFan.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.extBuf[1] } }],
    });
    this.extData = new Float32Array(44);
    this.bgShadow = device.createBindGroup({
      layout: this.pipeShadow.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.ubo } }],
    });
    this.brkCap = 6 * 6 * 20;
    this.brkBuf = device.createBuffer({ size: this.brkCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.lineCap = 24 * 28;
    this.lineBuf = device.createBuffer({ size: this.lineCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.shadowCap = 6 * 24;
    this.shadowBuf = device.createBuffer({ size: this.shadowCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    /* 摄影棚：顶点数随角色位置变，缓冲按需扩容 */
    this.bgStudio = device.createBindGroup({
      layout: this.pipeStudio.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: this.ubo } }],
    });
    this.studioBuf = device.createBuffer({ size: 4096, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.studioCap = 4096;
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
      layout: opts.layout || 'auto',
      vertex: { module, entryPoint: 'vs', buffers: vertex?.buffers || [] },
      fragment: { module, entryPoint: 'fs', targets: [{ format: this.format, blend: opts.additive ? BLEND_ADD : opts.blend ? BLEND : undefined }] },
      primitive: { topology: opts.lines ? 'line-list' : 'triangle-list', cullMode: 'none' },
      depthStencil: opts.sky
        ? { ...DEPTH, depthWriteEnabled: false, depthCompare: 'always' }
        /* 叠影：深度照样测（被本体挡住），但不写，免得两张叠影互相遮 */
        : opts.overlay
          ? { ...DEPTH, depthWriteEnabled: false }
          : opts.bias
            ? { ...DEPTH, depthWriteEnabled: false, depthBias: -2, depthBiasSlopeScale: -4 }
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

  /* 天体两张贴图：每张一个 bind group（要带 sampler，和位置色那份不一样） */
  /* 天气纹理：REPEAT 采样（v 会超过 1），最近邻保持条纹锐利 */
  setWeatherTextures({ rain, snow }) {
    const mkTex = (img) => {
      const t = this.textureFromImage(img);
      return t;
    };
    if (this.rainTex) { this.rainTex.destroy(); this.rainTex = null; }
    if (this.snowTex) { this.snowTex.destroy(); this.snowTex = null; }
    if (rain) {
      this.rainTex = mkTex(rain);
      this.bgRainTex = this.device.createBindGroup({
        layout: this.pipeRain.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.ubo } },
          { binding: 1, resource: this.rainTex.createView() },
          { binding: 2, resource: this.weatherSampler },
        ],
      });
    }
    if (snow) {
      this.snowTex = mkTex(snow);
      this.bgSnowTex = this.device.createBindGroup({
        layout: this.pipeRain.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.ubo } },
          { binding: 1, resource: this.snowTex.createView() },
          { binding: 2, resource: this.weatherSampler },
        ],
      });
    }
  }

  setWeatherMesh({ rain, snow }) {
    const rn = rain ? rain.length : 0, sn = snow ? snow.length : 0;
    this.rainCount = rn / 7;
    this.snowCount = sn / 7;
    if (!rn && !sn) return;
    const all = new Float32Array(rn + sn);
    if (rn) all.set(rain, 0);
    if (sn) all.set(snow, rn);
    const bytes = all.byteLength;
    if (bytes > this.rainCap) {
      if (this.rainBuf) this.rainBuf.destroy();
      this.rainCap = Math.max(bytes, 4096);
      this.rainBuf = this.device.createBuffer({ size: this.rainCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      /* 换了缓冲，bind group 里的 binding 0 是 UBO，不含顶点缓冲，不用重建 */
    }
    this.device.queue.writeBuffer(this.rainBuf, 0, all);
  }

  setCelestial({ sun, moon }) {
    /* 天体用线性采样：粒子式的最近邻在这种放大倍数下会切出硬块 */
    this.celSampler = this.device.createSampler({
      magFilter: 'linear', minFilter: 'linear',
      addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge',
    });
    this.sunTex = this.textureFromImage(sun);
    this.moonTex = this.textureFromImage(moon);
    /* 日月各一份 UBO：两者在同一个 pass 里连着画，共用一份会被后写的覆盖 */
    this.celU = [0, 1].map(() => this.device.createBuffer({
      size: 176, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }));
    const mk = (tex, ub) => this.device.createBindGroup({
      layout: this.pipeCel.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: ub } },
        { binding: 1, resource: this.celSampler },
        { binding: 2, resource: tex.createView() },
      ],
    });
    this.bgSun = mk(this.sunTex, this.celU[0]);
    this.bgMoon = mk(this.moonTex, this.celU[1]);
    /* 顶点也是一样：一个缓冲两格，靠 setVertexBuffer 的 offset 区分 */
    this.celBuf = this.device.createBuffer({ size: 2 * CEL_STRIDE, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  }

  /* 破坏裂纹贴图：第一次挖方块时拉一次，10 级各建一份 bind group */
  loadBreakStages(base = 'world/break/') {
    if (this.brkReady || this.brkLoading) return;
    this.brkLoading = true;
    const one = (n) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const tex = this.textureFromImage(img);
        const bg = this.device.createBindGroup({
          layout: this.pipeBreak.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.ubo } },
            { binding: 1, resource: tex.createView() },
            { binding: 2, resource: this.sampler },
          ],
        });
        resolve({ tex, bg });
      };
      img.onerror = () => reject(new Error('break stage ' + n));
      img.src = base + `stage_${n}.png`;
    });
    Promise.all([...Array(10)].map((_, i) => one(i)))
      .then((list) => { this.brkStages = list; this.brkReady = true; })
      .catch(() => { this.brkReady = false; })
      .finally(() => { this.brkLoading = false; });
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
  }

  /* L4 帧动画：只更新图集纹理内容，保留 bind group 与采样器 */
  updateAtlas(img) {
    this.device.queue.copyExternalImageToTexture({ source: img }, { texture: this.atlas }, [img.width, img.height]);
  }

  /* 云网格：跨格时才重传；偏移、颜色、雾终点都走主 UBO 的尾部，不另开绑定 */
  setCloudMesh({ verts }) {
    const device = this.device;
    const need = Math.max(16, verts.byteLength);
    if (!this.cloudBuf || need > this.cloudCap) {
      this.cloudBuf?.destroy();
      /* cloudCap 初值是 undefined，`undefined * 2` 是 NaN，`createBuffer({size: NaN})`
       * 会直接抛 —— 表现成整页退回 WebGL2 的摄影棚，看着像「WebGPU 不可用」 */
      this.cloudCap = Math.max(need, (this.cloudCap || 0) * 2, 4096);
      this.cloudBuf = device.createBuffer({ size: this.cloudCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    }
    device.queue.writeBuffer(this.cloudBuf, 0, verts);
    this.cloudQuads = verts.length / 24;
    this.cloudVertsRef = verts;
  }

  uploadChunk(data) {
    const buf = this.device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(buf, 0, data);
    return { buf, n: data.length / 11, bytes: data.byteLength };
  }

  freeChunk(h) { h?.buf?.destroy?.(); }

  uploadWater(data) {
    const buf = this.device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(buf, 0, data);
    return { buf, n: data.length / 11, bytes: data.byteLength, water: true };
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

    /* 眼睛层采样的是原始皮肤的一份拷贝：(0,0) 那一格留给眼皮色，
     * 虹膜/睫毛从原 u10/u13 取，和 TNPmeme 的 irisQuads/lashStrip 一样。 */
    const decal = device.createTexture({
      size: [64, 64, 1], format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture({ texture: decal }, bytes, { bytesPerRow: 64 * 4, rowsPerImage: 64 }, [64, 64, 1]);
    this.decal?.destroy();
    this.decal = decal;
    this.bgDecal = device.createBindGroup({
      layout: this.pipeChar.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.ubo } },
        { binding: 1, resource: decal.createView() },
        { binding: 2, resource: this.sampler },
      ],
    });
    this.faceDecalCount = 0;

    /* 换皮肤就重建叠影槽：它们绑的是这张贴图的视图 */
    for (const s of this.ghostSlots || []) s.ubo.destroy();
    this.ghostSlots = this.ghostSlotsFor(tex);
  }

  updateDecalLid(color) {
    if (!this.decal) return;
    const px = (c, d) => Math.max(0, Math.min(255, Math.round(c?.[d] ?? 220)));
    /* (0,0)=眼皮色；眼白在皮肤底图里，不占 decal 格。 */
    this.device.queue.writeTexture(
      { texture: this.decal, origin: { x: 0, y: 0, z: 0 } },
      new Uint8Array([px(color, 0), px(color, 1), px(color, 2), 255]),
      { bytesPerRow: 4, rowsPerImage: 1 }, [1, 1, 1],
    );
  }

  /* 独立虹膜像素块：TNPmeme 的 makeIrisTexture 同构。
   * decal 从 x=4 开始放左眼 w 列、右眼 w 列，源像素取原始皮肤；
   * 脸皮底图可以放心擦成眼白，不会把虹膜一起擦掉。 */
  updateDecalIris(base, iris, eyes) {
    if (!this.decal || !base || !iris || !eyes) return;
    const w = Math.max(1, iris.w | 0);
    const h = Math.max(1, iris.h | 0);
    const out = new Uint8Array(64 * 64 * 4);
    out.set(base.subarray(0, out.length));
    const offL = iris.x - eyes[0].x;
    const offR = eyes[1].w - iris.w - offL;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sy = iris.y + y;
        const s0 = ((sy * 64) + iris.x + x) * 4;
        const s1 = ((sy * 64) + eyes[1].x + offR + x) * 4;
        const d0 = (y * 64 + 4 + x) * 4;
        const d1 = (y * 64 + 4 + w + x) * 4;
        for (let k = 0; k < 4; k++) {
          out[d0 + k] = base[s0 + k];
          out[d1 + k] = base[s1 + k];
        }
      }
    }
    this.device.queue.writeTexture(
      { texture: this.decal, origin: { x: 0, y: 0, z: 0 } },
      out,
      { bytesPerRow: 64 * 4, rowsPerImage: 64 }, [64, 64, 1],
    );
  }

  setFaceDecalGeometry(data) {
    this.faceDecalCount = data.length / 8;
    const need = data.byteLength;
    if (!this.faceDecalBuf || need > this.faceDecalCap) {
      this.faceDecalBuf?.destroy();
      this.faceDecalCap = Math.max(need, 256);
      this.faceDecalBuf = this.device.createBuffer({
        size: this.faceDecalCap,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
    }
    if (need) this.device.queue.writeBuffer(this.faceDecalBuf, 0, data);
  }

  /* 洋葱皮槽：主 UBO 一帧只写一次，而叠影的骨矩阵每张都不同，
   * 所以和生物一样按槽位分开（同一帧反复写同一个 buffer 到 submit 只剩最后一次）。
   * 绑定的是 skin 贴图 —— 叠影穿的就是这张皮。 */
  ghostSlotsFor(tex) {
    const device = this.device;
    const out = [];
    for (let i = 0; i < 2; i++) {
      const buf = device.createBuffer({ size: UBO_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      out.push({
        ubo: buf,
        data: new Float32Array(UBO_BYTES / 4),
        bg: device.createBindGroup({
          layout: this.pipeGhost.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: buf } },
            { binding: 1, resource: tex.createView() },
            { binding: 2, resource: this.sampler },
          ],
        }),
      });
    }
    return out;
  }

  /* 叠影的 UBO：公共量 + 自己的 model/bones/bend + 染色 */
  writeGhostUniform(slot, g, common) {
    const u = slot.data;
    u.set(common.vp, 0);
    u.set(g.model, 16);
    u.set(g.bones, 32);
    /* 尾部字段的起点跟着骨骼数走：6 根骨时是 32 + 6×16 = 128 */
    const t = 32 + BONE_COUNT * 16;
    u[t + 0] = common.eye[0]; u[t + 1] = common.eye[1]; u[t + 2] = common.eye[2]; u[t + 3] = 0;
    u[t + 4] = common.fog[0]; u[t + 5] = common.fog[1]; u[t + 6] = 0; u[t + 7] = 0;
    u[t + 8] = common.sky.tan; u[t + 9] = common.sky.aspect; u[t + 10] = common.t || 0; u[t + 11] = 0;
    u[t + 12] = common.sky.right[0]; u[t + 13] = common.sky.right[1]; u[t + 14] = common.sky.right[2]; u[t + 15] = 0;
    u[t + 16] = common.sky.up[0]; u[t + 17] = common.sky.up[1]; u[t + 18] = common.sky.up[2]; u[t + 19] = 0;
    u[t + 20] = common.sky.fwd[0]; u[t + 21] = common.sky.fwd[1]; u[t + 22] = common.sky.fwd[2]; u[t + 23] = 0;
    const atm = common.atm;
    u[t + 24] = atm.sun[0]; u[t + 25] = atm.sun[1]; u[t + 26] = atm.sun[2]; u[t + 27] = 0;
    u[t + 28] = common.charLight?.[0] ?? 1; u[t + 29] = common.charLight?.[1] ?? 0; u[t + 30] = 0; u[t + 31] = 0;
    u[t + 32] = atm.horizon[0]; u[t + 33] = atm.horizon[1]; u[t + 34] = atm.horizon[2]; u[t + 35] = atm.skyK;
    u[t + 36] = atm.zenith[0]; u[t + 37] = atm.zenith[1]; u[t + 38] = atm.zenith[2]; u[t + 39] = atm.dayL;
    u[t + 40] = atm.cloud[0]; u[t + 41] = atm.cloud[1]; u[t + 42] = atm.cloud[2]; u[t + 43] = common.sunShade || 0;
    u[t + 44] = g.bend[0]; u[t + 45] = g.bend[1]; u[t + 46] = g.bend[2]; u[t + 47] = g.bend[3];
    u[t + 48] = BEND_POINT.arm; u[t + 49] = BEND_POINT.leg; u[t + 50] = 0; u[t + 51] = 0;
    u[t + 52] = g.tint[0]; u[t + 53] = g.tint[1]; u[t + 54] = g.tint[2]; u[t + 55] = ONION_ALPHA;
    u[t + 56] = 1; u[t + 57] = 1; u[t + 58] = 1; u[t + 59] = 1;
    this.device.queue.writeBuffer(slot.ubo, 0, u);
  }

  /* 生物图集 + 每只生物一个 UBO 槽。
   * 主 UBO 一帧只写一次，而生物的 model/bones 每只都不同；同一帧反复写同一个
   * buffer 到 submit 时只剩最后一次，所以按槽位分开（和眼屏同一个坑）。 */
  setMobAtlas(bytes, w, h) {
    const device = this.device;
    const tex = device.createTexture({
      size: [w, h, 1], format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture({ texture: tex }, bytes, { bytesPerRow: w * 4, rowsPerImage: h }, [w, h, 1]);
    this.mobTex?.destroy();
    this.mobTex = tex;
    /* 受伤红闪：另烘一张偏红的图集，闪的时候换 bind group 里的贴图 */
    const red = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i += 4) {
      /* 原版 entity.fsh：color.rgb = mix(overlayColor.rgb, color.rgb, 0.7)，
       * overlay 是纯红，所以红闪 = 0.7·本色 + 0.3·纯红——细节全留，不会糊成一块红。 */
      red[i] = Math.min(255, bytes[i] * 0.7 + 76.5);
      red[i + 1] = bytes[i + 1] * 0.7;
      red[i + 2] = bytes[i + 2] * 0.7;
      red[i + 3] = bytes[i + 3];
    }
    const texRed = device.createTexture({
      size: [w, h, 1], format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    device.queue.writeTexture({ texture: texRed }, red, { bytesPerRow: w * 4, rowsPerImage: h }, [w, h, 1]);
    this.mobTexRed?.destroy();
    this.mobTexRed = texRed;
    this.mobVao?.forEach((g) => g.buf.destroy());
    this.mobVao = new Map();
    this.mobSlots = [];
    for (let i = 0; i < 8; i++) {
      const buf = device.createBuffer({ size: UBO_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      const layout = this.pipeChar.getBindGroupLayout(0);
      this.mobSlots.push({
        ubo: buf,
        data: new Float32Array(UBO_BYTES / 4),
        bg: device.createBindGroup({
          layout,
          entries: [
            { binding: 0, resource: { buffer: buf } },
            { binding: 1, resource: tex.createView() },
            { binding: 2, resource: this.sampler },
          ],
        }),
        bgRed: device.createBindGroup({
          layout,
          entries: [
            { binding: 0, resource: { buffer: buf } },
            { binding: 1, resource: texRed.createView() },
            { binding: 2, resource: this.sampler },
          ],
        }),
      });
    }
  }

  setMobGeometry(kind, data) {
    if (!this.mobVao) this.mobVao = new Map();
    this.mobVao.get(kind)?.buf.destroy();
    const buf = this.device.createBuffer({
      size: data.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(buf, 0, data);
    this.mobVao.set(kind, { buf, n: data.length / 8 });
  }

  /* 眼屏：group0 复用主 UBO，group1 是只装 eyeMat 的 64 字节小缓冲，
   * 每帧写若干次（眼窝一次、两只虹膜各一次、眼睑各一次）。 */
  setEyeGeometry({ socket, iris, shutter }) {
    const device = this.device;
    const mk = (data) => {
      /* socket 现在可以是空的（眼白交给皮肤，不再铺纯色方块）。WebGPU 的
       * createBuffer 不接受 size=0，给一个顶点大小的占位，n=0 时 draw 0 个。 */
      const bytes = Math.max(36, data.byteLength);
      const buf = device.createBuffer({
        size: bytes,
        usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      if (data.byteLength) device.queue.writeBuffer(buf, 0, data);
      return { buf, n: data.length / 9 };
    };
    this.eyeSocket?.buf.destroy();
    this.eyeIris?.buf.destroy();
    this.eyeShutter?.buf.destroy();
    this.eyeSocket = mk(socket);
    this.eyeIris = mk(iris);
    this.eyeShutter = mk(shutter);
    if (!this.bgEye0) {
      this.bgEye0 = device.createBindGroup({
        layout: this.pipeEye.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer: this.ubo } }],
      });
      /* 一帧里眼窝 + 两只虹膜 + 两片眼睑各要一个不同的矩阵，
       * 而 queue.writeBuffer 是指令队列语义——同一帧反复写同一个 buffer，
       * 到 submit 时只剩最后一次的值。所以每个 draw 用独立的小 buffer。 */
      this.eyeSlots = [];
      this.bgEyeSlots = [];
      for (let i = 0; i < 6; i++) {
        const b = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        this.eyeSlots.push(b);
        this.bgEyeSlots.push(device.createBindGroup({
          layout: this.pipeEye.getBindGroupLayout(1),
          entries: [{ binding: 0, resource: { buffer: b } }],
        }));
      }
    }
  }

  /* 表情贴图逐帧更新：复用同一个 GPUTexture，只重写 64×64 像素 */
  updateSkin(bytes) {
    if (!this.skin) { this.setSkin(bytes); return; }
    this.device.queue.writeTexture(
      { texture: this.skin }, bytes,
      { bytesPerRow: 64 * 4, rowsPerImage: 64 }, [64, 64, 1],
    );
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

  /* 生物的 UBO：先按当前帧的公共量填一遍，再覆盖 model / bones / charl。
   * 公共量（vp / eye / fog / 天空 / 太阳）和角色那条路是同一份。 */
  writeMobUniform(slot, m, common) {
    const u = slot.data;
    u.set(common.vp, 0);
    u.set(m.model, 16);
    u.set(m.bones, 32);
    const t = 32 + BONE_COUNT * 16;
    u[t + 0] = common.eye[0]; u[t + 1] = common.eye[1]; u[t + 2] = common.eye[2]; u[t + 3] = 0;
    u[t + 4] = common.fog[0]; u[t + 5] = common.fog[1]; u[t + 6] = 0; u[t + 7] = 0;
    u[t + 8] = common.sky.tan; u[t + 9] = common.sky.aspect; u[t + 10] = common.t || 0; u[t + 11] = 0;
    u[t + 12] = common.sky.right[0]; u[t + 13] = common.sky.right[1]; u[t + 14] = common.sky.right[2]; u[t + 15] = 0;
    u[t + 16] = common.sky.up[0]; u[t + 17] = common.sky.up[1]; u[t + 18] = common.sky.up[2]; u[t + 19] = 0;
    u[t + 20] = common.sky.fwd[0]; u[t + 21] = common.sky.fwd[1]; u[t + 22] = common.sky.fwd[2]; u[t + 23] = 0;
    const atm = common.atm;
    u[t + 24] = atm.sun[0]; u[t + 25] = atm.sun[1]; u[t + 26] = atm.sun[2]; u[t + 27] = 0;
    u[t + 28] = m.light?.[0] ?? 1; u[t + 29] = m.light?.[1] ?? 0; u[t + 30] = 0; u[t + 31] = 0;
    u[t + 32] = atm.horizon[0]; u[t + 33] = atm.horizon[1]; u[t + 34] = atm.horizon[2]; u[t + 35] = atm.skyK;
    u[t + 36] = atm.zenith[0]; u[t + 37] = atm.zenith[1]; u[t + 38] = atm.zenith[2]; u[t + 39] = atm.dayL;
    u[t + 40] = atm.cloud[0]; u[t + 41] = atm.cloud[1]; u[t + 42] = atm.cloud[2]; u[t + 43] = common.sunShade || 0;
    u[t + 44] = 0; u[t + 45] = 0; u[t + 46] = 0; u[t + 47] = 0;
    u[t + 48] = BEND_POINT.arm; u[t + 49] = BEND_POINT.leg; u[t + 50] = 0; u[t + 51] = 0;
    u[t + 52] = 0; u[t + 53] = 0; u[t + 54] = 0; u[t + 55] = 1;
    u[t + 56] = 1; u[t + 57] = 1; u[t + 58] = 1; u[t + 59] = m.overlay ?? 1;
    this.device.queue.writeBuffer(slot.ubo, 0, u);
  }

  /* 把这些字节写进 UBO —— 偏移必须与 WGSL 结构对齐一致 */
  writeUniform(s) {
    const u = this.uboData;
    u.set(s.vp, 0);
    u.set(s.model, 16);
    u.set(s.bones, 32);                                    /* 6 × 64 B = 384 B，到 512 */
    /* 尾部字段的起点跟着骨骼数走：6 根骨时是 32 + 6×16 = 128 */
    const t = 32 + BONE_COUNT * 16;
    u[t + 0] = s.eye[0]; u[t + 1] = s.eye[1]; u[t + 2] = s.eye[2]; u[t + 3] = 0;
    u[t + 4] = s.fog[0]; u[t + 5] = s.fog[1]; u[t + 6] = 0; u[t + 7] = 0;
    u[t + 8] = s.sky.tan; u[t + 9] = s.sky.aspect; u[t + 10] = s.t || 0; u[t + 11] = 0;
    u[t + 12] = s.sky.right[0]; u[t + 13] = s.sky.right[1]; u[t + 14] = s.sky.right[2]; u[t + 15] = 0;
    u[t + 16] = s.sky.up[0]; u[t + 17] = s.sky.up[1]; u[t + 18] = s.sky.up[2]; u[t + 19] = 0;
    u[t + 20] = s.sky.fwd[0]; u[t + 21] = s.sky.fwd[1]; u[t + 22] = s.sky.fwd[2]; u[t + 23] = 0;
    const atm = s.atm;
    u[t + 24] = atm.sun[0]; u[t + 25] = atm.sun[1]; u[t + 26] = atm.sun[2]; u[t + 27] = 0;
    u[t + 28] = s.charLight?.[0] ?? 1; u[t + 29] = s.charLight?.[1] ?? 0; u[t + 30] = 0; u[t + 31] = 0;
    u[t + 32] = atm.horizon[0]; u[t + 33] = atm.horizon[1]; u[t + 34] = atm.horizon[2]; u[t + 35] = atm.skyK;
    u[t + 36] = atm.zenith[0]; u[t + 37] = atm.zenith[1]; u[t + 38] = atm.zenith[2]; u[t + 39] = atm.dayL;
    u[t + 40] = atm.cloud[0]; u[t + 41] = atm.cloud[1]; u[t + 42] = atm.cloud[2]; u[t + 43] = s.sunShade || 0;
    const bd = s.bend || [0, 0, 0, 0];
    u[t + 44] = bd[0]; u[t + 45] = bd[1]; u[t + 46] = bd[2]; u[t + 47] = bd[3];
    u[t + 48] = BEND_POINT.arm; u[t + 49] = BEND_POINT.leg; u[t + 50] = 0; u[t + 51] = 0;
    u[t + 52] = 0; u[t + 53] = 0; u[t + 54] = 0; u[t + 55] = 1;
    u[t + 56] = 1; u[t + 57] = 1; u[t + 58] = 1; u[t + 59] = 1;
    /* 光照贴图：环境光 / 天光色 / 方块光色 / (天光系数, 方块光系数, 伽马, 保留) */
    const lm = s.lightmap || DEFAULT_LM;
    u[t + 60] = lm.ambient[0]; u[t + 61] = lm.ambient[1]; u[t + 62] = lm.ambient[2]; u[t + 63] = 0;
    u[t + 64] = lm.skyColor[0]; u[t + 65] = lm.skyColor[1]; u[t + 66] = lm.skyColor[2]; u[t + 67] = 0;
    u[t + 68] = lm.blockTint[0]; u[t + 69] = lm.blockTint[1]; u[t + 70] = lm.blockTint[2]; u[t + 71] = 0;
    u[t + 72] = lm.skyFactor; u[t + 73] = lm.blockFactor; u[t + 74] = lm.brightness; u[t + 75] = this.rainFlat;
    /* 云：网格原点 / 颜色+透明度 / 雾终点 */
    const co = s.cloudOrigin || [0, 192.33, 0];
    const cc = s.cloudColor || [1, 1, 1];
    u[t + 76] = co[0]; u[t + 77] = co[1]; u[t + 78] = co[2]; u[t + 79] = 0;
    u[t + 80] = cc[0]; u[t + 81] = cc[1]; u[t + 82] = cc[2]; u[t + 83] = s.cloudAlpha ?? 0.8;
    u[t + 84] = s.cloudEnd || 2048; u[t + 85] = 0; u[t + 86] = 0; u[t + 87] = 0;
    this.device.queue.writeBuffer(this.ubo, 0, u);
  }

  render(s) {
    if (this.lost) throw new Error('WebGPU device lost: ' + this.lost.message);
    this.syncSize();
    this.writeUniform(s);

    const enc = this.device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [SAMPLES === 1 ? {
        /* 单采样：直接画进交换链，没有 resolve 这一步 */
        view: this.ctx.getCurrentTexture().createView(),
        clearValue: { r: s.atm.horizon[0], g: s.atm.horizon[1], b: s.atm.horizon[2], a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      } : {
        view: this.msaaView,
        resolveTarget: this.ctx.getCurrentTexture().createView(),
        clearValue: { r: s.atm.horizon[0], g: s.atm.horizon[1], b: s.atm.horizon[2], a: 1 },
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

    /* 太阳 / 月亮：天空之后立刻画，再画星与日出扇形 */
    if (s.celestial && this.bgSun) {
      const d = this.extData;
      d.set(s.vp, 0);
      d.set(IDENT4, 16);
      d[32] = s.eye[0]; d[33] = s.eye[1]; d[34] = s.eye[2]; d[35] = 0;
      d[36] = 1; d[37] = 1; d[38] = 1; d[39] = 1;
      d[40] = s.celestialAlpha ?? 1; d[41] = 0; d[42] = 0; d[43] = 0;
      /* 两份 UBO / 两格顶点都在 pass 外一次写完：pass 内的写入会在提交前互相覆盖 */
      this.device.queue.writeBuffer(this.celU[0], 0, d);
      this.device.queue.writeBuffer(this.celU[1], 0, d);
      this.device.queue.writeBuffer(this.celBuf, 0, s.celestial.sun);
      this.device.queue.writeBuffer(this.celBuf, CEL_STRIDE, s.celestial.moon);
      pass.setPipeline(this.pipeCel);
      for (const [bg, offset] of [[this.bgSun, 0], [this.bgMoon, CEL_STRIDE]]) {
        pass.setBindGroup(0, bg);
        pass.setVertexBuffer(0, this.celBuf, offset);
        pass.draw(6);
      }
    }

    /* 星野与日出日落扇形：天空之后、云之前（原版顺序：天球 → 日月星 → 云） */
    if (s.skyStars && s.starCut > 0.002) {
      if (!this.starBuf) {
        this.starBuf = this.device.createBuffer({
          size: s.skyStars.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
        this.device.queue.writeBuffer(this.starBuf, 0, s.skyStars);
        this.starCount = s.skyStars.length / 4;
      }
      const d = this.extData;
      d.set(s.vp, 0);
      d.set(s.starRot, 16);
      d[32] = s.eye[0]; d[33] = s.eye[1]; d[34] = s.eye[2]; d[35] = 0;
      /* ColorModulator 是 (b,b,b,b)：叠加结果是 b²，不是 b */
      d[36] = s.starCut; d[37] = s.starCut; d[38] = s.starCut; d[39] = 1;
      d[40] = s.starCut; d[41] = 0; d[42] = 0; d[43] = 0;
      this.device.queue.writeBuffer(this.extBuf[0], 0, d);
      pass.setPipeline(this.pipeStars);
      pass.setBindGroup(0, this.bgStars);
      pass.setVertexBuffer(0, this.starBuf);
      pass.draw(this.starCount);
    }
    if (s.skyFan && s.fanColor && s.fanColor[3] > 0.002) {
      const need = s.skyFan.byteLength;
      if (!this.fanBuf || this.fanCap < need) {
        if (this.fanBuf) this.fanBuf.destroy();
        this.fanCap = Math.max(need, 4096);
        this.fanBuf = this.device.createBuffer({ size: this.fanCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      }
      this.device.queue.writeBuffer(this.fanBuf, 0, s.skyFan);
      const d = this.extData;
      d.set(s.vp, 0);
      d.set(IDENT4, 16);
      d[32] = s.eye[0]; d[33] = s.eye[1]; d[34] = s.eye[2]; d[35] = 0;
      d[36] = s.fanColor[0]; d[37] = s.fanColor[1]; d[38] = s.fanColor[2]; d[39] = 1;
      d[40] = s.fanColor[3]; d[41] = 0; d[42] = 0; d[43] = 0;
      this.device.queue.writeBuffer(this.extBuf[1], 0, d);
      pass.setPipeline(this.pipeFan);
      pass.setBindGroup(0, this.bgFan);
      pass.setVertexBuffer(0, this.fanBuf);
      pass.draw(s.skyFan.length / 4);
    }

    /* 注意：这里不能把 this.cloudBuf 当门槛 —— 缓冲是 setCloudMesh 建的，
     * 先判空就永远建不出来（GL2 那边云一帧都没少，WebGPU 却整层不见，就是这个） */
    if (this.bgCloud && s.clouds !== false && s.cloudMesh && s.cloudMesh.verts.length) {
      if (s.cloudMesh.verts !== this.cloudVertsRef) this.setCloudMesh(s.cloudMesh);
      if (this.cloudBuf) {
        pass.setPipeline(this.pipeCloud);
        pass.setBindGroup(0, this.bgCloud);
        pass.setVertexBuffer(0, this.cloudBuf);
        pass.draw(s.cloudMesh.verts.length / 4);
      }
    }

    if (this.bgTerrain && s.chunks.length) {
      pass.setPipeline(this.pipeTerrain);
      pass.setBindGroup(0, this.bgTerrain);
      for (const c of s.chunks) {
        pass.setVertexBuffer(0, c.buf);
        pass.draw(c.n);
      }
    }

    if (this.bgTerrain && s.water && s.water.length) {
      pass.setPipeline(this.pipeTerrain);
      pass.setBindGroup(0, this.bgTerrain);
      for (const c of s.water) {
        pass.setVertexBuffer(0, c.buf);
        pass.draw(c.n);
      }
    }

    /* 破坏裂纹：方块之上、水之前 */
    if (s.breakOverlay && this.brkReady && this.brkStages) {
      const need = s.breakOverlay.verts.byteLength;
      if (need > this.brkCap) {
        this.brkCap = need;
        this.brkBuf.destroy();
        this.brkBuf = this.device.createBuffer({ size: need, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      }
      this.device.queue.writeBuffer(this.brkBuf, 0, s.breakOverlay.verts);
      const st = this.brkStages[Math.max(0, Math.min(9, s.breakOverlay.stage))];
      if (st) {
        pass.setPipeline(this.pipeBreak);
        pass.setBindGroup(0, st.bg);
        pass.setVertexBuffer(0, this.brkBuf);
        pass.draw(s.breakOverlay.verts.length / 5);
      }
    }

    /* 天气：水之后（原版 executeClassicTransparency 的顺序）。
     * 雨和雪共用一个顶点缓冲的两段，各自的 bind group 决定纹理。 */
    if (s.weather && this.pipeRain && (this.rainCount || this.snowCount)) {
      pass.setPipeline(this.pipeRain);
      pass.setVertexBuffer(0, this.rainBuf);
      if (this.rainCount) {
        pass.setBindGroup(0, this.bgRainTex);
        pass.draw(this.rainCount);
      }
      if (this.snowCount) {
        pass.setBindGroup(0, this.bgSnowTex);
        pass.draw(this.snowCount, 1, this.rainCount);
      }
    }

    if (s.outline && s.outline.length) {
      const need = s.outline.byteLength;
      if (need > this.lineCap) {
        this.lineCap = need;
        this.lineBuf.destroy();
        this.lineBuf = this.device.createBuffer({ size: need, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      }
      this.device.queue.writeBuffer(this.lineBuf, 0, s.outline);
      pass.setPipeline(this.pipeStudio);
      pass.setBindGroup(0, this.bgStudio);
      pass.setVertexBuffer(0, this.lineBuf);
      pass.draw(s.outline.length / 7);
    }

    if (s.studio && s.studio.length) {
      const need = s.studio.byteLength;
      if (need > this.studioCap) {
        this.studioCap = Math.max(need, this.studioCap * 2);
        this.studioBuf.destroy();
        this.studioBuf = this.device.createBuffer({ size: this.studioCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      }
      this.device.queue.writeBuffer(this.studioBuf, 0, s.studio);
      pass.setPipeline(this.pipeStudio);
      pass.setBindGroup(0, this.bgStudio);
      pass.setVertexBuffer(0, this.studioBuf);
      pass.draw(s.studio.length / 7);
    }

    if (s.shadow) {
      const need = s.shadow.byteLength;
      if (need > this.shadowCap) {
        this.shadowCap = Math.max(need, this.shadowCap * 2);
        this.shadowBuf.destroy();
        this.shadowBuf = this.device.createBuffer({ size: this.shadowCap, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      }
      this.device.queue.writeBuffer(this.shadowBuf, 0, s.shadow);
      pass.setPipeline(this.pipeShadow);
      pass.setBindGroup(0, this.bgShadow);
      pass.setVertexBuffer(0, this.shadowBuf);
      pass.draw(s.shadow.length / 6);
    }

    if (this.charBuf && this.bgChar) {
    /* 洋葱皮：画在本体之前，走 pipeGhost（不写深度）。本体随后整块盖上去，
     * 只剩「本体没占到的地方」露出来。放本体之后的话，两张几乎重合的剪影
     * 会在躯干上糊一层紫色。前后两张各占一个槽位，画完立刻 draw，互不覆盖。 */
    if (s.ghosts && s.ghosts.length && this.charBuf && this.ghostSlots) {
      const common = {
        vp: s.vp, eye: s.eye, fog: s.fog, sky: s.sky, atm: s.atm, t: s.t,
        sunShade: s.sunShade, charLight: s.charLight,
      };
      pass.setPipeline(this.pipeGhost);
      pass.setVertexBuffer(0, this.charBuf);
      const n = Math.min(s.ghosts.length, this.ghostSlots.length);
      for (let i = 0; i < n; i++) {
        const slot = this.ghostSlots[i];
        this.writeGhostUniform(slot, { ...s.ghosts[i], model: s.model }, common);
        pass.setBindGroup(0, slot.bg);
        pass.draw(this.charCount);
      }
    }

      pass.setPipeline(this.pipeChar);
      pass.setBindGroup(0, this.bgChar);
      pass.setVertexBuffer(0, this.charBuf);
      pass.draw(this.charCount);

      /* 眼睛层：和 GL2 同一条 progC / 顶点布局，只换 decal bind group。
       * 角色本体先写深度，眼睛层 z≈4.44 在脸面之后、头发外壳 4.52 之前：
       * 刘海/头发会真实遮住眼皮和虹膜，不会像贴在头发上。 */
      if (this.faceDecalBuf && this.faceDecalCount && this.bgDecal) {
        pass.setBindGroup(0, this.bgDecal);
        pass.setVertexBuffer(0, this.faceDecalBuf);
        pass.draw(this.faceDecalCount);
        pass.setBindGroup(0, this.bgChar);
      }

      /* 生物：每只一个 UBO 槽，写完立刻 draw——槽位互不覆盖 */
      if (s.mobs && this.mobSlots) {
        const common = { vp: s.vp, eye: s.eye, fog: s.fog, sky: s.sky, atm: s.atm, t: s.t, sunShade: s.sunShade };
        let slot = 0;
        for (const m of s.mobs) {
          const g = this.mobVao?.get(m.kind);
          if (!g || slot >= this.mobSlots.length) break;
          const S = this.mobSlots[slot++];
          this.writeMobUniform(S, m, common);
          pass.setBindGroup(0, m.hurt && S.bgRed ? S.bgRed : S.bg);
          pass.setVertexBuffer(0, g.buf);
          pass.draw(g.n);
        }
        pass.setBindGroup(0, this.bgChar);
      }
    }

    /* 眼屏：同一深度缓冲，顶点已在头的模型空间。
     * 每次 draw 前只重写 64 字节的 eyeMat —— 和 WebGL2 那条路完全一致。 */
    if (this.eyeSocket && this.bgEye0 && s.eyes) {
      pass.setPipeline(this.pipeEye);
      pass.setBindGroup(0, this.bgEye0);
      let slot = 0;
      const draw = (mat, geo) => {
        this.device.queue.writeBuffer(this.eyeSlots[slot], 0, mat);
        pass.setBindGroup(1, this.bgEyeSlots[slot]);
        pass.setVertexBuffer(0, geo.buf);
        pass.draw(geo.n);
        slot++;
      };
      draw(s.eyes.mat, this.eyeSocket);
      for (const side of s.eyes.sides) {
        draw(side.iris, this.eyeIris);
        if (side.blink > 0.002) draw(side.shutter, this.eyeShutter);
      }
    }

    pass.end();
    this.device.queue.submit([enc.finish()]);
  }

  dispose() {
    try { this.device?.destroy(); } catch { /* already gone */ }
    this.ok = false;
  }
}
