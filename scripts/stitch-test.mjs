/* 动作拼接：接缝时长、帧对齐、过渡可编辑的前提
 * 这一层错的表现是「拼完角色瞬间跳一下」或「中间空半秒」，
 * 在成片里都不好定位，所以先钉数据。
 */
import { joinTracks, poseGap, seamSeconds, seamKey } from '../src/lib/stitch.js';
import { channelsOf } from '../src/lib/curve.js';
import { evaluateTrack } from '../src/lib/timeline.js';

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
ok('B 的第一帧落在 1.35s', Math.abs(J.keys[2].t - 1.35) < 1e-9, String(J.keys[2].t));
ok('接缝左端改成 smooth', J.keys[1].ease === 'smooth', String(J.keys[1].ease));
ok('A 的末值原样保留', J.keys[1].pose.rarm.rz === 1);
ok('B 的首值原样保留', J.keys[2].pose.rarm.rz === -1);
ok('B 的面部也带过来', J.keys[2].face.mouth === 0.6);
ok('时长 = 接缝 + B 的时长', Math.abs(J.duration - 2.35) < 1e-9, String(J.duration));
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

console.log(`\nstitch-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
