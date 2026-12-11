/* 曲线视图的布局 / 命中 / 拖拽换算（纯函数层）
 * 这一层错了，手感就是「拖不到、拖反了」，而画面上只表现为一根线乱动。
 */
import { layoutChannel, hitTest, dragKeyValue, dragTangent, yOf, xToT, zoomView, PAD } from '../src/lib/curveView.js';
import { setTangent, channelsOf, faceValue } from '../src/lib/curve.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (extra ? '  ' + extra : '')); } };

const track = {
  duration: 2,
  keys: [
    { t: 0, pose: { rarm: { rz: 0 } } },
    { t: 1, pose: { rarm: { rz: 1 } } },
    { t: 2, pose: { rarm: { rz: 0 } } },
  ],
};

console.log('布局');
const L = layoutChannel(track, 'rarm', 'rz', 300, 110);
ok('采样点数 = 120 段 + 1', L.pts.length === 121, String(L.pts.length));
ok('三个关键帧都画出来', L.keys.length === 3);
ok('时间轴两端留了边距', L.toX(0) === PAD.l && Math.abs(L.toX(2) - (300 - PAD.r)) < 1e-9, `${L.toX(0)} .. ${L.toX(2)}`);
ok('值大的在上面', yOf(L, 1) < yOf(L, 0), `${yOf(L, 1)} < ${yOf(L, 0)}`);
ok('纵轴换算可逆', Math.abs(L.valueAtY(L.toY(1)) - 1) < 1e-6, String(L.valueAtY(L.toY(1))));

console.log('像素 → 时间');
ok('toX / xToT 互逆', Math.abs(xToT(L, L.toX(1.2)) - 1.2) < 1e-9, String(xToT(L, L.toX(1.2))));
ok('画布左外夹到 0', xToT(L, -80) === 0);
ok('画布右外夹到时长', xToT(L, 999) === 2);

console.log('命中');
const k1 = L.keys[1];
ok('点到方块正中 = 这个关键帧', hitTest(L, k1.x, k1.y)?.kind === 'key' && hitTest(L, k1.x, k1.y)?.i === 1);
ok('点右手柄 = out 侧', hitTest(L, k1.hOut.x, k1.hOut.y)?.side === 'out', JSON.stringify(hitTest(L, k1.hOut.x, k1.hOut.y)));
ok('点左手柄 = in 侧', hitTest(L, k1.hIn.x, k1.hIn.y)?.side === 'in');
ok('空白处不命中', hitTest(L, k1.x + 40, k1.y + 40) === null);

console.log('拖拽');
ok('往上拖值变大', dragKeyValue(L, k1.y - 12) > 1, String(dragKeyValue(L, k1.y - 12)));
ok('往下拖值变小', dragKeyValue(L, k1.y + 12) < 1);
ok('拖出画布被值域夹住', dragKeyValue(L, -999) === L.hi && dragKeyValue(L, 9999) === L.lo, `${dragKeyValue(L, -999)} / ${dragKeyValue(L, 9999)}`);
ok('右手柄往上拖 = 正切线', dragTangent(L, 1, 'out', k1.hOut.x, k1.hOut.y - 10) > 0,
  String(dragTangent(L, 1, 'out', k1.hOut.x, k1.hOut.y - 10)));
ok('左手柄往上拖也是正切线（方向由 in/out 决定，不由符号猜）', dragTangent(L, 1, 'in', k1.hIn.x, k1.hIn.y - 10) > 0);

console.log('钉住的切线');
{
  const pinned = setTangent(track, 1, 'rarm', 'rz', 2.5, 'out');
  const L2 = layoutChannel(pinned, 'rarm', 'rz', 300, 110);
  ok('钉住之后 out 侧标记为 pinned', L2.keys[1].pinnedOut === true);
  ok('in 侧没被顺手改掉', L2.keys[1].pinnedIn === false);
  /* split 的语义是「两侧都钉住且不相等」——只钉一侧还不算分叉 */
  ok('只钉一侧不算分叉', L2.keys[1].split === false);
  const both = setTangent(pinned, 1, 'rarm', 'rz', -1, 'in');
  ok('两侧都钉且不同 = 分叉', layoutChannel(both, 'rarm', 'rz', 300, 110).keys[1].split === true);
  ok('拖右臂换算出的斜率接近钉住值', Math.abs(dragTangent(L2, 1, 'out', L2.keys[1].hOut.x, L2.keys[1].hOut.y) - 2.5) < 0.6,
    String(dragTangent(L2, 1, 'out', L2.keys[1].hOut.x, L2.keys[1].hOut.y)));
}

console.log('面部通道');
{
  const ft = {
    duration: 2,
    keys: [
      { t: 0, pose: {}, face: { blinkL: 0, gaze: { x: -1, y: 0 }, mouth: 0 } },
      { t: 1, pose: {}, face: { blinkL: 1, gaze: { x: 0, y: 0 }, mouth: 0.5 } },
      { t: 2, pose: {}, face: { blinkL: 0, gaze: { x: 1, y: 0 }, mouth: 0 } },
    ],
  };
  const ids = channelsOf(ft).map((c) => c.id);
  ok('面部通道被列出来', ids.includes('face.blinkL') && ids.includes('face.gazeX') && ids.includes('face.mouth'), ids.join(','));
  ok('gazeX 从 gaze.x 读', faceValue(ft.keys[2].face, 'gazeX') === 1);
  ok('零值通道不占位', !ids.includes('face.gazeY'));
  const Fl = layoutChannel(ft, 'face', 'gazeX', 300, 110);
  ok('面部曲线也能铺开', Fl.keys.length === 3 && Fl.pts.length === 121);
  ok('面部关键帧高度对应值', Fl.keys[0].y > Fl.keys[2].y, `${Fl.keys[0].y} > ${Fl.keys[2].y}`);
  ok('面部通道标签带「面部」', channelsOf(ft).find((c) => c.id === 'face.mouth').label.startsWith('面部 嘴形'));
  const sel = setTangent(ft, 1, 'face', 'gazeX', 2.0, 'out');
  ok('面部切线也能钉住', layoutChannel(sel, 'face', 'gazeX', 300, 110).keys[1].pinnedOut === true);
}

console.log('缩放视窗');
const V = layoutChannel(track, 'rarm', 'rz', 300, 110, [0.5, 1.5]);
ok('视窗决定左右边界', Math.abs(V.t0 - 0.5) < 1e-9 && Math.abs(V.t1 - 1.5) < 1e-9);
ok('视窗左端落在 PAD 上', Math.abs(V.toX(0.5) - PAD.l) < 1e-9, String(V.toX(0.5)));
ok('视窗右端落在画布内沿', Math.abs(V.toX(1.5) - (300 - PAD.r)) < 1e-9, String(V.toX(1.5)));
ok('xToT 只在本视窗内', xToT(V, -999) === 0.5 && xToT(V, 9999) === 1.5);
ok('视窗外不画曲线点', V.pts.every((p) => p.t >= 0.5 - 1e-9 && p.t <= 1.5 + 1e-9));
ok('值域仍按整条轨道（缩放不跳）', V.lo === L.lo && V.hi === L.hi, `${V.lo}/${V.hi} vs ${L.lo}/${L.hi}`);
const Z = zoomView([0, 2], 2, 1, 0.5);
ok('放大锚在光标下', Math.abs((Z[0] + Z[1]) / 2 - 1) < 1e-9, JSON.stringify(Z));
ok('放大后变窄', Z[1] - Z[0] < 2);
const Z2 = zoomView([0, 2], 2, 0, 4);
ok('缩到最小也不越界', Z2[0] === 0 && Z2[1] === 2, JSON.stringify(Z2));
const Z3 = zoomView([0.2, 0.6], 2, 0.4, 0.2);
ok('缩小时被夹在轨道内', Z3[0] >= 0 && Z3[1] <= 2, JSON.stringify(Z3));

console.log('空轨道');
ok('没有轨道也不崩', layoutChannel(null, 'rarm', 'rz', 300, 110).keys.length === 0);

console.log(`\ncurve-view-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
