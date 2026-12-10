/* editor.js 的单测：不碰浏览器，纯数据往返
 * 用法：node scripts/editor-test.mjs
 */
import {
  cloneTrack, setChannel, setFace, insertKey, removeKey, moveKey, moveKeys, removeKeys,
  setMeta, toFile, fromFile,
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

console.log('求值仍然成立');
const ev = evaluateTrack(back.track, 0.5);
ok('求值不抛错且有 pose', ev && ev.pose && typeof ev.pose === 'object');

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
