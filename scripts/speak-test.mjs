/* 说话点头：节奏、幅度、停顿、烘焙
 * 用法：node scripts/speak-test.mjs
 *
 * 这个模块的难点不是「让它动」，是让它**像在说话**而且**可复现**：
 * 幅度要有错落（一直一样大像啄米）、要有停顿（全是音节是打点）、
 * 平均要为零（叠加层不能把姿态顶偏）、同一个 t 永远同一个值（否则预览和导出对不上）。
 */
import { speakPitch, speakYaw, bakeSpeak } from '../src/lib/speak.js';
import { evaluateTrack } from '../src/lib/timeline.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => {
  if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (extra ? '  ' + extra : '')); }
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

/* ── 确定性 ── */
const a = speakPitch(1.234, { rate: 4.2, amount: 0.1, seed: 3 });
const b = speakPitch(1.234, { rate: 4.2, amount: 0.1, seed: 3 });
ok('同一个 t / seed 永远同一个值（可复现）', a === b, `${a} vs ${b}`);
ok('换 seed 会得到另一条曲线', speakPitch(1.234, { seed: 3 }) !== speakPitch(1.234, { seed: 4 }));

/* ── 有界 ── */
let lo = 0, hi = 0;
for (let i = 0; i <= 4000; i++) {
  const v = speakPitch(i / 1000, { amount: 0.12 });
  lo = Math.min(lo, v); hi = Math.max(hi, v);
}
ok('永远低头，不往上翻（0..amount）', lo >= -1e-9 && hi <= 0.12 + 1e-9, `${lo.toFixed(4)}..${hi.toFixed(4)}`);
ok('确实点到了接近满幅的位置', hi > 0.12 * 0.7, String(hi));

/* ── 直流分量：只往下点，所以均值偏下；但不能大到把姿态顶偏 ── */
let sum = 0, n = 0;
for (let i = 0; i < 20000; i++) { sum += speakPitch(i / 1000, { amount: 0.1 }); n++; }
const mean = sum / n;
ok('均值小幅偏下（说话时头微微低着，不是平白顶偏）', mean > 0 && mean < 0.1 * 0.5, mean.toFixed(4));

/* ── 幅度错落：相邻音节的峰值不一样大 ── */
const peaks = [];
for (let k = 0; k < 24; k++) {
  const rate = 4.2;
  const t0 = (k + 0.5) / rate;   /* 每个音节的峰值在中点 */
  peaks.push(speakPitch(t0, { rate, amount: 0.1 }));
}
const nonZero = peaks.filter((v) => v > 1e-6);
const uniq = new Set(nonZero.map((v) => v.toFixed(3)));
ok('相邻音节的峰值不全一样（不是啄米机）', uniq.size >= Math.max(4, nonZero.length * 0.5), `${uniq.size} 种 / ${nonZero.length} 个音节`);
ok('有停顿的音节（高度接近 0）', peaks.some((v) => v < 0.01), peaks.map((v) => v.toFixed(2)).join(','));

/* ── 停顿概率真的起作用 ── */
let zeros = 0;
for (let k = 0; k < 200; k++) if (speakPitch((k + 0.5) / 4.2, { pause: 0.5 }) < 0.01) zeros++;
ok('pause=0.5 时约一半音节是静音', zeros > 70 && zeros < 130, String(zeros));
let zeros0 = 0;
for (let k = 0; k < 200; k++) if (speakPitch((k + 0.5) / 4.2, { pause: 0 }) < 0.01) zeros0++;
ok('pause=0 时几乎没有静音音节', zeros0 < 10, String(zeros0));

/* ── rate 改变音节密度 ── */
/* 不说「过零」：这条曲线永远 ≥ 0（只会低头），所以数**峰**才对 */
const peaks2s = (rate) => {
  let c = 0;
  const v = [];
  for (let i = 0; i < 4000; i++) v.push(speakPitch(i / 1000, { rate, seed: 9 }));
  for (let i = 1; i < v.length - 1; i++) if (v[i] > v[i - 1] && v[i] >= v[i + 1] && v[i] > 1e-4) c++;
  return c;
};
const p1 = peaks2s(2), p2 = peaks2s(6);
ok('rate 越大音节越密（峰的个数跟着涨）', p2 > p1 * 1.8, `${p1} → ${p2}`);

/* ── 边界 ── */
ok('amount=0 时完全不动', speakPitch(0.3, { amount: 0 }) === 0);
ok('t=0 从零开始（不跳变）', near(speakPitch(0, { amount: 0.1 }), 0, 1e-12));
ok('负 t 不炸', Number.isFinite(speakPitch(-1.2)));
ok('横摆是俯仰的 1/4 量级', Math.abs(speakYaw(0.9, { amount: 0.12 })) <= 0.12 * 0.25 + 1e-9);

/* ── 烘焙 ── */
const track = {
  id: 'custom', builtin: false, name: 'w', duration: 2, loop: true,
  keys: [
    { t: 0, pose: { head: { rx: 0 }, rarm: { rx: -0.3 } }, face: { blinkL: 1 } },
    { t: 2, pose: { head: { rx: 0.4 }, rarm: { rx: -0.1 } }, face: { blinkL: 0 } },
  ],
};
const baked = bakeSpeak(track, evaluateTrack, { fps: 20, amount: 0.1, rate: 4.2, seed: 2 });
ok('烘焙后时长不变', baked.duration === 2);
ok('烘焙后是 20 fps 采样（2 s → 41 帧）', baked.keys.length === 41, String(baked.keys.length));
ok('烘焙记录了参数（知道它是怎么来的）', baked.baked && baked.baked.fps === 20 && baked.baked.rate === 4.2);

const headRx = baked.keys.map((k) => (k.pose.head && k.pose.head.rx) || 0);
const baseRx = baked.keys.map((k) => (evaluateTrack(track, k.t).pose.head || {}).rx || 0);
const delta = headRx.map((v, i) => v - baseRx[i]);
ok('head.rx 上真的多了点头分量', Math.max(...delta) > 0.05, String(Math.max(...delta)));
ok('点头分量对称地落在基准两侧之外（只往下点）', Math.min(...delta) > -1e-6, String(Math.min(...delta)));
ok('别的骨按采样保留（rarm 没被清空）', baked.keys.every((k) => k.pose.rarm && Number.isFinite(k.pose.rarm.rx)));
ok('面部通道跟着走（眨眼没丢）', baked.keys.some((k) => k.face && k.face.blinkL != null));

/* 烘焙两次会叠两层 —— 这是本性，测试钉住它，免得以后有人以为是 bug */
const twice = bakeSpeak(baked, evaluateTrack, { fps: 20, amount: 0.1, rate: 4.2, seed: 2 });
const d2 = twice.keys.map((k, i) => ((k.pose.head || {}).rx || 0) - headRx[i]);
ok('已烘过的轨道再烘一次会叠第二层（有意的、可预期的）', Math.max(...d2) > 0.05, String(Math.max(...d2)));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
