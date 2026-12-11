/* L5 自发光：只标「整块自己发亮」的方块，渲染时跳过烘焙光照，直接给满亮度。
 * 不是真光源——周围地面要变亮仍然得重建光照，这里先把观感拿到。
 */
//    GitHub@StarsailsClover
const ALWAYS = new Set([
  'minecraft:lava', 'minecraft:magma_block', 'minecraft:glowstone', 'minecraft:sea_lantern',
  'minecraft:shroomlight', 'minecraft:jack_o_lantern', 'minecraft:beacon',
  'minecraft:crying_obsidian', 'minecraft:fire', 'minecraft:soul_fire',
  'minecraft:torch', 'minecraft:wall_torch', 'minecraft:soul_torch', 'minecraft:soul_wall_torch',
  'minecraft:lantern', 'minecraft:soul_lantern', 'minecraft:campfire', 'minecraft:soul_campfire',
  'minecraft:end_rod', 'minecraft:ochre_froglight', 'minecraft:verdant_froglight', 'minecraft:pearlescent_froglight',
  'minecraft:glow_lichen', 'minecraft:amethyst_cluster', 'minecraft:large_amethyst_bud',
]);

const LIT = /^(minecraft:)(furnace|blast_furnace|smoker|redstone_lamp|copper_bulb|waxed_copper_bulb)$/;

const on = (v) => v === true || v === 'true' || v === 1 || v === '1';

export function isEmissive(name, props) {
  if (!name) return false;
  if (ALWAYS.has(name)) return true;
  if (LIT.test(name)) return on(props && props.lit);
  if (name === 'minecraft:respawn_anchor') return Number(props && props.charges || 0) > 0;
  return false;
}
