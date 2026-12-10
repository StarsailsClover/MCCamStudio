/* 导出的取消语义：node 能测的那一半
 * 用法：node scripts/encode-test.mjs
 *
 * 无头 Chromium 里有 VideoEncoder，但没有 H.264 编码器
 * （`isConfigSupported({codec:'avc1.642…'})` 直接 supported:false），
 * 所以「编出来的画质」只能真机验。能在 node 里钉住的是三条前置判断：
 * ① 已经取消的导出不该去申请编码器；
 * ② 一帧都不该画；
 * ③ 不支持编码时立刻报清楚，而不是让 flush 永远不 resolve（那是「卡死」）。
 */
import { encodeCanvas } from '../src/lib/encode.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => {
  if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (extra ? '  ' + extra : '')); }
};

const fakeCanvas = { width: 1280, height: 960 };
const ac = new AbortController();
ac.abort();
let drew = 0;
let err = null;
try {
  await encodeCanvas(fakeCanvas, { seconds: 1, fps: 30, signal: ac.signal, draw: () => { drew++; } });
} catch (e) { err = e; }

ok('预取消的导出抛 AbortError', err && err.name === 'AbortError', String(err && err.name));
ok('预取消时一帧都没画', drew === 0, String(drew));
ok('错误文案说得清是取消（不是「导出失败」）', err && /取消/.test(err.message), err && err.message);

/* 反过来：没有 signal 时会一路走到 VideoEncoder —— 这个环境没有它，
 * 于是必然抛错。这条断言钉的是「早退只发生在有 signal 的时候」，
 * 否则「加个 signal 参数把正常导出也弄坏了」这种事故没人发现。 */
let err2 = null;
try {
  await encodeCanvas(fakeCanvas, { seconds: 0.1, fps: 1, draw: () => {} });
} catch (e) { err2 = e; }
ok('没有 signal 时不会走取消分支', err2 && err2.name !== 'AbortError', String(err2 && err2.name));

ok('没有 WebCodecs 时报错说得清原因', err2 && /WebCodecs/.test(err2.message), err2 && err2.message);

/* configure 失败时 Chrome 不让 encode 报错、只让 flush 永不 resolve —— 实测就是
 * 「进度条停在 0、按钮永远灰着」。所以必须**先问** isConfigSupported。 */
globalThis.VideoEncoder = { isConfigSupported: async () => ({ supported: false }) };
let err3 = null; let drew3 = 0;
try {
  await encodeCanvas(fakeCanvas, { seconds: 1, fps: 30, draw: () => { drew3++; } });
} catch (e) { err3 = e; }
ok('不支持该 codec 时立刻抛（而不是挂到 flush）', err3 && /不支持/.test(err3.message), err3 && err3.message);
ok('不支持时也一帧都没画', drew3 === 0, String(drew3));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
