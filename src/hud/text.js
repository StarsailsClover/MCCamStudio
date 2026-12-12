/* 26.4 文本样式：ChatFormatting 16 色、Rarity、附魔/药水行样式。
 *
 * 出处（26.4 client.jar）：
 *   - TextColor 静态常量：16 个 legacy 颜色的真实 RGB；
 *   - Rarity：common=white / uncommon=yellow / rare=aqua / epic=light_purple；
 *   - ItemStack#getStyledHoverName：名字套 rarity 颜色，有 CUSTOM_NAME 时再加 italic；
 *   - Enchantment#getFullname：普通附魔 gray、cursed 附魔 red；等级不是 1 或
 *     maxLevel 不是 1 时才追加 "enchantment.level.N"（1..10 为 I..X）；
 *   - PotionContents#addPotionTooltip：效果行套 MobEffectCategory 的
 *     tooltipFormatting（beneficial/neutral=blue、harmful=red），"potion.whenDrank"
 *     为 dark_purple，正面属性 blue、负面属性 red。
 *   - Font$PreparedTextBuilder#getShadowColor：阴影是文字 RGB * 0.25。
 *
 * 这里只提供可复用的行/片段模型和 Canvas 绘制，不解析 § 字符串，也不实现
 * 物品/药水数据到组件的转换；调用方按 26.4 的组件语义传入样式。
 */
//    GitHub@StarsailsClover

export const CHAT_COLORS = Object.freeze({
  black: '#000000',
  dark_blue: '#0000aa',
  dark_green: '#00aa00',
  dark_aqua: '#00aaaa',
  dark_red: '#aa0000',
  dark_purple: '#aa00aa',
  gold: '#ffaa00',
  gray: '#aaaaaa',
  dark_gray: '#555555',
  blue: '#5555ff',
  green: '#55ff55',
  aqua: '#55ffff',
  red: '#ff5555',
  light_purple: '#ff55ff',
  yellow: '#ffff55',
  white: '#ffffff',
});

export const RARITY_COLORS = Object.freeze({
  common: 'white',
  uncommon: 'yellow',
  rare: 'aqua',
  epic: 'light_purple',
});

export const EFFECT_COLORS = Object.freeze({
  beneficial: 'blue',
  harmful: 'red',
  neutral: 'blue',
});

const ENCHANTMENT_LEVELS = Object.freeze({
  1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V',
  6: 'VI', 7: 'VII', 8: 'VIII', 9: 'IX', 10: 'X',
});

const STYLE_KEYS = ['color', 'bold', 'italic', 'underline', 'strikethrough', 'obfuscated'];

/** 把命名颜色/hex 解析成 #rrggbb；未知颜色回退。 */
export function resolveColor(value, fallback = CHAT_COLORS.white) {
  if (value == null || value === '') return fallback;
  const key = String(value).toLowerCase();
  if (CHAT_COLORS[key]) return CHAT_COLORS[key];
  if (/^#[0-9a-f]{3}$/i.test(key)) {
    return `#${key[1]}${key[1]}${key[2]}${key[2]}${key[3]}${key[3]}`;
  }
  if (/^#[0-9a-f]{6}$/i.test(key)) return key;
  return fallback;
}

function normalizeStyle(value) {
  if (value == null) return {};
  if (typeof value === 'string') return { color: resolveColor(value) };
  const style = {};
  for (const key of STYLE_KEYS) {
    if (value[key] == null || value[key] === false) continue;
    style[key] = key === 'color' ? resolveColor(value[key]) : true;
  }
  return style;
}

function styleKey(style) {
  return STYLE_KEYS.map((key) => `${key}:${style[key] || ''}`).join('|');
}

function normalizeSpan(value) {
  if (value == null) return { text: '', style: {} };
  if (typeof value === 'string' || typeof value === 'number') {
    return { text: String(value), style: {} };
  }
  return {
    text: String(value.text ?? ''),
    style: normalizeStyle(value.style ?? value),
  };
}

/** 单个带样式片段；style 可传颜色名或 { color, bold, italic, ... }。 */
export function span(text, style = {}) {
  return normalizeSpan({ text, style });
}

/** 把字符串/片段/数组摊平成一行片段。 */
export function line(...parts) {
  const out = [];
  const visit = (value) => {
    if (value == null) return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    out.push(normalizeSpan(value));
  };
  parts.forEach(visit);
  return compactSpans(out);
}

/** 普通一行；等价于 26.4 的 Component.literal(...).withStyle(color)。 */
export function plainLine(text, color = 'white') {
  return [span(text, { color })];
}

/** ItemStack#getStyledHoverName：稀有度颜色，自定义名再 italic。 */
export function itemNameLine(name, { rarity = 'common', custom = false } = {}) {
  const color = RARITY_COLORS[rarity] || RARITY_COLORS.common;
  return [span(name, { color, italic: custom })];
}

/** Enchantment#getFullname：普通 gray、诅咒 red，等级按原版 1..10 罗马数字。 */
export function enchantmentLine(name, level = 1, { maxLevel = 1, curse = false } = {}) {
  const lv = Math.max(0, Math.floor(Number(level) || 0));
  const max = Math.max(1, Math.floor(Number(maxLevel) || 1));
  const suffix = (lv !== 1 || max !== 1) ? ` ${ENCHANTMENT_LEVELS[lv] || lv}` : '';
  return [span(`${name}${suffix}`, { color: curse ? 'red' : 'gray' })];
}

/** PotionContents#addPotionTooltip：效果名+时长整体套分类颜色。 */
export function effectLine(text, category = 'beneficial') {
  return [span(text, { color: EFFECT_COLORS[category] || EFFECT_COLORS.beneficial })];
}

/** potion.whenDrank：dark_purple。 */
export function whenAppliedLine(label = 'When Applied:') {
  return [span(label, { color: 'dark_purple' })];
}

/** 药水/物品属性行：正面 blue、负面 red。 */
export function attributeLine(text, { positive = true } = {}) {
  return [span(text, { color: positive ? 'blue' : 'red' })];
}

/** 空行，保留工具提示的段落间距。 */
export function emptyLine() {
  return [];
}

/** 把任意行值规范为片段数组。 */
export function lineSpans(value) {
  if (value == null) return [];
  if (typeof value === 'string' || typeof value === 'number') return [normalizeSpan(value)];
  if (Array.isArray(value)) return compactSpans(value.map(normalizeSpan));
  if (value.text != null || value.style != null) return [normalizeSpan(value)];
  return [];
}

export function lineText(value) {
  return lineSpans(value).map((part) => part.text).join('');
}

export function compactSpans(spans) {
  const out = [];
  for (const part of spans) {
    const next = normalizeSpan(part);
    if (!next.text) continue;
    const prev = out[out.length - 1];
    if (prev && styleKey(prev.style) === styleKey(next.style)) prev.text += next.text;
    else out.push({ text: next.text, style: { ...next.style } });
  }
  return out;
}

function countBoldAdvance(text) {
  let count = 0;
  for (const ch of text) if (!/\s/.test(ch)) count += 1;
  return count;
}

function charWidth(ctx, ch, style) {
  return ctx.measureText(ch).width + (style.bold && !/\s/.test(ch) ? 1 : 0);
}

/** 26.4 Font.width：粗体每个非空白字形多 1px 推进。 */
export function measureSpans(ctx, spans) {
  let width = 0;
  for (const part of spans) {
    width += ctx.measureText(part.text).width;
    if (part.style.bold) width += countBoldAdvance(part.text);
  }
  return width;
}

/** 按 Font.split(..., 170) 的逐字符换行；保留每段的样式与空行。 */
export function wrapSpans(ctx, spans, maxWidth) {
  const chars = [];
  for (const part of spans) {
    for (const ch of part.text) chars.push({ ch, style: part.style });
  }
  if (!chars.length) return [];

  const lines = [];
  let current = [];
  let width = 0;
  for (const { ch, style } of chars) {
    if (ch === '\n') {
      lines.push(compactSpans(current));
      current = [];
      width = 0;
      continue;
    }
    const w = charWidth(ctx, ch, style);
    if (current.length && width + w > maxWidth) {
      lines.push(compactSpans(current));
      current = [];
      width = 0;
    }
    current.push({ text: ch, style: { ...style } });
    width += w;
  }
  lines.push(compactSpans(current));
  return lines;
}

function shadowColor(color) {
  const hex = resolveColor(color);
  const r = Math.floor(parseInt(hex.slice(1, 3), 16) * 0.25);
  const g = Math.floor(parseInt(hex.slice(3, 5), 16) * 0.25);
  const b = Math.floor(parseInt(hex.slice(5, 7), 16) * 0.25);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function glyphText(text, style) {
  if (!style.obfuscated) return text;
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let seed = 0;
  for (const ch of text) seed = (seed * 31 + ch.codePointAt(0)) >>> 0;
  return Array.from(text, (ch, i) => (ch === ' ' ? ch : alphabet[(seed + i * 17) % alphabet.length])).join('');
}

function paint(ctx, text, x, y, style) {
  if (!text) return;
  const color = style.color || CHAT_COLORS.white;
  ctx.fillStyle = color;
  if (style.italic) {
    ctx.save();
    ctx.translate(0, y);
    ctx.transform(1, 0, -0.25, 1, 0, 0);
    ctx.translate(0, -y);
    ctx.fillText(text, x, y);
    if (style.bold) ctx.fillText(text, x + 1, y);
    ctx.restore();
  } else {
    ctx.fillText(text, x, y);
    if (style.bold) ctx.fillText(text, x + 1, y);
  }
}

/** 绘制一行片段；阴影按 26.4 RGB*0.25，粗体额外右移 1px。 */
export function drawSpans(ctx, spans, x, y, { shadow = true } = {}) {
  ctx.save();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  if (shadow) {
    let sx = x;
    for (const part of spans) {
      const style = part.style;
      const text = glyphText(part.text, style);
      const color = shadowColor(style.color || CHAT_COLORS.white);
      ctx.fillStyle = color;
      if (style.italic) {
        ctx.save();
        ctx.translate(0, y + 1);
        ctx.transform(1, 0, -0.25, 1, 0, 0);
        ctx.translate(0, -(y + 1));
        ctx.fillText(text, sx + 1, y + 1);
        if (style.bold) ctx.fillText(text, sx + 2, y + 1);
        ctx.restore();
      } else {
        ctx.fillText(text, sx + 1, y + 1);
        if (style.bold) ctx.fillText(text, sx + 2, y + 1);
      }
      sx += measureSpans(ctx, [part]);
    }
  }

  let cx = x;
  for (const part of spans) {
    const width = measureSpans(ctx, [part]);
    paint(ctx, glyphText(part.text, part.style), cx, y, part.style);
    const color = part.style.color || CHAT_COLORS.white;
    if (part.style.underline) {
      ctx.fillStyle = color;
      ctx.fillRect(cx, y + 9, Math.max(0, Math.floor(width)), 1);
    }
    if (part.style.strikethrough) {
      ctx.fillStyle = color;
      ctx.fillRect(cx, y + 4, Math.max(0, Math.floor(width)), 1);
    }
    cx += width;
  }
  ctx.restore();
}
