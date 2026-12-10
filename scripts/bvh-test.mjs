/* bvh.js 的单测：解析夹具 → 自动匹配 → 重定向 → 检查几处关键性质 */
import fs from 'node:fs';
import { parseBVH, autoMap, retarget } from '../src/lib/bvh.js';
import { evaluateTrack } from '../src/lib/timeline.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (extra ? '  ' + extra : '')); } };
const near = (a, b, e = 1e-3) => Math.abs(a - b) < e;

const text = fs.readFileSync('scripts/fixtures/wave.bvh', 'utf8');
const bvh = parseBVH(text);

console.log('parseBVH');
ok('帧数 40', bvh.frames.length === 40, String(bvh.frames.length));
ok('帧时间 1/30', near(bvh.frameTime, 1 / 30, 1e-5));
ok('通道宽 33', bvh.width === 33, String(bvh.width));
ok('关节数 10', bvh.joints.length === 10, String(bvh.joints.length));
ok('每帧值数一致', bvh.frames.every((f) => f.length === 33));

console.log('autoMap');
const map = autoMap(bvh);
const names = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v.name]));
console.log('  ' + JSON.stringify(names));
ok('body → Spine（躯干弯曲在脊柱上）', names.body === 'Spine', names.body);
ok('head → Head', names.head === 'Head');
ok('rarm → RightArm', names.rarm === 'RightArm');
ok('larm → LeftArm', names.larm === 'LeftArm');
ok('rleg → RightUpLeg', names.rleg === 'RightUpLeg');
ok('lleg → LeftUpLeg', names.lleg === 'LeftUpLeg');

console.log('retarget');
const { track, report } = retarget(bvh, { fps: 15 });
ok('没有缺关节', report.missing.length === 0, JSON.stringify(report.missing));
ok('帧数按时长算', track.keys.length === Math.floor(40 / 2), String(track.keys.length));
ok('第 0 帧是 rest（无旋转）', Object.keys(track.keys[0].pose).length <= 1,
  JSON.stringify(track.keys[0].pose));

/* 挥手最大值在 t≈0.25s（sin 峰），第 4 帧左右 */
const ev = evaluateTrack(track, 0.25);
console.log('  t=0.25 pose', JSON.stringify(ev.pose.rarm));
ok('右臂在动作里有旋转', !!ev.pose.rarm && Math.abs(ev.pose.rarm.rz || 0) > 0.3,
  JSON.stringify(ev.pose.rarm));

/* 髋部起伏应该出现在 ty 上，且双腿跟随 */
ok('body 有 ty', !!ev.pose.body && Math.abs(ev.pose.body.ty || 0) > 0,
  JSON.stringify(ev.pose.body));
ok('双腿 ty 与 body 一致', near(ev.pose.rleg.ty, ev.pose.body.ty) && near(ev.pose.lleg.ty, ev.pose.body.ty));

console.log('头部');
const ev2 = evaluateTrack(track, 0.75);
ok('头在 0.75s 有 rx', !!ev2.pose.head && Math.abs(ev2.pose.head.rx || 0) > 0.01,
  JSON.stringify(ev2.pose.head));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
