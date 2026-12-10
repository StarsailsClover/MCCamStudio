/* 页内 H.264 编码：VideoFrame(canvas) → VideoEncoder → mp4-muxer
 * WebGPU 画布的呈现是在任务结束后，VideoFrame 直接吃它可能拿到旧帧，
 * 所以 WebGPU 后端会先 blit 到一张 2D canvas 再进编码器
 */
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

export async function encodeCanvas(canvas, { draw, seconds = 8, fps = 30, bitrate = 6e6, onProgress, blit = false }) {
  const W = canvas.width, H = canvas.height;
  const frames = Math.round(seconds * fps);
  /* 先按分辨率挑一个主流 profile，再用 isConfigSupported 兜底：
     某些 Chromium 构建只有 High 没有 Baseline（反过来也有），硬写会直接 configure 失败 */
  const want = W * H > 921600 ? ['avc1.640028', 'avc1.42001f'] : ['avc1.42001f', 'avc1.640028'];
  let codec = want[0];
  for (const c of want) {
    try {
      const ok = (await VideoEncoder.isConfigSupported({ codec: c, width: W, height: H, bitrate, framerate: fps })).supported;
      if (ok) { codec = c; break; }
    } catch { /* 不支持就试下一个 */ }
  }
  if (!('VideoEncoder' in globalThis)) throw new Error('这个浏览器没有 WebCodecs，无法页内导出');
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });

  let src = canvas, blitCtx = null;
  if (blit) {
    src = document.createElement('canvas');
    src.width = W; src.height = H;
    blitCtx = src.getContext('2d', { alpha: false });
  }

  let err = null;
  const enc = new VideoEncoder({
    output: (c, m) => muxer.addVideoChunk(c, m),
    error: (e) => { err = e; },
  });
  enc.configure({ codec, width: W, height: H, bitrate, framerate: fps });

  const t0 = performance.now();
  for (let i = 0; i < frames; i++) {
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
  await enc.flush();
  enc.close();
  muxer.finalize();
  const blob = new Blob([target.buffer], { type: 'video/mp4' });
  return { blob, ms: performance.now() - t0, frames };
}
