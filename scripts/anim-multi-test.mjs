/* 动画多选：选择集合、批量删、批量改值
 * 索引是「第几帧」，删一帧后面全错位 —— 批量删必须一次 removeKeys([...])。
 */
import { initialAnim, pickKey, pickKeys, deleteKeys, setValueMany, moveAnimKeys, copyAction } from '../src/state/anim.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (extra ? '  ' + extra : '')); } };

const track = {
  duration: 4,
  keys: [0, 1, 2, 3, 4].map((v) => ({ t: v, pose: { rarm: { rz: v } } })),
};
const base = { ...initialAnim, track, sel: 0, multi: [0] };
const vals = (a) => a.track.keys.map((k) => +((k.pose?.rarm?.rz) || 0).toFixed(3));

console.log('选择');
ok('初始只有一帧', base.multi.length === 1 && base.multi[0] === 0);
const one = pickKey(base, 2);
ok('普通点选 = 只选这一帧', one.sel === 2 && one.multi.length === 1 && one.multi[0] === 2);
const add = pickKey(one, 4, true);
ok('Shift 点选 = 追加', add.multi.join(',') === '2,4' && add.sel === 4, JSON.stringify(add.multi));
const off = pickKey(add, 2, true);
ok('再 Shift 点一次 = 移出', off.multi.join(',') === '4', JSON.stringify(off.multi));
const boxed = pickKeys(base, [3, 1, 2]);
ok('框选按索引排序', boxed.multi.join(',') === '1,2,3');
const boxedAdd = pickKeys(boxed, [4], true);
ok('Shift 框选 = 并集', boxedAdd.multi.join(',') === '1,2,3,4');
ok('框选没命中就原样', pickKeys(base, [99]) === base);

console.log('批量删');
const del = deleteKeys(base, [1, 3]);
ok('一次删两帧', del.track.keys.length === 3, String(del.track.keys.length));
ok('删的是对的那几帧', vals(del).join(',') === '0,2,4', vals(del).join(','));
ok('选中的索引被夹回轨道内', del.sel >= 0 && del.sel < del.track.keys.length, String(del.sel));
ok('删完清空多选', del.multi.length === 0);
ok('只剩一帧时拒绝删空', deleteKeys({ ...base, track: { ...track, keys: [track.keys[0]] } }, [0]).track.keys.length === 1);

console.log('批量改值');
const moved = setValueMany(base, [1, 2], 'rarm', 'rz', 0.5);
ok('同一个 Δ 加到每一帧', vals(moved).join(',') === '0,1.5,2.5,3,4', vals(moved).join(','));
ok('多选集合保留', moved.multi.join(',') === '1,2');
const clamped = setValueMany(base, [3, 4], 'rarm', 'rz', 10, -1, 2);
ok('每帧都被上下界夹住', clamped.track.keys[3].pose.rarm.rz === 2 && clamped.track.keys[4].pose.rarm.rz === 2);
ok('没轨道时不动', setValueMany(base, [], 'rarm', 'rz', 1) === base);

console.log('批量平移时间');
const times = (a) => a.track.keys.map((k) => +k.t.toFixed(2));
const slid = moveAnimKeys(base, [1, 2], 0.5);
ok('整组整体加 Δ', times(slid).join(',') === '0,1.5,2.5,3,4', times(slid).join(','));
ok('间距不变', slid.track.keys[2].t - slid.track.keys[1].t === 1);
ok('多选集合保留', slid.multi.join(',') === '1,2');
const pushRight = moveAnimKeys(base, [1, 2], 10);
ok('右侧被未选中邻居挡住', pushRight.track.keys[1].t === 1.99 && pushRight.track.keys[2].t === 2.99, times(pushRight).join(','));
const pushLeft = moveAnimKeys(base, [1, 2], -10);
ok('左侧被 0 和邻居挡住', pushLeft.track.keys[1].t === 0.01 && pushLeft.track.keys[2].t === 1.01, times(pushLeft).join(','));
const spread = moveAnimKeys({ ...base, track: { ...track, duration: 6 } }, [0, 2, 4], 0.3);
ok('不连续也能整组移', times(spread).join(',') === '0.3,1,2.3,3,4.3', times(spread).join(','));
ok('Δ=0 返回原对象', moveAnimKeys(base, [1, 2], 0) === base);

console.log('复制动作重置选择');
const copied = copyAction({ ...base, multi: [1, 2, 3] }, 'wave');
ok('复制内置动作后只剩第一帧', copied.multi.length === 0 && copied.sel === 0);

console.log(`\nanim-multi-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
