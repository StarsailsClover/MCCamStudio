/* 曲线视图的单测：通道枚举、采样、值域、切线手柄
 * 用法：node scripts/curve-test.mjs
 *
 * 画布本身没法单测，但手柄的**数值语义**可以：拖完之后切线是不是真的
 * 变成了那个斜率、相邻段是不是真的切成了样条、求值曲线是不是真的跟着弯。
 */
import {
  channelsOf, channelsOfBone, normalizeSeries, sampleChannel, fitRange, keyValue, handleAt,
  setTangent, clearTangent, offsetChannel, AXIS_COLOR,
  HANDLE_FRAC, HANDLE_MIN,
} from '../src/lib/curve.js';
import { evaluateTrack } from '../src/lib/timeline.js';
import { ACTION_BY_ID } from '../src/lib/actions.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;
const clone = (o) => JSON.parse(JSON.stringify(o));
const jump = () => clone(ACTION_BY_ID.jump);
const rx = (tr, bone, axis, t) => ((evaluateTrack(tr, t).pose[bone] || {})[axis] || 0);

console.log('channelsOf');
const chs = channelsOf(ACTION_BY_ID.jump);
ok('认出跳跃里的通道', chs.some((c) => c.id === 'body.ty') && chs.some((c) => c.id === 'rleg.bend'));
ok('没有静态通道（head 在跳跃里不动，不该出现）', !chs.some((c) => c.id === 'head.rx'));
ok('空轨道返回空数组', channelsOf(null).length === 0 && channelsOf({ keys: [] }).length === 0);
ok('按骨顺序排（身 → 头 → 臂 → 腿）', chs[0].id === 'body.ty');
ok('标签是中文', chs[0].label === '身 TY');

console.log('sampleChannel');
const jt = jump();
const s = sampleChannel(jt, 'body', 'ty', 20);
ok('采样 n+1 个点', s.length === 21);
ok('首点等于首帧值', near(s[0].v, 0, 1e-9));
ok('末点不绕回开头（循环轨道也不能把曲线画成闭合）', Math.abs(s[s.length - 1].v) < 1e-6 && s[s.length - 1].t <= jt.duration);
ok('峰值出现在 0.78s 附近', Math.abs(s.reduce((a, b) => (b.v > a.v ? b : a)).t - 0.78) < 0.08);

console.log('fitRange');
ok('平坦段的窗是有限的', (() => { const r = fitRange([{ v: 0.3 }, { v: 0.3 }]); return r[1] - r[0] > 0.1 && r[0] < 0.3 && r[1] > 0.3; })());
ok('非平坦段留了边', (() => { const r = fitRange([{ v: 0 }, { v: 1 }]); return r[0] < 0 && r[1] > 1; })());
ok('空采样的兜底', fitRange([]).length === 2);

console.log('handleAt');
const h1 = handleAt(jt, 1, 'body', 'ty');
ok('自动手柄没被标记为 pinned', h1 && !h1.pinned);
ok('自动手柄的斜率与曲线一致（数值导数）', (() => {
  const h = 1e-3;
  const d = (rx(jt, 'body', 'ty', 0.3 + h) - rx(jt, 'body', 'ty', 0.3 - h)) / (2 * h);
  return near(h1.m, d, 1e-2);
})(), `${h1.m.toFixed(3)}`);
const pinned = setTangent(jt, 1, 'body', 'ty', 3.5);
ok('钉住后 handleAt 直接给那个值', near(handleAt(pinned, 1, 'body', 'ty').m, 3.5) && handleAt(pinned, 1, 'body', 'ty').pinned);

console.log('setTangent');
const st = setTangent(jt, 2, 'body', 'ty', 2);
ok('写进 tan', near(st.keys[2].tan.body.ty, 2));
ok('这一帧的过渡切成样条', st.keys[2].ease === 'spline');
ok('左邻的过渡也切成样条（否则前一段不吃这条切线）', st.keys[1].ease === 'spline');
ok('不改别人', st.keys[3].ease === undefined && st.keys[1].tan === undefined);
ok('不改这一帧的值', near(keyValue(st, 2, 'body', 'ty'), keyValue(jt, 2, 'body', 'ty')));
ok('原轨道没被改', jt.keys[2].ease === undefined && jt.keys[2].tan === undefined);
ok('切线真的把曲线掰过去了', (() => {
  const h = 1e-3;
  const d0 = (rx(jt, 'body', 'ty', 0.55 + h) - rx(jt, 'body', 'ty', 0.55 - h)) / (2 * h);
  const d1 = (rx(st, 'body', 'ty', 0.55 + h) - rx(st, 'body', 'ty', 0.55 - h)) / (2 * h);
  return Math.abs(d1 - 2) < 0.25 && Math.abs(d1 - d0) > 0.5;
})(), `d0=${(() => { const h = 1e-3; return ((rx(jt, 'body', 'ty', 0.55 + h) - rx(jt, 'body', 'ty', 0.55 - h)) / (2 * h)).toFixed(2); })()}`);
ok('切线为 0 也写得进去（不是被当成没写）', (() => {
  const z = setTangent(jt, 2, 'body', 'ty', 0);
  return z.keys[2].tan && z.keys[2].tan.body.ty === 0 && handleAt(z, 2, 'body', 'ty').pinned;
})());
ok('NaN 兜底成 0', setTangent(jt, 2, 'body', 'ty', NaN).keys[2].tan.body.ty === 0);

console.log('clearTangent');
const cl = clearTangent(pinned, 1, 'body', 'ty');
ok('清掉后回到自动', !cl.keys[1].tan && !handleAt(cl, 1, 'body', 'ty').pinned);
ok('清不存在的切线是空操作', clearTangent(jt, 1, 'body', 'ty') === jt);

console.log('offsetChannel（整段抬/压）');
const jt2 = jump();
const up = offsetChannel(jt2, [1, 2], 'body', 'ty', 0.2);
ok('只动选中的帧', near(up.keys[1].pose.body.ty, -0.15) && near(up.keys[2].pose.body.ty, 1.05));
ok('没选中的帧原样', up.keys[3] === jt2.keys[3]);
ok('原轨道不被改', near(jt2.keys[1].pose.body.ty, -0.35));
ok('dv=0 是空操作', offsetChannel(jt2, [1], 'body', 'ty', 0) === jt2);
ok('空选择是空操作', offsetChannel(jt2, [], 'body', 'ty', 0.2) === jt2);
ok('加回 0 的通道被删掉', (() => {
  const z = offsetChannel(jt2, [1], 'body', 'ty', 0.35);
  return !(z.keys[1].pose.body && 'ty' in z.keys[1].pose.body);
})());
ok('抬 0.05 再压 0.05 回到原值', (() => {
  const back = offsetChannel(offsetChannel(jt2, [1, 2], 'body', 'ty', 0.05), [1, 2], 'body', 'ty', -0.05);
  return near(back.keys[1].pose.body.ty, jt2.keys[1].pose.body.ty) && near(back.keys[2].pose.body.ty, jt2.keys[2].pose.body.ty);
})());

console.log('总览：某根骨骼的通道枚举与归一');
ok('channelsOfBone 只留这根骨骼', (() => {
  const list = channelsOfBone(jump(), 'body');
  return list.length > 0 && list.every((c) => c.bone === 'body');
})());
ok('骨骼没上场的通道不出现（不画一条恒为 0 的线）', channelsOfBone(jump(), 'lleg').every((c) => {
  const k = jump().keys.some((x) => x.pose.lleg && Math.abs(x.pose.lleg[c.axis] || 0) > 1e-6);
  return k;
}));
ok('总览里每条轴都有自己的颜色（同色等于分不清）', (() => {
  const axes = ['rx', 'ry', 'rz', 'tx', 'ty', 'tz', 'bend'];
  return new Set(axes.map((a) => AXIS_COLOR[a])).size === axes.length;
})());
ok('归一之后落在 0..1', (() => {
  const s = sampleChannel(jump(), 'body', 'ty', 40);
  const { unit, lo, hi } = normalizeSeries(s);
  return unit.every((p) => p.u >= -1e-9 && p.u <= 1 + 1e-9) && hi > lo;
})());
ok('归一保留原值域（写数值时还得用真值）', (() => {
  const s = sampleChannel(jump(), 'body', 'ty', 40);
  const { unit, lo, hi } = normalizeSeries(s);
  const back = unit.map((p) => lo + p.u * (hi - lo));
  return s.every((p, i) => near(back[i], p.v, 1e-9));
})());
ok('平直通道不会把归一值放大成噪声', (() => {
  const flat = [{ t: 0, v: 0.4 }, { t: 1, v: 0.4 }, { t: 2, v: 0.4 }];
  const { unit } = normalizeSeries(flat);
  return unit.every((p) => Number.isFinite(p.u) && Math.abs(p.u - 0.5) < 0.5);
})());

console.log('手柄长度');
ok('手柄比例是个有限的小数', HANDLE_FRAC > 0 && HANDLE_FRAC < 0.5 && HANDLE_MIN > 0);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
