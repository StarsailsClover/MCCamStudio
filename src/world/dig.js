/* 挖掘：BlockBehaviour.getDestroyProgress + MultiPlayerGameMode 的 5 tick 起手延迟。
 *   progress += getDestroySpeed / hardness / (hasCorrectToolForDrops ? 30 : 100)
 *   硬度 -1 → 永远挖不动；硬度 0 → 一次就掉（startDestroyBlock 里直接判 >=1）
 * 现在还没有物品栏，工具速度固定 1.0、correct 固定 false —— 也就是「徒手」。
 * 徒手挖石头 1/1.5/100 = 0.00667/tick，正好是原版的 7.5 秒。 */
//    GitHub@StarsailsClover
import { hardnessOf, needsCorrectTool } from './hardness.js';

export const DIG_DELAY = 5;          // MultiPlayerGameMode.destroyDelay
export const HAND_SPEED = 1.0;       // Player.getDestroySpeed，无工具

/* correct 不传就按「徒手」判定：不需要工具的方块（泥土、木头…）徒手也算 canHarvest，
 * 只有 requiresCorrectToolForDrops 的（石头、矿石…）才掉到 /100 那一支。 */
export function destroyProgressPerTick(name, { speed = HAND_SPEED, correct = null } = {}) {
  const h = hardnessOf(name);
  if (h < 0) return 0;              // 不可破坏
  if (h === 0) return 1;            // 一碰就掉
  const ok = correct == null ? !needsCorrectTool(name) : correct;
  return speed / h / (ok ? 30 : 100);
}

/* 徒手能不能掉落（没有工具时永远 false；留着接口给以后的物品栏） */
export function canHarvest(name, { correct = false } = {}) {
  return !needsCorrectTool(name) || correct;
}
