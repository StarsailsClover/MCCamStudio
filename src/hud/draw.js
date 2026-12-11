/* HUD 绘制：纯 Canvas 2D，GUI 像素坐标，不依赖 React / 外壳。
 *
 * 调用方负责把 canvas 设成 guiWidth*scale / guiHeight*scale，并 ctx.scale(scale)。
 * 这里不画生命/饥饿等 H3 内容；H2 只做快捷栏与玩家物品栏。
 * 物品图标由调用方传 CanvasImageSource；HUD 不实现物品模型渲染。
 */
//    GitHub@StarsailsClover
import { hotbarLayout, inventoryLayout } from './layout.js';

const imageOf = (v) => (v && (v.image || v)) || null;

function drawSlotItem(ctx, assets, entry, s) {
  const img = imageOf(entry);
  if (!img) return false;
  ctx.drawImage(img, s.x, s.y, s.w, s.h);
  return true;
}

/**
 * 快捷栏。state.hotbar 是 9 个可空槽，槽值可以是 CanvasImageSource 或 { image }。
 * 副手只有 state.offhand 存在时才画框（原版空副手不显示框）。
 */
export function drawHotbar(ctx, {
  assets,
  guiWidth = 320,
  guiHeight = 240,
  selectedSlot = 0,
  mainArm = 'right',
  hotbar = [],
  offhand = null,
}) {
  if (!assets) throw new Error('drawHotbar: assets required');
  const L = hotbarLayout(guiWidth, guiHeight, selectedSlot, mainArm);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  const bg = assets.get(L.textures.background);
  const sel = assets.get(L.textures.selection);
  ctx.drawImage(bg, L.x, L.y, L.w, L.h);
  ctx.drawImage(sel, L.selection.x, L.selection.y, L.selection.w, L.selection.h);

  for (let i = 0; i < 9; i++) drawSlotItem(ctx, assets, hotbar[i], L.slots[i]);

  if (offhand) {
    const frameId = L.offhand.side === 'left' ? L.textures.offhandLeft : L.textures.offhandRight;
    const frame = assets.get(frameId);
    const f = L.offhand.frame;
    const it = L.offhand.item;
    ctx.drawImage(frame, f.x, f.y, f.w, f.h);
    drawSlotItem(ctx, assets, offhand, it);
  }
  ctx.restore();
  return L;
}

/**
 * 玩家物品栏（176×166）。items 以布局里的槽位 id 为键，如 'main.0.0'、'armor.helmet'。
 * 空盔甲/副手槽画原版 container/slot/* 图标；玩家 3D 预览不在本层，留给实体/玩法线。
 */
export function drawInventory(ctx, {
  assets,
  guiWidth = 320,
  guiHeight = 240,
  items = {},
  playerPreview = null,
  labels = { title: 'Crafting' },
}) {
  if (!assets) throw new Error('drawInventory: assets required');
  const L = inventoryLayout(guiWidth, guiHeight);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  const bg = assets.get(L.texture);
  /* 256×256 图集只取左上角可见的 176×166，不能整张拉伸。 */
  ctx.drawImage(bg, 0, 0, L.w, L.h, L.x, L.y, L.w, L.h);

  /* 玩家预览是可选的；没有时保留原版黑色区域，绝不手画假 Steve。 */
  if (playerPreview) ctx.drawImage(playerPreview, L.x + 26, L.y + 8, 50, 72);

  /* 原版 InventoryScreen 的标题位置；字体由页面加载 public/font。 */
  ctx.font = '8px "MC Bitmap", "MC Unifont", monospace';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#404040';
  /* InventoryScreen.extractLabels 只画 title；玩家背包标题留给通用容器页。 */
  ctx.fillText(labels.title, L.title[0], L.title[1]);

  for (const s of L.all) {
    const drawn = drawSlotItem(ctx, assets, items[s.id], s);
    const iconId = L.emptyIcons[s.id];
    if (!drawn && iconId) {
      const icon = assets.get(iconId);
      ctx.drawImage(icon, s.x, s.y, 16, 16);
    }
  }
  ctx.restore();
  return L;
}

export const drawHud = drawHotbar;
