/* 视频动作追踪的胶水层：视频 → 关键点 → poseTrack.buildTrack
 *
 * 推理用 MediaPipe Pose Landmarker（BlazePose 33 点）。任务包和模型都按需从 CDN 拉，
 * 不打进 bundle —— 一个 5 MB 的模型不该让「打开就是编辑器」变慢，而且不用的人
 * 一秒都不该为它付流量。
 *
 * 这一层刻意把「推理」做成可注入的（infer 参数），所以：
 *   - 真机走 MediaPipe
 *   - 无头测试可以塞一个假推理，把「抽帧 → 时间戳 → 轨道」这段链路单独验证
 */
//    GitHub@StarsailsClover
import { buildTrack } from './poseTrack.js';

/* 任务包和 WASM 都走 CDN 按需加载，不打进 bundle。两个源互为备份：
 * unpkg 国内走 Cloudflare，jsdelivr 有国内节点，谁先通谁上。
 * 只把「模型」本地化（public/models），因为 storage.googleapis.com 在国内基本不可达。 */
const SOURCES = [
  'https://unpkg.com/@mediapipe/tasks-vision@0.10.14',
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14',
];
import { tierById, modelRelPath } from './trackTiers.js';

/* 本地优先，缺了再走 CDN；两份模型都在 public/models 里 */
const modelLocal = (tier) => `${import.meta.env.BASE_URL}${modelRelPath(tier)}`;
const modelCdn = (tier) => tierById(tier).cdn;

let engine = null;
let engineKind = '';
let engineTier = '';

/** 加载 WASM + 模型。源→委托两层回退，任何一层失败都不该让功能整个不可用。
 *  tier 换档要重建：PoseLandmarker 的模型在 createFromOptions 里就固定了。 */
export async function loadEngine(tier = 'lite', onStatus = () => {}) {
  if (engine && engineTier === tier) return engine;
  if (engine && engineTier !== tier) {
    try { engine.close?.(); } catch { /* 关不掉就算了，GC 会收 */ }
    engine = null; engineKind = ''; engineTier = '';
  }
  let lastErr = null;

  for (const base of SOURCES) {
    const host = new URL(base).host;
    onStatus(`取 WASM…（${host}）`);

    let vision, fileset;
    try {
      vision = await import(/* @vite-ignore */ `${base}/vision_bundle.mjs`);
      fileset = await vision.FilesetResolver.forVisionTasks(`${base}/wasm`);
    } catch (e) {
      lastErr = e;
      continue;
    }

    onStatus(`取模型…（${host}·${tierById(tier).label}）`);
    const build = async (delegate, modelAssetPath) => vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: 'IMAGE',
      numPoses: 1,
      minPoseDetectionConfidence: 0.4,
      minPosePresenceConfidence: 0.4,
    });

    for (const model of [modelLocal(tier), modelCdn(tier)]) {
      for (const delegate of ['GPU', 'CPU']) {
        try {
          engine = await build(delegate, model);
          engineTier = tier;
          engineKind = `${delegate}·${tierById(tier).label}${model === modelLocal(tier) ? '' : '·模型CDN'}`;
          if (host.includes('jsdelivr')) engineKind += '·jsdelivr';
          return engine;
        } catch (e) {
          lastErr = e;
          onStatus(delegate === 'GPU' ? 'GPU 委托不可用，改 CPU…' : '换模型源…');
        }
      }
    }
  }
  throw lastErr || new Error('姿态模型加载失败');
}

export const engineName = () => engineKind;

/** 把 PoseLandmarker 包成 infer(canvas) → 关键点数组 */
export function mediaPipeInfer(det) {
  return (cv) => {
    const r = det.detect(cv);
    const norm = r?.landmarks?.[0];
    const wl = r?.worldLandmarks?.[0];
    if (!norm || !wl) return null;
    /* worldLandmarks 不带可见度，从归一化那份补过来 */
    return wl.map((p, i) => ({ x: p.x, y: p.y, z: p.z, visibility: norm[i]?.visibility ?? 1 }));
  };
}

/* ── 抽帧的两条路 ────────────────────────────────────────────────────────
 * seek：逐帧定位，比实时快一个量级，前提是视频有 seek 索引。
 * play：实时播放 + rAF 取样，只要解得开就能走，代价是要等真实时长。
 *
 * 选路不能看容器后缀 —— 同一个 .webm，编码器收尾有没有写 cue 决定它能不能
 * seek，MediaRecorder 录出来的那批基本没有。所以这里用「试一次，不回话就换路」，
 * 并且 seek 必须带超时：无索引的视频给 currentTime 赋值后 'seeked' 永不触发，
 * 没有超时就是整条链路静默卡死（无进度、无报错、也取消不了）。
 */
const SEEK_TIMEOUT = 2500;

/** t 是否落在某个可 seek 区间里。TimeRanges 是类数组但只能 start(i)/end(i) */
export function canSeek(video, t) {
  const sk = video.seekable;
  if (!sk || !sk.length) return false;
  for (let i = 0; i < sk.length; i++) {
    if (t >= sk.start(i) - 1e-3 && t <= sk.end(i) + 1e-3) return true;
  }
  return false;
}

/** seek 一次。true = 真到了；false = 超时/出错，当作没有索引 */
export function seekOnce(video, t, timeout = SEEK_TIMEOUT) {
  if (Math.abs(video.currentTime - t) < 1e-3 && video.readyState >= 2) return Promise.resolve(true);
  return new Promise((res) => {
    let settled = false;
    const fin = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeek);
      video.removeEventListener('error', onErr);
      res(ok);
    };
    const onSeek = () => fin(true);
    const onErr = () => fin(false);
    const timer = setTimeout(() => fin(false), timeout);
    video.addEventListener('seeked', onSeek);
    video.addEventListener('error', onErr);
    try { video.currentTime = t; } catch { fin(false); }
  });
}

/** MediaRecorder 出来的视频常常 duration = Infinity（头里没写时长）。
 *  办法是把 currentTime 甩到一个不可能的值，浏览器为了「定位」会去算总长，
 *  补上时长后发 durationchange，再回 0。拿不到就返回 0。 */
export async function probeDuration(video) {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
  const d = await new Promise((res) => {
    let settled = false;
    const fin = (v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('durationchange', onDur);
      res(v);
    };
    const onDur = () => { if (Number.isFinite(video.duration) && video.duration > 0) fin(video.duration); };
    const timer = setTimeout(() => fin(0), 3000);
    video.addEventListener('durationchange', onDur);
    try { video.currentTime = 1e101; } catch { fin(0); }
  });
  try { video.currentTime = 0; } catch { /* 无索引时这个赋值本来也不生效 */ }
  return d;
}

/* 快路：逐帧 seek。中途只要有一次 seek 不回话就整体放弃，返回 null 交给实时路 */
async function sampleSeek(video, { cv, ctx, infer, fps, dur, onProgress, signal }) {
  const n = Math.max(2, Math.round(dur * fps));
  const frames = [];
  for (let i = 0; i < n; i++) {
    checkAbort(signal);
    /* 最后一帧别顶到 duration 上：某些容器在片尾 seek 会卡在 'seeked' 前 */
    const t = +(((i / (n - 1)) * dur) * 0.999).toFixed(4);
    if (!(await seekOnce(video, t))) return null;
    ctx.drawImage(video, 0, 0, cv.width, cv.height);
    let lm = null;
    try { lm = infer(cv); } catch { lm = null; }
    frames.push({ t, landmarks: lm });
    onProgress?.((i + 1) / n, t);
  }
  return frames;
}

/* 慢路：实时播一遍，currentTime 走到采样点就抓一帧。
 * 播放是 1× 速度，所以 20 s 视频要 20 s —— 这是「能出结果」换来的代价。 */
async function sampleRealtime(video, { cv, ctx, infer, fps, dur, onProgress, signal }) {
  const n = Math.max(2, Math.round(dur * fps));
  const step = dur / (n - 1);
  const frames = [];
  checkAbort(signal);
  try { video.currentTime = 0; } catch { /* 忽略 */ }

  /* rVFC 在「新的一帧真的被显示」时回调，回调里拿到的 mediaTime 是这一帧的
   * 呈现时刻；rAF 只保证「下一帧要画了」，两者在解码跟不上时会差出好几帧。
   * 有就用，没有（Safari 老版本 / 非视频场景）退回 rAF。 */
  const useVfc = typeof video.requestVideoFrameCallback === 'function';

  const grab = (mediaTime) => {
    ctx.drawImage(video, 0, 0, cv.width, cv.height);
    let lm = null;
    try { lm = infer(cv); } catch { lm = null; }
    const t = +Math.min(typeof mediaTime === 'number' ? mediaTime : video.currentTime, dur).toFixed(4);
    frames.push({ t, landmarks: lm });
    onProgress?.(frames.length / n, t);
  };

  let abortedHere = false;
  await new Promise((res) => {
    let raf = 0;
    let vfc = 0;
    let done = false;
    let next = 0;
    const fin = () => {
      if (done) return;
      done = true;
      if (raf) cancelAnimationFrame(raf);
      if (vfc && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(vfc);
      video.removeEventListener('ended', fin);
      try { video.pause(); } catch { /* 忽略 */ }
      res();
    };
    const schedule = () => {
      if (useVfc) vfc = video.requestVideoFrameCallback((_, meta) => tick(meta));
      else raf = requestAnimationFrame(() => tick(null));
    };
    const tick = (meta) => {
      if (done) return;
      if (signal && signal.aborted) { abortedHere = true; fin(); return; }
      const t = meta && typeof meta.mediaTime === 'number' ? meta.mediaTime : video.currentTime;
      if (video.readyState >= 2 && t >= next - 1e-3) {
        grab(t);
        next += step;
      }
      if (frames.length >= n) { fin(); return; }
      schedule();
    };
    video.addEventListener('ended', fin);
    video.play().then(schedule).catch(fin);
  });
  if (abortedHere) throw aborted();
  return frames;
}

/**
 * 沿时间轴抽帧并逐帧推理
 * @param {HTMLVideoElement} video
 * @param {{fps?:number, maxSeconds?:number, width?:number, infer?:Function,
 *          mode?:'auto'|'seek'|'play', onStatus?:(s:string)=>void,
 *          onProgress?:(r:number,t:number)=>void}} opts
 *        mode 默认 auto：能 seek 就 seek，不行就实时。测试用来强制走某条路。
 * @returns {Promise<{frames:{t:number,landmarks:any[]}[], mode:'seek'|'play', dur:number}>}
 */
/* 取消：AbortSignal 一路传下去，采样循环每一帧看一眼。
 * 20 秒的实时抽帧意味着用户要盯着进度条等 20 秒，点错了也没法退 —— 这不行。 */
const aborted = () => {
  const e = new Error('已取消');
  e.name = 'AbortError';
  return e;
};
const checkAbort = (signal) => { if (signal && signal.aborted) throw aborted(); };

export async function sampleVideo(video, opts = {}) {
  const { fps = 12, maxSeconds = 20, width = 640, onProgress, onStatus, mode = 'auto', signal } = opts;
  const infer = opts.infer;
  if (!infer) throw new Error('sampleVideo 需要一个 infer(canvas) 函数');

  const vw = video.videoWidth || 640, vh = video.videoHeight || 360;
  const cv = document.createElement('canvas');
  cv.width = Math.min(width, vw);
  cv.height = Math.max(2, Math.round((cv.width * vh) / vw));
  const ctx = cv.getContext('2d', { alpha: false });

  const real = await probeDuration(video);
  const dur = Math.min(maxSeconds, real > 0 ? real : maxSeconds);
  const plan = { cv, ctx, infer, fps, dur, onProgress, signal };

  let frames = null;
  let used = 'play';
  if (mode !== 'play') {
    /* seekable 报的区间也可能骗人（区间有、索引没有），所以还要真等一次 seeked */
    if (mode === 'seek' || (canSeek(video, 0) && canSeek(video, dur * 0.5))) {
      frames = await sampleSeek(video, plan);
      if (frames) used = 'seek';
    }
    if (!frames && mode === 'auto') onStatus?.('这条视频没有 seek 索引，改实时抽帧…');
  }
  if (!frames) { frames = await sampleRealtime(video, plan); used = 'play'; }

  return { frames, mode: used, dur };
}

/**
 * 视频文件 → 轨道（一条龙）
 * @param {File|Blob} file
 * @param {{fps?:number, maxSeconds?:number, alpha?:number, mirror?:boolean,
 *          onStatus?:(s:string)=>void, onProgress?:(r:number,t:number)=>void,
 *          infer?:Function}} opts
 */
export async function trackVideo(file, opts = {}) {
  const { onStatus = () => {}, onProgress = () => {} } = opts;

  onStatus('读视频…');
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  /* Edge/Chromium 对不在文档里的 <video> 不一定派 loadeddata；
   * 藏到屏幕外挂进 DOM，抽完帧再移除。 */
  video.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
  document.body.appendChild(video);

  try {
    await new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('视频加载超时')), 30000);
      const ok = () => { clearTimeout(timer); res(); };
      video.onloadeddata = ok;
      video.oncanplay = ok;
      video.onerror = () => { clearTimeout(timer); rej(new Error('视频解不开（浏览器不认这个编码？）')); };
      video.load();
    });

    let infer = opts.infer;
    if (!infer) {
      const det = await loadEngine(opts.tier || 'lite', onStatus);
      infer = mediaPipeInfer(det);
    }
    checkAbort(opts.signal);

    onStatus('抽帧推理…');
    const { frames, mode, dur } = await sampleVideo(video, {
      fps: opts.fps ?? 12,
      maxSeconds: opts.maxSeconds ?? 20,
      infer,
      mode: opts.mode,
      signal: opts.signal,
      onStatus,
      onProgress: (r, t) => onProgress(r, t),
    });
    checkAbort(opts.signal);

    onStatus('合成轨道…');
    /* 轨道固定 20 fps：和时间轴关键帧的吸附网格（0.05 s）对齐。
     * opts.fps 只管抽帧密不密，和轨道帧率是两件事。 */
    const out = buildTrack(frames, {
      fps: opts.keyFps ?? 20,
      alpha: opts.alpha ?? 0.4,
      mirror: opts.mirror,
      name: opts.name,
    });
    out.report.engine = engineKind || 'injected';
    /* 抽帧走的是哪条路要记下来：20 s 的视频「秒出」和「等 20 s」是两回事，
     * 出问题时第一件事就是问这个 */
    out.report.sample = mode;
    out.report.duration = +dur.toFixed(2);
    return out;
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    video.load();
    video.remove();
  }
}
