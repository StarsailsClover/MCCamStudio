/* 流体表面高度：照 26.4 的 FlowingFluid / FluidRenderer 抄，不取近似值。
 *
 *   FlowingFluid.getOwnHeight(state)  = state.getAmount() / 9.0F      （AMOUNT_MAX = 9）
 *   FlowingFluid.getHeight(state, lvl, pos) = hasSameAbove(...) ? 1.0F : getOwnHeight(state)
 *   hasSameAbove = state.is(level.getFluidState(pos.above()).getType())   // 上方同类流体即算
 *   FluidRenderer.getHeight(...) 另外：不是同类流体时，实心方块 -1.0、否则 0.0
 *
 * 方块状态上的 `level` 与 fluid state 的 amount 是反的（LiquidBlock.LEVEL 0 = 源头）：
 *   getLegacyLevel = isSource ? 0 : 8 - min(amount, 8) + (isFalling ? 8 : 0)
 * 所以 amount = level >= 8 ? 8 : 8 - level，源头（0）与下落（8）都得到 8 → 8/9。
 */

export const AMOUNT_MAX = 9;
export const AMOUNT_FULL = 8;

/* 方块状态的 level（0 源头 / 1..7 流动 / 8 下落）→ fluid state 的 amount */
export function amountOfLevel(level) {
  const lv = Number(level);
  if (!Number.isFinite(lv)) return AMOUNT_FULL;
  return lv >= 8 ? AMOUNT_FULL : AMOUNT_FULL - Math.max(0, lv);
}

export function ownHeight(amount) {
  return amount / AMOUNT_MAX;
}

/* 单块水面：上方有同类流体就顶到 1.0，否则 amount/9 */
export function fluidHeight(amount, sameTypeAbove) {
  return sameTypeAbove ? 1 : ownHeight(amount);
}

/* FluidRenderer.getHeight：同类流体按上面两条，不是同类时实心 -1（不参与平均）、否则 0 */
export function neighbourHeight(amountOrNull, sameTypeAbove, solid) {
  if (amountOrNull == null) return solid ? -1 : 0;
  return fluidHeight(amountOrNull, sameTypeAbove);
}

/* FluidRenderer.addWeightedHeight：≥0.8 记 10 份，0..0.8 记 1 份，负值（实心）丢掉 */
export function addWeightedHeight(acc, height) {
  if (height >= 0.8) { acc[0] += height * 10; acc[1] += 10; }
  else if (height >= 0) { acc[0] += height; acc[1] += 1; }
}

/* FluidRenderer.calculateAverageHeight(level, type, heightSelf, height2, height1, cornerPos) */
export function averageHeight(heightSelf, height1, height2, heightCorner) {
  if (height1 >= 1 || height2 >= 1) return 1;
  const acc = [0, 0];
  if (height1 > 0 || height2 > 0) {
    if (heightCorner >= 1) return 1;
    addWeightedHeight(acc, heightCorner);
  }
  addWeightedHeight(acc, heightSelf);
  addWeightedHeight(acc, height1);
  addWeightedHeight(acc, height2);
  return acc[1] ? acc[0] / acc[1] : 0;
}

/* FluidRenderer 的四个角：heightSelf 已经顶到 1 时四角全 1，否则逐角平均 */
export function cornerHeights(heightSelf, hN, hS, hE, hW, hNE, hNW, hSE, hSW) {
  if (heightSelf >= 1) return [1, 1, 1, 1];
  return [
    averageHeight(heightSelf, hN, hE, hNE),
    averageHeight(heightSelf, hN, hW, hNW),
    averageHeight(heightSelf, hS, hE, hSE),
    averageHeight(heightSelf, hS, hW, hSW),
  ];
}
