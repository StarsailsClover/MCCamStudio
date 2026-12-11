/* 曲线视图的布局与命中（纯函数，不碰 canvas / DOM）
 *
 * 世界页把这块写在 JSX 的 effect 里，外壳这边先抽成可单测的一层：
 * 「第 i 帧在第几像素」「点到的那个圆是左臂还是右臂」这类判断错一格，
 * 手感就是拖不到，而单测比截图便宜得多。
 */
import { sampleChannel, fitRange, keyValue, handleAt, HANDLE_FRAC, HANDLE_MIN } from './curve.js';

export const PAD = { l: 7, r: 7, t: 8, b: 8 };

/**
 * 一个通道铺进 w×h 的画布。
 * 返回的 toX / toY 都是纯函数，画和拖用同一套换算，不会出现「画在这、拖到那」。
 */
export function layoutChannel(track, bone, axis, w, h, view = null) {
  const dur = Math.max(track?.duration || 1, 1e-6);
  const base = track ? sampleChannel(track, bone, axis, 120) : [];
  /* 值域永远按整条轨道算：缩放/平移时曲线不会上下跳 */
  const [lo, hi] = fitRange(base);
  const t0 = view ? Math.max(0, Math.min(dur, view[0])) : 0;
  const t1 = view ? Math.max(t0 + 1e-4, Math.min(dur, view[1])) : dur;
  const spanT = Math.max(1e-6, t1 - t0);
  /* 放大后采样点也要变密，否则 0.5 秒的窗口里只剩 6 个点，曲线是折线 */
  const need = Math.min(720, Math.ceil(120 * (dur / spanT)));
  const samples = need > 120 && track ? sampleChannel(track, bone, axis, need) : base;
  const iw = Math.max(10, w - PAD.l - PAD.r);
  const ih = Math.max(10, h - PAD.t - PAD.b);
  const toX = (t) => PAD.l + ((t - t0) / spanT) * iw;
  const toY = (v) => PAD.t + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * ih;
  const valueAtY = (y) => lo + (1 - (y - PAD.t) / ih) * (hi - lo);

  const pts = samples.filter((s) => s.t >= t0 - 1e-9 && s.t <= t1 + 1e-9)
    .map((s) => ({ t: s.t, v: s.v, x: toX(s.t), y: toY(s.v) }));
  const keys = (track?.keys || []).map((k, i) => {
    const v = keyValue(track, i, bone, axis);
    const hv = handleAt(track, i, bone, axis);
    /* 手柄臂长：轨道时长的固定比例，最小值防止短轨道上挤成一点 */
    const dx = Math.max(HANDLE_MIN, spanT * HANDLE_FRAC);
    const span = Math.max(1e-9, hi - lo);
    return {
      i, t: k.t, v,
      x: toX(k.t), y: toY(v),
      mIn: hv ? hv.mIn : 0,
      mOut: hv ? hv.mOut : 0,
      hIn: hv ? { x: toX(Math.max(t0, k.t - dx)), y: toY(v - hv.mIn * dx) } : null,
      hOut: hv ? { x: toX(Math.min(t1, k.t + dx)), y: toY(v + hv.mOut * dx) } : null,
      pinnedIn: !!hv?.pinnedIn,
      pinnedOut: !!hv?.pinnedOut,
      split: !!hv?.split,
      visible: k.t >= t0 - 1e-9 && k.t <= t1 + 1e-9,
      span,
    };
  });
  return { bone, axis, dur, t0, t1, lo, hi, w, h, iw, ih, toX, toY, valueAtY, pts, keys };
}

/** 像素 → 时间（toX 的反函数）。双击打点时用；夹在 [0, dur] 内 */
export function xToT(lay, x) {
  if (!lay) return 0;
  const span = lay.t1 - lay.t0;
  return Math.max(lay.t0, Math.min(lay.t1, lay.t0 + ((x - PAD.l) / lay.iw) * span));
}

/** 缩放视窗：anchor 是光标下的时间，factor > 1 放大。返回夹在 [0,dur] 内的新视窗 */
export function zoomView(view, dur, anchor, factor) {
  const t0 = view ? view[0] : 0;
  const t1 = view ? view[1] : dur;
  const span = Math.max(1e-4, t1 - t0);
  const next = Math.max(0.35, Math.min(dur, span * factor));
  const k = Math.max(0, Math.min(1, (anchor - t0) / span));
  let a = anchor - next * k;
  a = Math.max(0, Math.min(dur - next, a));
  return [a, a + next];
}

/** 命中：先看手柄（画在上层、也更容易被点到），再看关键帧方块；都没有就 null */
export function hitTest(lay, x, y, radius = 7, onlyHandleFor = undefined) {
  if (!lay) return null;
  const near = (px, py) => Math.hypot(px - x, py - y) <= radius;
  /* 方块优先：手柄的臂长最短只有几像素，命中半径又比方块大，
     先判手柄会把「点方块」全吃掉，拖值根本没反应（踩过一次）。 */
  for (const k of lay.keys) {
    if (!k.visible) continue;
    if (Math.abs(k.x - x) <= 5.5 && Math.abs(k.y - y) <= 5.5) return { kind: 'key', i: k.i };
  }
  for (const k of lay.keys) {
    if (!k.visible) continue;
    if (onlyHandleFor != null && k.i !== onlyHandleFor) continue;
    if (k.hOut && near(k.hOut.x, k.hOut.y)) return { kind: 'handle', i: k.i, side: 'out' };
    if (k.hIn && near(k.hIn.x, k.hIn.y)) return { kind: 'handle', i: k.i, side: 'in' };
  }
  return null;
}

/** 拖关键帧：纵向换算成值（横向不动时间——改时间在时间轴上做，避免一次拖手两种意图） */
export function dragKeyValue(lay, y) {
  return Math.max(lay.lo, Math.min(lay.hi, lay.valueAtY(y)));
}

/**
 * 拖手柄：像素位移 → 切线斜率。
 * 右臂管「这一帧 → 下一帧」，ω = Δv / Δt，Δt 是这条臂在时间轴上的长度；
 * 左臂对称（Δt 取负，所以斜率符号是对的）。
 */
export function dragTangent(lay, i, side, x, y) {
  const k = lay.keys.find((q) => q.i === i);
  if (!k) return 0;
  const dt = Math.max(1e-6, Math.abs(k.hOut ? k.hOut.x - k.x : k.hIn.x - k.x));
  const dv = (k.y - y) * ((lay.hi - lay.lo) / lay.ih);
  /* x 在左臂时是往时间负方向走，斜率 = dv / (dx 的秒数)；方向只影响符号 */
  const px = side === 'out' ? Math.max(1, x - k.x) : Math.max(1, k.x - x);
  const dts = (px / lay.iw) * lay.dur;
  return dv / Math.max(1e-6, dts || (dt / lay.iw) * lay.dur);
}

/** 曲线上的值 → 像素（外部画竖线用） */
export const yOf = (lay, v) => lay.toY(v);
