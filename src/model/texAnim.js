/* ModelStudio B4 · 贴图帧动画（Java `.png.mcmeta`）
 *
 * 对照 Blockbench v5.2.4：
 *   - `js/texturing/textures.js` `frameCount`（长宽比相对工程 UV 分辨率的比值）、
 *     `loadTexture` 里 mcmeta.animation 的 frames 形态推断（loop/backwards/back_and_forth/custom）、
 *     `getMCMetaContent` / `getAnimationFrameIndices`（导出 frametime/interpolate/width/height/frames）；
 *   - `js/texturing/texture_flipbook.js` `playAnimationFrame`：tick=1/20s，frametime 单位 tick，
 *     顺序 loop/backwards/back_and_forth/custom。
 * 与 Blockbench 的差异：它把 custom `3:5` 在 flipbook 里简单 parseInt 成 3（忽略逐帧时间），
 * 这里按 Minecraft mcmeta 语义把 `3:5` / `{index:3,time:5}` 的时间当作该帧持续 tick 数；
 * 它也支持 `mcmeta.animation.width/height` 的显式帧尺寸，我们用 `frame_width/frame_height` 保存。
 */
//    GitHub@StarsailsClover

export const FRAME_ORDER_TYPES = Object.freeze(['loop', 'backwards', 'back_and_forth', 'custom']);

const posInt = (v, d) => {
  const n = typeof v === 'number' ? v : parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : d;
};

/* 贴图有多少帧、单帧多大。
 * 显式 frame_width/frame_height（来自 mcmeta width/height）优先；否则按 Blockbench 的比值公式：
 *   frameCount = ceil((uvW/uvH) / (imgW/imgH) - 0.05)，要求 >1 才算动画（等比图像视为静态）。 */
export function textureFrameInfo(tex, resolution = { width: 16, height: 16 }) {
  const imgW = Math.max(1, Math.round(Number(tex?.width) || resolution.width || 16));
  const imgH = Math.max(1, Math.round(Number(tex?.height) || resolution.height || imgW));
  const expW = posInt(tex?.frame_width, 0);
  const expH = posInt(tex?.frame_height, 0);
  if (expW || expH) {
    const fw = expW || imgW;
    const fh = expH || fw;
    return { frameCount: Math.max(1, Math.floor(imgH / fh)), frameWidth: fw, frameHeight: fh, width: imgW, height: imgH, explicit: true };
  }
  const uvW = Number(resolution?.width) || Number(tex?.uv_width) || imgW;
  const uvH = Number(resolution?.height) || Number(tex?.uv_height) || uvW;
  const ratio = imgW / imgH;
  const uvRatio = uvW / uvH;
  let count = 1;
  if (Math.abs(uvRatio - ratio) > 1e-6) {
    const n = Math.ceil(uvRatio / ratio - 0.05);
    if (n > 1) count = n;
  }
  const fw = imgW;
  const fh = Math.max(1, Math.floor(imgH / count));
  return { frameCount: count, frameWidth: fw, frameHeight: fh, width: imgW, height: imgH, explicit: false };
}

export function isAnimatedTexture(tex, resolution) {
  return textureFrameInfo(tex, resolution).frameCount > 1;
}

/* 自定义 frame_order 字符串 → 条目数组（{index, time?}；无 time 用 frametime）。
 * 支持 Blockbench 的 `3:5` 写法；非法 token 忽略。 */
export function parseFrameOrderString(str, frameCount) {
  const out = [];
  for (const tok of String(str || '').trim().split(/\s+/).filter(Boolean)) {
    let index, time;
    if (tok.includes(':')) {
      const [a, b] = tok.split(':');
      index = parseInt(a, 10);
      time = parseInt(b, 10);
    } else {
      index = parseInt(tok, 10);
    }
    if (!Number.isFinite(index)) continue;
    const wrapped = ((Math.trunc(index) % frameCount) + frameCount) % frameCount;
    out.push(Number.isFinite(time) && time > 0 ? { index: wrapped, time: Math.trunc(time) } : { index: wrapped });
  }
  return out;
}

/* mcmeta 的 frames 数组（数字 / {index,time} / Blockbench 自定义字符串）→ 条目数组 */
function normalizeFrameEntries(frames, frameCount) {
  if (!Array.isArray(frames)) return null;
  const out = [];
  for (const f of frames) {
    if (typeof f === 'number') {
      if (!Number.isFinite(f)) continue;
      out.push({ index: ((Math.trunc(f) % frameCount) + frameCount) % frameCount });
    } else if (f && typeof f === 'object') {
      const idx = Number(f.index);
      if (!Number.isFinite(idx)) continue;
      const time = Number(f.time);
      const e = { index: ((Math.trunc(idx) % frameCount) + frameCount) % frameCount };
      if (Number.isFinite(time) && time > 0) e.time = Math.trunc(time);
      out.push(e);
    } else if (typeof f === 'string') {
      const parsed = parseFrameOrderString(f, frameCount);
      out.push(...parsed);
    }
  }
  return out;
}

/* 当前配置的帧播放序列（不含持续 tick 计算）：
 *   loop → null（表示 0..n-1 每次 frametime）
 *   backwards / back_and_forth → 数字帧下标数组（同 Blockbench getAnimationFrameIndices）
 *   custom → 字符串 frame_order 的条目；为空时回退 null。 */
export function animationFrameSequence(tex, frameCount = textureFrameInfo(tex).frameCount) {
  if (frameCount <= 1) return null;
  const type = FRAME_ORDER_TYPES.includes(tex?.frame_order_type) ? tex.frame_order_type : 'loop';
  if (type === 'backwards') return Array.from({ length: frameCount }, (_, i) => frameCount - 1 - i);
  if (type === 'back_and_forth') {
    const seq = [];
    for (let i = 0; i < frameCount * 2 - 2; i++) seq.push(i >= frameCount - 1 ? frameCount * 2 - 2 - i : i);
    return seq;
  }
  if (type === 'custom') {
    const seq = parseFrameOrderString(tex?.frame_order, frameCount);
    return seq.length ? seq : null;
  }
  return null;
}

/* 带持续时间的播放表：[{frame, ticks}]；total 周期 tick 数（20 tps）。 */
export function animationTimeline(tex, resolution) {
  const info = textureFrameInfo(tex, resolution);
  const n = info.frameCount;
  const ft = Math.max(1, Math.round(Number(tex?.frame_time) || 1));
  const seq = animationFrameSequence(tex, n);
  const steps = [];
  if (!seq) {
    for (let i = 0; i < n; i++) steps.push({ frame: i, ticks: ft });
  } else {
    for (const s of seq) {
      if (typeof s === 'number') steps.push({ frame: s, ticks: ft });
      else steps.push({ frame: s.index, ticks: s.time || ft });
    }
  }
  const total = steps.reduce((a, s) => a + s.ticks, 0) || ft;
  return { ...info, steps, total, frametime: ft };
}

/* 任意时刻的帧状态：frame=当前 strip 帧下标；next/blend 供 mcmeta interpolate 预览用。
 * timeSec 为秒；内部按 Minecraft 20 tps 切成 tick，帧长 = frametime * 50ms。 */
export function frameAtTime(tex, timeSec, resolution) {
  const tl = animationTimeline(tex, resolution);
  if (tl.frameCount <= 1) return { ...tl, frame: 0, nextFrame: 0, blend: 0 };
  const tick = Math.max(0, (Number(timeSec) || 0) * 20);
  const t = ((tick % tl.total) + tl.total) % tl.total;
  let acc = 0;
  let idx = 0;
  for (let i = 0; i < tl.steps.length; i++) {
    if (t < acc + tl.steps[i].ticks) { idx = i; break; }
    acc += tl.steps[i].ticks;
    idx = i + 1;
  }
  if (idx >= tl.steps.length) idx = tl.steps.length - 1;
  const step = tl.steps[idx];
  const local = Math.max(0, Math.min(step.ticks, t - acc));
  const frac = step.ticks > 0 ? local / step.ticks : 0;
  const next = tl.steps[(idx + 1) % tl.steps.length];
  return {
    ...tl,
    frame: step.frame,
    nextFrame: next ? next.frame : step.frame,
    blend: tex?.frame_interpolate ? frac : 0,
  };
}

/* 视口当前帧的源矩形（像素）：{sx, sy, sw, sh}；按竖排 strip（每帧高 frameHeight）取区域。 */
export function frameSourceRect(tex, timeSec, resolution) {
  const st = frameAtTime(tex, timeSec, resolution);
  const cols = Math.max(1, Math.floor(st.width / st.frameWidth));
  const col = cols > 1 ? st.frame % cols : 0;
  const row = cols > 1 ? Math.floor(st.frame / cols) : st.frame;
  return { ...st, sx: col * st.frameWidth, sy: row * st.frameHeight, sw: st.frameWidth, sh: st.frameHeight };
}

/* mcmeta.animation.frames 导出值（同 Blockbench getAnimationFrameIndices）：
 * loop → undefined；backwards/back_and_forth → 数字；custom → 数字或 {index,time}。 */
export function exportFrameIndices(tex, frameCount) {
  const type = FRAME_ORDER_TYPES.includes(tex?.frame_order_type) ? tex.frame_order_type : 'loop';
  if (frameCount <= 1 || type === 'loop') return undefined;
  if (type === 'backwards') return Array.from({ length: frameCount }, (_, i) => frameCount - 1 - i);
  if (type === 'back_and_forth') {
    const out = [];
    for (let i = 0; i < frameCount * 2 - 2; i++) out.push(i >= frameCount - 1 ? frameCount * 2 - 2 - i : i);
    return out;
  }
  const seq = parseFrameOrderString(tex?.frame_order, frameCount);
  if (!seq.length) return Array.from({ length: frameCount }, (_, i) => i);
  return seq.map((e) => (e.time ? { index: e.index, time: e.time } : e.index));
}

/* → mcmeta 对象，或 null（静态贴图 / 帧数<=1 不写，同 Blockbench getMCMetaContent） */
export function textureMcmeta(tex, resolution) {
  const info = textureFrameInfo(tex, resolution);
  if (info.frameCount <= 1) return null;
  const animation = { frametime: Math.max(1, Math.round(Number(tex?.frame_time) || 1)) };
  if (info.explicit) { animation.width = info.frameWidth; animation.height = info.frameHeight; }
  if (tex?.frame_interpolate) animation.interpolate = true;
  const indices = exportFrameIndices(tex, info.frameCount);
  if (indices) animation.frames = indices;
  return { animation };
}

export function textureMcmetaText(tex, resolution) {
  const obj = textureMcmeta(tex, resolution);
  return obj ? JSON.stringify(obj, null, 2) : null;
}

/* 读 `.png.mcmeta`（对象或文本）→ texture 字段补丁（{frame_time,frame_interpolate,frame_order_type,frame_order,frame_width,frame_height}）。
 * 口径同 Blockbench `loadTexture` 的 frames 类型推断；无 animation 块返回 null。 */
export function parseTextureMcmeta(input) {
  let json = input;
  if (typeof input === 'string') {
    try { json = JSON.parse(input); } catch { return null; }
  }
  if (!json || typeof json !== 'object' || !json.animation || typeof json.animation !== 'object') return null;
  const a = json.animation;
  const out = {
    frame_time: Math.max(1, posInt(a.frametime, 1)),
    frame_interpolate: a.interpolate === true || a.interpolate === 'true',
    frame_order_type: 'loop',
    frame_order: '',
  };
  const w = posInt(a.width, 0), h = posInt(a.height, 0);
  if (w || h) { out.frame_width = w || h; out.frame_height = h || w; }
  else { out.frame_width = 0; out.frame_height = 0; }
  if (Array.isArray(a.frames) && a.frames.length) {
    out.frame_order_type = 'custom';
    const nums = a.frames.map((f) => (typeof f === 'number' ? f : (f && typeof f === 'object' ? null : parseInt(f, 10))));
    const len = a.frames.length;
    if (nums.every((v) => typeof v === 'number' && Number.isFinite(v))) {
      if (nums.every((v, i) => v === i)) out.frame_order_type = 'loop';
      else if (nums.every((v, i) => v === len - 1 - i)) out.frame_order_type = 'backwards';
      else if (nums.every((v, i) => (i < len / 2 + 1 ? v === i : v === len - i))) out.frame_order_type = 'back_and_forth';
    }
    if (out.frame_order_type === 'custom') {
      out.frame_order = a.frames.map((f) => {
        if (typeof f === 'number') return String(f);
        if (typeof f === 'string') return f.includes(':') ? f : String(parseInt(f, 10) || 0);
        if (f && typeof f === 'object') {
          if (f.index !== undefined && f.time) return `${parseInt(f.index, 10) || 0}:${parseInt(f.time, 10) || 0}`;
          return String(parseInt(f?.index, 10) || 0);
        }
        return '0';
      }).join(' ');
      /* 单帧或重复序列也算 custom（保留原文） */
    }
  }
  return out;
}

/* 任意时刻在播放时间轴上的步进状态（B7 帧时间条用）：stepIndex 对应 animationTimeline().steps，
 * ratio 为 0..1 的播放头位置；frame 是物理帧下标，local/ticks 供插值预览。 */
export function frameStepAtTime(tex, timeSec, resolution) {
  const tl = animationTimeline(tex, resolution);
  const tick = Math.max(0, (Number(timeSec) || 0) * 20);
  const t = tl.frameCount <= 1 ? 0 : (((tick % tl.total) + tl.total) % tl.total);
  let acc = 0, idx = 0;
  for (let i = 0; i < tl.steps.length; i++) {
    if (t < acc + tl.steps[i].ticks) { idx = i; break; }
    acc += tl.steps[i].ticks;
    idx = i + 1;
  }
  if (idx >= tl.steps.length) { idx = tl.steps.length - 1; acc = Math.max(0, tl.total - tl.steps[idx].ticks); }
  const step = tl.steps[idx];
  const local = Math.max(0, Math.min(step.ticks, t - acc));
  return {
    ...tl,
    stepIndex: idx,
    frame: step.frame,
    localTicks: local,
    stepTicks: step.ticks,
    tick: t,
    ratio: tl.total > 0 ? t / tl.total : 0,
  };
}

/* 把时间条比例（0..1）换算为预览时间秒，并保证落在该比例对应的步进内（右端不会越到 0）。 */
export function animTimeForRatio(tex, ratio, resolution) {
  const tl = animationTimeline(tex, resolution);
  const r = Math.max(0, Math.min(1, Number(ratio) || 0));
  const tick = Math.min(Math.max(0, tl.total - 1e-6), r * tl.total);
  return tick * 0.05;
}
