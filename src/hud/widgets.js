/* H4 控件层：26.4 原版 widget 背景的九宫格与布局。
 *
 * 只画控件本身：按钮/输入框/滑杆/复选框。点击、焦点、文本编辑归 UI/玩法线；
 * 这里输入的是已经确定的展示状态（normal/hovered/disabled、focused、value）。
 *
 * 26.4 依据：
 *   - Button：默认 200×20；sprite widget/button(_highlighted/_disabled)，九宫格 border=3。
 *   - EditBox：默认 200×20；sprite widget/text_field(_highlighted)，border=1；
 *             文本起点 x+4，垂直居中；提示色 0x707070，正文色 0xE0E0E0。
 *   - AbstractSliderButton：200×20；sprite widget/slider(_highlighted)；
 *             handle 8×20，x = x + (int)(value*(w-8))。
 *   - Checkbox：20×20，四态 sprite。
 */
//    GitHub@StarsailsClover

const FONT = '8px "MC Bitmap", "MC Unifont", monospace';

function nineBorder(meta) {
  const scaling = meta?.meta?.gui?.scaling;
  if (!scaling || scaling.type !== 'nine_slice') return null;
  const b = scaling.border;
  if (typeof b === 'number') return { left: b, top: b, right: b, bottom: b };
  return {
    left: Number(b?.left) || 0,
    top: Number(b?.top) || 0,
    right: Number(b?.right) || 0,
    bottom: Number(b?.bottom) || 0,
  };
}

/** 按 sprite 的 nine_slice 元数据绘制；无元数据时直接拉伸。 */
export function drawNineSlice(ctx, assets, id, x, y, w, h) {
  const img = assets.get(id);
  const border = nineBorder(assets.asset(id));
  if (!border) {
    ctx.drawImage(img, x, y, w, h);
    return { x, y, w, h, border: null };
  }
  /* 26.4 GuiGraphicsExtractor#blitNineSlicedSprite：每条边最多占目标宽/高的 1/2。 */
  const left = Math.min(border.left, Math.floor(w / 2));
  const right = Math.min(border.right, Math.floor(w / 2));
  const top = Math.min(border.top, Math.floor(h / 2));
  const bottom = Math.min(border.bottom, Math.floor(h / 2));
  const sw = img.width;
  const sh = img.height;
  const dw = Math.max(w, left + right);
  const dh = Math.max(h, top + bottom);
  const xs = [0, left, sw - right, sw];
  const ys = [0, top, sh - bottom, sh];
  const dxs = [x, x + left, x + dw - right, x + dw];
  const dys = [y, y + top, y + dh - bottom, y + dh];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const sxs = xs[col], sy = ys[row], swid = xs[col + 1] - sxs, shei = ys[row + 1] - sy;
      const dx = dxs[col], dy = dys[row], dwid = dxs[col + 1] - dx, dhei = dys[row + 1] - dy;
      if (swid > 0 && shei > 0 && dwid > 0 && dhei > 0) {
        ctx.drawImage(img, sxs, sy, swid, shei, dx, dy, dwid, dhei);
      }
    }
  }
  return { x, y, w: dw, h: dh, border };
}

export function buttonLayout({ x = 0, y = 0, w = 200, h = 20, state = 'normal' } = {}) {
  const texture = state === 'disabled' ? 'minecraft:widget/button_disabled'
    : state === 'hovered' || state === 'highlighted' ? 'minecraft:widget/button_highlighted'
      : 'minecraft:widget/button';
  return { x, y, w, h, texture, state, textColor: state === 'disabled' ? '#a0a0a0' : '#ffffff' };
}

export function drawButton(ctx, { assets, label = '', font = FONT, ...opts } = {}) {
  if (!assets) throw new Error('drawButton: assets required');
  const L = buttonLayout(opts);
  ctx.save();
  drawNineSlice(ctx, assets, L.texture, L.x, L.y, L.w, L.h);
  if (label) {
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = L.state === 'disabled' ? '#a0a0a0' : '#ffffff';
    ctx.fillText(label, L.x + L.w / 2, L.y + L.h / 2 + 1);
  }
  ctx.restore();
  return L;
}

export function editBoxLayout({ x = 0, y = 0, w = 200, h = 20, focused = false, bordered = true } = {}) {
  return {
    x, y, w, h, focused, bordered,
    texture: focused ? 'minecraft:widget/text_field_highlighted' : 'minecraft:widget/text_field',
    text: { x: x + 4, y: y + Math.floor((h - 8) / 2), w: Math.max(0, w - 8), h: 8 },
  };
}

export function drawEditBox(ctx, {
  assets,
  text = '',
  placeholder = '',
  cursor = false,
  font = FONT,
  ...opts
} = {}) {
  if (!assets) throw new Error('drawEditBox: assets required');
  const L = editBoxLayout(opts);
  ctx.save();
  if (L.bordered) drawNineSlice(ctx, assets, L.texture, L.x, L.y, L.w, L.h);
  ctx.font = font;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const shown = text || placeholder;
  ctx.fillStyle = text ? '#e0e0e0' : '#707070';
  if (shown) ctx.fillText(shown, L.text.x, L.text.y, L.text.w);
  if (cursor && L.focused) {
    const tw = Math.min(L.text.w, ctx.measureText(text).width);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(L.text.x + Math.floor(tw), L.text.y, 1, 8);
  }
  ctx.restore();
  return L;
}

export function sliderLayout({ x = 0, y = 0, w = 200, h = 20, value = 0, hovered = false } = {}) {
  const v = Math.max(0, Math.min(1, Number(value) || 0));
  const handleW = 8;
  return {
    x, y, w, h, value: v, hovered,
    texture: hovered ? 'minecraft:widget/slider_highlighted' : 'minecraft:widget/slider',
    handle: { x: x + Math.floor(v * (w - handleW)), y, w: handleW, h },
    handleTexture: hovered ? 'minecraft:widget/slider_handle_highlighted' : 'minecraft:widget/slider_handle',
  };
}

export function drawSlider(ctx, { assets, label = '', font = FONT, ...opts } = {}) {
  if (!assets) throw new Error('drawSlider: assets required');
  const L = sliderLayout(opts);
  ctx.save();
  drawNineSlice(ctx, assets, L.texture, L.x, L.y, L.w, L.h);
  if (label) {
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, L.x + L.w / 2, L.y + L.h / 2 + 1);
  }
  ctx.drawImage(assets.get(L.handleTexture), L.handle.x, L.handle.y, L.handle.w, L.handle.h);
  ctx.restore();
  return L;
}

export function checkboxLayout({ x = 0, y = 0, checked = false, hovered = false } = {}) {
  const texture = checked
    ? (hovered ? 'minecraft:widget/checkbox_selected_highlighted' : 'minecraft:widget/checkbox_selected')
    : (hovered ? 'minecraft:widget/checkbox_highlighted' : 'minecraft:widget/checkbox');
  return { x, y, w: 20, h: 20, checked, hovered, texture };
}

export function drawCheckbox(ctx, { assets, ...opts } = {}) {
  if (!assets) throw new Error('drawCheckbox: assets required');
  const L = checkboxLayout(opts);
  ctx.drawImage(assets.get(L.texture), L.x, L.y, L.w, L.h);
  return L;
}

/** H4 验收页用的组合布局；不接管真实屏幕。 */
export function widgetShowcaseLayout(guiWidth = 320, guiHeight = 240, { width = 200, focused = true } = {}) {
  const w = Math.max(80, Math.min(280, Math.floor(Number(width) || 200)));
  const x = Math.floor((guiWidth - w) / 2);
  return {
    buttons: [
      buttonLayout({ x, y: 18, w, state: 'normal' }),
      buttonLayout({ x, y: 44, w, state: 'hovered' }),
      buttonLayout({ x, y: 70, w, state: 'disabled' }),
    ],
    editBoxes: [
      editBoxLayout({ x, y: 104, w }),
      editBoxLayout({ x, y: 130, w, focused }),
    ],
    sliders: [
      sliderLayout({ x, y: 164, w, value: 0.25 }),
      sliderLayout({ x, y: 190, w, value: 0.75, hovered: true }),
    ],
    checkbox: checkboxLayout({ x, y: 216, checked: true }),
    guiWidth, guiHeight, width: w, focused,
  };
}

export function drawWidgetShowcase(ctx, { assets, guiWidth = 320, guiHeight = 240, width = 200, focused = true } = {}) {
  const L = widgetShowcaseLayout(guiWidth, guiHeight, { width, focused });
  drawButton(ctx, { assets, ...L.buttons[0], label: 'Normal' });
  drawButton(ctx, { assets, ...L.buttons[1], label: 'Hovered' });
  drawButton(ctx, { assets, ...L.buttons[2], label: 'Disabled' });
  drawEditBox(ctx, { assets, ...L.editBoxes[0], text: '', placeholder: 'Text field' });
  drawEditBox(ctx, { assets, ...L.editBoxes[1], text: 'Steve', placeholder: 'Text field', cursor: true });
  drawSlider(ctx, { assets, ...L.sliders[0], label: '25%' });
  drawSlider(ctx, { assets, ...L.sliders[1], label: '75%' });
  drawCheckbox(ctx, { assets, ...L.checkbox });
  ctx.save();
  ctx.font = FONT;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#d0d0d0';
  ctx.fillText('Checkbox', L.checkbox.x + 26, L.checkbox.y + 10);
  ctx.restore();
  return L;
}
