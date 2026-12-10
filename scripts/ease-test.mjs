/* 过渡曲线的单测：曲线数学、求值语义、序列化往返
 * 用法：node scripts/ease-test.mjs
 *
 * 这一组测试的重点不是「曲线好看」，而是三件容易搞错的事：
 * ① 曲线挂在左端那一帧（改 b.ease 不该影响 a→b 这一段）；
 * ② hold 必须真的「不动」——中间任何采样都等于左端值，且到点上确实跳过去；
 * ③ 默认值不许变。既有动作全靠 smooth，默认一改，十条内置动作的观感就全变了。
 */
import { evaluateTrack, easeCurve, EASE_MODES, EASE_IDS } from '../src/lib/timeline.js';
import { setEase, toFile, fromFile, cloneTrack } from '../src/lib/editor.js';
import { ACTION_BY_ID } from '../src/lib/actions.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

/* 两条帧的小轨道：0s 处 head.rx=0，1s 处 head.rx=1。这样任意时刻的
 * head.rx 就等于曲线本身的值，可以直接拿来比对 k。 */
const lane = (easeA, easeB) => ({
  duration: 1,
  loop: false,
  keys: [
    { t: 0, ...(easeA ? { ease: easeA } : {}), pose: { head: { rx: 0 } } },
    { t: 1, ...(easeB ? { ease: easeB } : {}), pose: { head: { rx: 1 } } },
  ],
});
const rx = (track, t) => {
  const got = evaluateTrack(track, t);
  return (got.pose.head && got.pose.head.rx) || 0;
};

console.log('easeCurve 端点与中点');
for (const id of EASE_IDS) {
  ok(`${id}: f(0)=0`, near(easeCurve(id, 0), 0));
  ok(`${id}: f(1) 端点为 ${id === 'hold' ? 0 : 1}`, near(easeCurve(id, 1), id === 'hold' ? 0 : 1));
}
ok('linear 中点 0.5', near(easeCurve('linear', 0.5), 0.5));
ok('smooth 中点 0.5（对称）', near(easeCurve('smooth', 0.5), 0.5));
ok('in 中点 0.25（慢起）', near(easeCurve('in', 0.5), 0.25));
ok('out 中点 0.75（快起）', near(easeCurve('out', 0.5), 0.75));
ok('in 在 1/4 处比 linear 慢', easeCurve('in', 0.25) < 0.25);
ok('out 在 1/4 处比 linear 快', easeCurve('out', 0.25) > 0.25);
ok('未知曲线落回 smooth', near(easeCurve('nope', 0.3), easeCurve('smooth', 0.3)));
ok('k 越界被夹到 [0,1]', near(easeCurve('linear', -3), 0) && near(easeCurve('linear', 9), 1));

console.log('曲线单调（hold 除外的四个都要单调不减）');
for (const id of EASE_IDS.filter((x) => x !== 'hold')) {
  let mono = true, prev = -1;
  for (let i = 0; i <= 100; i++) {
    const v = easeCurve(id, i / 100);
    if (v < prev - 1e-12) mono = false;
    prev = v;
  }
  ok(`${id} 单调不减`, mono);
}

console.log('默认值不许动');
ok('缺省 ease 等于 smooth（既有动作观感不变）', near(rx(lane(), 0.3), easeCurve('smooth', 0.3)));
ok('smooth 中点确实比 linear 慢一点再快一点', easeCurve('smooth', 0.2) < 0.2 && easeCurve('smooth', 0.8) > 0.8);

console.log('evaluateTrack 走曲线的值');
ok('linear 段：0.25s 处正好 0.25', near(rx(lane('linear'), 0.25), 0.25, 1e-9));
ok('in 段：0.5s 处 0.25', near(rx(lane('in'), 0.5), 0.25, 1e-9));
ok('out 段：0.5s 处 0.75', near(rx(lane('out'), 0.5), 0.75, 1e-9));
ok('hold 段：0.5s 处仍是左端值 0', near(rx(lane('hold'), 0.5), 0, 1e-9));
ok('hold 段：0.99s 处仍是 0（不是慢慢爬）', near(rx(lane('hold'), 0.99), 0, 1e-9));
ok('hold 段：到 1s 跳到 1', near(rx(lane('hold'), 1), 1, 1e-9));

console.log('曲线属于左端帧');
/* 三段轨道：0s / 1s / 2s。中间那一帧挂 hold，第一段应当还是 smooth。 */
const three = {
  duration: 2,
  loop: false,
  keys: [
    { t: 0, pose: { head: { rx: 0 } } },
    { t: 1, ease: 'hold', pose: { head: { rx: 1 } } },
    { t: 2, pose: { head: { rx: 2 } } },
  ],
};
ok('改第 2 帧的曲线不影响第 1 段', near(rx(three, 0.5), easeCurve('smooth', 0.5), 1e-9));
ok('第 2 段（第 2 帧起）是定格', near(rx(three, 1.5), 1, 1e-9));
ok('定格段结尾才跳到第 3 帧的值', near(rx(three, 2), 2, 1e-9));

console.log('循环闭环');
/* loop 时末尾补的影子帧只是「右端那个值」，它自己永远不当左端帧，
 * 所以末段用的是**最后一个真帧**的曲线。这一点容易想反，钉住它。 */
const looped = {
  duration: 2,
  keys: [
    { t: 0, ease: 'hold', pose: { head: { rx: 0 } } },
    { t: 1, pose: { head: { rx: 1 } } },
  ],
};
ok('首帧挂定格：第 1 段定住', near(rx(looped, 0.5), 0, 1e-9));
ok('末段听最后那个真帧的（缺省 smooth）', near(rx(looped, 1.5), 0.5, 1e-9));
ok('末段收回首帧的值', rx(looped, 1.999) < 1e-4);
const holdTail = {
  duration: 2,
  keys: [
    { t: 0, pose: { head: { rx: 0 } } },
    { t: 1, ease: 'hold', pose: { head: { rx: 1 } } },
  ],
};
ok('末帧挂定格：整段停在 1', near(rx(holdTail, 1.5), 1, 1e-9) && near(rx(holdTail, 1.999), 1, 1e-9));
ok('末帧挂定格 + 循环 = 回到片头硬切', near(rx(holdTail, 2), 0, 1e-9));

console.log('setEase');
let tr = cloneTrack(ACTION_BY_ID.wave);
const before = JSON.stringify(tr.keys);
let e1 = setEase(tr, [1], 'hold');
ok('写入 ease', e1.keys[1].ease === 'hold');
ok('不动原对象', JSON.stringify(tr.keys) === before);
ok('别的帧没被波及', e1.keys[0].ease === undefined && e1.keys[2].ease === undefined);
let e2 = setEase(e1, [1], 'linear');
ok('可以改成另一条曲线', e2.keys[1].ease === 'linear');
let e3 = setEase(e2, [1], 'smooth');
ok('设回 smooth 等于删字段', e3.keys[1].ease === undefined && !('ease' in e3.keys[1]));
let e4 = setEase(tr, [0, 1, 2], 'out');
ok('多选整批改', e4.keys.slice(0, 3).every((k) => k.ease === 'out'));
ok('越界下标被忽略', setEase(tr, [99, -3], 'in') === tr);
ok('空选原样返回', setEase(tr, [], 'in') === tr);
ok('非法曲线值原样返回', setEase(tr, [0], 'wobble') === tr);

console.log('序列化往返');
const file = toFile(e4);
ok('导出带上 ease', file.keys[0].ease === 'out');
const back = fromFile(JSON.parse(JSON.stringify(file)));
ok('导入恢复 ease', back.track.keys[0].ease === 'out');
ok('往返后求值一致', near(rx(back.track, 0.15), rx(e4, 0.15), 1e-9));
const dirty = JSON.parse(JSON.stringify(file));
dirty.keys[0].ease = 'wobble';
ok('导入时丢弃认不出的曲线', fromFile(dirty).track.keys[0].ease === undefined);
const sm = JSON.parse(JSON.stringify(file));
sm.keys[0].ease = 'smooth';
ok('导入时把 smooth 归一成不带字段', fromFile(sm).track.keys[0].ease === undefined);
ok('老文件（完全没有 ease 字段）照样能导入', fromFile({ format: 'mccam-track/1', duration: 1, keys: [{ t: 0 }, { t: 1, pose: { head: { rx: 1 } } }] }).track.keys.length === 2);

console.log('曲线与别的编辑操作共存');
import { moveKeys, scaleKeys, insertKey } from '../src/lib/editor.js';
const moved = moveKeys(e4, [0, 1], 0.1, 0);
ok('整组平移保住了 ease', moved.track.keys.some((k) => k.ease === 'out'));
const scaled = scaleKeys(e4, [0, 1], 0.5);
ok('区间缩放保住了 ease', scaled.track.keys.filter((k) => k.ease === 'out').length === 3);

console.log('插帧继承左边的曲线');
const held2 = { duration: 2, loop: false, keys: [{ t: 0, ease: 'hold', pose: { head: { rx: 0.3 } } }, { t: 2, pose: { head: { rx: 1 } } }] };
const ins = insertKey(held2, 1);
ok('在定格段中间插帧，新帧也挂定格', ins.track.keys[1].ease === 'hold', JSON.stringify(ins.track.keys.map((k) => k.ease)));
ok('插帧对定格段是空操作（值仍定在 0.3）', near(rx(ins.track, 0.5), 0.3, 1e-9) && near(rx(ins.track, 1.5), 0.3, 1e-9));
const plain = { duration: 2, loop: false, keys: [{ t: 0, pose: { head: { rx: 0 } } }, { t: 2, pose: { head: { rx: 1 } } }] };
const ins2 = insertKey(plain, 1);
ok('平滑段插帧不写 ease（保持缺省）', !('ease' in ins2.track.keys[1]));
/* 顺带记一笔：把一条 smooth 段切成两段 smooth **会**改变中段形状（每段各是一条
 * 独立的 S 形），这是曲线插值的固有性质，不是 bug；只有 hold 和 linear 是「可切」的。
 * 所以「插帧 = 空操作」这个保证只对定格/线性成立，上面两条断言钉的就是那两支。 */
ok('平滑段可切性预期不同（切完中点更高，非 bug）', rx(ins2.track, 0.5) > easeCurve('smooth', 0.25) + 1e-6);

console.log('样条（Hermite）');
/* 0 → 2 → 0 的拱，两端都是样条段 */
const arc = () => ({
  duration: 4,
  loop: false,
  keys: [
    { t: 0, ease: 'spline', pose: { head: { rx: 0 } } },
    { t: 2, ease: 'spline', pose: { head: { rx: 2 } } },
    { t: 4, pose: { head: { rx: 0 } } },
  ],
});
const A1 = arc();
ok('样条标量兜底等于 smooth（blink 这类通道用）', near(easeCurve('spline', 0.3), easeCurve('smooth', 0.3)));
ok('样条过关键帧', near(rx(A1, 2), 2, 1e-9) && near(rx(A1, 0), 0) && near(rx(A1, 4), 0));
/* 拱形 0→2→0：顶点切线被压成 0，能量只能提前释放，
 * 于是 1/4 处就已经走过 1.25（线性是 1）—— 这是「先冲后收」，不是鼓包 */
ok('样条先冲后收（1/4 处 1.25，高于线性的 1）', near(rx(A1, 1), 1.25, 0.02), rx(A1, 1).toFixed(3));

/* 非对称的三帧：检查拐点处一阶连续（切线只有一条，左右共用） */
const A2 = { duration: 4, loop: false, keys: [
  { t: 0, ease: 'spline', pose: { head: { rx: 0 } } },
  { t: 1, ease: 'spline', pose: { head: { rx: 1 } } },
  { t: 4, pose: { head: { rx: 2 } } },
] };
const dAt = (tr, t, side) => {
  const h = 2e-4;
  return side < 0 ? (rx(tr, t) - rx(tr, t - h)) / h : (rx(tr, t + h) - rx(tr, t)) / h;
};
ok('样条在拐点一阶连续', near(dAt(A2, 1, -1), dAt(A2, 1, 1), 0.02),
  `${dAt(A2, 1, -1).toFixed(3)} vs ${dAt(A2, 1, 1).toFixed(3)}`);
ok('拐点切线非零（不是被压平的 smooth）', Math.abs(dAt(A2, 1, 1)) > 0.1);

/* 切开形状不变：这是样条相对 smooth 的核心理由 */
const base = arc();
const cut = insertKey(base, 1).track;
let devS = 0, devM = 0;
for (let i = 0; i <= 400; i++) devS = Math.max(devS, Math.abs(rx(cut, i / 100) - rx(base, i / 100)));
const baseM = { duration: 4, loop: false, keys: [
  { t: 0, pose: { head: { rx: 0 } } }, { t: 2, pose: { head: { rx: 2 } } }, { t: 4, pose: { head: { rx: 0 } } } ] };
const cutM = insertKey(baseM, 1).track;
for (let i = 0; i <= 400; i++) devM = Math.max(devM, Math.abs(rx(cutM, i / 100) - rx(baseM, i / 100)));
ok('样条段切开后形状不变（偏差 < 1e-3）', devS < 1e-3, devS.toExponential(2));
ok('同一切法在 smooth 段上会变形（> 0.1，这才是要样条的原因）', devM > 0.1, devM.toFixed(3));

/* 过冲：样条会越过相邻帧的值。跟随/甩尾靠的就是这一点，钉住它 */
const Ov = { duration: 2, loop: false, keys: [
  { t: 0, ease: 'spline', pose: { head: { rx: 0 } } },
  { t: 1, ease: 'spline', pose: { head: { rx: 1 } } },
  { t: 2, pose: { head: { rx: 1 } } },
] };
let peak = 0;
for (let i = 0; i <= 100; i++) peak = Math.max(peak, rx(Ov, 1 + i / 100));
ok('样条会过冲（越过 1，是甩尾不是 bug）', peak > 1.02, peak.toFixed(3));

/* 钉住的切线只在样条段生效：smooth 段带 tan 也按原样 */
const withTan = { duration: 1, loop: false, keys: [
  { t: 0, pose: { head: { rx: 0 } }, tan: { head: { rx: 9 } } },
  { t: 1, pose: { head: { rx: 1 } } } ] };
ok('smooth 段忽略 tan', near(rx(withTan, 0.3), rx(lane(), 0.3)));

/* ── 表情通道也走同一条插值 ────────────────────────────────────────────
 * 嘴形（-1..1）和张嘴（0..1）是后加的两个标量通道。它们要是没进 blendFace，
 * 数据上改了、脸上永远不变 —— 而且「改一个数」看起来是对的，最难查。 */
console.log('表情通道');
const expr = (ease = 'linear') => ({
  id: 'custom', builtin: false, name: 'e', duration: 1, loop: false,
  keys: [{ t: 0, pose: {}, face: { mouth: -1, open: 0 }, ...(ease !== 'linear' ? { ease } : {}) },
    { t: 1, pose: {}, face: { mouth: 1, open: 1 } }],
});
const ef = (tr, t) => evaluateTrack(tr, t).face;
ok('线性段中间是 0（-1 → 1 的中点是平嘴）', near(ef(expr('linear'), 0.5).mouth, 0, 1e-9), String(ef(expr('linear'), 0.5).mouth));
ok('张嘴也插值', near(ef(expr('linear'), 0.5).open, 0.5, 1e-9));
ok('hold 段前一刻还是 -1', near(ef(expr('hold'), 0.99).mouth, -1, 1e-9));
ok('smooth 段两端仍是精确值', near(ef(expr('smooth'), 0).mouth, -1, 1e-9) && near(ef(expr('smooth'), 1).mouth, 1, 1e-9));
ok('来路不明的通道不会凭空出现', ef(expr('linear'), 0.5).nonExistent === undefined);

console.log(`\n${pass} 通过 / ${fail} 失败`);
if (fail) process.exit(1);
