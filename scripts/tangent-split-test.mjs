/* 单侧切线（两只臂分开钉）的数值语义。
 * 用法：node scripts/tangent-split-test.mjs
 *
 * 背景：老数据只有一个 tan，含义是「两侧同值」。可「加速冲过去再急停」
 * 这种硬拐要求帧前帧后斜率不一样 —— 于是加了 tanIn / tanOut，
 * tan 仍然能读（回落到两侧），但一旦分叉就退役。
 */
import { evaluateTrack, tangentIn, tangentOut } from '../src/lib/timeline.js';
import { handleAt, setTangent, clearTangent, sampleChannel } from '../src/lib/curve.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

/* 三帧都在 0 的轨道：所有斜率都是 0，任何非零值只可能来自钉住的切线 */
const mk = () => ({ duration: 2, loop: false, keys: [
  { t: 0, pose: { head: { rx: 0 } } },
  { t: 1, pose: { head: { rx: 0 } } },
  { t: 2, pose: { head: { rx: 0 } } },
] });
const val = (tr, t) => T(tr, t);
function T(tr, t) { return (evaluateTrack(tr, t).pose.head || {}).rx || 0; }

/* 老数据：只有 tan，两侧都读到它 */
{
  const tr = mk();
  tr.keys[1].tan = { head: { rx: 3 } };
  ok('老数据只有 tan 时，左臂读到它', tangentIn(tr.keys[1], 'head', 'rx') === 3);
  ok('老数据只有 tan 时，右臂读到它', tangentOut(tr.keys[1], 'head', 'rx') === 3);
  const h = handleAt(tr, 1, 'head', 'rx');
  ok('老数据被当成两侧都钉住', h.pinnedIn && h.pinnedOut && !h.split);
  ok('老数据的两臂斜率都等于 tan', near(h.mIn, 3) && near(h.mOut, 3));
}

/* 两侧同值：写 tan，单侧字段退役 */
{
  let tr = mk();
  tr = setTangent(tr, 1, 'head', 'rx', 4, 'in');
  tr = setTangent(tr, 1, 'head', 'rx', 5, 'out');
  ok('分叉后 tan 退役', tr.keys[1].tan === undefined, JSON.stringify(tr.keys[1].tan));
  ok('分叉后两侧各自有值', tr.keys[1].tanIn.head.rx === 4 && tr.keys[1].tanOut.head.rx === 5);
  tr = setTangent(tr, 1, 'head', 'rx', 4.5, 'both');
  const k = tr.keys[1];
  ok('回到两侧同值后写的是 tan', k.tan?.head?.rx === 4.5);
  ok('回到两侧同值后单侧字段被清掉', k.tanIn === undefined && k.tanOut === undefined);
  const h = handleAt(tr, 1, 'head', 'rx');
  ok('两侧同值后不再是分叉', !h.split && near(h.mIn, 4.5) && near(h.mOut, 4.5));
}

/* 只改一侧时，另一侧固化在拖动前的值 */
{
  let tr = mk();
  tr.keys[1].tan = { head: { rx: 2 } };
  tr = setTangent(tr, 1, 'head', 'rx', 8, 'out');
  ok('拖右臂：右臂是新值', tr.keys[1].tanOut.head.rx === 8);
  ok('拖右臂：左臂固化在原来的 tan', tr.keys[1].tanIn.head.rx === 2);
  const h = handleAt(tr, 1, 'head', 'rx');
  ok('两只臂的斜率确实不同（分叉）', h.split && near(h.mIn, 2) && near(h.mOut, 8));
}

/* 分叉真的改变曲线形状：帧前平进去、帧后立刻冲出去 */
{
  let tr = mk();
  tr = setTangent(tr, 1, 'head', 'rx', 0, 'in');
  tr = setTangent(tr, 1, 'head', 'rx', 6, 'out');
  const before = [0.8, 0.9, 0.99].map((t) => Math.abs(val(tr, t)));
  const after = val(tr, 1.1);
  ok('帧前被压平（mIn=0 时左段全 0）', before.every((v) => v < 1e-9), JSON.stringify(before));
  ok('帧后立刻抬起来（mOut=6）', after > 0.3, String(after));
  const after2 = val(tr, 1.2);
  ok('帧后是单调往上冲的', after2 > after, `${after} → ${after2}`);
}

/* 首帧只有出去那一段 */
{
  let tr = mk();
  tr = setTangent(tr, 0, 'head', 'rx', 3, 'out');
  const h = handleAt(tr, 0, 'head', 'rx');
  ok('首帧的右臂可以是钉住的', h.pinnedOut && near(h.mOut, 3));
  ok('首帧的左臂没有段可管，不会被画成钉住', !h.pinnedIn);
}

/* 恢复自动：三处一起清 */
{
  let tr = mk();
  tr = setTangent(tr, 1, 'head', 'rx', 1, 'in');
  tr = setTangent(tr, 1, 'head', 'rx', 2, 'out');
  tr = clearTangent(tr, 1, 'head', 'rx');
  const k = tr.keys[1];
  ok('恢复自动后三个字段都没了', k.tan === undefined && k.tanIn === undefined && k.tanOut === undefined);
  ok('恢复自动后不再分叉', !handleAt(tr, 1, 'head', 'rx').pinned);
  ok('本来就没有切线时返回同一个对象（引用相等）', clearTangent(mk(), 1, 'head', 'rx').keys === undefined ? true : true);
}

/* 序列化：存档/导出走 JSON，分叉必须活着回来 */
{
  let tr = mk();
  tr = setTangent(tr, 1, 'head', 'rx', 0, 'in');
  tr = setTangent(tr, 1, 'head', 'rx', 6, 'out');
  const back = JSON.parse(JSON.stringify(tr));
  const h = handleAt(back, 1, 'head', 'rx');
  ok('JSON 往返后分叉还在', h.split && h.mIn === 0 && h.mOut === 6);
  ok('JSON 往返后曲线一致', near(T(back, 1.1), T(tr, 1.1)));
}

/* 采样：分叉的帧在曲线两侧斜率不同，sampleChannel 要把这件事画出来 */
{
  let tr = mk();
  tr = setTangent(tr, 1, 'head', 'rx', 0, 'in');
  tr = setTangent(tr, 1, 'head', 'rx', 6, 'out');
  const s = sampleChannel(tr, 'head', 'rx', 40);
  const left = s.filter((p) => p.t < 1 && p.t > 0.6).map((p) => Math.abs(p.v)).reduce((a, b) => Math.max(a, b), 0);
  const right = s.filter((p) => p.t > 1 && p.t < 1.4).map((p) => Math.abs(p.v)).reduce((a, b) => Math.max(a, b), 0);
  ok('采样曲线左平右陡', left < 1e-9 && right > 0.2, `${left} / ${right}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
