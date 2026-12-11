/* 道具口径：手上这件东西「能放成什么方块」「打人多少伤害」「多久蓄满一次」。
 *
 * 数值出自 26.4 `Items` 的注册参数（`SwordItem(Tiers.X, attackDamage, attackSpeed, ...)`），
 * 不是拍脑袋：
 *   Tier            sword  axe  pickaxe  shovel  hoe   attackSpeed(sword/axe)
 *   WOOD            4      7    2        2.5     1     1.6 / 0.8
 *   STONE           5      9    3        3.5     -     1.6 / 0.8
 *   IRON            6      9    4        4.5     -     1.6 / 0.9
 *   DIAMOND         7      9    5        5.5     -     1.6 / 1.0
 *   NETHERITE       8      10   6        6.5     -     1.6 / 1.0
 *   GOLD            4      7    2        2.5     -     1.6 / 1.0
 * 空手 1 点、攻击速度 4.0（`Player` 默认 `ATTACK_SPEED 4.0`）。
 */
//    GitHub@StarsailsClover

/* 手上物品 → 可放置的方块名。方块名就是 `minecraft:<item id>`（26.x 的物品/方块同名），
 * 这里只登记「物品栏里会出现、且场景 blocks.js 里有定义」的那批。 */
export const ITEM_BLOCKS = new Set([
  'grass_block', 'stone', 'dirt', 'oak_log', 'oak_planks', 'crafting_table', 'furnace',
  'torch', 'tnt', 'glass', 'bricks', 'sandstone', 'obsidian', 'lantern',
]);

const WEAPON = {
  wooden_sword: [4, 1.6], stone_sword: [5, 1.6], iron_sword: [6, 1.6],
  golden_sword: [4, 1.6], diamond_sword: [7, 1.6], netherite_sword: [8, 1.6],
  wooden_axe: [7, 0.8], stone_axe: [9, 0.8], iron_axe: [9, 0.9],
  golden_axe: [7, 1.0], diamond_axe: [9, 1.0], netherite_axe: [10, 1.0],
  wooden_pickaxe: [2, 1.2], stone_pickaxe: [3, 1.2], iron_pickaxe: [4, 1.2],
  golden_pickaxe: [2, 1.2], diamond_pickaxe: [5, 1.2], netherite_pickaxe: [6, 1.2],
  wooden_shovel: [2.5, 1.0], stone_shovel: [3.5, 1.0], iron_shovel: [4.5, 1.0],
  golden_shovel: [2.5, 1.0], diamond_shovel: [5.5, 1.0], netherite_shovel: [6.5, 1.0],
  wooden_hoe: [1, 1.0], stone_hoe: [1, 2.0], iron_hoe: [1, 3.0],
  golden_hoe: [1, 1.0], diamond_hoe: [1, 4.0], netherite_hoe: [1, 4.0],
  trident: [9, 1.1],
};

/* `Player.attack` 的伤害：空手 1，其余看注册值 */
export function attackDamage(itemId) {
  const w = WEAPON[itemId];
  return w ? w[0] : 1;
}

/* `Player.getAttackStrengthScale` 的冷却周期：20 / attackSpeed tick */
export function attackCooldownTicks(itemId) {
  const w = WEAPON[itemId];
  const speed = w ? w[1] : 4.0;          /* 空手 ATTACK_SPEED 4.0 */
  return Math.max(1, Math.round(20 / speed));
}

/* 物品 → 方块名；不是方块物品返回 null */
export function blockOfItem(itemId) {
  if (!itemId || !ITEM_BLOCKS.has(itemId)) return null;
  return 'minecraft:' + itemId;
}

/* 26.4 `BlockBehaviour` 里 replaceable 的那几类（放置时会被直接替换掉） */
export const REPLACEABLE = new Set([
  'minecraft:air', 'minecraft:cave_air', 'minecraft:void_air',
  'minecraft:water', 'minecraft:lava',
  'minecraft:short_grass', 'minecraft:tall_grass', 'minecraft:fern', 'minecraft:large_fern',
  'minecraft:snow', 'minecraft:dead_bush', 'minecraft:seagrass',
]);
