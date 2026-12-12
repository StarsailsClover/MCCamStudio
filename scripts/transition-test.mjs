/* 动作切换的交叉淡化：换动作不该跳、也不该把旧动作拖成一条长尾巴
 *
 * 这是从 Blockbuster-Studio-Next 的 clip blend 语义借来的最小实现：
 * 旧动作继续走、新动作同时开始，只在预览层按权重混合；不改轨道、不改拼接。
 */
import { initialAnim, pickAction, poseFor } from '../src/state/anim.js';
import { previewAt } from '../src/lib/preview.js';
import { blendPose, blendFace, transitionWeight } from '../src/lib/transition.js';
import { ACTION_BY_ID } from '../src/lib/actions.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (extra ? '  ' + extra : '')); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

console.log('权重');
ok('没有过渡 = 1', transitionWeight(null, 0) === 1);
ok('过渡开始 = 0', transitionWeight({ start: 1, duration: 0.4 }, 1) === 0);
ok('过渡中点 = smoothstep', near(transitionWeight({ start: 1, duration: 0.4 }, 1.2), 0.5));
ok('过渡结束 = 1', transitionWeight({ start: 1, duration: 0.4 }, 1.4) === 1);
ok('超过结束仍夹在 1', transitionWeight({ start: 1, duration: 0.4 }, 9) === 1);

console.log('混合');
{
  const p = blendPose({ rarm: { rz: 1 }, head: { ry: 0.4 } }, { rarm: { rz: -1 }, head: { ry: 0 } }, 0.5);
  ok('手臂取中点', near(p.rarm.rz || 0, 0));
  ok('头取中点', near(p.head.ry, 0.2));
  const f = blendFace({ blinkL: 1, gaze: { x: 1, y: 0 }, mouth: 0.8 }, { blinkL: 0, gaze: { x: -1, y: 0.5 }, mouth: 0 }, 0.5);
  ok('眨眼取中点', near(f.blinkL, 0.5));
  ok('视线取中点', near(f.gaze.x, 0) && near(f.gaze.y, 0.25));
  ok('嘴形取中点', near(f.mouth, 0.4));
}

console.log('换动作');
{
  const a0 = { ...initialAnim, action: 'wave' };
  const a1 = pickAction(a0, 'nod', 0.4, 1);
  ok('留下过渡记录', !!a1.transition);
  ok('过渡从旧动作开始', a1.transition.action === 'wave' && a1.transition.start === 1);
  const pStart = poseFor(a1, 1);
  const pEnd = poseFor(a1, 1.4);
  const pMid = poseFor(a1, 1.2);
  const old = previewAt('wave', 1), next = previewAt('nod', 1.4);
  ok('起点是旧动作', near(pStart.pose.rarm.rz || 0, old.pose.rarm.rz || 0, 1e-9));
  ok('终点是新动作', near(pEnd.pose.head.rx || 0, next.pose.head.rx || 0, 1e-9));
  ok('中点不是硬切', Math.abs((pMid.pose.rarm.rz || 0) - (old.pose.rarm.rz || 0)) > 0.05
    && Math.abs((pMid.pose.rarm.rz || 0) - (next.pose.rarm.rz || 0)) > 0.05,
    `${pMid.pose.rarm?.rz} vs ${old.pose.rarm?.rz}/${next.pose.rarm?.rz}`);
  ok('面部也参与混合', Number.isFinite(pMid.face.blinkL) && Number.isFinite(pMid.face.gaze.x));

  const hard = pickAction(a0, 'nod', 0, 1);
  ok('0 秒 = 硬切', hard.transition == null);
  ok('硬切直接到新动作', near((poseFor(hard, 1).pose.rarm.rz || 0), (previewAt('nod', 1).pose.rarm.rz || 0), 1e-9));
  ok('同一个动作不重建', pickAction(a0, 'wave', 0.4, 1) === a0);
}

console.log('过渡中再换动作');
{
  const a0 = { ...initialAnim, action: 'wave' };
  const a1 = pickAction(a0, 'nod', 0.4, 1);
  const before = poseFor(a1, 1.2);
  const a2 = pickAction(a1, 'jump', 0.4, 1.2);
  ok('新过渡记住了切换瞬间的姿势', !!a2.transition.fromPose && !!a2.transition.fromFace);
  const at = poseFor(a2, 1.2);
  ok('不会从 B 的起点重新跳一次', near(at.pose.rarm.rz || 0, before.pose.rarm.rz || 0, 1e-9)
    && near(at.face.gaze.x || 0, before.face.gaze.x || 0, 1e-9));
}

console.log('从可编辑轨道切到内置动作');
{
  const track = { duration: 1, loop: false, keys: [
    { t: 0, pose: { rarm: { rz: 0 } } }, { t: 1, pose: { rarm: { rz: 1 } } },
  ] };
  const a0 = { ...initialAnim, action: 'custom', track };
  const a1 = pickAction(a0, 'nod', 0.3, 0.5);
  ok('旧轨道被保留在过渡里', !!a1.transition.track && a1.transition.track.keys.length === 2);
  ok('新状态不再持有旧轨道', a1.track === null);
  const p = poseFor(a1, 0.5);
  ok('起点仍是旧轨道姿势', (p.pose.rarm.rz || 0) > 0.4, String(p.pose.rarm.rz));
  const q = poseFor(a1, 0.8);
  ok('过渡结束走新动作', near(q.pose.head.rx || 0, previewAt('nod', 0.8).pose.head.rx || 0, 1e-9));
}

console.log(`\ntransition-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
