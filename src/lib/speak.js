/* 说话 = 上下点头，不是嘴形
 *
 * 这是 MC 动画圈的通行做法（Blockbuster / 后续那一代工具的用户群，B 站教程里
 * 月影那条 1:50 讲的就是它）：MC 的脸只有 8×8，嘴再怎么画也只能表达两三个
 * 状态；而「说话」真正在视觉上成立的是**节奏**——每个音节点一下头，幅度错落，
 * 逗号处停一拍。观众读到的不是嘴在动，是「他在讲话」。
 *
 * 所以这里做的是一个**可叠加的点头层**，和 idle 呼吸同一条路子：
 * 不写轨道也能预览（勾一下就能看见），想进成片再一键烘成关键帧。
 *
 * 三条设计约束：
 * ① 确定性：同一个 t 永远同一个值。动画工具里任何抖动都必须可复现，
 *    否则预览和导出对不上，而且测试也没法写。
 * ② 幅度错落：一直用同一个幅度点头像啄米。形状是半波（只往下点、回到基准），
 *    所以均值是**小幅偏下**（约 0.35·amount，说话时头自然微微低着）——
 *    不是零，但也不该大到把姿态顶偏，测试卡了这个上界。
 * ③ 音节之间有停顿：真实说话有逗号。全是音节会变成机械打点。
 */
const TAU = Math.PI * 2;

/* 整数哈希 → [0,1)。用位运算压一压，不需要密码学强度，只要同一个 i 稳定 */
function hash(i, seed = 0) {
  let x = (i | 0) * 374761393 + (seed | 0) * 668265263;
  x = (x ^ (x >>> 13)) * 1274126177;
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}

/**
 * t 秒时的点头俯仰角（弧度，正 = 低头）。
 *
 * @param {number} t
 * @param {{rate?:number, amount?:number, seed?:number, pause?:number}} o
 *   rate   每秒音节数（普通话一般 3.5~5）
 *   amount 最大点头幅度（弧度）；0.1 ≈ 5.7°
 *   pause  每个音节被判成「停顿」的概率（0~1）
 */
export function speakPitch(t, o = {}) {
  const rate = Math.max(0.5, o.rate ?? 4.2);
  const amount = Math.max(0, o.amount ?? 0.1);
  const seed = o.seed ?? 1;
  const pause = Math.min(0.6, Math.max(0, o.pause ?? 0.18));
  if (amount <= 0) return 0;

  const u = t * rate;
  const k = Math.floor(u);
  const ph = u - k;

  /* 每个音节一个幅度，**不跨音节插值**。跨音节平滑看着更顺，但会把停顿抹掉：
   * 音节中点的幅度会变成「自己 + 下一个」的平均，停顿的音节也能拿到半幅。
   * 而音节边界上 sin(π·ph) 本来就是 0，所以幅度突变在值上是看不见的，
   * 只有导数变化 —— 那正是「一顿一顿」的听感。 */
  const ampAt = (i) => {
    const a = hash(i, seed), b = hash(i, seed + 91);
    if (b < pause) return 0;                       /* 停顿：这个音节不点 */
    return amount * (0.35 + 0.65 * a);             /* 0.35~1 倍幅度 */
  };

  /* 点头的形状：一个音节里「下去再回来」，sin(π·ph) 正好是半波 */
  const nod = Math.sin(Math.PI * ph);
  const amp = ampAt(k);

  /* 一点点头部横向漂移，纯俯仰会像节拍器（幅度只有俯仰的 1/4） */
  return amp * nod;
}

/** 横摆分量：单独给，方便调用方决定要不要用 */
export function speakYaw(t, o = {}) {
  const amount = Math.max(0, o.amount ?? 0.1);
  return amount * 0.25 * Math.sin(TAU * 0.37 * t + 0.7);
}

/**
 * 把点头烘进轨道：按 fps 采样整条姿势，head.rx 加上说话分量。
 *
 * **这是整条轨道的重采样**（每个采样点都是一帧完整姿势），不是只插 head 通道——
 * 关键帧里姿势是一个整体，拆开写会让别的骨在采样点之间和原轨对不上。
 * 20 fps 是这条流水线里默认的吸附网格，和视频追踪、拖动同一套。
 *
 * 提示：在已经烘过的轨道上再烘一次会**叠两层**点头（第二次的基准里已经含第一次）。
 * 这是烘焙的本性，UI 上要说清楚。
 */
export function bakeSpeak(track, evaluateTrack, o = {}) {
  const fps = Math.max(5, Math.min(60, o.fps ?? 20));
  /* 点头的来处可换：默认是节拍合成，也可以是「语音切出来的音节」（voice.js）。
   * 传函数而不是传一个 mode 字符串，是因为调用方还要决定幅度、来源等参数 */
  const pitch = typeof o.pitch === 'function' ? o.pitch : (t) => speakPitch(t, o);
  const dur = +track.duration || 1;
  const n = Math.max(2, Math.round(dur * fps) + 1);
  const keys = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(dur, i / fps);
    const ev = evaluateTrack(track, t);
    const pose = {};
    for (const [bone, ch] of Object.entries(ev.pose || {})) {
      pose[bone] = { ...ch };
    }
    const head = pose.head || (pose.head = {});
    head.rx = (head.rx || 0) + pitch(t);
    const face = ev.face ? { ...ev.face } : undefined;
    keys.push(face && Object.keys(face).length ? { t, pose, face } : { t, pose });
  }
  return {
    ...track,
    keys,
    /* 采样点之间都是线性段，逐帧看不出差别；但保留用户原来的 loop / name */
    baked: { kind: 'speak', rate: o.rate ?? 4.2, amount: o.amount ?? 0.1, seed: o.seed ?? 1, fps, source: o.source || 'beat' },
  };
}
