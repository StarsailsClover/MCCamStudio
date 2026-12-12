/* HUD H4.7 文本样式回归：26.4 颜色/稀有度/附魔/药水/阴影/折行。
 *
 * 纯 node；用假的 measureText 记录 Canvas 调用，不需要浏览器或字体文件。
 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import {
  CHAT_COLORS, RARITY_COLORS, EFFECT_COLORS, resolveColor,
  span, line, plainLine, itemNameLine, enchantmentLine, effectLine,
  whenAppliedLine, attributeLine, lineText, measureSpans, wrapSpans, drawSpans,
} from '../src/hud/text.js';

assert.equal(CHAT_COLORS.dark_purple, '#aa00aa', '26.4 TextColor.DARK_PURPLE');
assert.equal(CHAT_COLORS.blue, '#5555ff', '26.4 TextColor.BLUE');
assert.equal(CHAT_COLORS.red, '#ff5555', '26.4 TextColor.RED');
assert.equal(CHAT_COLORS.gray, '#aaaaaa', '26.4 TextColor.GRAY');
assert.equal(resolveColor('light_purple'), '#ff55ff');
assert.equal(resolveColor('#FA0'), '#ffaa00');
assert.equal(resolveColor('not-a-color', '#123456'), '#123456');
assert.equal(RARITY_COLORS.epic, 'light_purple');
assert.equal(EFFECT_COLORS.harmful, 'red');

const custom = itemNameLine('Excalibur', { rarity: 'epic', custom: true });
assert.equal(lineText(custom), 'Excalibur');
assert.equal(custom[0].style.color, '#ff55ff', 'epic -> light_purple');
assert.equal(custom[0].style.italic, true, 'CUSTOM_NAME -> italic');

const plainTitle = itemNameLine('Diamond Sword');
assert.equal(plainTitle[0].style.color, '#ffffff', 'common -> white');
assert.equal(plainTitle[0].style.italic, undefined);

const sharpness = enchantmentLine('Sharpness', 5, { maxLevel: 5 });
assert.equal(lineText(sharpness), 'Sharpness V');
assert.equal(sharpness[0].style.color, '#aaaaaa', 'normal enchantment -> gray');
assert.equal(lineText(enchantmentLine('Mending', 1, { maxLevel: 1 })), 'Mending', 'level 1/max 1 omits numeral');
assert.equal(lineText(enchantmentLine('Lure', 11, { maxLevel: 11 })), 'Lure 11', 'unknown level falls back to number');
assert.equal(enchantmentLine('Curse of Vanishing', 1, { maxLevel: 1, curse: true })[0].style.color, '#ff5555');

assert.equal(effectLine('Strength (3:00)', 'beneficial')[0].style.color, '#5555ff');
assert.equal(effectLine('Poison (0:45)', 'harmful')[0].style.color, '#ff5555');
assert.equal(whenAppliedLine()[0].style.color, '#aa00aa');
assert.equal(attributeLine('+3 Attack Damage')[0].style.color, '#5555ff');
assert.equal(attributeLine('-2 Attack Damage', { positive: false })[0].style.color, '#ff5555');

const merged = line('a', span('b', { color: 'red' }), plainLine('c'));
assert.equal(lineText(merged), 'abc');
assert.equal(merged.length, 3, 'different colours stay separate');
assert.equal(line('a', 'b').length, 1, 'same-style neighbours merge');

const ctx = {
  fillStyle: '#000000',
  calls: [],
  measureText(text) {
    let width = 0;
    for (const ch of String(text)) width += ch === ' ' ? 4 : 6;
    return { width };
  },
  fillText(text, x, y) { this.calls.push({ kind: 'text', text, x, y, color: this.fillStyle }); },
  fillRect(x, y, w, h) { this.calls.push({ kind: 'rect', x, y, w, h, color: this.fillStyle }); },
  save() {}, restore() {}, translate() {}, transform() {},
};

assert.equal(measureSpans(ctx, [span('ab', { bold: true })]), 14, 'bold adds 1px per glyph');
assert.equal(measureSpans(ctx, [span('a b', { bold: true })]), 18, 'bold does not add to spaces');

const wrapped = wrapSpans(ctx, [span('abcdef')], 18);
assert.equal(wrapped.length, 2);
assert.equal(wrapped.map((parts) => lineText(parts)).join('|'), 'abc|def');
const mixed = wrapSpans(ctx, [span('abc', { color: 'red' }), span('def', { color: 'blue' })], 18);
assert.equal(mixed[0][0].style.color, '#ff5555');
assert.equal(mixed[1][0].style.color, '#5555ff');

ctx.calls.length = 0;
drawSpans(ctx, [span('A', { color: 'white' })], 0, 0);
assert.ok(ctx.calls.some((c) => c.kind === 'text' && c.color === '#3f3f3f'), 'white shadow is RGB*0.25');
assert.ok(ctx.calls.some((c) => c.kind === 'text' && c.color === '#ffffff'));

ctx.calls.length = 0;
drawSpans(ctx, [span('A', { color: 'red', underline: true, strikethrough: true })], 0, 0);
assert.equal(ctx.calls.filter((c) => c.kind === 'rect').length, 2, 'underline + strikethrough');
assert.ok(ctx.calls.filter((c) => c.kind === 'rect').every((c) => c.color === '#ff5555'));

console.log('hud text: 26.4 palette / rarity / enchantment / potion / shadow / wrap · 样式通过');
