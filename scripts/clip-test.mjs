/* 区间复制/粘贴、时间反向、左右镜像的单测。
 * 用法：node scripts/clip-test.mjs
 *
 * 这一组盯的是「几何关系没被破坏」：贴过去要保住内部间距、倒放要保住区间、
 * 镜像两次要回到原样。数值对不对是次要的，关系错位才是灾难。
 */
import {
  copyRange, pasteClip, mirrorTime, mirrorLR, toFile, fromFile, cloneTrack, setEase,
} from '../src/lib/editor.js';
import { evaluateTrack } from '../src/lib/timeline.js';
import { ACTION_BY_ID } from '../src/lib/actions.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

/* 手工轨道：0 / 1 / 2 / 3 秒各一帧，rx 依次 0 1 2 3，方便一眼看出顺序 */
const simple = () => ({
  duration: 4,
  loop: false,
  keys: [
    { t: 0, pose: { head: { rx: 0 } }, face: {} },
    { t: 1, pose: { head: { rx: 1 } }, face: {} },
    { t: 2, pose: { head: { rx: 2 } }, face: {} },
    { t: 3, pose: { head: { rx: 3 } }, face: {} },
  ],
});
const rxOf = (track, t) => {
  const g = evaluateTrack(track, t);
  return (g.pose.head && g.pose.head.rx) || 0;
};

console.log('copyRange');
const c1 = copyRange(simple(), [0]);
ok('单帧：span 为 0、dt 为 0', c1.span === 0 && c1.keys.length === 1 && c1.keys[0].dt === 0);
const c2 = copyRange(simple(), [1, 2]);
ok('两帧：span = hi-lo', near(c2.span, 1));
ok('dt 是相对左端的偏移', near(c2.keys[0].dt, 0) && near(c2.keys[1].dt, 1), JSON.stringify(c2.keys.map((k) => k.dt)));
ok('不含绝对时间字段', !('t' in c2.keys[0]));
ok('松手后剪贴板与轨道不共享对象', (() => {
  const tr = simple();
  const c = copyRange(tr, [0, 1]);
  c.keys[0].pose.head.rx = 99;
  return tr.keys[0].pose.head.rx === 0;
})());
ok('曲线一起带上（只有非默认才写字段）', (() => {
  let tr = simple();
  tr = setEase(tr, [1], 'hold');
  const c = copyRange(tr, [1, 2]);
  return c.keys[0].ease === 'hold' && !('ease' in c.keys[1]);
})());
ok('空选返回 null', copyRange(simple(), []) === null);
ok('乱序/重复下标被整理', copyRange(simple(), [3, 1, 1]).keys.length === 2);
ok('越界下标被忽略', copyRange(simple(), [0, 99]).keys.length === 1);

console.log('pasteClip');
const p1 = pasteClip(simple(), c2, 0.5);
ok('贴到 0.5：绝对时间 = 落点 + dt', (() => {
  const ts = p1.track.keys.map((k) => k.t);
  return ts.some((t) => near(t, 0.5, 1e-9)) && ts.some((t) => near(t, 1.5, 1e-9));
})(), JSON.stringify(p1.track.keys.map((k) => k.t)));
ok('落点吸到 0.05 网格', (() => {
  const r = pasteClip(simple(), c2, 0.53);
  return near(r.track.keys[1].t, 0.55, 1e-9);
})());
ok('返回的下标指向刚贴进去的帧', (() => {
  const r = pasteClip(simple(), c2, 0.5);
  return r.indices.length === 2 && near(r.track.keys[r.indices[0]].t, 0.5) && near(r.track.keys[r.indices[1]].t, 1.5);
})());
ok('轨道仍按时间升序', p1.track.keys.every((k, i) => i === 0 || k.t >= p1.track.keys[i - 1].t));
ok('不修改原轨道', (() => {
  const tr = simple();
  pasteClip(tr, c2, 0.5);
  return tr.keys.length === 4;
})());
ok('落在已有帧上：整帧覆盖并计数', (() => {
  const r = pasteClip(simple(), c2, 1);   // 1s 与 2s 都已有帧
  return r.replaced === 2 && r.track.keys.length === 4;
})());
ok('覆盖会带上曲线（不是只改姿势）', (() => {
  let tr = simple();
  tr = setEase(tr, [1], 'hold');
  const c = copyRange(tr, [1, 1]);
  const r = pasteClip(simple(), c, 2);   // 2s 那帧原本是缺省平滑
  return r.track.keys.find((k) => near(k.t, 2)).ease === 'hold';
})());
ok('放不下：整段回挪，末帧正好落在 duration', (() => {
  const r = pasteClip(simple(), c2, 3.5);   // span 1，从 3.5 起会到 4.5
  const last = r.track.keys[r.indices[r.indices.length - 1]];
  return near(last.t, 4, 1e-9) && r.shift < 0 && near(r.shift, -0.5, 1e-9);
})());
ok('回挪后内部间距不变', (() => {
  const r = pasteClip(simple(), c2, 3.5);
  const a = r.track.keys[r.indices[0]].t, b = r.track.keys[r.indices[1]].t;
  return near(b - a, 1, 1e-9);
})());
ok('剪贴板比轨道还长：报错而不是硬塞', (() => {
  const long = { span: 9, keys: [{ dt: 0, pose: {} }, { dt: 9, pose: {} }] };
  const tr = simple();
  const r = pasteClip(tr, long, 0);
  return typeof r.error === 'string' && r.track === tr;
})());
ok('空剪贴板报错', !!pasteClip(simple(), null, 0).error);
ok('两次粘贴不共享 pose 对象', (() => {
  let tr = simple();
  tr = pasteClip(tr, c2, 0.5).track;
  tr = pasteClip(tr, c2, 1.5).track;
  const a = tr.keys.find((k) => near(k.t, 0.5));
  const b = tr.keys.find((k) => near(k.t, 2.5));
  return a.pose !== b.pose && a.pose.head !== b.pose.head;
})());
ok('贴进来的曲线能求值', (() => {
  let tr = simple();
  tr = setEase(tr, [0], 'hold');
  const c = copyRange(tr, [0, 1]);
  const r = pasteClip(simple(), c, 2);   // 2s 起定格到 3s
  return near(rxOf(r.track, 2.5), 0, 1e-9);
})());
ok('粘贴后导出/导入仍成立', (() => {
  const r = pasteClip(simple(), c2, 0.5);
  const back = fromFile(JSON.parse(JSON.stringify(toFile(r.track))));
  return back.track.keys.length === r.track.keys.length;
})());

console.log('mirrorTime');
const mt = mirrorTime(simple(), [0, 1, 2]);
ok('三帧倒序：t\' = lo+hi-t', JSON.stringify(mt.track.keys.map((k) => k.t)) === JSON.stringify([0, 1, 2, 3]),
  JSON.stringify(mt.track.keys.map((k) => k.t)));
ok('值跟着一起倒（0 去了 2s，2 去了 0s）', near(rxOf(mt.track, 0), 2) && near(rxOf(mt.track, 2), 0),
  `${rxOf(mt.track, 0)} / ${rxOf(mt.track, 2)}`);
ok('区间外的帧不动', near(mt.track.keys[3].t, 3));
ok('缓存下标重映射到最后一位', mt.indices.join(',') === '0,1,2');
ok('in ↔ out 互换', (() => {
  let tr = simple();
  tr = setEase(tr, [0, 1, 2], 'in');
  const r = mirrorTime(tr, [0, 1, 2]);
  return r.track.keys.slice(0, 3).every((k) => k.ease === 'out');
})());
ok('hold / linear 自反，原样保留', (() => {
  let tr = simple();
  tr = setEase(tr, [0], 'hold');
  tr = setEase(tr, [1], 'linear');
  const r = mirrorTime(tr, [0, 1, 2]);
  /* 0s 的 hold 反到 2s、1s 的 linear 留在 1s */
  return r.track.keys[2].ease === 'hold' && r.track.keys[1].ease === 'linear' && !r.track.keys[0].ease;
})());
ok('单帧不反向（返回同一对象）', (() => {
  const tr = simple();
  return mirrorTime(tr, [1]).track === tr;
})());
ok('同一时刻的两帧不反向', (() => {
  const tr = { duration: 2, keys: [{ t: 1, pose: {} }, { t: 1, pose: {} }] };
  return mirrorTime(tr, [0, 1]).track === tr;
})());
ok('反向两次 = 原样（时间与原值都回来）', (() => {
  const tr = simple();
  const twice = mirrorTime(mirrorTime(tr, [0, 1, 2]).track, [0, 1, 2]).track;
  return JSON.stringify(twice.keys.map((k) => [k.t, (k.pose.head && k.pose.head.rx) || 0]))
    === JSON.stringify(tr.keys.map((k) => [k.t, (k.pose.head && k.pose.head.rx) || 0]));
})());
ok('只反一段：另一段顺序保持', (() => {
  const tr = simple();
  const r = mirrorTime(tr, [1, 2]);
  /* 1s 和 2s 换了位置和值，0s / 3s 没动 */
  return near(rxOf(r.track, 1), 2) && near(rxOf(r.track, 2), 1) && near(rxOf(r.track, 0), 0) && near(rxOf(r.track, 3), 3);
})());

console.log('mirrorLR');
const poseTrack = () => ({
  duration: 2,
  keys: [{
    t: 0,
    pose: {
      rarm: { rx: -1.2, rz: 0.5, bend: -0.7 },
      larm: { ry: 0.3 },
      rleg: { rx: 0.4, tx: 2 },
      body: { ry: 0.25, rx: 0.1 },
      head: { rx: 0.15, rz: 0.05 },
    },
    face: { blinkL: 0.5, gaze: { x: 0.4, y: -0.2 } },
  }],
});
ok('rarm 搬到 larm', (() => {
  const p = mirrorLR(poseTrack(), [0]).keys[0].pose;
  return p.larm && near(p.larm.rx, -1.2);
})());
ok('rz 反号（外张变另一侧外张）', (() => {
  const p = mirrorLR(poseTrack(), [0]).keys[0].pose;
  return near(p.larm.rz, -0.5);
})());
ok('rx 保号（往前抬还是往前抬）', (() => {
  const p = mirrorLR(poseTrack(), [0]).keys[0].pose;
  return near(p.larm.rx, -1.2);
})());
ok('bend 保号', (() => {
  const p = mirrorLR(poseTrack(), [0]).keys[0].pose;
  return near(p.larm.bend, -0.7);
})());
ok('larm 搬到 rarm 且 ry 反号', (() => {
  const p = mirrorLR(poseTrack(), [0]).keys[0].pose;
  return near(p.rarm.ry, -0.3);
})());
ok('tx（左右平移）反号', (() => {
  const p = mirrorLR(poseTrack(), [0]).keys[0].pose;
  return near(p.lleg.tx, -2) && near(p.lleg.rx, 0.4);
})());
ok('body.ry 反号、body.rx 不变', (() => {
  const p = mirrorLR(poseTrack(), [0]).keys[0].pose;
  return near(p.body.ry, -0.25) && near(p.body.rx, 0.1);
})());
ok('head 名字不变、rz 反号', (() => {
  const p = mirrorLR(poseTrack(), [0]).keys[0].pose;
  return p.head && near(p.head.rx, 0.15) && near(p.head.rz, -0.05);
})());
ok('面部完全不动', (() => {
  const k = mirrorLR(poseTrack(), [0]).keys[0];
  return near(k.face.blinkL, 0.5) && near(k.face.gaze.x, 0.4) && near(k.face.gaze.y, -0.2);
})());
ok('镜像两次 = 原样', (() => {
  const tr = poseTrack();
  const twice = mirrorLR(mirrorLR(tr, [0]), [0]).keys[0].pose;
  const orig = tr.keys[0].pose;
  const flat = (p) => JSON.stringify(Object.keys(p).sort().map((b) => [b, Object.keys(p[b]).sort().map((a) => [a, +p[b][a].toFixed(6)])]));
  return flat(twice) === flat(orig);
})());
ok('未选中的帧不动', (() => {
  const tr = { duration: 2, keys: [{ t: 0, pose: { rarm: { rz: 1 } } }, { t: 1, pose: { rarm: { rz: 1 } } }] };
  const r = mirrorLR(tr, [0]);
  return r.keys[1] === tr.keys[1] && near(r.keys[0].pose.larm.rz, -1);
})());
ok('没有姿势的帧：原样返回同一对象', (() => {
  const tr = { duration: 1, keys: [{ t: 0, face: {} }] };
  return mirrorLR(tr, [0]) === tr;
})());
ok('镜像后是 0 的分量被丢掉（不留 -0）', (() => {
  const tr = { duration: 1, keys: [{ t: 0, pose: { body: { ry: 0.0000001 } } }] };
  const r = mirrorLR(tr, [0]).keys[0].pose;
  return !r.body || r.body.ry === undefined;
})());
ok('曲线不受镜像影响', (() => {
  let tr = poseTrack();
  tr = setEase(tr, [0], 'hold');
  return mirrorLR(tr, [0]).keys[0].ease === 'hold';
})());

console.log('和既有编辑共存');
const flow = (() => {
  let tr = cloneTrack(ACTION_BY_ID.wave);
  const c = copyRange(tr, [0, 1, 2]);
  tr = pasteClip(tr, c, 3).track;
  tr = mirrorTime(tr, [0, 1, 2]).track;
  tr = mirrorLR(tr, [0, 1, 2]);
  return tr;
})();
ok('复制→粘贴→反向→镜像串起来不炸', flow.keys.length >= 6);
ok('串完之后仍可序列化', !!fromFile(JSON.parse(JSON.stringify(toFile(flow)))).track);

console.log(`\n${pass} 通过 / ${fail} 失败`);
if (fail) process.exit(1);
