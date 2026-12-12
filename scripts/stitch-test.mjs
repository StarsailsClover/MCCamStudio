/* 动作拼接：接缝时长、帧对齐、过渡可编辑的前提
 * 这一层错的表现是「拼完角色瞬间跳一下」或「中间空半秒」，
 * 在成片里都不好定位，所以先钉数据。
 */
import { joinTracks, poseGap, seamSeconds, seamKey, sliceTrack, trimTrack, seamTimes, retimeSeam } from '../src/lib/stitch.js';
import { channelsOf } from '../src/lib/curve.js';
import { evaluateTrack } from '../src/lib/timeline.js';
import { moveKeyTime } from '../src/lib/editor.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (extra ? '  ' + extra : '')); } };

const A = { name: 'A', duration: 1, loop: false, keys: [
  { t: 0, pose: { rarm: { rz: 0 } } },
  { t: 1, pose: { rarm: { rz: 1 }, head: { ry: 0.4 } } },
] };
const B = { name: 'B', duration: 1, loop: false, keys: [
  { t: 0, pose: { rarm: { rz: -1 } }, face: { mouth: 0.6 } },
  { t: 1, pose: { rarm: { rz: 0 } }, face: { mouth: 0 } },
] };

console.log('接缝');
ok('姿势差够大时用完整过渡', poseGap(A.keys[1], B.keys[0]) > 0.004, String(poseGap(A.keys[1], B.keys[0])));
ok('过渡秒数 = 0.35', seamSeconds(A, B, 0.35) === 0.35, String(seamSeconds(A, B, 0.35)));
ok('接缝帧 = A 的最后一帧', seamKey(A) === 1);

console.log('拼接');
const J = joinTracks(A, B, { blend: 0.35 });
ok('帧数 = 两段之和', J.keys.length === 4, String(J.keys.length));
ok('过渡末帧落在 1.35s', Math.abs(J.keys[2].t - 1.35) < 1e-9, String(J.keys[2].t));
ok('接缝左端改成 smooth', J.keys[1].ease === 'smooth', String(J.keys[1].ease));
ok('A 的末值原样保留', J.keys[1].pose.rarm.rz === 1);
ok('过渡末帧 = B 在 0.35s 的求值（B 没有停着等）', Math.abs(J.keys[2].pose.rarm.rz - evaluateTrack(B, 0.35).pose.rarm.rz) < 1e-6,
  `${J.keys[2].pose.rarm.rz} vs ${evaluateTrack(B, 0.35).pose.rarm.rz}`);
ok('B 的面部同样走完 0.35s', Math.abs((J.keys[2].face.mouth ?? 0) - (evaluateTrack(B, 0.35).face.mouth ?? 0)) < 1e-6);
ok('接缝末帧不是 B 的第一帧（停顿感就来自这里）', Math.abs(J.keys[2].pose.rarm.rz - B.keys[0].pose.rarm.rz) > 0.1);
ok('时长 = 重叠后的总长', Math.abs(J.duration - 2) < 1e-9, String(J.duration));
ok('拼接结果不循环', J.loop === false);
ok('通道合并（手臂 + 头部 + 嘴形）',
  ['rarm.rz', 'head.ry', 'face.mouth'].every((id) => channelsOf(J).some((c) => c.id === id)),
  channelsOf(J).map((c) => c.id).join(','));

const mid = evaluateTrack(J, 1.1).pose.rarm?.rz ?? 0;   /* 正中点会被 clean 成 0，取四分之一处 */
ok('过渡中点夹在两端之间', mid < 1 && mid > -1, String(mid));
ok('过渡中点在接缝后半段仍在动', Math.abs(evaluateTrack(J, 1.2).pose.rarm.rz - evaluateTrack(J, 1.1).pose.rarm.rz) > 0.05);

console.log('姿势一样时不空等');
const A2 = { name: 'A2', duration: 1, loop: false, keys: [
  { t: 0, pose: { rarm: { rz: 0 } } }, { t: 1, pose: { rarm: { rz: 0 } } },
] };
const B2 = { name: 'B2', duration: 1, loop: false, keys: [
  { t: 0, pose: { rarm: { rz: 0 } } }, { t: 1, pose: { rarm: { rz: 0.5 } } },
] };
const J2 = joinTracks(A2, B2, { blend: 0.35 });
ok('姿势相同 → 只留 0.1s', Math.abs(J2.keys[2].t - 1.1) < 1e-9, String(J2.keys[2].t));

console.log('边界');
ok('没有 A 时直接复制 B', joinTracks(null, B).keys.length === 2);
ok('没有 B 时保留 A', joinTracks(A, null).keys.length === 2);
ok('首帧不在 0 的 B 也对齐到接缝', (() => {
  const B3 = { name: 'B3', duration: 2, keys: [{ t: 0.5, pose: { rarm: { rz: 0 } } }, { t: 1.5, pose: { rarm: { rz: 1 } } }] };
  const j = joinTracks(A, B3, { blend: 0.3 });
  return Math.abs(j.keys[2].t - 1.3) < 1e-9;
})());

console.log('取段');
{
  const S = sliceTrack(A, 0, 0.5);
  ok('取段后时长 = 截取长度', Math.abs(S.duration - 0.5) < 1e-9, String(S.duration));
  ok('取段从头开始', S.keys[0].t === 0);
  ok('取段末尾有边界帧', Math.abs(S.keys[S.keys.length - 1].t - 0.5) < 1e-9, String(S.keys[S.keys.length - 1].t));
  ok('末尾值 = 原轨道在 0.5s 的求值', Math.abs((S.keys[S.keys.length - 1].pose.rarm?.rz || 0) - evaluateTrack(A, 0.5).pose.rarm.rz) < 1e-6);
  const S2 = sliceTrack(A, 0.5, 1);
  ok('后半段重定到 0', S2.keys[0].t === 0 && Math.abs(S2.duration - 0.5) < 1e-9);
  ok('后半段首值 = 原轨道在 0.5s 的值', Math.abs((S2.keys[0].pose.rarm?.rz || 0) - evaluateTrack(A, 0.5).pose.rarm.rz) < 1e-6);
  ok('trimTrack first 取前半', Math.abs(trimTrack(A, 'first').duration - 0.5) < 1e-9);
  ok('trimTrack full 原样', trimTrack(A, 'full').duration === 1);
}

console.log('接缝记录');
{
  const J3 = joinTracks(A, B, { blend: 0.35 });
  ok('接缝标在关键帧上', seamTimes(J3).length === 1 && seamTimes(J3)[0] === 1, JSON.stringify(seamTimes(J3)));
  ok('接缝帧本身还是普通帧', J3.keys[1].pose.rarm.rz === 1 && J3.keys[1].ease === 'smooth');
  const J4 = joinTracks(J3, B, { blend: 0.3 });
  ok('多次拼接累积接缝', seamTimes(J4).length === 2, JSON.stringify(seamTimes(J4)));
  const R = retimeSeam(J4, seamTimes(J4)[0], 0.6);
  ok('拖接缝：下一帧被推后', Math.abs(R.keys[2].t - J4.keys[2].t - 0.25) < 0.006, `${J4.keys[2].t} → ${R.keys[2].t}`);
  ok('拖接缝：后面的帧整体平移', Math.abs((R.keys[3].t - R.keys[2].t) - (J4.keys[3].t - J4.keys[2].t)) < 1e-9);
  ok('拖接缝：时长跟着变', R.duration > J4.duration, `${J4.duration} → ${R.duration}`);
  ok('拖接缝：标记留在原来那一帧', seamTimes(R)[0] === 1);
  ok('拖接缝：末帧重采样为 B 在新 gap 的姿势', Math.abs(R.keys[2].pose.rarm.rz - evaluateTrack(B, 0.6).pose.rarm.rz) < 1e-6,
    `${R.keys[2].pose.rarm.rz} vs ${evaluateTrack(B, 0.6).pose.rarm.rz}`);
  ok('接缝存了 B 的源帧（供重采样）', J.keys[1].seamB?.keys?.length === 2 && !J.keys[1].seamB.keys.some((k) => k.seam), JSON.stringify(J.keys[1].seamB?.keys?.length));
  const R2 = retimeSeam(J4, seamTimes(J4)[0], 0.01);
  ok('过渡下限 0.05s', Math.abs(R2.keys[2].t - R2.keys[1].t - 0.05) < 0.006, String(R2.keys[2].t - R2.keys[1].t));
  ok('缩短过渡也重采样 B 的早期相位', Math.abs(R2.keys[2].pose.rarm.rz - evaluateTrack(B, 0.05).pose.rarm.rz) < 1e-6,
    `${R2.keys[2].pose.rarm.rz} vs ${evaluateTrack(B, 0.05).pose.rarm.rz}`);
  const S3 = trimTrack(B, 'second');
  const J5 = joinTracks(A, S3, { blend: 0.3 });
  ok('接上取段后的动作时长更短', J5.duration < joinTracks(A, B, { blend: 0.3 }).duration, `${J5.duration}`);
}

console.log('拖动关键帧时间');
{
  const J3 = joinTracks(A, B, { blend: 0.35 });
  const M = moveKeyTime(J3, 1, 1.2);
  ok('接缝帧可以挪后', Math.abs(M.keys[1].t - 1.2) < 1e-9, String(M.keys[1].t));
  ok('接缝标记跟着帧走', seamTimes(M)[0] === 1.2, JSON.stringify(seamTimes(M)));
  ok('值不变', M.keys[1].pose.rarm.rz === 1);
  const over = moveKeyTime(J3, 1, 99);
  ok('不能越过右邻居', over.keys[1].t < over.keys[2].t && Math.abs(over.keys[2].t - over.keys[1].t - 0.01) < 1e-9,
    `${over.keys[1].t} / ${over.keys[2].t}`);
  const back = moveKeyTime(J3, 1, -5);
  ok('不能越过左邻居', back.keys[1].t > back.keys[0].t && Math.abs(back.keys[1].t - back.keys[0].t - 0.01) < 1e-9);
  ok('没动就返回原对象', moveKeyTime(J3, 1, 1.001) === J3);
}

console.log(`\nstitch-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
