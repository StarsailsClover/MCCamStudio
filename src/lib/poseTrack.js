/* 视频动作追踪：把姿态关键点变成六骨轨道
 *
 * 这一层不认识视频、不认识 MediaPipe —— 只吃「每帧一组关键点」，吐 mccam-track/1。
 * 模型推理在 videoTrack.js 里，可以换（MediaPipe / MoveNet / 手点），这一层不用动，
 * 所以它能被合成关键点完整单测掉。
 *
 * 关键点索引沿用 MediaPipe Pose（BlazePose 33 点）；别的模型只要转成同一套索引即可。
 */
//    GitHub@StarsailsClover
import { eulerFromM3 } from './bvh.js';

/* BlazePose 的 33 个点里我们用得到的那些 */
export const LM = {
  nose: 0,
  lshoulder: 11, rshoulder: 12,
  lelbow: 13, relbow: 14,
  lwrist: 15, rwrist: 16,
  lhip: 23, rhip: 24,
  lknee: 25, rknee: 26,
  lankle: 27, rankle: 28,
};
export const LM_COUNT = 33;

/* ---------- 3x3（列主序，和 mat4.js / bvh.js 同一套） ---------- */
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function mul3(a, b) {
  const o = new Array(9);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
    o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
  }
  return o;
}
const inv3 = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** 把单位向量 a 转到 b 的最小旋转（列主序 3x3） */
export function rotBetween(a, b) {
  const d = clamp(dot(a, b), -1, 1);
  if (d > 0.99999) return I3.slice();
  let ax = cross(a, b);
  let w = 1 + d;
  if (d < -0.99999) {
    /* 正反平行：任取一条与 a 垂直的轴转 180° */
    const t = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    ax = cross(a, t);
    w = 0;
  }
  const l = Math.hypot(ax[0], ax[1], ax[2], w) || 1;
  const x = ax[0] / l, y = ax[1] / l, z = ax[2] / l, q = w / l;
  /* 四元数 → 旋转矩阵，列主序 */
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * q), 2 * (x * z - y * q),
    2 * (x * y - z * q), 1 - 2 * (x * x + z * z), 2 * (y * z + x * q),
    2 * (x * z + y * q), 2 * (y * z - x * q), 1 - 2 * (x * x + y * y),
  ];
}

/**
 * 关键点 → 模型空间坐标。
 *
 * BlazePose 的世界坐标：原点在髋中心，单位米，**y 向下**，z 越小越靠近相机。
 * MC 模型：y 向上、+z 是脸朝的方向。
 * 人正对镜头时两边左右是一致的（人的右臂在画面左侧 = 模型 -x），所以默认不镜像。
 */
function toModel(lm, mirror) {
  const s = mirror ? -1 : 1;
  const out = new Array(LM_COUNT);
  for (let i = 0; i < LM_COUNT; i++) {
    const p = lm[i] || { x: 0, y: 0, z: 0 };
    out[i] = [p.x * s, -p.y, -p.z];
  }
  return out;
}

/**
 * 单帧 → 六骨欧拉 + 屈肘屈膝。返回 null 表示这一帧不可用。
 *
 * 注意：这里**不产出上下起伏**。BlazePose 的世界坐标原点就在髋中心，人蹲下去
 * 髋还是 (0,0,0)，绝对位移在这套坐标里根本不存在；硬用归一化坐标推会被相机
 * 移动带跑，比不做更糟。升降留给用户在时间轴上自己加 ty。
 */
export function poseFromLandmarks(lm, opts = {}) {
  const { minVis = 0.25, mirror = false } = opts;
  if (!Array.isArray(lm) || lm.length < LM_COUNT) return null;
  const vis = (i) => (lm[i] && lm[i].visibility !== undefined ? lm[i].visibility : 1);
  if ([LM.lshoulder, LM.rshoulder, LM.lhip, LM.rhip].some((i) => vis(i) < minVis)) return null;

  const P = toModel(lm, mirror);
  const sh = mid(P[LM.lshoulder], P[LM.rshoulder]);
  const hip = mid(P[LM.lhip], P[LM.rhip]);
  const up = norm(sub(sh, hip));
  /* 人躺平 / 翻滚的时候「把竖直的躯干转到躺平」会让角色整体倒下，
   * 六骨刚体做不出这个姿态，直接丢帧比出一个畸形姿势好 */
  if (!Number.isFinite(up[0]) || Math.abs(up[1]) < 0.15) return null;

  const body = rotBetween([0, 1, 0], up);
  const bodyInv = inv3(body);

  const pose = {};
  const bend = {};
  const put = (bone, m) => {
    const [rx, ry, rz] = eulerFromM3(m);
    const o = {};
    if (Math.abs(rx) > 2e-3) o.rx = +rx.toFixed(4);
    if (Math.abs(ry) > 2e-3) o.ry = +ry.toFixed(4);
    if (Math.abs(rz) > 2e-3) o.rz = +rz.toFixed(4);
    if (Object.keys(o).length) pose[bone] = o;
  };

  put('body', body);

  /* 头：肩中心 → 鼻尖，去掉躯干那部分之后才是脖子自己的转角 */
  if (vis(LM.nose) >= minVis) {
    const headDir = norm(sub(P[LM.nose], sh));
    if (Math.abs(headDir[1]) > 0.2) put('head', mul3(bodyInv, rotBetween([0, 1, 0], headDir)));
  }

  /* 四肢：上段方向定旋转，两段夹角定 bend。
   * 手臂挂躯干，所以要先乘回 bodyInv；腿挂根，直接用。 */
  const limb = (bone, a, b, c, parentInv, defaultSign) => {
    if (vis(a) < minVis || vis(b) < minVis) return;
    const upper = norm(sub(P[b], P[a]));
    let m = rotBetween([0, -1, 0], upper);
    if (parentInv) m = mul3(parentInv, m);
    put(bone, m);

    if (c === undefined || vis(c) < minVis) return;
    const fore = norm(sub(P[c], P[b]));
    const ang = Math.acos(clamp(dot(upper, fore), -1, 1));
    if (ang < 0.02) return;
    /* 弯曲朝向决定正负：bend > 0 是向后折（膝），< 0 是向前折（肘）。
     * 侧向弯曲时 z 分量接近 0，符号会乱跳，这时退回按解剖学的默认方向。 */
    const perp = sub(fore, [upper[0] * dot(fore, upper), upper[1] * dot(fore, upper), upper[2] * dot(fore, upper)]);
    const pl = Math.hypot(perp[0], perp[1], perp[2]);
    const sign = pl > 0.15 && Math.abs(perp[2]) > pl * 0.2 ? -Math.sign(perp[2]) : defaultSign;
    bend[bone] = +(Math.min(2.0, ang) * sign).toFixed(4);
  };

  limb('rarm', LM.rshoulder, LM.relbow, LM.rwrist, bodyInv, -1);
  limb('larm', LM.lshoulder, LM.lelbow, LM.lwrist, bodyInv, -1);
  limb('rleg', LM.rhip, LM.rknee, LM.rankle, null, 1);
  limb('lleg', LM.lhip, LM.lknee, LM.lankle, null, 1);

  return { pose, bend };
}

const CHANNELS = ['rx', 'ry', 'rz', 'ty', 'bend'];

/** 一阶低通：逐帧检测的抖动靠它压住。alpha 越小越稳、也越迟钝。 */
function smooth(seq, alpha) {
  let prev = null;
  return seq.map((v) => {
    if (!v) return prev ? JSON.parse(JSON.stringify(prev)) : null;  /* 丢帧保持上一帧，比跳回零自然 */
    const base = prev || v;
    const o = {};
    for (const bone of new Set([...Object.keys(base), ...Object.keys(v)])) {
      const a = base[bone] || {};
      const b = v[bone] || {};
      o[bone] = {};
      for (const ch of CHANNELS) {
        const target = b[ch] ?? a[ch];
        if (target === undefined) continue;
        /* 上一帧没有这个通道 = 那时它是 0，从 0 平滑上来；
         * 不能回落到 target，否则新出现的通道第一帧就跳到位，低通等于没做 */
        const from = a[ch] ?? 0;
        const val = prev ? from + (target - from) * alpha : target;
        if (Math.abs(val) > 2e-3) o[bone][ch] = +val.toFixed(4);
      }
      if (!Object.keys(o[bone]).length) delete o[bone];
    }
    prev = o;
    return JSON.parse(JSON.stringify(o));
  });
}

/**
 * 整段关键点 → 轨道
 * @param {{t:number, landmarks:any[]}[]} frames
 * @param {{fps?:number, alpha?:number, mirror?:boolean, minVis?:number,
 *          maxSeconds?:number, name?:string}} opts
 */
export function buildTrack(frames, opts = {}) {
  const fps = opts.fps || 20;
  const alpha = opts.alpha ?? 0.4;
  const maxSeconds = opts.maxSeconds || 30;
  if (!frames || !frames.length) return { track: null, report: { error: '没有帧' } };

  const poses = [];
  const bends = [];
  let dropped = 0;
  for (const f of frames) {
    const r = poseFromLandmarks(f.landmarks, opts);
    if (!r) dropped++;
    poses.push(r ? r.pose : null);
    bends.push(r && Object.keys(r.bend).length ? r.bend : null);
  }
  if (dropped === frames.length) return { track: null, report: { error: '没有一帧能认出躯干', dropped } };

  const sm = smooth(poses, alpha);
  const smBend = smooth(bends, alpha);

  const last = frames[frames.length - 1].t;
  const dur = Math.min(maxSeconds, last > 0 ? last : frames.length / fps);
  const n = Math.max(2, Math.round(dur * fps));
  const keys = [];
  for (let i = 0; i < n; i++) {
    const t = +(i / fps).toFixed(3);
    /* 最近邻采样：源帧本身已经是低通过的，再插值只会把姿态糊成一团 */
    const src = Math.min(frames.length - 1, Math.round((t / (dur || 1)) * (frames.length - 1)));
    const pose = JSON.parse(JSON.stringify(sm[src] || {}));
    const b = smBend[src];
    if (b) for (const [bone, v] of Object.entries(b)) pose[bone] = { ...(pose[bone] || {}), ...v };
    keys.push({ t, pose, face: {} });
  }

  return {
    track: {
      id: 'custom',
      builtin: false,
      name: opts.name || '视频追踪',
      duration: keys[keys.length - 1].t || 1,
      loop: false,
      keys,
    },
    report: { keys: keys.length, srcFrames: frames.length, dropped, fps, alpha },
  };
}
