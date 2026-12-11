/* 语音驱动：从波形里抠音节，让点头跟着真的说话走
 * 用法：node scripts/voice-test.mjs
 *
 * 合成波形的好处是**答案已知**：什么时候开始说话、什么时候停，全都是我摆的。
 * 于是「起音误差 30 ms 以内」这种断言才有意义 —— 拿真录音测只能靠耳朵。
 */
import { envelopeDb, findOnsets, speakFromOnsets, countSyllables } from '../src/lib/voice.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => {
  if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (extra ? '  ' + extra : '')); }
};

const SR = 16000;
/* 一段「说话」：在 [at, at+len) 里放 180 Hz 正弦（带一点 2 次谐波，更像人声） */
function makeSpeech(bursts, total = 2) {
  const n = Math.round(total * SR);
  const buf = new Float32Array(n);
  for (const b of bursts) {
    const a = Math.round(b.at * SR), len = Math.round(b.len * SR);
    const amp = b.amp ?? 0.3;
    for (let i = 0; i < len && a + i < n; i++) {
      /* 10 ms 淡入淡出，否则起爆处的宽带噪声会被当成一个额外的音节 */
      const envl = Math.min(1, i / (0.01 * SR), (len - i) / (0.01 * SR));
      const t = i / SR;
      buf[a + i] += amp * envl * (Math.sin(2 * Math.PI * 180 * t) + 0.35 * Math.sin(2 * Math.PI * 360 * t));
    }
  }
  return buf;
}
const bursts = [
  { at: 0.1, len: 0.16 }, { at: 0.34, len: 0.14 }, { at: 0.56, len: 0.2 },
  { at: 0.9, len: 0.12 }, { at: 1.1, len: 0.18, amp: 0.5 }, { at: 1.4, len: 0.15 },
];
const sig = makeSpeech(bursts, 2);

console.log('能量包络');
{
  const { env, hop } = envelopeDb(sig, SR);
  ok('包络按 10ms 一格（2s → 200 格）', env.length === 200, String(env.length));
  ok('hop 就是 0.01s', Math.abs(hop - 0.01) < 1e-9, String(hop));
  /* 0.30s 落在第一个音节（0.10~0.26）之后、第二个（0.34）之前 —— 真静音段。
   * 第一版取 0.25s，那还在第一个音节里，测出来只差 4.5dB */
  const loud = env[Math.round(0.15 / hop)], quiet = env[Math.round(0.3 / hop)];
  ok('有声处比静音处高很多（>25dB）', loud - quiet > 25, `${loud.toFixed(1)} vs ${quiet.toFixed(1)}`);
}

console.log('音节切分');
const onsets = findOnsets(sig, SR);
ok('找到的音节数和摆进去的一样（6）', onsets.length === bursts.length, `${onsets.length}: ${onsets.map((o) => o.t).join(',')}`);
{
  let worst = 0;
  for (let i = 0; i < bursts.length; i++) worst = Math.max(worst, Math.abs(onsets[i].t - bursts[i].at));
  ok('每个起点误差都在 30ms 以内', worst < 0.03, `${(worst * 1000).toFixed(0)}ms`);
}
ok('长度大致对（都在 ±60ms 内）', onsets.every((o, i) => Math.abs(o.len - bursts[i].len) < 0.06),
  onsets.map((o) => o.len.toFixed(2)).join(','));
ok('amp 归一化到 0..1', onsets.every((o) => o.amp >= 0 && o.amp <= 1));
ok('大声那个音节的 amp 更大', onsets[4].amp > onsets[0].amp, `${onsets[4].amp.toFixed(2)} vs ${onsets[0].amp.toFixed(2)}`);
ok('countSyllables 就是长度', countSyllables(onsets) === onsets.length);

console.log('边界');
{
  const silent = new Float32Array(SR * 1);
  ok('全静音 → 0 个音节', findOnsets(silent, SR).length === 0);
  ok('空数组不炸', findOnsets(new Float32Array(0), SR).length === 0);
  ok('纯白噪声不该被切成一大串（阈值随底噪走）', (() => {
    const w = new Float32Array(SR);
    let seed = 7;
    for (let i = 0; i < w.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; w[i] = (seed / 0x7fffffff - 0.5) * 0.02; }
    return findOnsets(w, SR).length <= 2;
  })());
  /* 两个很近的音节：间隔 50ms 应该合并，间隔 120ms 应该分开 */
  const near = findOnsets(makeSpeech([{ at: 0.2, len: 0.1 }, { at: 0.34, len: 0.1 }], 1), SR);
  ok('间隔 40ms 的两个爆发合成一个音节', near.length === 1, String(near.length));
  const far = findOnsets(makeSpeech([{ at: 0.2, len: 0.1 }, { at: 0.42, len: 0.1 }], 1), SR);
  ok('间隔 120ms 的分成两个', far.length === 2, String(far.length));
}

console.log('点头跟着音节走');
{
  const o = [{ t: 0.2, len: 0.14, amp: 1 }, { t: 0.6, len: 0.14, amp: 0.2 }];
  ok('音节之前不动', speakFromOnsets(0.1, o, { amount: 0.1 }) === 0);
  ok('音节中点最大', speakFromOnsets(0.27, o, { amount: 0.1 }) > 0.05);
  ok('音节结束后回到 0', speakFromOnsets(0.5, o, { amount: 0.1 }) === 0);
  ok('幅度大的音节点得更深', speakFromOnsets(0.27, o, { amount: 0.1 }) > speakFromOnsets(0.67, o, { amount: 0.1 }));
  ok('没有音节时完全不动（不是凭空呼吸）', speakFromOnsets(0.3, [], { amount: 0.1 }) === 0);
  ok('amount=0 时不动', speakFromOnsets(0.27, o, { amount: 0 }) === 0);
  ok('永远不往上翻', (() => {
    for (let i = 0; i < 400; i++) if (speakFromOnsets(i / 200, o, { amount: 0.1 }) < 0) return false;
    return true;
  })());
  ok('同一时刻永远同一个值（可复现）', speakFromOnsets(0.27, o) === speakFromOnsets(0.27, o));
}

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
