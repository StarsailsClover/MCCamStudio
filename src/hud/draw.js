/* HUD 绘制：纯 Canvas 2D，GUI 像素坐标，不依赖 React / 外壳。
 *
 * 调用方负责把 canvas 设成 guiWidth*scale / guiHeight*scale，并 ctx.scale(scale)。
 * 这里不画生命/饥饿等 H3 内容；H2 只做快捷栏与玩家物品栏。
 * 物品图标由调用方传 CanvasImageSource；HUD 不实现物品模型渲染。
 */
//    GitHub@StarsailsClover
import {
  hotbarLayout, inventoryLayout, containerLayout, creativeLayout, statusLayout as layoutStatus,
  heartSprite as heartId, foodSprite as foodId, armorSprite as armorId, airSprite as airId,
  bossBarLayout, effectsLayout, toastLayout, systemToastWidth, systemToastHeight, locatorBarLayout,
} from './layout.js';
import { drawNineSlice } from './widgets.js';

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
  attackIndicator = 'none',
  attackProgress = 0,
  attackFull = false,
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

  /* 26.4 Hud#extractItemHotbar：hotbar 攻击指示器在快捷栏外角，从底部向上填充。 */
  if (attackIndicator === 'hotbar' && !attackFull && attackProgress < 1) {
    const pixels = Math.max(0, Math.min(19, Math.floor(Math.max(0, attackProgress) * 19)));
    if (pixels > 0) {
      const a = L.attack;
      ctx.drawImage(assets.get('minecraft:hud/hotbar_attack_indicator_background'), a.x, a.y, 18, 18);
      ctx.drawImage(assets.get('minecraft:hud/hotbar_attack_indicator_progress'), 0, 18 - pixels, 18, pixels, a.x, a.y + 18 - pixels, 18, pixels);
    }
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


/* -------------------------------------------------------------------------
 * H3：生命 / 护甲 / 饥饿 / 氧气 / 经验条 / 准星
 *
 * 所有坐标来自 statusLayout；这里只负责按原版 sprite 叠加。
 * 不计算玩法（伤害、回血、饥饿消耗），只消费调用方给的样例状态。
 * ---------------------------------------------------------------------- */

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

function drawArmor(ctx, assets, L, state) {
  const value = Math.max(0, Math.floor(num(state.armor, L.armor.value)));
  if (value <= 0) return;
  for (let i = 0; i < 10; i++) {
    const threshold = i * 2 + 1;
    const kind = threshold < value ? 'full' : (threshold === value ? 'half' : 'empty');
    const img = assets.get(armorId(kind));
    ctx.drawImage(img, L.armor.x + i * 8, L.armor.y, 9, 9);
  }
}

function drawHearts(ctx, assets, L, state) {
  const health = Math.max(0, num(state.health, 20));
  const absorption = Math.max(0, num(state.absorption, 0));
  const normalHearts = Math.ceil(health / 2);
  const absorptionHearts = Math.ceil(absorption / 2);
  const total = normalHearts + absorptionHearts;
  if (total <= 0) return;

  const hardcore = !!state.hardcore;
  const blink = !!state.blink;
  const type = state.vehicle ? 'vehicle' : (state.wither ? 'withered' : (state.poison ? 'poisoned' : (state.frozen ? 'frozen' : 'normal')));
  /* 原版从高 index 往上画；同一格先容器再填充。 */
  for (let idx = total - 1; idx >= 0; idx--) {
    const row = Math.floor(idx / 10);
    const col = idx % 10;
    let y = L.hearts.y - row * L.hearts.rowHeight;
    if (state.jitter && health + absorption <= 4) y += (idx * 5) % 2;
    const x = L.hearts.x + col * 8;

    const container = assets.get(heartId(state.vehicle ? 'vehicle' : 'normal', { hardcore, blinking: blink, container: true }));
    ctx.drawImage(container, x, y, 9, 9);

    let kind = null;
    let fillType = type;
    let fillHardcore = hardcore;
    if (idx < normalHearts) {
      const remaining = health - idx * 2;
      if (remaining >= 2) kind = 'full';
      else if (remaining > 0) kind = 'half';
    } else {
      const remaining = absorption - (idx - normalHearts) * 2;
      fillType = 'absorbing';
      if (remaining >= 2) kind = 'full';
      else if (remaining > 0) kind = 'half';
    }
    if (kind) {
      const fill = assets.get(heartId(fillType, { hardcore: fillHardcore, half: kind === 'half', blinking: blink }));
      ctx.drawImage(fill, x, y, 9, 9);
    }
  }
}

function drawFood(ctx, assets, L, state) {
  const value = Math.max(0, Math.min(20, num(state.food, 20)));
  const hunger = !!state.hunger;
  for (let i = 0; i < 10; i++) {
    const x = L.food.x - i * 8 - 9;
    const threshold = i * 2 + 1;
    const empty = assets.get(foodId('empty', hunger));
    ctx.drawImage(empty, x, L.food.y, 9, 9);
    if (threshold < value) {
      ctx.drawImage(assets.get(foodId('full', hunger)), x, L.food.y, 9, 9);
    } else if (threshold === value) {
      ctx.drawImage(assets.get(foodId('half', hunger)), x, L.food.y, 9, 9);
    }
  }
}

function drawAir(ctx, assets, L, state) {
  if (!L.air.visible) return;
  const value = Math.max(0, num(state.airSupply, L.air.value));
  const max = Math.max(1, num(state.maxAir, L.air.max));
  const full = Math.max(0, Math.min(10, Math.ceil(value * 10 / max)));
  for (let i = 0; i < 10; i++) {
    const x = L.air.x - i * 8 - 9;
    const img = assets.get(airId(i < full ? 'full' : 'empty'));
    ctx.drawImage(img, x, L.air.y, 9, 9);
  }
}

function drawXp(ctx, assets, L, state) {
  const xp = L.xp;
  if (xp.progress <= 0 && xp.level <= 0) return;
  const bg = assets.get('minecraft:hud/experience_bar_background');
  ctx.drawImage(bg, xp.x, xp.y, 182, 5);
  if (xp.barW > 0) {
    const fg = assets.get('minecraft:hud/experience_bar_progress');
    ctx.drawImage(fg, 0, 0, xp.barW, 5, xp.x, xp.y, xp.barW, 5);
  }
  if (xp.level > 0) {
    ctx.font = '8px "MC Unifont", monospace';
    ctx.textBaseline = 'top';
    /* MC Bitmap 的数字 advance 在当前 TTF 里会挤在一起；按原版数字 6px 格宽逐字画。 */
    const text = String(xp.level);
    const cell = 8;
    const tx = Math.floor((L.cx - (text.length * cell) / 2) + 1);
    const ty = xp.levelY;
    const at = (color, dx, dy) => {
      ctx.fillStyle = color;
      for (let i = 0; i < text.length; i++) ctx.fillText(text[i], tx + i * cell + dx, ty + dy);
    };
    at('#000000', -1, 0);
    at('#000000', 1, 0);
    at('#000000', 0, -1);
    at('#000000', 0, 1);
    at('#80ff20', 0, 0);
  }
}

function drawCrosshair(ctx, assets, L, state) {
  if (state.crosshair === false) return;
  const c = L.crosshair;
  ctx.drawImage(assets.get('minecraft:hud/crosshair'), c.x, c.y, c.w, c.h);
  if ((state.attackIndicator || L.attack.indicator) !== 'crosshair') return;
  const p = state.attackProgress == null ? L.attack.progress : num(state.attackProgress);
  const full = state.attackFull == null ? L.attack.full : !!state.attackFull;
  if (full) {
    ctx.drawImage(assets.get('minecraft:hud/crosshair_attack_indicator_full'), L.attack.x, L.attack.y, 16, 16);
    return;
  }
  const pixels = Math.max(0, Math.min(17, Math.floor(Math.max(0, Math.min(1, p)) * 17)));
  if (pixels <= 0) return;
  ctx.drawImage(assets.get('minecraft:hud/crosshair_attack_indicator_background'), L.attack.x, L.attack.y, 16, 4);
  ctx.drawImage(assets.get('minecraft:hud/crosshair_attack_indicator_progress'), 0, 0, pixels, 4, L.attack.x, L.attack.y, pixels, 4);
}

export function drawStatus(ctx, {
  assets,
  guiWidth = 320,
  guiHeight = 240,
  health = 20,
  maxHealth = 20,
  absorption = 0,
  armor = 0,
  food = 20,
  airSupply = 300,
  maxAir = 300,
  xpProgress = 0,
  xpLevel = 0,
  hardcore = false,
  poison = false,
  wither = false,
  frozen = false,
  hunger = false,
  vehicle = false,
  blink = false,
  jitter = false,
  showAir = null,
  crosshair = true,
  attackIndicator = 'crosshair',
  attackProgress = 0,
  attackFull = false,
} = {}) {
  if (!assets) throw new Error('drawStatus: assets required');
  const L = layoutStatus(guiWidth, guiHeight, {
    health, maxHealth, absorption, armor, food, airSupply, maxAir,
    xpProgress, xpLevel, attackIndicator, attackProgress, attackFull, showAir,
  });
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  drawArmor(ctx, assets, L, { armor });
  drawHearts(ctx, assets, L, { health, absorption, hardcore, blink, jitter, poison, wither, frozen, vehicle });
  drawFood(ctx, assets, L, { food, hunger });
  drawAir(ctx, assets, L, { airSupply, maxAir });
  drawXp(ctx, assets, L, { xpProgress, xpLevel });
  drawCrosshair(ctx, assets, L, { crosshair, attackIndicator, attackProgress, attackFull });
  ctx.restore();
  return L;
}

/** 完整样例 HUD：快捷栏 + 状态条。玩法线传 state；这里不推演状态。 */
export function drawHud(ctx, opts = {}) {
  const hotbar = drawHotbar(ctx, opts);
  const status = drawStatus(ctx, opts);
  return { hotbar, status };
}

const CONTAINER_TITLES = Object.freeze({
  crafting_table: 'Crafting',
  furnace: 'Furnace',
  blast_furnace: 'Blast Furnace',
  smoker: 'Smoker',
  hopper: 'Item Hopper',
  dispenser: 'Dispenser',
  dropper: 'Dropper',
  brewing_stand: 'Brewing Stand',
  anvil: 'Repair & Name',
  enchanting_table: 'Enchant',
  beacon: 'Beacon',
  stonecutter: 'Stonecutter',
  loom: 'Loom',
  cartography_table: 'Cartography Table',
  grindstone: 'Repair & Disenchant',
  smithing: 'Upgrade Gear',
  crafter: 'Crafter',
  merchant: 'Trading',
  horse: 'Horse',
  nautilus: 'Nautilus',
  shulker_box: 'Shulker Box',
  generic_54: 'Chest',
});

const containerTitle = (screenId) => (screenId.startsWith('chest_') ? 'Chest' : (CONTAINER_TITLES[screenId] || screenId));

function clamp01(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

/** 26.4 AbstractFurnaceScreen：火焰 14×14 自下而上，进度条 24×16 自左向右。 */
function drawFurnaceProgress(ctx, assets, layout, litProgress, burnProgress) {
  if (!layout.progress) return;
  const kind = layout.progress.kind;
  const lit = clamp01(litProgress);
  if (lit > 0) {
    const pixels = Math.min(14, Math.ceil(lit * 13) + 1);
    const sprite = assets.get(`minecraft:container/${kind}/lit_progress`);
    ctx.drawImage(sprite, 0, 14 - pixels, 14, pixels, layout.progress.lit.x, layout.progress.lit.y + 14 - pixels, 14, pixels);
  }
  const burn = clamp01(burnProgress);
  if (burn > 0) {
    const pixels = Math.min(24, Math.ceil(burn * 24));
    const sprite = assets.get(`minecraft:container/${kind}/burn_progress`);
    ctx.drawImage(sprite, 0, 0, pixels, 16, layout.progress.burn.x, layout.progress.burn.y, pixels, 16);
  }
}

/**
 * H3 容器族：标准容器背景 + 槽位 + 熔炉家族进度。
 * 物品图标仍由调用方传入；进度是样例状态，不计算烧炼规则。
 */
export function drawCreativeInventory(ctx, {
  assets,
  guiWidth = 320,
  guiHeight = 240,
  selectedTab = 0,
  scroll = 0,
  items = {},
  tabIcons = {},
  labels = {},
  searchText = '',
} = {}) {
  if (!assets) throw new Error('drawCreativeInventory: assets required');
  const L = creativeLayout(guiWidth, guiHeight, { selectedTab, scroll });
  ctx.save();
  ctx.imageSmoothingEnabled = false;

  const drawTab = (tab) => {
    const b = tab.button;
    ctx.drawImage(assets.get(tab.sprite), b.x, b.y, b.w, b.h);
    const icon = imageOf(tabIcons[tab.id] ?? tabIcons[tab.index]);
    if (icon) ctx.drawImage(icon, b.x + 5, b.y + (tab.row === 'top' ? 9 : 7), 16, 16);
  };
  // 原版顺序：未选中 tab -> 选中 tab 的背景 -> 选中 tab；背景会盖住 tab 与屏幕重叠的 4 px。
  for (const tab of L.tabs.all) if (!tab.selected) drawTab(tab);
  ctx.drawImage(assets.get(L.texture), 0, 0, L.w, L.h, L.x, L.y, L.w, L.h);
  drawTab(L.selectedTab);

  if (L.selectedTab.scrollable) {
    const id = L.scrollbar.enabled
      ? 'minecraft:container/creative_inventory/scroller'
      : 'minecraft:container/creative_inventory/scroller_disabled';
    ctx.drawImage(assets.get(id), L.scrollbar.x, L.scrollbar.thumbY, L.scrollbar.w, L.scrollbar.h);
  }

  ctx.font = '8px "MC Bitmap", "MC Unifont", monospace';
  ctx.textBaseline = 'top';
  if (L.title) {
    ctx.fillStyle = '#404040';
    ctx.fillText(labels.title || L.selectedTab.title, L.title[0], L.title[1]);
  }
  if (L.searchBox.visible) {
    const text = searchText || labels.search || 'Search Items';
    ctx.fillStyle = searchText ? '#ffffff' : '#7f7f7f';
    ctx.fillText(text, L.searchBox.x + 4, L.searchBox.y + 1);
  }

  for (const s of L.all) {
    const img = imageOf(items[s.id]);
    if (img) ctx.drawImage(img, s.x, s.y, s.w, s.h);
  }
  ctx.restore();
  return L;
}

export function drawContainer(ctx, {
  assets,
  screenId = 'crafting_table',
  guiWidth = 320,
  guiHeight = 240,
  items = {},
  labels = {},
  litProgress = 0,
  burnProgress = 0,
  storageColumns = 5,
} = {}) {
  if (!assets) throw new Error('drawContainer: assets required');
  const L = containerLayout(screenId, guiWidth, guiHeight, { storageColumns });
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  const bg = assets.get(L.texture);
  if (screenId.startsWith('chest_') || screenId === 'generic_54') {
    const topH = L.rows * 18 + 17;
    ctx.drawImage(bg, 0, 0, L.w, topH, L.x, L.y, L.w, topH);
    ctx.drawImage(bg, 0, 126, L.w, 96, L.x, L.y + topH, L.w, 96);
  } else {
    ctx.drawImage(bg, 0, 0, L.w, L.h, L.x, L.y, L.w, L.h);
  }
  for (const o of L.overlays) {
    ctx.drawImage(assets.get(o.id), o.x, o.y, o.w, o.h);
  }
  drawFurnaceProgress(ctx, assets, L, litProgress, burnProgress);

  ctx.font = '8px "MC Bitmap", "MC Unifont", monospace';
  ctx.textBaseline = 'top';
  if (L.labels !== false) {
    ctx.fillStyle = '#404040';
    const title = labels.title || containerTitle(screenId);
    if (L.title) {
      ctx.fillText(title, L.title[0], L.title[1]);
    } else {
      const tw = ctx.measureText(title).width;
      ctx.fillText(title, Math.floor(L.x + (L.w - tw) / 2), L.y + 6);
    }
    const inventoryTitle = labels.inventoryTitle === undefined ? 'Inventory' : labels.inventoryTitle;
    if (inventoryTitle) ctx.fillText(inventoryTitle, L.inventoryTitle[0], L.inventoryTitle[1]);
  }

  for (const s of L.all) {
    const img = imageOf(items[s.id]);
    if (img) {
      ctx.drawImage(img, s.x, s.y, s.w, s.h);
    } else if (L.emptyIcons[s.id]) {
      ctx.drawImage(assets.get(L.emptyIcons[s.id]), s.x, s.y, 16, 16);
    }
  }
  ctx.restore();
  return L;
}


/* -------------------------------------------------------------------------
 * H4：Boss 条 / 效果图标 / Toast / 定位条
 *
 * 只消费调用方给的样例，不追踪 Boss、不计算药水时长、不维护 Toast 队列。
 * 文字位置按 26.4 的 Font.width / 行高 9；图标可由 ItemStudio/实体线传入。
 * ---------------------------------------------------------------------- */

const HUD_FONT = '8px "MC Bitmap", "MC Unifont", monospace';

function shadowText(ctx, text, x, y, color = '#ffffff', maxWidth = null) {
  if (!text) return;
  ctx.fillStyle = '#000000';
  if (maxWidth == null) ctx.fillText(text, x + 1, y + 1);
  else ctx.fillText(text, x + 1, y + 1, maxWidth);
  ctx.fillStyle = color;
  if (maxWidth == null) ctx.fillText(text, x, y);
  else ctx.fillText(text, x, y, maxWidth);
}

function clippedText(ctx, text, x, y, maxWidth, color = '#ffffff') {
  if (!text || maxWidth <= 0) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, maxWidth, 9);
  ctx.clip();
  shadowText(ctx, text, x, y, color);
  ctx.restore();
}

function spriteFrame(ctx, assets, id, frame, x, y, w, h) {
  const img = assets.get(id);
  const info = assets.asset?.(id)?.meta?.animationInfo;
  if (!info?.frameHeight) {
    ctx.drawImage(img, x, y, w, h);
    return;
  }
  const f = Math.max(0, Math.min(info.frameCount - 1, Math.floor(Number(frame) || 0)));
  ctx.drawImage(img, 0, f * info.frameHeight, img.width, info.frameHeight, x, y, w, h);
}

/** Boss 条：背景/overlay/进度都按 182×5 的原版宽度，进度从左侧起缩放。 */
export function drawBossBars(ctx, { assets, guiWidth = 320, guiHeight = 240, bars = [] } = {}) {
  if (!assets) throw new Error('drawBossBars: assets required');
  const L = bossBarLayout(guiWidth, guiHeight, bars);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.font = HUD_FONT;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  for (const bar of L.bars) {
    ctx.drawImage(assets.get(bar.background), bar.x, bar.y, bar.w, bar.h);
    if (bar.overlayBackground) ctx.drawImage(assets.get(bar.overlayBackground), bar.x, bar.y, bar.w, bar.h);
    if (bar.progressWidth > 0) {
      ctx.drawImage(assets.get(bar.progressSprite), 0, 0, bar.w, bar.h, bar.x, bar.y, bar.progressWidth, bar.h);
      if (bar.overlayProgress) {
        ctx.drawImage(assets.get(bar.overlayProgress), 0, 0, bar.w, bar.h, bar.x, bar.y, bar.progressWidth, bar.h);
      }
    }
    const width = ctx.measureText(bar.title).width;
    shadowText(ctx, bar.title, Math.floor(bar.centerX - width / 2), bar.titleY, '#ffffff');
  }
  ctx.restore();
  return L;
}

function wrapLines(ctx, text, maxWidth) {
  const source = String(text ?? '');
  if (!source) return [];
  const out = [];
  for (const paragraph of source.split('\n')) {
    if (!paragraph) { out.push(''); continue; }
    let line = '';
    for (const ch of paragraph) {
      const next = line + ch;
      if (line && ctx.measureText(next).width > maxWidth) {
        out.push(line);
        line = ch;
      } else {
        line = next;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

function maxLineWidth(ctx, lines) {
  return lines.reduce((max, line) => Math.max(max, ctx.measureText(line).width), 0);
}

/** 背包右侧状态效果列；container 是 AbstractContainerScreen 的布局。 */
export function drawEffectsPanel(ctx, {
  assets,
  guiWidth = 320,
  guiHeight = 240,
  container,
  effects = [],
} = {}) {
  if (!assets) throw new Error('drawEffectsPanel: assets required');
  if (!container) throw new Error('drawEffectsPanel: container required');
  ctx.save();
  ctx.font = HUD_FONT;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const L = effectsLayout(guiWidth, guiHeight, container, effects, {
    measureName: (text) => ctx.measureText(text).width,
    measureDuration: (text) => ctx.measureText(text).width,
  });
  if (!L.visible) { ctx.restore(); return L; }
  ctx.imageSmoothingEnabled = false;
  for (const row of L.rows) {
    drawNineSlice(ctx, assets, row.background, row.x, row.y, row.w, row.h);
    if (row.icon) ctx.drawImage(assets.get(row.icon), row.iconBox.x, row.iconBox.y, 18, 18);
    clippedText(ctx, row.name, row.nameBox.x, row.nameBox.y, row.nameBox.maxWidth, '#ffffff');
    clippedText(ctx, row.duration, row.durationBox.x, row.durationBox.y, row.durationBox.maxWidth, '#808080');
  }
  ctx.restore();
  return L;
}

function drawSystemToast(ctx, assets, data, guiWidth) {
  const titleLines = wrapLines(ctx, data.title || '', 200);
  const messageLines = wrapLines(ctx, data.message || '', 200);
  const width = systemToastWidth(Math.max(maxLineWidth(ctx, titleLines), maxLineWidth(ctx, messageLines)));
  const height = systemToastHeight(titleLines.length || 1, messageLines.length);
  const L = toastLayout(guiWidth, { kind: 'system', width, height, slot: data.slot || 0, visiblePortion: data.visiblePortion ?? 1 });
  drawNineSlice(ctx, assets, 'minecraft:toast/system', L.x, L.y, L.w, L.h);
  ctx.font = HUD_FONT;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  if (!messageLines.length) {
    shadowText(ctx, titleLines[0] || '', L.x + 18, L.y + 12, '#ffff00');
  } else {
    let y = L.y + 7;
    for (const line of titleLines) { shadowText(ctx, line, L.x + 18, y, '#ffff00'); y += 12; }
    y = L.y + 7 + titleLines.length * 12;
    for (const line of messageLines) { shadowText(ctx, line, L.x + 18, y, '#ffffff'); y += 12; }
  }
  return { ...L, titleLines, messageLines };
}

function drawAdvancementToast(ctx, assets, data, guiWidth) {
  const L = toastLayout(guiWidth, { kind: 'advancement', width: 160, height: 32, slot: data.slot || 0, visiblePortion: data.visiblePortion ?? 1 });
  ctx.drawImage(assets.get('minecraft:toast/advancement'), L.x, L.y, 160, 32);
  if (data.icon) ctx.drawImage(data.icon, L.x + 8, L.y + 8, 16, 16);
  ctx.font = HUD_FONT;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const challenge = !!data.challenge;
  shadowText(ctx, data.type || (challenge ? 'Challenge Complete!' : 'Advancement Made!'), L.x + 30, L.y + 7, challenge ? '#ff88ff' : '#ffff00');
  const lines = data.lines || wrapLines(ctx, data.title || '', 125);
  if (lines.length <= 1) {
    shadowText(ctx, lines[0] || '', L.x + 30, L.y + 18, '#ffffff');
  } else {
    let y = L.y + Math.floor((32 - lines.length * 9) / 2);
    for (const line of lines) { shadowText(ctx, line, L.x + 30, y, '#ffffff'); y += 9; }
  }
  return { ...L, lines };
}

function drawRecipeToast(ctx, assets, data, guiWidth) {
  const L = toastLayout(guiWidth, { kind: 'recipe', width: 160, height: 32, slot: data.slot || 0, visiblePortion: data.visiblePortion ?? 1 });
  ctx.drawImage(assets.get('minecraft:toast/recipe'), L.x, L.y, 160, 32);
  if (data.icon) ctx.drawImage(data.icon, L.x + 8, L.y + 8, 16, 16);
  if (data.categoryIcon) {
    ctx.save();
    ctx.translate(L.x + 2, L.y + 2);
    ctx.scale(0.6, 0.6);
    ctx.drawImage(data.categoryIcon, 3, 3, 16, 16);
    ctx.restore();
  }
  ctx.font = HUD_FONT;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  shadowText(ctx, data.title || 'Recipe Unlocked', L.x + 30, L.y + 7, '#500050');
  shadowText(ctx, data.description || 'New recipes are available', L.x + 30, L.y + 18, '#000000');
  return L;
}

function drawNowPlayingToast(ctx, assets, data, guiWidth) {
  const text = data.text || '';
  const width = 30 + Math.ceil(ctx.measureText(text).width) + 7;
  const L = toastLayout(guiWidth, { kind: 'now_playing', width, height: 30, visiblePortion: data.visiblePortion ?? 1 });
  ctx.drawImage(assets.get('minecraft:toast/now_playing'), L.x, L.y, L.w, 30);
  spriteFrame(ctx, assets, 'minecraft:icon/music_notes', data.noteFrame || 0, L.x + 7, L.y + 7, 16, 16);
  ctx.font = HUD_FONT;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  shadowText(ctx, text, L.x + 30, L.y + 11, '#d3d3d3');
  return L;
}

/** Toast 栈；每个 toast 的 slot 和 visiblePortion 由调用方给，HUD 不排队。 */
export function drawToasts(ctx, { assets, guiWidth = 320, toasts = [] } = {}) {
  if (!assets) throw new Error('drawToasts: assets required');
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.font = HUD_FONT;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const out = [];
  for (const data of toasts) {
    const kind = data.kind || 'system';
    if (kind === 'advancement') out.push(drawAdvancementToast(ctx, assets, data, guiWidth));
    else if (kind === 'recipe') out.push(drawRecipeToast(ctx, assets, data, guiWidth));
    else if (kind === 'now_playing') out.push(drawNowPlayingToast(ctx, assets, data, guiWidth));
    else out.push(drawSystemToast(ctx, assets, data, guiWidth));
  }
  ctx.restore();
  return out;
}

/** 定位条；点由调用方给 yaw/pitch，箭头按原版上下方向。 */
export function drawLocatorBar(ctx, {
  assets, guiWidth = 320, guiHeight = 240, points = [], arrowFrame = 0,
} = {}) {
  if (!assets) throw new Error('drawLocatorBar: assets required');
  const L = locatorBarLayout(guiWidth, guiHeight, points);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(assets.get(L.background), L.x, L.y, L.w, L.h);
  for (const dot of L.dots) {
    ctx.drawImage(assets.get(dot.dot), dot.dotBox.x, dot.dotBox.y, 9, 9);
    if (dot.arrow) spriteFrame(ctx, assets, dot.arrow.id, arrowFrame, dot.arrow.x, dot.arrow.y, dot.arrow.w, dot.arrow.h);
  }
  ctx.restore();
  return L;
}
