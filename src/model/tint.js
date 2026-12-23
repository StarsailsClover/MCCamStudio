/* tintindex 预览调色板（B4）
 * 26.4 的 tint 来自物品定义里的 `minecraft:item_tint` 列表（grass/foliage/water/...）或方块染色层；
 * ModelDoc 的 face.tint 只存索引（导出仍是 tintindex）。编辑器预览用一组固定调色板：
 *   index 0 = 草地、1 = 树叶、2 = 水（Minecraft 默认群系色），3+ 为常用红石/矿物/染料近似色。
 * 这不是最终渲染色，只是编辑时的可视化提示；改索引不会改贴图本身。 */
//    GitHub@StarsailsClover

const rgb = (hex) => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];

export const TINT_PRESETS = Object.freeze([
  { id: 'grass', label: '草地', hex: '#91bd59', color: rgb('#91bd59') },
  { id: 'foliage', label: '树叶', hex: '#77ab2f', color: rgb('#77ab2f') },
  { id: 'water', label: '水', hex: '#3f76e4', color: rgb('#3f76e4') },
  { id: 'redstone', label: '红石', hex: '#ff2d2d', color: rgb('#ff2d2d') },
  { id: 'lapis', label: '青金石', hex: '#3b5bd9', color: rgb('#3b5bd9') },
  { id: 'gold', label: '金', hex: '#f7d04c', color: rgb('#f7d04c') },
  { id: 'iron', label: '铁', hex: '#d8d8d8', color: rgb('#d8d8d8') },
  { id: 'copper', label: '铜', hex: '#c06a43', color: rgb('#c06a43') },
]);

export function normalizeTintIndex(v) {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : -1;
}

export function tintColor(index, palette = TINT_PRESETS) {
  if (!(index >= 0) || !palette || !palette.length) return [1, 1, 1];
  const p = palette[index % palette.length];
  if (!p) return [1, 1, 1];
  if (Array.isArray(p.color)) return p.color;
  if (typeof p.hex === 'string') return rgb(p.hex);
  return [1, 1, 1];
}

export function tintHex(index, palette = TINT_PRESETS) {
  if (!(index >= 0) || !palette || !palette.length) return '';
  return palette[index % palette.length]?.hex || '';
}

export function tintLabel(index, palette = TINT_PRESETS) {
  if (!(index >= 0) || !palette || !palette.length) return '';
  return palette[index % palette.length]?.label || `#${index}`;
}
