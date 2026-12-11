/* 盔甲纹饰：26.4 trim_material 的 8 色调色板（物品图标与实体盔甲共用）
 *   textures/palettes/trim/<material>.png 是 8×1 色阶，从上到下由亮到暗。
 */
//    GitHub@StarsailsClover
export const TRIM_HEX = {
  amethyst: ['c98ff3', '9a5cc6', '6c49aa', '523687', '422776', '361c6a', '240c53', '17063b'],
  copper: ['e3826c', 'b4684d', '9a472c', '793c28', '6d3420', '5f2b18', '4c2010', '3d180b'],
  diamond: ['cbfff5', '6eecd2', '2cbaa8', '1d969a', '0c788d', '076578', '04515f', '013c47'],
  emerald: ['82f6ad', '0ec754', '11a036', '107b24', '0e7222', '09631b', '035013', '023d0e'],
  gold: ['fffd90', 'ecd93f', 'deb12d', 'b16712', 'a0450a', '803503', '712d00', '572300'],
  iron: ['c5d2d4', 'bfc9c8', '9daaaa', '7b8989', '717d7d', '657070', '576363', '465151'],
  lapis: ['416e97', '1c4d9c', '21497b', '123365', '112e63', '0c285a', '091e45', '051636'],
  netherite: ['5a575a', '443a3b', '312e31', '2f2727', '231e1e', '1a1616', '100c0c', '090707'],
  quartz: ['f2efed', 'f6eadf', 'e3dbc4', 'b6ad96', '908e80', '656156', '45433c', '2a2822'],
  redstone: ['e62008', 'bd2008', '971607', '781101', '650b01', '520d06', '360803', '1d0502'],
  resin: ['ffc354', 'f69f3b', 'f0852a', 'ec7214', 'db5f10', 'c7490a', 'a53b11', '802a1a'],
};
/* 26.4 的 trim_overrides：纹饰材料与盔甲底材相同时，换用更暗的一套色板（只这 5 种有 darker） */
export const TRIM_HEX_DARKER = {
  copper: ['7b4135', '6b3628', '592a19', '4c2416', '401e11', '36190f', '29140c', '1b0e08'],
  diamond: ['15b3a1', '0a9ca1', '048185', '027472', '065d5b', '095148', '034642', '04403e'],
  gold: ['c29c2a', 'ba8327', 'a35f14', '89470c', '803503', '712d00', '572300', '3e1b03'],
  iron: ['a2b0b3', '8a9291', '6f7676', '576363', '3d4949', '313b3b', '2b3434', '1d2828'],
  netherite: ['2e2829', '282425', '281d1d', '241a1a', '1f1717', '1d1313', '140f0f', '0b0909'],
};
export const trimHex = (material, armorMat) =>
  (material === armorMat && TRIM_HEX_DARKER[material]) || TRIM_HEX[material];
export const TRIM_MAT = Object.fromEntries(Object.entries(TRIM_HEX).map(([k, list]) => [
  k, list.map((h) => [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255]),
]));
export const TRIM_PATTERNS = ['bolt', 'coast', 'dune', 'eye', 'flow', 'host', 'raiser', 'rib', 'sentry', 'shaper', 'silence',
  'snout', 'spire', 'tide', 'vex', 'ward', 'wayfinder', 'wild'];
