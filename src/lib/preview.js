/* 动作预览（外壳用的一份纯函数）
 *
 * 世界页里的姿态是「待机 + 动作轨道 + 一堆调试覆盖层」拼出来的；外壳只需要前两项，
 * 而且要能按帧钉住（拖时间轴是确定的）。所以抽成纯函数：给定动作 id 和秒数，
 * 返回这一帧的 pose / face，谁调都一样，测试也只需要比对返回值。
 */
import { idlePose } from './pose.js';
import { applyTrack } from './timeline.js';
import { ACTION_BY_ID, ACTION_OPTIONS } from './actions.js';
import { blinkAt } from './blink.js';
import { gazeAt } from './gaze.js';

export { ACTION_OPTIONS };

/** 这个 id 是不是一个真能求值的动作（'idle' = 不编排） */
export const isAction = (id) => id === 'idle' || !!ACTION_BY_ID[id];

/** 动作循环时长；没有这个动作时给 1 秒，免得调用方除以 0 */
export function actionDuration(id) {
  const a = ACTION_BY_ID[id];
  return a && a.duration > 0 ? a.duration : 1;
}

/**
 * t（秒）这一帧的姿态。
 * - 没有动作、或 id 是 idle：只有待机呼吸
 * - 有动作：待机 + 动作（applyTrack 只写「和静止姿态的差」，所以呼吸不会被吃掉）
 * - 自动眨眼/视线始终在，动作自己的眨眼比它深时取动作的
 */
export function previewAt(id, t, o = {}) {
  const idle = idlePose(t, o.idle || {});
  const g = gazeAt(t);
  const b = blinkAt(t);
  if (!ACTION_BY_ID[id]) return { pose: idle, face: { gaze: g, blinkL: b.L, blinkR: b.R }, action: null };
  const r = applyTrack(idle, ACTION_BY_ID[id], t, { autoBlink: { L: b.L, R: b.R }, autoGaze: g });
  return { pose: r.pose, face: r.face, action: ACTION_BY_ID[id] };
}
