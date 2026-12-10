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
const MODEL_LOCAL = `${import.meta.env.BASE_URL}models/pose_landmarker_lite.task`;
const MODEL_CDN = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let engine = null;
let engineKind = '';

/** 加载 WASM + 模型。源→委托两层回退，任何一层失败都不该让功能整个不可用。 */
export async function loadEngine(onStatus = () => {}) {
  if (engine) return engine;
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

    onStatus(`取模型…（${host}）`);
    const build = async (delegate, modelAssetPath) => vision.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: 'IMAGE',
      numPoses: 1,
      minPoseDetectionConfidence: 0.4,
      minPosePresenceConfidence: 0.4,
    });

    for (const model of [MODEL_LOCAL, MODEL_CDN]) {
      for (const delegate of ['GPU', 'CPU']) {
        try {
          engine = await build(delegate, model);
          engineKind = `${delegate}${model === MODEL_LOCAL ? '' : '·模型CDN'}`;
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

function seek(video, t) {
  return new Promise((res) => {
    if (Math.abs(video.currentTime - t) < 1e-3 && video.readyState >= 2) return res();
    const done = () => { video.removeEventListener('seeked', done); res(); };
    video.addEventListener('seeked', done);
    video.currentTime = t;
  });
}

/**
 * 沿时间轴抽帧并逐帧推理
 * @param {HTMLVideoElement} video
 * @param {{fps?:number, maxSeconds?:number, width?:number, infer?:Function,
 *          onProgress?:(r:number,t:number)=>void}} opts
 * @returns {Promise<{t:number, landmarks:any[]}[]>}
 */
export async function sampleVideo(video, opts = {}) {
  const { fps = 12, maxSeconds = 20, width = 640, onProgress } = opts;
  const infer = opts.infer;
  if (!infer) throw new Error('sampleVideo 需要一个 infer(canvas) 函数');

  const vw = video.videoWidth || 640, vh = video.videoHeight || 360;
  const cv = document.createElement('canvas');
  cv.width = Math.min(width, vw);
  cv.height = Math.max(2, Math.round((cv.width * vh) / vw));
  const ctx = cv.getContext('2d', { alpha: false });

  const dur = Math.min(maxSeconds, Number.isFinite(video.duration) ? video.duration : maxSeconds);
  const n = Math.max(2, Math.round(dur * fps));
  const frames = [];
  for (let i = 0; i < n; i++) {
    /* 最后一帧别顶到 duration 上：某些容器在片尾 seek 会卡在 'seeked' 前 */
    const t = +(((i / (n - 1)) * dur) * 0.999).toFixed(4);
    await seek(video, t);
    ctx.drawImage(video, 0, 0, cv.width, cv.height);
    let lm = null;
    try { lm = infer(cv); } catch { lm = null; }
    frames.push({ t, landmarks: lm });
    onProgress?.((i + 1) / n, t);
  }
  return frames;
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

  try {
    await new Promise((res, rej) => {
      video.onloadeddata = res;
      video.onerror = () => rej(new Error('视频解不开（浏览器不认这个编码？）'));
      setTimeout(() => rej(new Error('视频加载超时')), 30000);
    });

    let infer = opts.infer;
    if (!infer) {
      const det = await loadEngine(onStatus);
      infer = mediaPipeInfer(det);
    }

    onStatus('抽帧推理…');
    const frames = await sampleVideo(video, {
      fps: opts.fps ?? 12,
      maxSeconds: opts.maxSeconds ?? 20,
      infer,
      onProgress: (r, t) => onProgress(r, t),
    });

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
    out.report.duration = +(video.duration || 0).toFixed(2);
    return out;
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    video.load();
  }
}
