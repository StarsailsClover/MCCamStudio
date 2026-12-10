/* 页内 H.264 编码：VideoFrame(canvas) → VideoEncoder → mp4-muxer
 * WebGPU 画布的呈现是在任务结束后，VideoFrame 直接吃它可能拿到旧帧，
 * 所以 WebGPU 后端会先 blit 到一张 2D canvas 再进编码器
 */
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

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
  const codec = W * H > 921600 ? 'avc1.640028' : 'avc1.42001f';
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });

  let src = canvas, blitCtx = null;
  if (blit) {
    src = document.createElement('canvas');
    src.width = W; src.height = H;
    blitCtx = src.getContext('2d', { alpha: false });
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
    if (blitCtx) blitCtx.drawImage(canvas, 0, 0);
    const vf = new VideoFrame(src, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
    enc.encode(vf, { keyFrame: i % 60 === 0 });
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
