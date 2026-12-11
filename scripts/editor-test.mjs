/* editor.js 的单测：不碰浏览器，纯数据往返
 * 用法：node scripts/editor-test.mjs
 */
import {
  cloneTrack, setChannel, setFace, insertKey, removeKey, moveKey, moveKeys, removeKeys,
  scaleKeys, setMeta, toFile, fromFile, mirrorTime, mirrorLR, cutRange, insertTime,
} from '../src/lib/editor.js';
import { evaluateTrack } from '../src/lib/timeline.js';
import { ACTION_BY_ID } from '../src/lib/actions.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

console.log('cloneTrack');
const src = ACTION_BY_ID.wave;
let t = cloneTrack(src);
ok('副本不共享 keys 引用', t.keys !== src.keys);
t = setChannel(t, 1, 'rarm', 'rz', -0.5);
ok('改副本不动原轨道', near(src.keys[1].pose.rarm.rz, -2.30), String(src.keys[1].pose.rarm.rz));
ok('副本已改', near(t.keys[1].pose.rarm.rz, -0.5));
ok('id 变成 custom', t.id === 'custom' && t.builtin === false && t.source === 'wave');

console.log('setChannel');
let t2 = cloneTrack(ACTION_BY_ID.nod);
t2 = setChannel(t2, 0, 'head', 'rx', 0.5);
ok('设值写进 pose', near(t2.keys[0].pose.head.rx, 0.5));
t2 = setChannel(t2, 0, 'head', 'rx', 0);
ok('设 0 删字段', t2.keys[0].pose.head === undefined);
t2 = setChannel(t2, 0, 'head', 'ry', 0.2);
t2 = setChannel(t2, 0, 'head', 'ry', 0);
ok('只剩零时整骨被删', t2.keys[0].pose.head === undefined);

console.log('setFace');
let t3 = cloneTrack(ACTION_BY_ID.nod);
t3 = setFace(t3, 0, 'blinkL', 0.8);
ok('blink 写进 face', near(t3.keys[0].face.blinkL, 0.8));
t3 = setFace(t3, 0, 'gazeX', 0.5);
t3 = setFace(t3, 0, 'gazeY', 0.25);
ok('gaze 合并成对象', near(t3.keys[0].face.gaze.x, 0.5) && near(t3.keys[0].face.gaze.y, 0.25));
t3 = setFace(t3, 0, 'gazeX', 0);
t3 = setFace(t3, 0, 'gazeY', 0);
ok('gaze 归零后删掉', t3.keys[0].face.gaze === undefined);

console.log('insertKey');
let t4 = cloneTrack(ACTION_BY_ID.wave);
const at1 = evaluateTrack(t4, 1.0);
const r4 = insertKey(t4, 1.0);
ok('插帧返回有效下标', r4.index >= 0, String(r4.index));
ok('帧数 +1', r4.track.keys.length === t4.keys.length + 1);
ok('插入帧按时间排序', r4.track.keys.every((k, i, a) => i === 0 || a[i - 1].t <= k.t));
ok('插入帧内容是当时求值结果', near(r4.track.keys[r4.index].pose.rarm.rz, at1.pose.rarm.rz, 1e-3),
  `${r4.track.keys[r4.index].pose.rarm.rz} vs ${at1.pose.rarm.rz}`);
const again = insertKey(r4.track, 1.0);
ok('同一点重复插帧被拒', again.index < 0);

console.log('removeKey / moveKey');
let t5 = removeKey(r4.track, 0);
ok('删帧后帧数 -1', t5.keys.length === r4.track.keys.length - 1);
ok('只剩一帧时不再删', removeKey({ ...t5, keys: [t5.keys[0]] }, 0).keys.length === 1);
const mv = moveKey(t5, 2, 0.1);
ok('移帧后仍有序', mv.track.keys.every((k, i, a) => i === 0 || a[i - 1].t <= k.t));
ok('移帧返回新下标', mv.index >= 0 && near(mv.track.keys[mv.index].t, 0.1));

console.log('moveKeys / removeKeys');
/* 自己造一条干净的轨道：步长 0.5 s，五个帧，不依赖内置动作的节奏 */
const mk5 = () => ({
  id: 'custom', builtin: false, name: 'grid', duration: 2, loop: false,
  keys: [0, 0.5, 1, 1.5, 2].map((tt) => ({ t: tt, pose: {}, face: {} })),
});
const g = mk5();
const m1 = moveKeys(g, [0, 1, 2], 0.3, 1);
ok('多选整体平移', [0, 1, 2].every((i) => near(m1.track.keys[i].t, g.keys[i].t + 0.3)),
  JSON.stringify(m1.track.keys.map((k) => k.t)));
ok('未选中的帧不动', near(m1.track.keys[3].t, 1.5) && near(m1.track.keys[4].t, 2));
ok('返回主动帧新下标', near(m1.track.keys[m1.index].t, 0.8), 'idx=' + m1.index + ' t=' + m1.track.keys[m1.index]?.t);
ok('返回整组新下标', m1.indices.length === 3, JSON.stringify(m1.indices));

/* 关键性质：撞到边界时整组一起停，不是逐帧夹 —— 逐帧夹会把三帧挤成一帧 */
const m2 = moveKeys(g, [0, 1, 2], -9, 0);
const ts2 = [0, 1, 2].map((i) => m2.track.keys[i].t);
ok('越界时整组夹到 0 起点', near(ts2[0], 0));
ok('越界后相对间距不变（没被挤平）', near(ts2[1] - ts2[0], 0.5) && near(ts2[2] - ts2[0], 1), JSON.stringify(ts2));
const m3 = moveKeys(g, [2, 3, 4], 9, 4);
const ts3 = [2, 3, 4].map((i) => m3.track.keys[i].t);
ok('越上界时整组夹到 duration', near(ts3[2], 2) && near(ts3[2] - ts3[0], 1), JSON.stringify(ts3));

/* 吸附锚点是主动帧：位移落在 0.05 网格上，其余帧保持跟它的距离 */
const m4 = moveKeys(g, [1, 3], 0.19, 1);
ok('位移吸附到 0.05 网格', near(m4.track.keys[0].t % 0.05, 0, 1e-6) || near(m4.track.keys[1].t % 0.05, 0, 1e-6),
  JSON.stringify(m4.track.keys.map((k) => k.t)));
ok('dt=0 时原样返回', moveKeys(g, [1, 2], 0, 1).track === g);
ok('空选择原样返回', moveKeys(g, [], 0.5, 0).track === g);
ok('还是一帧都没多出来', m1.track.keys.length === 5);

const rm = removeKeys(g, [1, 3]);
ok('批量删帧', rm.keys.length === 3 && rm.keys.every((k) => near(k.t, 0) || near(k.t, 1) || near(k.t, 2)),
  JSON.stringify(rm.keys.map((k) => k.t)));
ok('删光时保留原轨道（至少留一帧）', removeKeys(g, [0, 1, 2, 3, 4]) === g);
ok('删帧不改原轨道', g.keys.length === 5);

console.log('scaleKeys');
/* 左端不动是这条的全部约定：0.0 / 0.5 / 1.0 三帧，压一半 → 0.0 / 0.25 / 0.5 */
const s1 = scaleKeys(g, [0, 1, 2], 0.5);
ok('左端不动', near(s1.track.keys[0].t, 0), JSON.stringify(s1.track.keys.map((k) => k.t)));
ok('区间压短一半', near(s1.track.keys[1].t, 0.25) && near(s1.track.keys[2].t, 0.5),
  JSON.stringify(s1.track.keys.map((k) => k.t)));
ok('没选中的帧不动', near(s1.track.keys[3].t, 1.5) && near(s1.track.keys[4].t, 2));
ok('缩放后仍按时间升序', s1.track.keys.every((k, i, a) => i === 0 || a[i - 1].t <= k.t));
ok('返回的 factor 是实际用上的', near(s1.factor, 0.5), String(s1.factor));
ok('返回整组新下标', s1.indices.length === 3, JSON.stringify(s1.indices));

const s2 = scaleKeys(g, [0, 1, 2], 2);
/* 缩放会把选中的帧推到没选中的帧后面，所以只能按返回的下标读，不能按原来的位置读 */
ok('区间拉长一倍', JSON.stringify(s2.indices.map((i) => s2.track.keys[i].t)) === JSON.stringify([0, 1, 2]),
  JSON.stringify([s2.indices, s2.track.keys.map((k) => k.t)]));

/* 拉长到超过 duration 要夹住并报 clamped，而不是偷偷改时长 */
const s3 = scaleKeys(g, [2, 3, 4], 4);
ok('越界时夹到 duration', near(Math.max(...s3.track.keys.map((k) => k.t)), 2),
  JSON.stringify(s3.track.keys.map((k) => k.t)));
ok('越界时置 clamped', s3.clamped === true);
ok('夹取不改轨道时长', s3.track.duration === g.duration);
ok('没越界时不乱报 clamped', s2.clamped === false);

/* 缩放不吸附 0.05 网格：等比关系比对齐网格重要。0.77 会算出 0.385 这种
 * 明显不在 20 fps 帧格上的时刻（用 0.5/0.8 这类整数比是看不出差别的） */
const s4 = scaleKeys(g, [0, 1, 2, 3], 0.77);
const s4t = s4.indices.map((i) => s4.track.keys[i].t);
ok('缩放结果不硬吸网格', Math.abs(s4t[1] * 20 - Math.round(s4t[1] * 20)) > 1e-6, JSON.stringify(s4t));

ok('factor=1 原样返回', scaleKeys(g, [0, 1, 2], 1).track === g);
ok('factor<=0 原样返回', scaleKeys(g, [0, 1, 2], 0).track === g && scaleKeys(g, [0, 1, 2], -2).track === g);
ok('只选一帧没法缩放', scaleKeys(g, [1], 0.5).track === g);
ok('空选择没法缩放', scaleKeys(g, [], 0.5).track === g);
ok('同 t 的一叠帧没法缩放', scaleKeys({ ...g, keys: [{ t: 1, pose: {}, face: {} }, { t: 1, pose: {}, face: {} }] }, [0, 1], 0.5).track.keys[0].t === 1);
ok('不改原轨道', g.keys[1].t === 0.5);

/* 缩放和撤销能配：scaleKeys 产出的是一条正常轨道，往返序列化没问题 */
const sFile = fromFile(JSON.parse(JSON.stringify(toFile(s1.track))));
ok('缩放后的轨道能序列化往返', !!sFile.track && sFile.track.keys.length === 5, sFile.error);

console.log('setMeta');
const t6 = setMeta(t5, { duration: 7 });
ok('时长可改', t6.duration === 7 && t5.duration !== 7);

console.log('文件往返');
const file = toFile(t6);
ok('带格式号', file.format === 'mccam-track/1');
const back = fromFile(JSON.parse(JSON.stringify(file)));
ok('往返无错', !!back.track, back.error);
ok('往返帧数一致', back.track.keys.length === t6.keys.length);
ok('往返时长一致', near(back.track.duration, 7));
const bad = fromFile({ format: 'nope' });
ok('错格式被拒', !!bad.error);

console.log('样条切开（钉切线）');
const arc = {
  duration: 4, loop: false,
  keys: [
    { t: 0, ease: 'spline', pose: { head: { rx: 0 } } },
    { t: 2, ease: 'spline', pose: { head: { rx: 2 } } },
    { t: 4, pose: { head: { rx: 0 } } },
  ],
};
const cut = insertKey(arc, 1).track;
const dx = (tr, t) => (evaluateTrack(tr, t).pose.head || {}).rx || 0;
const slope = (tr, t) => (dx(tr, t + 1e-3) - dx(tr, t - 1e-3)) / 2e-3;
ok('切开后三帧都钉了切线', cut.keys.slice(0, 3).every((k) => k.tan && k.tan.head && k.tan.head.rx != null));
ok('新帧的切线等于切开前那一点的导数', near(cut.keys[1].tan.head.rx, slope(arc, 1), 0.02),
  `${cut.keys[1].tan.head.rx.toFixed(4)} vs ${slope(arc, 1).toFixed(4)}`);
let dev = 0;
for (let i = 0; i <= 400; i++) dev = Math.max(dev, Math.abs(dx(cut, i / 100) - dx(arc, i / 100)));
ok('切开前后求值几乎相同（< 1e-3）', dev < 1e-3, dev.toExponential(2));
ok('顶点那帧钉住的是 0（导数为 0 也要写出来）', Math.abs(cut.keys[2].tan.head.rx) < 1e-6);

console.log('挪帧会让切线过期');
const moved = moveKey(cut, 1, 1.5).track;
ok('moveKey 丢掉被挪帧的 tan', moved.keys.find((k) => Math.abs(k.t - 1.5) < 1e-6).tan === undefined);

console.log('镜像/倒放里的切线');
const mir = mirrorTime(cut, [0, 1, 2]);
ok('时间反向时切线反号', near(mir.track.keys[0].tan.head.rx, -cut.keys[2].tan.head.rx, 1e-9)
  && near(mir.track.keys[2].tan.head.rx, -cut.keys[0].tan.head.rx, 1e-9));
const lr = { duration: 2, loop: false, keys: [
  { t: 0, pose: { rarm: { rx: 0.5, ry: 0.4, rz: 0.3 } }, tan: { rarm: { rx: 1, ry: 2, rz: 3 } } },
  { t: 2, pose: { rarm: { rx: 0 } } },
] };
const lrm = mirrorLR(lr, [0]);
ok('左右镜像：切线换到另一条胳膊', !!lrm.keys[0].tan.larm && !lrm.keys[0].tan.rarm);
ok('左右镜像：rx 保号、ry/rz 反号', near(lrm.keys[0].tan.larm.rx, 1) && near(lrm.keys[0].tan.larm.ry, -2) && near(lrm.keys[0].tan.larm.rz, -3));

console.log('动作文件带上切线');
const round = fromFile(JSON.parse(JSON.stringify(toFile(cut)))).track;
ok('导出再导入后切线还在', round.keys[1].tan && near(round.keys[1].tan.head.rx, cut.keys[1].tan.head.rx, 1e-9));
let devR = 0;
for (let i = 0; i <= 200; i++) devR = Math.max(devR, Math.abs(dx(round, i / 50) - dx(cut, i / 50)));
ok('往返后曲线不变', devR < 1e-9, devR.toExponential(2));

console.log('求值仍然成立');
const ev = evaluateTrack(back.track, 0.5);
ok('求值不抛错且有 pose', ev && ev.pose && typeof ev.pose === 'object');

/* ── 掐掉区间 / 插入空档 ─────────────────────────────────────────────── */
console.log('掐掉区间');
const cg = {
  id: 'custom', builtin: false, name: 'c', duration: 4, loop: false,
  keys: [
    { t: 0, pose: { body: { rx: 0 } } },
    { t: 1, pose: { body: { rx: 1 } }, ease: 'hold' },
    { t: 2, pose: { body: { rx: 2 } }, tan: { body: { rx: 9 } } },
    { t: 3, pose: { body: { rx: 3 } } },
    { t: 4, pose: { body: { rx: 4 } } },
  ],
};
const cut1 = cutRange(cg, 0.5, 1.5);
ok('切口之后的帧整体前移 1s', [0, 1, 2, 3].every((t, i) => near(cut1.keys[i].t, t)),
  JSON.stringify(cut1.keys.map((k) => k.t)));
ok('切口里的帧被掐掉', cut1.keys.length === 4, String(cut1.keys.length));
ok('时长跟着缩短 1s', near(cut1.duration, 3), String(cut1.duration));
ok('切口右边的第一帧丢了 tan（左邻居换了人）', cut1.keys[1].tan === undefined, JSON.stringify(cut1.keys[1].tan));
ok('被掐掉的那帧的 ease 一起走了', cut1.keys[1].ease === undefined, String(cut1.keys[1].ease));
ok('切口左边的帧原样不动', near(cut1.keys[0].t, 0) && near(cut1.keys[0].pose.body.rx, 0));

const cutSame = cutRange(cg, 1, 1);
ok('空区间原样返回（调用方靠它判断「什么都没做」）', cutSame === cg);

const cutTail = cutRange(cg, 3, 4);
ok('掐尾巴：末尾那帧被吃掉、不留同时刻两帧', cutTail.keys.length === 4 && near(cutTail.keys[3].t, 3) && near(cutTail.duration, 3),
  JSON.stringify(cutTail.keys.map((k) => k.t)) + ' dur=' + cutTail.duration);
const cutAll = cutRange(cg, 0, 4);
ok('整条都会被掐掉时不干', cutAll === cg);

console.log('插入空档');
const ins = insertTime(cg, 1, 0.5);
ok('播放头之后的帧整体后移 0.5s', near(ins.keys[1].t, 1.5) && near(ins.keys[4].t, 4.5), JSON.stringify(ins.keys.map((k) => k.t)));
ok('播放头之前的帧不动', near(ins.keys[0].t, 0));
ok('时长变长 0.5s', near(ins.duration, 4.5), String(ins.duration));
ok('正好落在播放头上的帧也后移（留白在这一帧之前）', near(ins.keys[1].t, 1.5));
ok('插空档不动任何值', ins.keys[2].pose.body.rx === 2);
ok('零宽度插入原样返回', insertTime(cg, 1, 0) === cg);
ok('插入之后再掐回去，帧数一致（不是严格可逆，但不该丢帧）', cutRange(ins, 1, 1.5).keys.length === cg.keys.length);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
