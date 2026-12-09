/* 页内 H.264 编码：VideoFrame(canvas) → VideoEncoder → mp4-muxer */
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

export async function encodeCanvas(canvas, { draw, seconds = 8, fps = 30, bitrate = 6e6, onProgress }) {
  const W = canvas.width, H = canvas.height;
  const frames = Math.round(seconds * fps);
  const codec = W * H > 921600 ? 'avc1.640028' : 'avc1.42001f';
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'in-memory' });
  let err = null;
  const enc = new VideoEncoder({
    output: (c, m) => muxer.addVideoChunk(c, m),
    error: (e) => { err = e; },
  });
  enc.configure({ codec, width: W, height: H, bitrate, framerate: fps });

  const t0 = performance.now();
  for (let i = 0; i < frames; i++) {
    draw(i / fps);
    const vf = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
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
