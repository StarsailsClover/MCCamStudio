/* 页内 H.264 编码：VideoFrame(canvas) → VideoEncoder → mp4-muxer
 * WebGPU 画布的呈现是在任务结束后，VideoFrame 直接吃它可能拿到旧帧，
 * 所以 WebGPU 后端会先 blit 到一张 2D canvas 再进编码器
 */
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

/* H.264 级别：MaxFS（一帧最多多少宏块）、MaxMBPS（每秒最多多少宏块）。
 * 级别不对不是「画质差一点」，是编码器直接拒绝 —— 1280×960 在 60 fps 下
 * 每秒 288000 宏块，超过 4.0 的 245760，必须上 4.2。
 * key 是 level_idc 的十六进制，直接拼进 codec 串。 */
export const LEVELS = [
  ['1f', 3600, 108000],    /* 3.1 */
  ['28', 8192, 245760],    /* 4.0 */
  ['2a', 8704, 522240],    /* 4.2 */
  ['32', 22080, 589824],   /* 5.0 */
  ['33', 36864, 983040],   /* 5.1 */
  ['34', 36864, 2073600],  /* 5.2 */
];

/** 按分辨率与帧率挑一个能用的 codec 串。大画面用 High，小画面用 Baseline（兼容老机器） */
export function pickCodec(W, H, fps = 30) {
  const mb = Math.ceil(W / 16) * Math.ceil(H / 16);
  const rate = mb * Math.max(1, fps);
  const lv = LEVELS.find(([, fs, mbs]) => mb <= fs && rate <= mbs) || LEVELS[LEVELS.length - 1];
  const profile = W * H > 921600 ? '6400' : '4200';
  return `avc1.${profile}${lv[0]}`;
}

/* signal 在每一帧检查一次：8 秒 / 30 fps 是 240 帧，一帧几十毫秒，
 * 点「取消」之后最多再等一帧。中止时关掉编码器再抛，别把硬件编码单元漏在那儿。 */
export async function encodeCanvas(canvas, { draw, seconds = 8, fps = 30, bitrate = 6e6, onProgress, blit = false, signal }) {
  /* 先看信号再碰编码器：已经取消的导出不该去申请硬件编码单元 */
  if (signal && signal.aborted) {
    const e = new Error('已取消导出');
    e.name = 'AbortError';
    throw e;
  }
  const W = canvas.width, H = canvas.height;
  const frames = Math.round(seconds * fps);
  const codec = pickCodec(W, H, fps);
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });

  let src = canvas, blitCtx = null, captureBlob = false;
  if (blit) {
    src = document.createElement('canvas');
    src.width = W; src.height = H;
    blitCtx = src.getContext('2d', { alpha: false });
    /* WebGPU 画布的 drawImage / createImageBitmap / VideoFrame 在部分 Chromium
     * （含当前 Edge 159 无头）里拿到全黑，toDataURL / toBlob 却是正常画面。
     * 先探一次：直接 drawImage 全黑、而 PNG 有内容，就走 toBlob → ImageBitmap。
     * 只在探测命中时付这个代价，正常浏览器仍然是零拷贝的 drawImage。 */
    const probe = document.createElement('canvas');
    probe.width = 32; probe.height = 24;
    const pc = probe.getContext('2d', { alpha: false, willReadFrequently: true });
    pc.drawImage(canvas, 0, 0, 32, 24);
    const pd = pc.getImageData(0, 0, 32, 24).data;
    let psum = 0;
    for (let i = 0; i < pd.length; i += 4) psum += pd[i] + pd[i + 1] + pd[i + 2];
    captureBlob = psum === 0 && canvas.toDataURL().length > 4096;
  }

  /* 先问一句「这个配置支持吗」。不支持就立刻抛：`configure` 失败时 Chrome
   * 不会让 `encode` 报错，而是让 `flush()` 永远不 resolve —— 表现是导出的
   * 进度条停在 0、按钮永远灰着，看起来像卡死（无头环境里实测就是这样）。 */
  if (typeof VideoEncoder === 'undefined') throw new Error('这个浏览器没有 WebCodecs，导不了 MP4（需要 Chrome/Edge 94+）');
  let sup = null;
  try { sup = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate, framerate: fps }); } catch { sup = null; }
  if (!sup || !sup.supported) throw new Error(`这个浏览器不支持 ${codec} 编码（${W}×${H}）`);

  let err = null;
  const enc = new VideoEncoder({
    output: (c, m) => muxer.addVideoChunk(c, m),
    error: (e) => { err = e; },
  });
  enc.configure({ codec, width: W, height: H, bitrate, framerate: fps });

  const t0 = performance.now();
  const stop = () => {
    try { enc.close(); } catch { /* 已经关了 */ }
    const e = new Error('已取消导出');
    e.name = 'AbortError';
    return e;
  };
  for (let i = 0; i < frames; i++) {
    if (signal && signal.aborted) throw stop();
    draw(i / fps);
    if (blitCtx) {
      if (captureBlob) {
        const png = await new Promise((r) => canvas.toBlob(r, 'image/png'));
        if (!png) throw new Error('WebGPU 画布 toBlob 失败，无法导出');
        const bmp = await createImageBitmap(png);
        blitCtx.drawImage(bmp, 0, 0);
        bmp.close();
      } else {
        blitCtx.drawImage(canvas, 0, 0);
      }
    }
    const vf = new VideoFrame(src, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
    /* 关键帧按「每秒一个」而不是每 60 帧：60 fps 导出时后者是两秒一个，
     * 拖进度条会明显感觉到回退变糊 */
    enc.encode(vf, { keyFrame: i % Math.max(1, Math.round(fps)) === 0 });
    vf.close();
    if (err) throw err;
// GitHub@StarsailsClover
    if (enc.encodeQueueSize > 10) await new Promise((r) => setTimeout(r, 0));
    if (onProgress && i % 10 === 0) onProgress(i / frames);
  }
  if (signal && signal.aborted) throw stop();
  await enc.flush();
  enc.close();
  muxer.finalize();
  const blob = new Blob([target.buffer], { type: 'video/mp4' });
  return { blob, ms: performance.now() - t0, frames };
}
