/* 本地动作库：读 / 写 / 覆盖 / 脏数据
 * 用法：node scripts/library-test.mjs
 *
 * 存储层的好处是全是纯逻辑，坏数据、配额、同名覆盖都能在这里钉死，
 * 不用开浏览器。UI 那条路（存进去 → 刷新 → 还在）由 library-ui.mjs 走真浏览器。
 */
import {
  LIB_KEY, LIB_MAX, readLibrary, writeLibrary, addEntry, dropEntry, findEntry, entryLabel,
} from '../src/lib/library.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => {
  if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (extra ? '  ' + extra : '')); }
};

const store = () => {
  const m = new Map();
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
};

const track = (n = 3, name = '走路') => ({
  id: 'custom', builtin: false, name, duration: n * 0.5, loop: true,
  keys: Array.from({ length: n }, (_, i) => ({
    t: i * 0.5, pose: { body: { rx: 0.1 * i } }, face: {},
    ...(i === 1 ? { ease: 'spline' } : {}),
    ...(i === 1 ? { tan: { body: { rx: 2.5 } } } : {}),
  })),
});

/* ── 空库 ── */
ok('没有存储对象时是空库（不抛）', Array.isArray(readLibrary(null)) && readLibrary(null).length === 0);
const s0 = store();
ok('从没存过是空库', readLibrary(s0).length === 0);

/* ── 存 → 读 ── */
const t1 = track(4, '走路');
const a1 = addEntry([], '走路', t1, 1000);
ok('addEntry 给出条目与列表', a1.list.length === 1 && a1.entry.name === '走路');
ok('没覆盖任何人', a1.replaced === false);
writeLibrary(s0, a1.list);
const back = readLibrary(s0);
ok('存进去能读回来', back.length === 1 && back[0].name === '走路');
ok('关键帧数没丢', back[0].track.keys.length === 4);
ok('样条切线 tan 活过来了', back[0].track.keys[1].tan?.body?.rx === 2.5, JSON.stringify(back[0].track.keys[1]));
ok('ease 也活着', back[0].track.keys[1].ease === 'spline');
ok('条目自带的名字写进了 track.name', back[0].track.name === '走路');
ok('builtin 被按成 false（库里的动作一定是可编辑的）', back[0].track.builtin === false);

/* ── 同名覆盖 ── */
const a2 = addEntry(a1.list, '走路', track(6, '走路'), 2000);
ok('同名不新增一条', a2.list.length === 1);
ok('同名报「覆盖了」', a2.replaced === true);
ok('覆盖后 id 不变（下拉不用重新指）', a2.entry.id === a1.entry.id);
ok('覆盖后帧数换成新的', a2.list[0].track.keys.length === 6);
ok('覆盖后排到最前', a2.list[0].savedAt === 2000);

/* ── 空名 ── */
const a3 = addEntry([], '   ', track(2, 'x'), 3000);
ok('空名给默认名', a3.entry.name === '未命名 1', a3.entry.name);
const a4 = addEntry(a3.list, '', track(2, 'y'), 3001);
ok('第二个空名不撞第一个', a4.entry.name === '未命名 2', a4.entry.name);

/* ── 名字长度 ── */
const a5 = addEntry([], 'x'.repeat(80), track(2), 4000);
ok('名字截到 40 字', a5.entry.name.length === 40, String(a5.entry.name.length));

/* ── 删除 ── */
const two = addEntry(addEntry([], 'a', track(2, 'a'), 1).list, 'b', track(3, 'b'), 2).list;
ok('两条都在', two.length === 2);
const dropped = dropEntry(two, two[0].id);
ok('删只删一条', dropped.length === 1 && dropped[0].name !== two[0].name);
ok('删不存在的 id 不动', dropEntry(two, 'nope').length === 2);
ok('findEntry 找得到 / 找不到给 null', findEntry(two, two[1].id).name === two[1].name && findEntry(two, 'nope') === null);

/* ── 脏数据 ── */
const bad = store();
bad.setItem(LIB_KEY, '{不是 json');
ok('存储里是乱码 → 空库（不抛）', readLibrary(bad).length === 0);
const bad2 = store();
bad2.setItem(LIB_KEY, JSON.stringify({ nope: 1 }));
ok('存储里是对象不是数组 → 空库', readLibrary(bad2).length === 0);
const bad3 = store();
bad3.setItem(LIB_KEY, JSON.stringify([
  null, 7, 'x',
  { id: 'a', name: '好', track: { format: 'mccam-track/1', name: '好', duration: 1.5, loop: true, keys: track(3, '好').keys } },
  { id: 'b', name: '坏', track: { format: 'nope' } },
  { id: 'c', name: '没帧', track: { format: 'mccam-track/1', duration: 1, keys: [] } },
]));
const mixed = readLibrary(bad3);
ok('脏元素被丢掉、好元素留下', mixed.length === 1 && mixed[0].name === '好', JSON.stringify(mixed.map((e) => e.name)));
ok('丢掉的条目不会带一个 undefined 的 track 出去', mixed.every((e) => e.track && Array.isArray(e.track.keys)));

/* ── 配额 ── */
const big = [];
for (let i = 0; i < LIB_MAX + 5; i++) big.push(addEntry(big, 'e' + i, track(2, 'e' + i), i).list[0]);
const sBig = store();
writeLibrary(sBig, big);
ok(`写回时截到 ${LIB_MAX} 条`, readLibrary(sBig).length === LIB_MAX, String(readLibrary(sBig).length));

/* ── 写入失败不抛 ── */
const quota = { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } };
ok('配额满了 writeLibrary 返回 false（不抛）', writeLibrary(quota, a1.list) === false);

/* ── 下拉标签 ── */
ok('标签带名字和帧数', entryLabel(back[0]) === '走路 · 4 帧', entryLabel(back[0]));
ok('空条目给空串', entryLabel(null) === '');

/* ── 存的就是能直接跑的轨道 ── */
ok('duration 保留', back[0].track.duration === 2);
ok('loop 保留', back[0].track.loop === true);
ok('savedAt 保留', back[0].savedAt === 1000);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
