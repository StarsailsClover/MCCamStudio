/* MCCS 眼层适配器：几何全部由 TNPmeme 原实现生成，这里只做贴图/骨索引适配。
 *
 * 真正复用的部分（见 ./tnpLid.js，逐函数搬自 TNPmeme/src/lib/lid.js）：
 *   eyesOf / autoLid / autoLash / lidQuads / irisQuads / irisOffsets
 * 也就是说「眼皮从哪一行压到哪一行」「虹膜在眼眶里怎么偏」「两眼间距锁定」
 * 这些核心公式不再由 MCCS 自己写一遍。
 *
 * MCCS 与 TNPmeme 的差异只在渲染管线：
 *   - TNPmeme 的虹膜/睫毛各自有独立小贴图，UV 是 0..1 的面板坐标；
 *     MCCS 把眼白/虹膜/眼皮都画进同一张 64×64 decal，所以这里把
 *     tnpLid 输出的 UV 重映射到原皮肤 atlas，并把 z / 骨索引换成 MCCS 的层级。
 *   - 眼白是 MCCS 的三层结构新增的最底层，TNPmeme 没有单独 quad。
 */
import { BONE_INDEX } from './charGeom.js';
import { eyesOf, autoLid, autoLash, lidQuads, irisQuads } from './tnpLid.js';

const S = 64;
const HEAD = BONE_INDEX.head;
const SHADE = 0.8;
/* 虹膜/眼皮/睫毛三层：全部在头壳内部（脸面 4，头发外壳 4.52），
 * 所以刘海/头发会真实遮挡眼皮。眼白不再单独成层——它在皮肤底图里。 */
const Z_IRIS = 4.440;
const Z_LID = 4.450;
const Z_LASH = 4.460;
/* 皮肤贴图 (0,0) 这一格被写成眼皮色；眼皮 quad 都采样它。 */
export const LID_U = 0.5 / S;
export const LID_V = 0.5 / S;
const INSET = 0.06 / S;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* 虹膜不再从皮肤原列采样：TNPmeme 的角色用的是独立 iris 贴图
 * （makeIrisTexture），不是被 eraseIris 过的脸皮。MCCS 没有第二张纹理，
 * 就把 decal 的 x=4 起留成 iris 像素块：左眼在 4..4+w-1，右眼紧接着。
 * 这样皮肤底图可以安全地擦成眼白，不会把虹膜也擦掉。 */
const IRIS_U0 = 4 / S;
function remapIris(raw, eyes, iris, opts) {
  const out = new Float32Array(raw.length);
  const irisW = Math.max(1, iris.w || 1);
  const leftU0 = IRIS_U0;
  const leftU1 = (4 + irisW) / S;
  const rightU0 = (4 + irisW) / S;
  const rightU1 = (4 + irisW * 2) / S;
  const mirror = opts.irisMode === 'mirror';
  const dark = clamp(Number(opts.irisDark) || 0, 0, 1);
  const shade = SHADE * (1 - 0.45 * dark);
  for (let i = 0; i < raw.length; i += 8) {
    const side = i < 6 * 8 ? 0 : 1;
    const t = side === 0 ? raw[i + 3] / 0.5 : (raw[i + 3] - 0.5) / 0.5;
    const u0 = side === 0 ? leftU0 : mirror ? leftU0 : rightU0;
    const u1 = side === 0 ? leftU1 : mirror ? leftU1 : rightU1;
    out[i] = raw[i];
    out[i + 1] = raw[i + 1];
    out[i + 2] = Z_IRIS;
    out[i + 3] = t < 0.5 ? u0 + INSET : u1 - INSET;
    out[i + 4] = raw[i + 4] < 0.5
      ? INSET
      : iris.h / S - INSET;
    out[i + 5] = shade;
    out[i + 6] = HEAD;
    out[i + 7] = 0;
  }
  return out;
}

/* 眼皮：几何来自 lidQuads，UV 换成 decal 的 (0,0) 眼皮色。 */
function remapLid(raw) {
  const out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 8) {
    out[i] = raw[i];
    out[i + 1] = raw[i + 1];
    out[i + 2] = Z_LID;
    out[i + 3] = LID_U;
    out[i + 4] = LID_V;
    out[i + 5] = SHADE;
    out[i + 6] = HEAD;
    out[i + 7] = 0;
  }
  return out;
}

/* 睫毛：UV 换成原皮肤睫毛行；睁眼的那只眼不重复画（底图已有原睫毛）。 */
function remapLash(raw, eyes, lash, pL, pR) {
  const eyeW = eyes[0].w;
  const out = [];
  for (let i = 0; i < raw.length; i += 8) {
    const side = i < 6 * 8 ? 0 : 1;
    const open = side === 0 ? pL : pR;
    if (open <= 0.001) continue;
    const e = eyes[side];
    const u = side === 0 ? raw[i + 3] / 0.5 : (raw[i + 3] - 0.5) / 0.5;
    out.push(
      raw[i], raw[i + 1], Z_LASH,
      u < 0.5 ? (e.x + 0.06) / S : (e.x + eyeW - 0.06) / S,
      (lash.y + 0.5) / S,
      SHADE, HEAD, 0,
    );
  }
  return new Float32Array(out);
}

/**
 * 生成一帧的眼睛层几何。
 * @param {object} rig   createFaceRig 的产物
 * @param {{x:number,y:number,L?:object,R?:object}|null} gaze
 * @param {number} blinkL
 * @param {number} blinkR
 * @param {{mode?:'brow'|'merged', irisMode?:'skin'|'mirror', irisDark?:number,
 *          irisAlign?:number, irisLock?:boolean, irisGap?:number}} opts
 * @returns {Float32Array}
 */
export function buildFaceLayers(rig, gaze, blinkL = 0, blinkR = 0, opts = {}) {
  if (!rig) return new Float32Array(0);
  const g = gaze || { x: 0, y: 0 };
  const eyeRect = rig.eye || { x: 8, y: rig.iris.y, w: 8, h: rig.iris.h };
  const eyes = eyesOf(eyeRect, rig.iris);
  const irisW = Math.max(1, rig.iris.w || 1);
  const eyeW = eyes[0].w;
  const room = Math.max(1e-6, eyeW - irisW);
  const dxL = clamp((g.x || 0) + (g.L?.x || 0), -0.5, 0.5);
  const dxR = clamp((g.x || 0) + (g.R?.x || 0), -0.5, 0.5);
  const dyL = clamp(((g.y || 0) + (g.L?.y || 0)) * 0.5, -0.275, 0.275);
  const dyR = clamp(((g.y || 0) + (g.R?.y || 0)) * 0.5, -0.275, 0.275);
  const avgDx = (dxL + dxR) / 2;
  const avgDy = (dyL + dyR) / 2;
  const align = clamp(Number(opts.irisAlign) || 0, -0.5, 0.5);
  const pCommon = 0.5 + (avgDx + align) / room;
  const qCommon = 0.5 + avgDy / 0.55;
  const gap = opts.irisLock === false ? clamp(Number(opts.irisGap) || 0, 0, 2) : 0;
  const pL = clamp(blinkL, 0, 1);
  const pR = clamp(blinkR, 0, 1);

  const out = [];
  /* 眼白在皮肤底图里：createFaceRig 已把虹膜列换成 sampleSclera，
   * 和 TNPmeme 的 eraseIris 一样。这里不再生成独立的眼白 quad。 */

  /* 虹膜：TNPmeme 的 irisQuads 生成基础几何，再叠加 MCCS 的单眼偏移 / UV。 */
  const rawIris = irisQuads(eyes, rig.iris, pCommon, qCommon, 0, 0.55,
    opts.irisLock !== false, gap);
  for (let i = 0; i < rawIris.length; i += 8) {
    const side = i < 6 * 8 ? 0 : 1;
    rawIris[i] += side === 0 ? dxL - avgDx : dxR - avgDx;
    rawIris[i + 1] += side === 0 ? dyL - avgDy : dyR - avgDy;
  }
  out.push(...remapIris(rawIris, eyes, rig.iris, opts));

  /* TNPmeme 的角色脸只叠「真实虹膜像素 + 独立眼白」，不在脸上另画瞳孔/高光；
   * 瞳孔/高光是眼珠解剖模型 eyepair.js/eyeModel.js 的东西。这里保持同构。 */

  /* 眼皮 / 睫毛：从 TNPmeme 的 lidQuads 直接取几何。 */
  const lidColor = rig.lid || autoLid(rig.base, eyeRect);
  const lash = autoLash(rig.base, eyes, lidColor);
  const q = lidQuads(eyes, pL, pR, lash, 0, opts.mode === 'merged' ? 'merged' : 'brow');
  out.push(...remapLid(q.lid));
  out.push(...remapLash(q.lash, eyes, lash, pL, pR));

  return new Float32Array(out);
}
