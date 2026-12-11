/* 语音驱动说话：从波形里找音节起点，让点头跟着真的说话走
 *
 * 上一版 `speak.js` 给的是**节拍**：4.2 Hz、幅度错落、逗号停一拍。像说话，
 * 但和任何一段声音都不同步 —— 这就是「配了音却对不上嘴」的那类问题。
 *
 * 这里做的是把「什么时候说了哪个字」从音频里抠出来：短时能量 → 段 → 音节。
 * 不追求语音识别的精度，只要**起点足够准**（几十毫秒），因为观众读的是节奏。
 *
 * 和 speak.js 一样：纯函数 + 确定性。同一个波形永远出同一串起点，
 * 这样预览、烘焙、导出才是一条线。
 */

/** 短时能量（dB）。hop 默认 10 ms —— 比音节的量级（100~250 ms）细一个数量级 */
export function envelopeDb(samples, sampleRate, hopSec = 0.01) {
  const hop = Math.max(1, Math.round(hopSec * sampleRate));
  const n = Math.floor(samples.length / hop);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const base = i * hop;
    for (let j = 0; j < hop; j++) {
      const v = samples[base + j] || 0;
      sum += v * v;
    }
    out[i] = 20 * Math.log10(Math.sqrt(sum / hop) + 1e-8);
  }
  return { env: out, hop: hop / sampleRate };
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[i];
}

/**
 * 找音节段。
 * @returns {{t:number, len:number, amp:number}[]} amp 归一化到 0..1
 *
 * 阈值取「底噪 + 8 dB」和「峰值 - 20 dB」里更高的那个：
 * 只用固定阈值，小声录音全是静音、大声录音连呼吸都算字。
 * 段之间短于 minGap 的沟合并（同一个字的起爆和元音会被能量切两半）。
 */
export function findOnsets(samples, sampleRate, o = {}) {
  const { env, hop } = envelopeDb(samples, sampleRate, o.hopSec ?? 0.01);
  if (!env.length) return [];
  const sorted = [...env].sort((a, b) => a - b);
  const floor = percentile(sorted, 0.2);
  const peak = percentile(sorted, 0.95);
  const thr = Math.max(floor + (o.floorDb ?? 8), peak - (o.peakDb ?? 20));
  const minGap = o.minGap ?? 0.07;
  const minLen = o.minLen ?? 0.035;

  const runs = [];
  let start = -1;
  for (let i = 0; i < env.length; i++) {
    const on = env[i] > thr;
    if (on && start < 0) start = i;
    if (!on && start >= 0) { runs.push([start, i]); start = -1; }
  }
  if (start >= 0) runs.push([start, env.length]);

  /* 合并近沟：同一音节被能量抖动切开 */
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && (r[0] - last[1]) * hop < minGap) last[1] = r[1];
    else merged.push([r[0], r[1]]);
  }

  const segs = [];
  for (const [a, b] of merged) {
    const len = (b - a) * hop;
    if (len < minLen) continue;
    let m = -Infinity;
    for (let i = a; i < b; i++) m = Math.max(m, env[i]);
    segs.push({ t: a * hop, len, amp: m });
  }
  if (!segs.length) return [];
  /* 幅度归一：小声说话也该有可见点头，只要相对大小是对的 */
  const lo = Math.min(...segs.map((s) => s.amp));
  const hi = Math.max(...segs.map((s) => s.amp));
  const span = Math.max(1.5, hi - lo);
  return segs.map((s) => ({
    t: Math.round(s.t * 1000) / 1000,
    len: Math.round(s.len * 1000) / 1000,
    amp: Math.min(1, Math.max(0, (s.amp - lo) / span)),
  }));
}

/** t 秒时的点头角（弧度，正 = 低头）。不在说话时就是 0 —— 语音驱动不该凭空动 */
export function speakFromOnsets(t, onsets, o = {}) {
  const amount = Math.max(0, o.amount ?? 0.1);
  if (!onsets || !onsets.length || amount <= 0) return 0;
  let v = 0;
  for (const s of onsets) {
    /* 音节长 → 点头也长，但夹在 90~260 ms：太短像抽动，太长像打瞌睡 */
    const dur = Math.min(0.26, Math.max(0.09, (s.len || 0.12) * 1.15));
    if (t < s.t || t > s.t + dur) continue;
    const ph = (t - s.t) / dur;
    v = Math.max(v, amount * (0.4 + 0.6 * (s.amp ?? 0.5)) * Math.sin(Math.PI * ph));
  }
  return v;
}

/** 一段音频里的音节数，给 UI 显示用 */
export function countSyllables(onsets) {
  return (onsets || []).length;
}
