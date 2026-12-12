/* WebGL2 后端：地形 + 角色共用一个上下文与深度缓冲
 * 地形走图集 + 烘焙 AO；角色复用方块模型几何
 */
//    GitHub@StarsailsClover
import { BONE_COUNT, BONE_INDEX, BEND_POINT } from '../../lib/charGeom.js';
import { ONION_ALPHA } from '../../lib/onion.js';

const VS_TERRAIN = `#version 300 es
in vec3 aPos; in vec2 aUV; in float aShade; in float aAlpha; in vec3 aTint; in float aLight;
uniform mat4 uVP;
out vec2 vUV; out float vShade; out float vAlpha; out vec3 vW; out vec3 vTint; out float vLight;
void main(){ vUV=aUV; vShade=aShade; vAlpha=aAlpha; vW=aPos; vTint=aTint; vLight=aLight; gl_Position=uVP*vec4(aPos,1.0); }`;

const FS_TERRAIN = `#version 300 es
precision highp float;
in vec2 vUV; in float vShade; in float vAlpha; in vec3 vW; in vec3 vTint; in float vLight;
uniform sampler2D uTex; uniform vec3 uEye; uniform vec2 uFog; uniform vec3 uFogCol;
/* 光照贴图四个 uniform，语义见 docs/LIGHTMAP.md（26.4 lightmap.fsh） */
uniform vec3 uLmAmb, uLmSky, uLmBlk; uniform vec3 uLmF;
out vec4 o;
/* 天光 / 方块光解包：p = sky*16 + blk，各自走同一条亮度曲线，方块光额外带暖色 */
float lmB(float l) { return l / (4.0 - 3.0 * l); }
vec3 lmNotGamma(vec3 c) {
  float m = max(max(c.x, c.y), c.z);
  if (m <= 1e-5) return vec3(0.0);
  float s = 1.0 - pow(1.0 - m, 4.0);
  return c * (s / m);
}
/* 26.4 lightmap.fsh 直译。p = sky*16 + blk，与原版 16×16 贴图的 (block, sky) 一一对应。
 * L5 自发光仍然走 p >= 1000 的满亮标记：它本来就不吃光照贴图 */
vec3 lightColour(float p) {
  if (p >= 1000.0) return vec3(1.0);
  float skyL = floor(p / 16.0);
  float blkL = p - skyL * 16.0;
  float b = clamp(blkL / 15.0, 0.0, 1.0);
  float s = clamp(skyL / 15.0, 0.0, 1.0);
  float bb = lmB(b) * uLmF.y;
  float sb = lmB(s) * uLmF.x;
  float k = 0.9 * (2.0 * b - 1.0) * (2.0 * b - 1.0);
  vec3 tint = mix(uLmBlk, vec3(1.0), k);
  vec3 c = clamp(uLmAmb + uLmSky * sb + tint * bb, 0.0, 1.0);
  return mix(c, lmNotGamma(c), uLmF.z);
}
void main(){
  /* uv.x < 0：流体面，纯色 + tint，不采样图集 */
  vec4 c = vec4(1.0);
  if (vUV.x >= 0.0) { c = texture(uTex, vUV); if (c.a < 0.35) discard; }
  float d = length(vW - uEye);
  float fog = smoothstep(uFog.x, uFog.y, d) * (vUV.x < 0.0 ? 0.55 : 0.9);
  /* 原版地形只有 纹理 × 群系色 × 面朝向明暗 × AO × 光照贴图，没有方向性的太阳项 */
  vec3 col = c.rgb * vTint * vShade * lightColour(vLight);
  col = mix(col, uFogCol, fog);
  o = vec4(col, c.a * vAlpha);
}`;

const VS_CHAR = `#version 300 es
in vec3 aPos; in vec2 aUV; in float aShade; in float aBone; in float aOverlay;
uniform mat4 uVP, uModel;
uniform mat4 uBones[${BONE_COUNT}];
/* 弯折：x..w 对应 [rarm, larm, rleg, lleg] 的折角，uBendY 是臂/腿的折点高度 */
uniform vec4 uBend; uniform vec2 uBendY;
out vec2 vUV; out float vShade; out float vOverlay; out vec3 vW;
void main(){
  /* aBone 是骨索引，取该骨的模型空间矩阵；骨矩阵里已经含了绕枢轴的平移 */
  int bi = int(aBone + 0.5);
  /* 肢体下半段绕折点折一下。放在骨矩阵之前：先弯，再跟着骨一起转。
   * 绕 X 轴，所以 x 分量不动，折点只需要 y。 */
  vec3 q = aPos;
  float ang = 0.0, by = 0.0;
  if (bi == ${BONE_INDEX.rarm}) { ang = uBend.x; by = uBendY.x; }
  else if (bi == ${BONE_INDEX.larm}) { ang = uBend.y; by = uBendY.x; }
  else if (bi == ${BONE_INDEX.rleg}) { ang = uBend.z; by = uBendY.y; }
  else if (bi == ${BONE_INDEX.lleg}) { ang = uBend.w; by = uBendY.y; }
  /* 折点以下整段 smoothstep 过渡到全角（臂 4 格、腿 6 格），
   * 只过渡 2～3 格时下半段仍是直的，侧壁看起来是 L 形硬拐。 */
  if (ang != 0.0 && q.y < by) {
    float rng = (bi == ${BONE_INDEX.rleg} || bi == ${BONE_INDEX.lleg}) ? 6.0 : 4.0;
    float t = clamp((by - q.y) / rng, 0.0, 1.0);
    float a = ang * (t * t * (3.0 - 2.0 * t));
    vec3 d = q - vec3(0.0, by, 0.0);
    float c = cos(a), s = sin(a);
    d = vec3(d.x, c * d.y - s * d.z, s * d.y + c * d.z);
    q = d + vec3(0.0, by, 0.0);
  }
  vec4 p = uBones[bi] * vec4(q,1.0);
  p = uModel * p;
  vW = p.xyz;
  gl_Position = uVP * p;
  vUV = aUV; vShade = aShade; vOverlay = aOverlay;
}`;

const FS_CHAR = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec3 uEye; uniform vec2 uFog; uniform vec2 uCharL; uniform vec3 uFogCol;
uniform vec3 uSunDir; uniform float uSunShade; uniform vec4 uGhost;
/* 原版 entity.fsh：color.rgb = mix(overlayColor.rgb, color.rgb, overlayColor.a)。
 * a = 1 是原色，越小越白（苦力怕点火时的闪白）；红色受伤走烘好的红图集。 */
uniform vec4 uOverlay;
in vec2 vUV; in float vShade; in float vOverlay; in vec3 vW;
out vec4 o;
void main(){
  vec4 c = texture(uTex, vUV);
  /* 两层都按 alpha 裁：老皮肤背面可能是空的，别画成黑块 */
  if (c.a < 0.05) discard;
  c.rgb = mix(uOverlay.rgb, c.rgb, uOverlay.a);
  float a = mix(1.0, c.a, vOverlay);
  float fog = smoothstep(uFog.x, uFog.y, length(vW - uEye));
  float lum = max(uCharL.x, uCharL.y);
  vec3 warm = mix(vec3(1.0), vec3(1.0, 0.86, 0.67), clamp((uCharL.y - uCharL.x) / 0.6, 0.0, 1.0) * 0.85);
  /* 和地形同一项：太阳偏东时朝东的一面亮。系数小一点，皮肤别被拉成两截颜色 */
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  if (dot(n, uEye - vW) < 0.0) n = -n;
  float side = n.x * uSunDir.x + n.z * uSunDir.z;
  float sunK = mix(1.0, 1.0 + 0.18 * side, uSunShade);
  vec3 col = mix(c.rgb * vShade * lum * warm * sunK, uFogCol, fog * 0.9);
  /* 洋葱皮：uGhost.a 既是透明度倍率也是「这是不是叠影」的开关（本体恒为 1）。
     透明度直接写进颜色的 alpha，两个后端就能走同一套混合，不用再管混合常量 */
  if (uGhost.a < 0.999) col = mix(col, uGhost.rgb * (0.38 + 0.50 * vShade), 0.90);
  o = vec4(col, a * uGhost.a);
}`;

/* 眼屏：独立几何、顶点色 + 法线，不采样皮肤。
 * 顶点在「头的模型空间」里，所以 uEyeMat 由场景传 model × headBone 合成。 */
const VS_EYE = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec3 aCol;
uniform mat4 uVP, uEyeMat;
out vec3 vNor; out vec3 vCol; out vec3 vW;
void main(){
  vec4 p = uEyeMat * vec4(aPos, 1.0);
  vW = p.xyz;
  vNor = mat3(uEyeMat) * aNor;
  vCol = aCol;
  gl_Position = uVP * p;
}`;

const FS_EYE = `#version 300 es
precision highp float;
uniform vec3 uEye; uniform vec2 uFog; uniform vec2 uCharL; uniform vec3 uFogCol;
in vec3 vNor; in vec3 vCol; in vec3 vW;
out vec4 o;
void main(){
  vec3 n = normalize(vNor);
  /* 固定侧上方光：眼球是个小凸面，够看出立体感就行 */
  float d = max(dot(n, vec3(0.32, 0.66, 0.72)), 0.0) * 0.55 + 0.45;
  float fog = smoothstep(uFog.x, uFog.y, length(vW - uEye));
  float lum = max(uCharL.x, uCharL.y);
  vec3 warm = mix(vec3(1.0), vec3(1.0, 0.86, 0.67), clamp((uCharL.y - uCharL.x) / 0.6, 0.0, 1.0) * 0.85);
  o = vec4(mix(vCol * d * lum * warm, uFogCol, fog * 0.9), 1.0);
}`;

const VS_SKY = `#version 300 es
in vec2 aPos; out vec2 vNdc;
void main(){ vNdc=aPos; gl_Position=vec4(aPos,0.9999,1.0); }`;

const FS_SKY = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform vec3 uRight, uUp, uFwd, uSun, uHorizon, uZenith;
uniform float uTan, uAspect, uDayL;
out vec4 o;
void main(){
  vec3 d = normalize(uRight * (vNdc.x * uTan * uAspect) + uUp * (vNdc.y * uTan) + uFwd);
  float y = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(y, 0.6));
  /* 太阳本体由 celestial 那一趟按 sun.png 画，这里不再画替身光斑 */
  o = vec4(col, 1.0);
}`;

/* 云层：视线打到 y=192 平面求交，平铺一张块状噪声；不在几何里，所以永远切不到远平面 */
/* 云：26.4 的云是 12×4×12 的格子方块（CloudRenderer.buildMesh）。
 * 顶点里带的是相对原点的坐标 + 面朝向明暗，颜色来自 CloudColor uniform，
 * 透明度按 clouds.fsh 的 linear_fog_value(dist, 0, FogCloudsEnd) 衰减。 */
const VS_CLOUD = `#version 300 es
in vec3 aPos; in float aShade;
uniform mat4 uVP; uniform vec3 uOrigin, uEye;
out float vShade; out float vDist;
void main(){
  vec3 p = aPos + uOrigin;
  vShade = aShade;
  vDist = length(p - uEye);
  gl_Position = uVP * vec4(p, 1.0);
}`;

const FS_CLOUD = `#version 300 es
precision highp float;
in float vShade; in float vDist;
uniform vec4 uColor; uniform float uEnd;
out vec4 o;
void main(){
  float a = uColor.a * (1.0 - clamp(vDist / uEnd, 0.0, 1.0));
  if (a < 0.004) discard;
  o = vec4(uColor.rgb * vShade, a);
}`;

const VS_SHADOW = `#version 300 es
in vec3 aPos; in vec2 aUv; in float aA; uniform mat4 uVP;
out vec2 vUv; out float vA;
void main(){ vUv=aUv; vA=aA; gl_Position=uVP*vec4(aPos,1.0); }`;

const FS_SHADOW = `#version 300 es
precision highp float;
in vec2 vUv; in float vA; out vec4 o;
void main(){
  float r = length(vUv);
  float a = (1.0 - smoothstep(0.28, 1.0, r)) * vA;
  if (a < 0.004) discard;
  o = vec4(0.03, 0.04, 0.06, a);
}`;

/* 破坏裂纹：方块模型上的一层带 alpha 的贴图（原版 RenderType.destroyStage） */
const VS_BREAK = `#version 300 es
in vec3 aPos; in vec2 aUv; uniform mat4 uVP;
out vec2 vUv;
void main(){ vUv=aUv; gl_Position=uVP*vec4(aPos,1.0); }`;

const FS_BREAK = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUv; out vec4 o;
void main(){
  vec4 c = texture(uTex, vUv);
  if (c.a < 0.02) discard;
  o = vec4(0.0, 0.0, 0.0, c.a);   /* destroy_stage 是黑裂纹 + alpha，原版也是这么叠上去的 */
}`;

const VS_STUDIO = `#version 300 es
in vec3 aPos; in vec4 aCol; uniform mat4 uVP;
out vec4 vCol;
void main(){ vCol=aCol; gl_Position=uVP*vec4(aPos,1.0); }`;

const FS_STUDIO = `#version 300 es
precision highp float;
in vec4 vCol; out vec4 o;
void main(){ if (vCol.a < 0.004) discard; o = vCol; }`;

/* 星野 / 日出日落扇形：位置 + 每顶点透明度，几何来自 skymesh.js（按 SkyRenderer 生成）。
 * 天空那一趟已经把深度让出去（z=0.9999、不写深度），这里同样不测深度，直接叠在天空上。 */
/* 天体：一张带 uv 的四边形，贴 sun.png / moon_phases.png，OVERLAY（SRC_ALPHA, ONE）叠上去 */
const VS_CEL = `#version 300 es
in vec3 aPos; in vec2 aUV;
uniform mat4 uVP; uniform vec3 uEye;
out vec2 vUv;
void main(){ vUv = aUV; gl_Position = uVP * vec4(aPos + uEye, 1.0); }`;

const FS_CEL = `#version 300 es
precision highp float;
in vec2 vUv; uniform sampler2D uTex; uniform float uAlpha;
out vec4 o;
void main(){
  vec4 c = texture(uTex, vUv);
  if (c.a < 0.004) discard;
  o = vec4(c.rgb, c.a * uAlpha);
}`;

const IDENT4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/* 天气：雨/雪的竖片。
 * 顶点 7 个 float：世界坐标 xyz + uv + alpha + 打包光照。
 * 与 26.4 的 particle.vsh/fsh 等价：Color(白×alpha) × 光照贴图，纹理 alpha < 0.1 丢片；
 * 混合 TRANSLUCENT、深度测 LEQUAL 不写、不剔除（ParticleRenderPipelineVariant.WEATHER）。 */
const VS_RAIN = `#version 300 es
in vec3 aPos; in vec2 aUV; in float aAlpha; in float aLight;
uniform mat4 uVP; uniform vec3 uEye;
out vec2 vUV; out float vA; out vec3 vW; out float vLight;
void main(){ vUV=aUV; vA=aAlpha; vW=aPos; vLight=aLight; gl_Position=uVP*vec4(aPos,1.0); }`;

const FS_RAIN = `#version 300 es
precision highp float;
in vec2 vUV; in float vA; in vec3 vW; in float vLight;
uniform sampler2D uTex; uniform vec3 uEye; uniform vec2 uFog; uniform vec3 uFogCol;
uniform vec3 uLmAmb, uLmSky, uLmBlk; uniform vec3 uLmF; uniform float uRainFlat;
out vec4 o;
float lmB(float l) { return l / (4.0 - 3.0 * l); }
vec3 lmNotGamma(vec3 c) {
  float m = max(max(c.x, c.y), c.z);
  if (m <= 1e-5) return vec3(0.0);
  float s = 1.0 - pow(1.0 - m, 4.0);
  return c * (s / m);
}
vec3 lightColour(float p) {
  if (p >= 1000.0) return vec3(1.0);
  float skyL = floor(p / 16.0);
  float blkL = p - skyL * 16.0;
  float b = clamp(blkL / 15.0, 0.0, 1.0);
  float s = clamp(skyL / 15.0, 0.0, 1.0);
  float bb = lmB(b) * uLmF.y;
  float sb = lmB(s) * uLmF.x;
  float k = 0.9 * (2.0 * b - 1.0) * (2.0 * b - 1.0);
  vec3 tint = mix(uLmBlk, vec3(1.0), k);
  vec3 c = clamp(uLmAmb + uLmSky * sb + tint * bb, 0.0, 1.0);
  return mix(c, lmNotGamma(c), uLmF.z);
}
void main(){
  vec4 c = texture(uTex, vUV) * vec4(1.0, 1.0, 1.0, vA);
  if (uRainFlat > 7.5) {
    /* 只看光照+雾：不透明的「亮色」片，两边颜色应该一致 */
    float fogL = smoothstep(uFog.x, uFog.y, length(vW - uEye)) * 0.9;
    o = vec4(mix(lightColour(vLight), uFogCol, fogL), 1.0); return;
  }
  if (uRainFlat > 6.5) { o = vec4(1.0, 1.0, 1.0, c.a); return; }
  if (uRainFlat > 5.5) { o = vec4(0.0, 0.0, 0.0, 0.03125); return; }
  if (uRainFlat > 3.5) {
    vec2 q = floor(vW.xz);
    float h = fract(dot(q, vec2(0.6180339, 0.3770339)));
    o = vec4(h, 1.0 - h, 0.6, 1.0); return;
  }
  if (uRainFlat > 2.5) { o = vec4(texture(uTex, vUV).rgb, 1.0); return; }
  if (uRainFlat > 1.5) { o = vec4(1.0, 1.0, 1.0, 0.5); return; }
  if (uRainFlat > 0.5) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  if (c.a < 0.1) discard;
  float fog = smoothstep(uFog.x, uFog.y, length(vW - uEye)) * 0.9;
  o = vec4(mix(c.rgb * lightColour(vLight), uFogCol, fog), c.a);
}`;

const VS_SKYEXT = `#version 300 es
in vec3 aPos; in float aA;
uniform mat4 uVP; uniform vec3 uEye; uniform mat4 uRot;
out float vA;
void main(){ vA = aA; gl_Position = uVP * (uRot * vec4(aPos, 1.0) + vec4(uEye, 0.0)); }`;

const FS_SKYEXT = `#version 300 es
precision highp float;
in float vA; uniform vec3 uColor; uniform float uCut;
out vec4 o;
void main(){
  float a = vA * uCut;
  if (a < 0.002) discard;
  o = vec4(uColor, a);
}`;

export class Gl2Backend {
  name = 'webgl2';

  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      preserveDrawingBuffer: true,
      /* 不透明画布：alpha:true 时半透明像素会被浏览器跟页面底色再合成一次，
       * WebGPU 那边 canvas 是 opaque，不吃这一步，两边条件就不对等了 */
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.samples = gl.getParameter(gl.MAX_SAMPLES);
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.parallel = !!gl.getExtension('KHR_parallel_shader_compile');
    this.progT = this.program(VS_TERRAIN, FS_TERRAIN);
    this.progC = this.program(VS_CHAR, FS_CHAR);
    this.progSky = this.program(VS_SKY, FS_SKY);
    this.progCloud = this.program(VS_CLOUD, FS_CLOUD);
    this.progE = this.program(VS_EYE, FS_EYE);
    this.progSh = this.program(VS_SHADOW, FS_SHADOW);
    /* 摄影棚地面：只有位置和颜色，不参与光照、不采纹理 */
    this.progSt = this.program(VS_STUDIO, FS_STUDIO);
    this.progBreak = this.program(VS_BREAK, FS_BREAK);
    this.progX = this.program(VS_SKYEXT, FS_SKYEXT);
    this.progCel = this.program(VS_CEL, FS_CEL);
    this.progRain = this.program(VS_RAIN, FS_RAIN);
    /* 调试：?raindbg=flat 把雨柱涂成不透明黑，用来把「几何/覆盖」和「着色」分开 */
    /* flat=不透明黑（只看覆盖）/ solid=半透明白（只看混合）/ texonly=只取贴图（只看采样） */
    const rd = new URLSearchParams(location.search).get('raindbg');
    this.rainFlat = rd === 'flat' ? 1 : rd === 'solid' ? 2 : rd === 'texonly' ? 3 : rd === 'index' ? 4 : rd === 'layers' ? 6 : rd === 'alpha' ? 7 : rd === 'lit' ? 8 : 0;
    this.loc = new WeakMap();

    /* 雨 / 雪：两张 64×256 的竖直条带纹理，T 方向必须能重复（v = y*0.25 + offset） */
    this.rainVao = gl.createVertexArray();
    gl.bindVertexArray(this.rainVao);
    this.rainBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rainBuf);
    this.rainCap = 0;
    {
      const lp = gl.getAttribLocation(this.progRain, 'aPos');
      const lu = gl.getAttribLocation(this.progRain, 'aUV');
      const la = gl.getAttribLocation(this.progRain, 'aAlpha');
      const ll = gl.getAttribLocation(this.progRain, 'aLight');
      gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(lu); gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 28, 12);
      gl.enableVertexAttribArray(la); gl.vertexAttribPointer(la, 1, gl.FLOAT, false, 28, 20);
      gl.enableVertexAttribArray(ll); gl.vertexAttribPointer(ll, 1, gl.FLOAT, false, 28, 24);
    }
    gl.bindVertexArray(null);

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

    /* 云：顶点数随云量变，缓冲按需扩容（一跨格就整块重传） */
    this.cloudVao = gl.createVertexArray();
    gl.bindVertexArray(this.cloudVao);
    this.cloudBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudBuf);
    this.cloudCap = 0;
    {
      const lp = gl.getAttribLocation(this.progCloud, 'aPos');
      const ls = gl.getAttribLocation(this.progCloud, 'aShade');
      gl.enableVertexAttribArray(lp);
      gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(ls);
      gl.vertexAttribPointer(ls, 1, gl.FLOAT, false, 16, 12);
    }
    gl.bindVertexArray(null);

    /* 阴影网格：每帧按地形高度重建，贴在地面上而不是悬空 */
    this.shVao = gl.createVertexArray();
    gl.bindVertexArray(this.shVao);
    this.shBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shBuf);
    this.shCap = 6 * 6;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.shCap), gl.DYNAMIC_DRAW);
    {
      const lp = gl.getAttribLocation(this.progSh, 'aPos');
      const lu = gl.getAttribLocation(this.progSh, 'aUv');
      const la = gl.getAttribLocation(this.progSh, 'aA');
      gl.enableVertexAttribArray(lp);
      gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(lu);
      gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 24, 12);
      gl.enableVertexAttribArray(la);
      gl.vertexAttribPointer(la, 1, gl.FLOAT, false, 24, 20);
    }
    gl.bindVertexArray(null);

    /* 描边：每帧只有 24 个顶点，缓冲固定大小就够 */
    this.lineVao = gl.createVertexArray();
    gl.bindVertexArray(this.lineVao);
    this.lineBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    this.lineCap = 24 * 7;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.lineCap), gl.DYNAMIC_DRAW);
    {
      const lp = gl.getAttribLocation(this.progSt, 'aPos');
      const lc = gl.getAttribLocation(this.progSt, 'aCol');
      gl.enableVertexAttribArray(lp);
      gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(lc);
      gl.vertexAttribPointer(lc, 4, gl.FLOAT, false, 28, 12);
    }
    gl.bindVertexArray(null);

    /* 破坏裂纹：6 个面 × 6 顶点 × 5 float，缓冲按需扩 */
    this.brkVao = gl.createVertexArray();
    gl.bindVertexArray(this.brkVao);
    this.brkBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.brkBuf);
    this.brkCap = 6 * 6 * 5;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.brkCap), gl.DYNAMIC_DRAW);
    {
      const bp = gl.getAttribLocation(this.progBreak, 'aPos');
      const bu = gl.getAttribLocation(this.progBreak, 'aUv');
      gl.enableVertexAttribArray(bp);
      gl.vertexAttribPointer(bp, 3, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(bu);
      gl.vertexAttribPointer(bu, 2, gl.FLOAT, false, 20, 12);
    }
    gl.bindVertexArray(null);

    /* 摄影棚：顶点数随角色位置变，缓冲按需扩容 */
    this.stVao = gl.createVertexArray();
    gl.bindVertexArray(this.stVao);
    this.stBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stBuf);
    this.stCap = 0;
    {
      const lp = gl.getAttribLocation(this.progSt, 'aPos');
      const lc = gl.getAttribLocation(this.progSt, 'aCol');
      gl.enableVertexAttribArray(lp);
      gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(lc);
      gl.vertexAttribPointer(lc, 4, gl.FLOAT, false, 28, 12);
    }
    gl.bindVertexArray(null);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    if (new URLSearchParams(location.search).has('cull')) { gl.enable(gl.CULL_FACE); gl.frontFace(gl.CW); }
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    /* 清屏色每帧在 render 里按当前时刻设（天空渐变之外的地方不该露出来） */
    gl.clearColor(0.79, 0.86, 0.96, 1);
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

  /* uniform 位置缓存：按 program 分开存，否则不同 program 的同名 uniform 会互相顶掉 */
  u(prog, name) {
    let m = this.loc.get(prog);
    if (!m) { m = new Map(); this.loc.set(prog, m); }
    let v = m.get(name);
    if (v === undefined) { v = this.gl.getUniformLocation(prog, name); m.set(name, v); }
    return v;
  }

  info() {
    const gl = this.gl;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const exts = gl.getSupportedExtensions() || [];
    return {
      backend: 'webgl2',
      label: 'WebGL2',
      renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      version: gl.getParameter(gl.VERSION),
      limits: {
        maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
        maxSamples: gl.getParameter(gl.MAX_SAMPLES),
        maxVaryings: gl.getParameter(gl.MAX_VARYING_VECTORS),
      },
      features: {
        timerQuery: !!this.timer,
        parallelCompile: this.parallel,
        floatBlend: !!gl.getExtension('EXT_float_blend'),
      },
      extensions: exts.length,
    };
  }

  /* 破坏裂纹贴图：第一次挖方块时拉一次，失败就当没有（不挡渲染） */
  loadBreakStages(base = 'world/break/') {
    if (this.brkReady || this.brkLoading) return;
    this.brkLoading = true;
    const gl = this.gl;
    const one = (n) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        resolve(t);
      };
      img.onerror = () => reject(new Error('break stage ' + n));
      img.src = base + `stage_${n}.png`;
    });
    Promise.all([...Array(10)].map((_, i) => one(i)))
      .then((tex) => { this.stageTex = tex; this.brkReady = true; })
      .catch(() => { this.brkReady = false; })
      .finally(() => { this.brkLoading = false; });
  }

  setAtlas(img) {
    const gl = this.gl;
    if (this.tex) gl.deleteTexture(this.tex);
    this.tex = this.texture(img);
  }

  /* L4 帧动画：图集尺寸不变，只把动画 tile 的像素换掉，静态 UV 不用重建 */
  updateAtlas(img) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  }

  /* 天体贴图：sun.png 和 4×2 的月相图，都是 CLAMP + 最近邻 */
  setCelestial({ sun, moon }) {
    const gl = this.gl;
    if (this.sunTex) gl.deleteTexture(this.sunTex);
    if (this.moonTex) gl.deleteTexture(this.moonTex);
    /* 天体贴图要线性过滤：16 倍放大时最近邻会把 32×32 的径向渐变切成硬块，
     * 原版这类 sprite 走的是线性采样的图集 */
    this.sunTex = this.textureLinear(sun);
    this.moonTex = this.textureLinear(moon);
  }

  /* 云网格：跨格时才重传，偏移每帧走 uniform */
  setCloudMesh({ verts }) {
    const gl = this.gl;
    if (!verts || !verts.length) { this.cloudCap = 0; return; }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cloudBuf);
    if (verts.length > this.cloudCap) {
      this.cloudCap = verts.length;
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
    } else {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts);
    }
    this.cloudCount = verts.length / 4;
  }

  textureLinear(img) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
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

  /* ── 天气 ──
   * 雨/雪的纹理必须 REPEAT：v 是 `y*0.25 + offset`，一个 64×256 的条带要竖直重复。 */
  weatherTexture(img) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return t;
  }

  setWeatherTextures({ rain, snow }) {
    const gl = this.gl;
    if (this.rainTex) gl.deleteTexture(this.rainTex);
    if (this.snowTex) gl.deleteTexture(this.snowTex);
    this.rainTex = rain ? this.weatherTexture(rain) : null;
    this.snowTex = snow ? this.weatherTexture(snow) : null;
  }

  /* 雨的顶点每帧都变（列内偏移跟 partial tick 走），整块重传最省事：
   * 半径 10 格最多 441 列 × 4 顶点 × 28 B ≈ 49 KB */
  setWeatherMesh({ rain, snow }) {
    const gl = this.gl;
    const rn = rain ? rain.length : 0, sn = snow ? snow.length : 0;
    this.rainCount = rn / 7;
    this.snowCount = sn / 7;
    this.rainOff = 0;
    this.snowOff = rn * 4;
    if (!rn && !sn) return;
    const all = new Float32Array(rn + sn);
    if (rn) all.set(rain, 0);
    if (sn) all.set(snow, rn);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rainBuf);
    if (all.length > this.rainCap) {
      this.rainCap = all.length;
      gl.bufferData(gl.ARRAY_BUFFER, all, gl.DYNAMIC_DRAW);
    } else {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, all);
    }
  }

  uploadChunk(data) {
    const gl = this.gl;
    const prog = this.progT;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const S = 44;
    [[gl.getAttribLocation(prog, 'aPos'), 3, 0], [gl.getAttribLocation(prog, 'aUV'), 2, 12],
      [gl.getAttribLocation(prog, 'aShade'), 1, 20], [gl.getAttribLocation(prog, 'aAlpha'), 1, 24],
      [gl.getAttribLocation(prog, 'aTint'), 3, 28], [gl.getAttribLocation(prog, 'aLight'), 1, 40]]
      .forEach(([l, sz, off]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, S, off); });
    gl.bindVertexArray(null);
    return { vao, n: data.length / 11, bytes: data.byteLength };
  }

  /* 粘贴结构后整批重建网格，旧缓冲必须显式删，否则每贴一次漏一份显存 */
  freeChunk(h) {
    if (!h) return;
    if (h.vao) this.gl.deleteVertexArray(h.vao);
    if (h.vbo) this.gl.deleteBuffer(h.vbo);
  }

  uploadWater(data) {
    const gl = this.gl;
    const prog = this.progT;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const S = 44;
    [[gl.getAttribLocation(prog, 'aPos'), 3, 0], [gl.getAttribLocation(prog, 'aUV'), 2, 12],
      [gl.getAttribLocation(prog, 'aShade'), 1, 20], [gl.getAttribLocation(prog, 'aAlpha'), 1, 24],
      [gl.getAttribLocation(prog, 'aTint'), 3, 28], [gl.getAttribLocation(prog, 'aLight'), 1, 40]]
      .forEach(([l, sz, off]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, S, off); });
    gl.bindVertexArray(null);
    return { vao, n: data.length / 11, bytes: data.byteLength, water: true };
  }

  setSkin(bytes) {
    const gl = this.gl;
    if (this.skinTex) gl.deleteTexture(this.skinTex);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.skinTex = tex;

    /* 眼睛层的 decal 贴图：原始皮肤的一份拷贝，(0,0) 那格给眼皮当纯色。
     * 原皮肤不直接拿来采样，因为虹膜/睫毛要单独搬，底图已经擦过虹膜。 */
    if (this.decalTex) gl.deleteTexture(this.decalTex);
    const decal = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, decal);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.decalTex = decal;
    this.faceDecalCount = 0;
  }

  /* 眼皮色：只改 decal 的 (0,0) 一格，不重传整张图；眼白在皮肤底图里。 */
  updateDecalLid(color) {
    const gl = this.gl;
    if (!this.decalTex) return;
    const px = (c, d) => Math.max(0, Math.min(255, Math.round(c?.[d] ?? 220)));
    gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array([px(color, 0), px(color, 1), px(color, 2), 255]));
  }

  /* 独立虹膜像素块：左眼/右眼各 w 列，放在 decal x=4 起。 */
  updateDecalIris(base, iris, eyes) {
    const gl = this.gl;
    if (!this.decalTex || !base || !iris || !eyes) return;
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
    gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, out);
  }

  /* 眼睛层几何：和角色共用 progC / 顶点布局，只是换 decal 贴图 */
  setFaceDecalGeometry(data) {
    const gl = this.gl;
    const prog = this.progC;
    this.faceDecalCount = data.length / 8;
    if (!this.faceDecalVao) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      [[gl.getAttribLocation(prog, 'aPos'), 3, 0], [gl.getAttribLocation(prog, 'aUV'), 2, 12],
        [gl.getAttribLocation(prog, 'aShade'), 1, 20], [gl.getAttribLocation(prog, 'aBone'), 1, 24],
        [gl.getAttribLocation(prog, 'aOverlay'), 1, 28]]
        .forEach(([l, sz, off]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, 32, off); });
      gl.bindVertexArray(null);
      this.faceDecalVao = vao;
      this.faceDecalVbo = vbo;
      this.faceDecalCap = 0;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.faceDecalVbo);
    if (data.byteLength > this.faceDecalCap) {
      this.faceDecalCap = Math.max(data.byteLength, 256);
      gl.bufferData(gl.ARRAY_BUFFER, this.faceDecalCap, gl.DYNAMIC_DRAW);
    }
    if (data.byteLength) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
  }

  /* 表情贴图逐帧更新：复用同一个纹理对象，只重传 64×64 像素 */
  updateSkin(bytes) {
    const gl = this.gl;
    if (!this.skinTex) { this.setSkin(bytes); return; }
    gl.bindTexture(gl.TEXTURE_2D, this.skinTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  }

  setCharGeometry(data) {
    const gl = this.gl;
    const prog = this.progC;
    if (this.charVao) gl.deleteVertexArray(this.charVao);
    if (this.charVbo) gl.deleteBuffer(this.charVbo);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    [[gl.getAttribLocation(prog, 'aPos'), 3, 0], [gl.getAttribLocation(prog, 'aUV'), 2, 12],
      [gl.getAttribLocation(prog, 'aShade'), 1, 20], [gl.getAttribLocation(prog, 'aBone'), 1, 24],
      [gl.getAttribLocation(prog, 'aOverlay'), 1, 28]]
      .forEach(([l, sz, off]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, 32, off); });
    gl.bindVertexArray(null);
    this.charVao = vao;
    this.charVbo = vbo;
    this.charCount = data.length / 8;
  }

  /* 生物图集：和角色皮肤同一套参数，只是尺寸不固定（现在是 128×128） */
  setMobAtlas(bytes, w, h) {
    const gl = this.gl;
    if (this.mobTex) gl.deleteTexture(this.mobTex);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.mobTex = tex;
    /* 受伤红闪：不改着色器，另外烘一张「偏红」的图集，闪的时候直接换贴图。
       原版是往 (1,0,0) 混 40%，这里做个等效的压绿压蓝 + 抬红。 */
    if (this.mobTexRed) gl.deleteTexture(this.mobTexRed);
    const red = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i += 4) {
      /* 原版 entity.fsh：color.rgb = mix(overlayColor.rgb, color.rgb, 0.7)，
       * overlay 是纯红，所以红闪 = 0.7·本色 + 0.3·纯红——细节全留，不会糊成一块红。 */
      red[i] = Math.min(255, bytes[i] * 0.7 + 76.5);
      red[i + 1] = bytes[i + 1] * 0.7;
      red[i + 2] = bytes[i + 2] * 0.7;
      red[i + 3] = bytes[i + 3];
    }
    const texRed = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texRed);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, red);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.mobTexRed = texRed;
    this.mobVao = new Map();
  }

  /* 每种生物的几何：和角色共用 progC 与顶点布局，只是 VAO 各存一份 */
  setMobGeometry(kind, data) {
    const gl = this.gl;
    const prog = this.progC;
    if (!this.mobVao) this.mobVao = new Map();
    const old = this.mobVao.get(kind);
    if (old) { gl.deleteVertexArray(old.vao); gl.deleteBuffer(old.vbo); }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    [[gl.getAttribLocation(prog, 'aPos'), 3, 0], [gl.getAttribLocation(prog, 'aUV'), 2, 12],
      [gl.getAttribLocation(prog, 'aShade'), 1, 20], [gl.getAttribLocation(prog, 'aBone'), 1, 24],
      [gl.getAttribLocation(prog, 'aOverlay'), 1, 28]]
      .forEach(([l, sz, off]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, 32, off); });
    gl.bindVertexArray(null);
    this.mobVao.set(kind, { vao, vbo, n: data.length / 8 });
  }

  /* 眼屏几何：三份静态缓冲（眼窝 / 虹膜 / 眼睑快门），9 float 一个顶点。
   * 虹膜和快门每帧只换 model 矩阵，不重传顶点。 */
  setEyeGeometry({ socket, iris, shutter }) {
    const gl = this.gl;
    const prog = this.progE;
    const mk = (data) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      [[gl.getAttribLocation(prog, 'aPos'), 3, 0],
       [gl.getAttribLocation(prog, 'aNor'), 3, 12],
       [gl.getAttribLocation(prog, 'aCol'), 3, 24]]
        .forEach(([l, sz, off]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, sz, gl.FLOAT, false, 36, off); });
      gl.bindVertexArray(null);
      return { vao, vbo, n: data.length / 9 };
    };
    if (this.eyeSocket) { gl.deleteVertexArray(this.eyeSocket.vao); gl.deleteBuffer(this.eyeSocket.vbo); }
    if (this.eyeIris) { gl.deleteVertexArray(this.eyeIris.vao); gl.deleteBuffer(this.eyeIris.vbo); }
    if (this.eyeShutter) { gl.deleteVertexArray(this.eyeShutter.vao); gl.deleteBuffer(this.eyeShutter.vbo); }
    this.eyeSocket = mk(socket);
    this.eyeIris = mk(iris);
    this.eyeShutter = mk(shutter);
  }

  render(s) {
    const gl = this.gl;
    const { W, H, vp, eye, fog, sky } = s;
    const atm = s.atm;
    const fogCol = atm.horizon;
    const skyK = atm.skyK;
    gl.viewport(0, 0, W, H);
    gl.clearColor(s.atm.horizon[0], s.atm.horizon[1], s.atm.horizon[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    /* 天空：按视线方向做渐变，跟相机朝向一致 */
    {
      const p = this.progSky;
      gl.useProgram(p);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.uniform3fv(this.u(p, 'uRight'), sky.right);
      gl.uniform3fv(this.u(p, 'uUp'), sky.up);
      gl.uniform3fv(this.u(p, 'uFwd'), sky.fwd);
      gl.uniform3fv(this.u(p, 'uSun'), atm.sun);
      gl.uniform3fv(this.u(p, 'uHorizon'), atm.horizon);
      gl.uniform3fv(this.u(p, 'uZenith'), atm.zenith);
      gl.uniform1f(this.u(p, 'uDayL'), atm.dayL);
      gl.uniform1f(this.u(p, 'uTan'), sky.tan);
      gl.uniform1f(this.u(p, 'uAspect'), sky.aspect);
      gl.bindVertexArray(this.skyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }

    /* 太阳 / 月亮：原版顺序是天球之后立刻画，再画星和日出扇形 */
    if (s.celestial && this.sunTex) {
      const p = this.progCel;
      gl.useProgram(p);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.uniform3fv(this.u(p, 'uEye'), eye);
      gl.uniform1f(this.u(p, 'uAlpha'), s.celestialAlpha ?? 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(this.u(p, 'uTex'), 0);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      for (const [quad, tex] of [[s.celestial.sun, this.sunTex], [s.celestial.moon, this.moonTex]]) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.celBuf || (this.celBuf = gl.createBuffer()));
        gl.bufferData(gl.ARRAY_BUFFER, quad, gl.DYNAMIC_DRAW);
        if (!this.celVao) {
          this.celVao = gl.createVertexArray();
          gl.bindVertexArray(this.celVao);
          const lp = gl.getAttribLocation(p, 'aPos');
          const lu = gl.getAttribLocation(p, 'aUV');
          gl.enableVertexAttribArray(lp);
          gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 20, 0);
          gl.enableVertexAttribArray(lu);
          gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 20, 12);
        } else {
          gl.bindVertexArray(this.celVao);
        }
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.bindVertexArray(null);
      }
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }

    /* 星野 / 日出日落扇形：紧贴天空之后。星点用 OVERLAY（叠加），扇形用 TRANSLUCENT */
    if (s.skyStars && !this.starVao) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, s.skyStars, gl.STATIC_DRAW);
      const lp = gl.getAttribLocation(this.progX, 'aPos');
      const la = gl.getAttribLocation(this.progX, 'aA');
      gl.enableVertexAttribArray(lp);
      gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(la);
      gl.vertexAttribPointer(la, 1, gl.FLOAT, false, 16, 12);
      gl.bindVertexArray(null);
      this.starVao = vao;
      this.starVbo = vbo;
      this.starCount = s.skyStars.length / 4;
    }
    if (s.skyStars && s.starCut > 0.002) {
      const p = this.progX;
      gl.useProgram(p);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.uniform3fv(this.u(p, 'uEye'), eye);
      gl.uniformMatrix4fv(this.u(p, 'uRot'), false, s.starRot);
      /* 原版给星点的 ColorModulator 是 (b,b,b,b)，OVERLAY = SRC_ALPHA + ONE，
       * 所以实际叠上去的是 b·b，不能直接按 alpha 白点画 */
      gl.uniform3f(this.u(p, 'uColor'), s.starCut, s.starCut, s.starCut);
      gl.uniform1f(this.u(p, 'uCut'), s.starCut);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.bindVertexArray(this.starVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.starCount);
      gl.bindVertexArray(null);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }
    if (s.skyFan && s.fanColor && s.fanColor[3] > 0.002) {
      const p = this.progX;
      gl.useProgram(p);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.uniform3fv(this.u(p, 'uEye'), eye);
      gl.uniformMatrix4fv(this.u(p, 'uRot'), false, IDENT4);
      gl.uniform3f(this.u(p, 'uColor'), s.fanColor[0], s.fanColor[1], s.fanColor[2]);
      gl.uniform1f(this.u(p, 'uCut'), s.fanColor[3]);
      if (!this.fanVao) {
        this.fanVao = gl.createVertexArray();
        gl.bindVertexArray(this.fanVao);
        this.fanVbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.fanVbo);
        gl.bufferData(gl.ARRAY_BUFFER, s.skyFan, gl.DYNAMIC_DRAW);
        const lp = gl.getAttribLocation(this.progX, 'aPos');
        const la = gl.getAttribLocation(this.progX, 'aA');
        gl.enableVertexAttribArray(lp);
        gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 16, 0);
        gl.enableVertexAttribArray(la);
        gl.vertexAttribPointer(la, 1, gl.FLOAT, false, 16, 12);
        gl.bindVertexArray(null);
      } else {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.fanVbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.skyFan);
      }
      gl.bindVertexArray(this.fanVao);
      gl.drawArrays(gl.TRIANGLES, 0, s.skyFan.length / 4);
      gl.bindVertexArray(null);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }

    /* 云：紧贴天空之后、地形之前（原版是单独一趟再合成，这里直接叠上去）。
     * 深度让给地面，所以不测也不写 */
    if (s.cloudMesh && s.cloudMesh.verts.length && s.clouds !== false) {
      const p = this.progCloud;
      gl.useProgram(p);
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.uniform3fv(this.u(p, 'uOrigin'), s.cloudOrigin);
      gl.uniform3fv(this.u(p, 'uEye'), eye);
      gl.uniform4f(this.u(p, 'uColor'), s.cloudColor[0], s.cloudColor[1], s.cloudColor[2], s.cloudAlpha ?? 0.8);
      gl.uniform1f(this.u(p, 'uEnd'), s.cloudEnd || 2048);
      if (s.cloudMesh.verts !== this.cloudVerts) {
        this.setCloudMesh(s.cloudMesh);
        this.cloudVerts = s.cloudMesh.verts;
      }
      gl.bindVertexArray(this.cloudVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.cloudCount || 0);
      gl.bindVertexArray(null);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }

    /* 地形 */
    if (this.tex && s.chunks.length) {
      const p = this.progT;
      gl.useProgram(p);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.uniform3fv(this.u(p, 'uEye'), eye);
      gl.uniform2fv(this.u(p, 'uFog'), fog);
      gl.uniform3fv(this.u(p, 'uFogCol'), fogCol);
      const lm = s.lightmap;
      if (lm) {
        gl.uniform3fv(this.u(p, 'uLmAmb'), lm.ambient);
        gl.uniform3fv(this.u(p, 'uLmSky'), lm.skyColor);
        gl.uniform3fv(this.u(p, 'uLmBlk'), lm.blockTint);
        gl.uniform3fv(this.u(p, 'uLmF'), [lm.skyFactor, lm.blockFactor, lm.brightness]);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1i(this.u(p, 'uTex'), 0);
      for (const c of s.chunks) {
        gl.bindVertexArray(c.vao);
        gl.drawArrays(gl.TRIANGLES, 0, c.n);
      }
      gl.bindVertexArray(null);
    }

    /* 水：半透明，地形之后画，不写深度 */
    if (this.tex && s.water && s.water.length) {
      const p = this.progT;
      gl.useProgram(p);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.uniform3fv(this.u(p, 'uEye'), eye);
      gl.uniform2fv(this.u(p, 'uFog'), fog);
      gl.uniform3fv(this.u(p, 'uFogCol'), fogCol);
      const lm = s.lightmap;
      if (lm) {
        gl.uniform3fv(this.u(p, 'uLmAmb'), lm.ambient);
        gl.uniform3fv(this.u(p, 'uLmSky'), lm.skyColor);
        gl.uniform3fv(this.u(p, 'uLmBlk'), lm.blockTint);
        gl.uniform3fv(this.u(p, 'uLmF'), [lm.skyFactor, lm.blockFactor, lm.brightness]);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1i(this.u(p, 'uTex'), 0);
      gl.depthMask(false);
      for (const c of s.water) {
        gl.bindVertexArray(c.vao);
        gl.drawArrays(gl.TRIANGLES, 0, c.n);
      }
      gl.bindVertexArray(null);
      gl.depthMask(true);
    }

    /* 破坏裂纹：画在方块上、水和天气之前（原版 RenderType.destroyStage） */
    if (s.breakOverlay && this.brkReady && this.stageTex) {
      const need = s.breakOverlay.verts.length;
      const p = this.progBreak;
      gl.useProgram(p);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.stageTex[Math.max(0, Math.min(9, s.breakOverlay.stage))]);
      gl.uniform1i(this.u(p, 'uTex'), 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.brkBuf);
      if (need > this.brkCap) { this.brkCap = need; gl.bufferData(gl.ARRAY_BUFFER, s.breakOverlay.verts, gl.DYNAMIC_DRAW); }
      else gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.breakOverlay.verts);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.bindVertexArray(this.brkVao);
      gl.drawArrays(gl.TRIANGLES, 0, need / 5);
      gl.bindVertexArray(null);
      gl.depthMask(true);
    }

    /* 天气：地形/水/云之后（原版 executeClassicTransparency 的顺序）。
     * 混合 TRANSLUCENT、深度测 LEQUAL 不写、不剔除；雨和雪各一张纹理各一次 draw。 */
    if (s.weather && (this.rainCount || this.snowCount)) {
      const p = this.progRain;
      gl.useProgram(p);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.uniform3fv(this.u(p, 'uEye'), eye);
      gl.uniform2fv(this.u(p, 'uFog'), fog);
      gl.uniform3fv(this.u(p, 'uFogCol'), fogCol);
      gl.uniform1f(this.u(p, 'uRainFlat'), this.rainFlat);
      const lm = s.lightmap;
      if (lm) {
        gl.uniform3fv(this.u(p, 'uLmAmb'), lm.ambient);
        gl.uniform3fv(this.u(p, 'uLmSky'), lm.skyColor);
        gl.uniform3fv(this.u(p, 'uLmBlk'), lm.blockTint);
        gl.uniform3fv(this.u(p, 'uLmF'), [lm.skyFactor, lm.blockFactor, lm.brightness]);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(this.u(p, 'uTex'), 0);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.rainVao);
      if (this.rainCount && this.rainTex) {
        gl.bindTexture(gl.TEXTURE_2D, this.rainTex);
        gl.drawArrays(gl.TRIANGLES, this.rainOff / 7, this.rainCount);
      }
      if (this.snowCount && this.snowTex) {
        gl.bindTexture(gl.TEXTURE_2D, this.snowTex);
        gl.drawArrays(gl.TRIANGLES, this.snowOff / 7, this.snowCount);
      }
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.enable(gl.CULL_FACE);
    }

    /* 摄影棚地面（只在没有真地形时出现）：先画地板和网格，角色才站在上面 */
    if (s.studio && s.studio.length) {
      const p = this.progSt;
      gl.useProgram(p);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.stBuf);
      if (s.studio.length > this.stCap) {
        this.stCap = s.studio.length;
        gl.bufferData(gl.ARRAY_BUFFER, s.studio, gl.DYNAMIC_DRAW);
      } else {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.studio);
      }
      gl.bindVertexArray(this.stVao);
      gl.drawArrays(gl.TRIANGLES, 0, s.studio.length / 7);
      gl.bindVertexArray(null);
    }

    /* 接地阴影：贴着地面走的软圆斑 */
    if (s.shadow) {
      const p = this.progSh;
      gl.useProgram(p);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shBuf);
      /* 角色 + 每只生物各一块，顶点数不固定：容量不够就整块重传 */
      if (s.shadow.length > this.shCap) {
        this.shCap = s.shadow.length;
        gl.bufferData(gl.ARRAY_BUFFER, s.shadow, gl.DYNAMIC_DRAW);
      } else {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.shadow);
      }
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-2, -4);
      gl.depthMask(false);
      gl.bindVertexArray(this.shVao);
      gl.drawArrays(gl.TRIANGLES, 0, s.shadow.length / 6);
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    /* 选中方块的描边（ShapeRenderer 那条） */
    if (s.outline && s.outline.length) {
      /* 复用摄影棚的 pos+rgba 三角形管线：描边是细棱柱，不是 GL 线 */
      const p = this.progSt;
      gl.useProgram(p);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
      const need = s.outline.length;
      if (need > this.lineCap) {
        this.lineCap = need;
        gl.bufferData(gl.ARRAY_BUFFER, s.outline, gl.DYNAMIC_DRAW);
      } else {
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, s.outline);
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(this.lineVao);
      gl.drawArrays(gl.TRIANGLES, 0, need / 7);
      gl.bindVertexArray(null);
    }

    /* 角色 */
    if (this.charVao && this.skinTex) {
      const p = this.progC;
      gl.useProgram(p);
      gl.uniformMatrix4fv(this.u(p, 'uVP'), false, vp);
      gl.uniform3fv(this.u(p, 'uEye'), eye);
      gl.uniform2fv(this.u(p, 'uFog'), fog);
      gl.uniform3fv(this.u(p, 'uFogCol'), fogCol);
      gl.uniform2f(this.u(p, 'uCharL'), s.charLight?.[0] ?? 1, s.charLight?.[1] ?? 0);
      gl.uniform3fv(this.u(p, 'uSunDir'), atm.sun);
      gl.uniform1f(this.u(p, 'uSunShade'), s.sunShade || 0);
      gl.uniformMatrix4fv(this.u(p, 'uModel'), false, s.model);
      /* 6 个骨矩阵一次传完：uniform 数组从 [0] 起算 */
      gl.uniformMatrix4fv(this.u(p, 'uBones[0]'), false, s.bones);
      if (s.bend) gl.uniform4fv(this.u(p, 'uBend'), s.bend);
      gl.uniform2f(this.u(p, 'uBendY'), BEND_POINT.arm, BEND_POINT.leg);
      gl.uniform4f(this.u(p, 'uGhost'), 0, 0, 0, 1);
      gl.uniform4f(this.u(p, 'uOverlay'), 1, 1, 1, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.skinTex);
      gl.uniform1i(this.u(p, 'uTex'), 0);

      /* 洋葱皮必须先于本体：叠影不写深度，本体随后整块盖上去，
       * 只剩「本体没占到的地方」露出来 —— 这才是洋葱皮该有的样子。
       * 放在本体之后的话，两张几乎重合的剪影会在躯干上糊一层紫色。 */
      if (s.ghosts && s.ghosts.length) {
        gl.depthMask(false);
        for (const g of s.ghosts) {
          gl.uniformMatrix4fv(this.u(p, 'uBones[0]'), false, g.bones);
          gl.uniform4f(this.u(p, 'uBend'), g.bend[0], g.bend[1], g.bend[2], g.bend[3]);
          gl.uniform4f(this.u(p, 'uGhost'), g.tint[0], g.tint[1], g.tint[2], ONION_ALPHA);
          gl.bindVertexArray(this.charVao);
          gl.drawArrays(gl.TRIANGLES, 0, this.charCount);
        }
        gl.bindVertexArray(null);
        gl.depthMask(true);
        /* 复位：本体这一帧还要用同一套 uniform 接着画 */
        gl.uniform4f(this.u(p, 'uGhost'), 0, 0, 0, 1);
        gl.uniformMatrix4fv(this.u(p, 'uBones[0]'), false, s.bones);
        gl.uniform4f(this.u(p, 'uBend'), s.bend?.[0] || 0, s.bend?.[1] || 0, s.bend?.[2] || 0, s.bend?.[3] || 0);
      }

      gl.bindVertexArray(this.charVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.charCount);
      gl.bindVertexArray(null);

      /* 眼睛层：TNPmeme 的虹膜/眼睑/睫毛 quad，贴 decal 而不是底图。
       * 眼层在 4.44–4.46，位于脸皮之后、头发壳（4.52）里面；
       * 因此刘海能真实遮挡眼皮，不再把眼皮画到头发上面。 */
      if (this.faceDecalVao && this.faceDecalCount && this.decalTex) {
        gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
        gl.bindVertexArray(this.faceDecalVao);
        gl.drawArrays(gl.TRIANGLES, 0, this.faceDecalCount);
        gl.bindVertexArray(null);
        gl.bindTexture(gl.TEXTURE_2D, this.skinTex);
      }

      /* 生物：同一套程序与顶点布局，只换几何 / 骨矩阵 / 贴图。
         图集只有一张，循环里不用再 bindTexture。 */
      if (s.mobs && this.mobTex && this.mobVao && this.mobVao.size) {
        let curTex = this.mobTex;
        gl.bindTexture(gl.TEXTURE_2D, curTex);
        /* 角色的弯折角是上一轮留下的，生物不能继承：清零，免得整条手臂被折一次 */
        gl.uniform4f(this.u(p, 'uBend'), 0, 0, 0, 0);
        gl.uniform4f(this.u(p, 'uGhost'), 0, 0, 0, 1);
        for (const m of s.mobs) {
          const g = this.mobVao.get(m.kind);
          if (!g) continue;
          const want = m.hurt && this.mobTexRed ? this.mobTexRed : this.mobTex;
          if (want !== curTex) { gl.bindTexture(gl.TEXTURE_2D, want); curTex = want; }
          gl.uniform4f(this.u(p, 'uOverlay'), 1, 1, 1, m.overlay ?? 1);
          gl.uniformMatrix4fv(this.u(p, 'uModel'), false, m.model);
          gl.uniformMatrix4fv(this.u(p, 'uBones[0]'), false, m.bones);
          gl.uniform2f(this.u(p, 'uCharL'), m.light?.[0] ?? 1, m.light?.[1] ?? 0);
          gl.bindVertexArray(g.vao);
          gl.drawArrays(gl.TRIANGLES, 0, g.n);
        }
        gl.bindVertexArray(null);
      }

      /* 眼屏：顶点已在头的模型空间，uEyeMat = model × headBone 由场景合成。
       * 眼窝一次画完；虹膜、眼睑快门各按左右眼的矩阵画一次——每帧只换矩阵，
       * 顶点缓冲是静态的。 */
      if (this.eyeSocket && s.eyes) {
        const e = this.progE;
        gl.useProgram(e);
        gl.uniformMatrix4fv(this.u(e, 'uVP'), false, vp);
        gl.uniform3fv(this.u(e, 'uEye'), eye);
        gl.uniform2fv(this.u(e, 'uFog'), fog);
        gl.uniform2f(this.u(e, 'uCharL'), s.charLight?.[0] ?? 1, s.charLight?.[1] ?? 0);
        gl.uniformMatrix4fv(this.u(e, 'uEyeMat'), false, s.eyes.mat);
        gl.bindVertexArray(this.eyeSocket.vao);
        gl.drawArrays(gl.TRIANGLES, 0, this.eyeSocket.n);
        for (const side of s.eyes.sides) {
          gl.uniformMatrix4fv(this.u(e, 'uEyeMat'), false, side.iris);
          gl.bindVertexArray(this.eyeIris.vao);
          gl.drawArrays(gl.TRIANGLES, 0, this.eyeIris.n);
          if (side.blink > 0.002) {
            gl.uniformMatrix4fv(this.u(e, 'uEyeMat'), false, side.shutter);
            gl.bindVertexArray(this.eyeShutter.vao);
            gl.drawArrays(gl.TRIANGLES, 0, this.eyeShutter.n);
          }
        }
        gl.bindVertexArray(null);
      }
    }
  }

  dispose() {
    /* 只放引用：一张 canvas 的 WebGL2 上下文是单例，loseContext 会把共用它的下一个场景一起弄死 */
    this.gl = null;
    this.chunks = [];
  }
}

