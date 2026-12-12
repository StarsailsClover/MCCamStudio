/* HUDStudio：H2 快捷栏/物品栏 + H3 状态条预览，不接玩法状态。 */
//    GitHub@StarsailsClover
import { loadHudAssets, H2_ASSETS, H3_ASSETS, H4_ASSETS } from './assets.js';
import { drawHotbar, drawInventory, drawHud, drawContainer, drawCreativeInventory, drawBossBars, drawEffectsPanel, drawToasts, drawLocatorBar, drawTooltip, drawBundleTooltip, drawActivePlayersTooltip, drawPlayerList, drawSpectatorMenu, drawJumpBar } from './draw.js';
import { itemIcon } from '../world/icons.js';
import { drawWidgetShowcase } from './widgets.js';
import { inventoryLayout, hotbarLayout, statusLayout, containerLayout, creativeLayout, CONTAINER_IDS, CREATIVE_TABS } from './layout.js';
import { itemNameLine, enchantmentLine, effectLine, whenAppliedLine, attributeLine, emptyLine } from './text.js';

const BASE_GUI = Object.freeze({ w: 320, h: 240 });
const OVERLAY_GUI = Object.freeze({ w: 480, h: 320 });
const q = new URLSearchParams(location.search);
const canvas = document.getElementById('hud-canvas');
const ctx = canvas.getContext('2d');
const status = document.getElementById('hud-status');
const slotInput = document.getElementById('slot');
const slotOut = document.getElementById('slot-out');
const scaleInput = document.getElementById('scale');
const effectInput = document.getElementById('stat-effect');
const screenInput = document.getElementById('screen');
const litInput = document.getElementById('lit');
const burnInput = document.getElementById('burn');
const storageInput = document.getElementById('storage');
const creativeTabInput = document.getElementById('creative-tab');
const creativeScrollInput = document.getElementById('creative-scroll');
const widgetWidthInput = document.getElementById('widget-width');
const widgetFocusInput = document.getElementById('widget-focus');
const overlayKindInput = document.getElementById('overlay-kind');
const bossProgressInput = document.getElementById('boss-progress');
const toastSlideInput = document.getElementById('toast-slide');
const waypointYawInput = document.getElementById('waypoint-yaw');

let assets = null;
const validMode = ['hotbar', 'inventory', 'hud', 'container', 'widgets', 'overlays'];
let mode = validMode.includes(q.get('mode')) ? q.get('mode') : 'hud';
let scale = Math.max(2, Math.min(4, Number(q.get('scale')) || 3));
let selectedSlot = Math.max(0, Math.min(8, Number(q.get('slot')) || 0));
let screenId = q.get('screen') || 'crafting_table';
if (![...CONTAINER_IDS, 'creative'].includes(screenId)) screenId = 'crafting_table';
let litProgress = Math.max(0, Math.min(1, Number(q.get('lit')) || 0.65));
let burnProgress = Math.max(0, Math.min(1, Number(q.get('burn')) || 0.45));
let storageColumns = Math.max(0, Math.min(5, Number(q.get('storage') ?? 5) || 0));
let creativeTab = Math.max(0, Math.min(CREATIVE_TABS.length - 1, Number(q.get('tab')) || 0));
let creativeScroll = Math.max(0, Math.min(1, Number(q.get('scroll')) || 0));
let widgetWidth = Math.max(80, Math.min(280, Number(q.get('widgetWidth')) || 200));
let widgetFocused = q.get('widgetFocus') !== '0';
let overlayKind = ['boss', 'effects', 'toasts', 'locator', 'tooltip', 'tooltipenchanted', 'tooltippotion', 'bundle', 'activeplayers', 'playerlist', 'spectator', 'jumpbar'].includes(q.get('overlay')) ? q.get('overlay') : 'effects';
let bossProgress = Math.max(0, Math.min(1, Number(q.get('boss')) || 0.72));
let toastSlide = Math.max(0, Math.min(1, Number(q.get('slide') ?? 1)));
let waypointYaw = Math.max(-60, Math.min(60, Number(q.get('yaw') ?? 0) || 0));
let state = {
  health: Math.max(0, Math.min(40, Number(q.get('health')) || 16)),
  absorption: Math.max(0, Math.min(20, Number(q.get('absorption')) || 4)),
  armor: Math.max(0, Math.min(20, Number(q.get('armor')) || 12)),
  food: Math.max(0, Math.min(20, Number(q.get('food')) || 14)),
  airSupply: Math.max(0, Math.min(300, Number(q.get('air')) || 180)),
  maxAir: 300,
  xpProgress: Math.max(0, Math.min(1, Number(q.get('xp')) || 0.62)),
  xpLevel: Math.max(0, Math.min(30, Number(q.get('level')) || 7)),
  effect: q.get('effect') || 'normal',
};

function stateOfInputs() {
  const s = { ...state };
  document.querySelectorAll('[data-stat]').forEach((el) => {
    s[el.dataset.stat] = Number(el.value);
  });
  s.effect = effectInput.value;
  return s;
}

function effectFlags(effect) {
  return {
    poison: effect === 'poison',
    wither: effect === 'wither',
    frozen: effect === 'frozen',
    hardcore: effect === 'hardcore',
    vehicle: effect === 'vehicle',
  };
}

function backdrop() {
  const w = canvas.width, h = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#202124';
  ctx.fillRect(0, 0, w, h);
  const cell = 16;
  ctx.fillStyle = '#26282c';
  for (let y = 0; y < h; y += cell) {
    for (let x = 0; x < w; x += cell) {
      if (((x / cell) + (y / cell)) % 2 === 0) ctx.fillRect(x, y, cell, cell);
    }
  }
}

function render() {
  if (!assets) return;
  const s = stateOfInputs();
  state = s;
  const GU = mode === 'overlays' ? OVERLAY_GUI : BASE_GUI;
  const GUI_W = GU.w;
  const GUI_H = GU.h;
  const guiSize = document.getElementById('gui-size');
  if (guiSize) guiSize.textContent = `GUI ${GUI_W}×${GUI_H}`;
  canvas.width = GUI_W * scale;
  canvas.height = GUI_H * scale;
  backdrop();
  ctx.save();
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = false;
  if (mode === 'hotbar') {
    drawHotbar(ctx, { assets, guiWidth: GUI_W, guiHeight: GUI_H, selectedSlot });
  } else if (mode === 'overlays') {
    drawOverlayScene(ctx, GUI_W, GUI_H);
  } else if (mode === 'widgets') {
    drawWidgetShowcase(ctx, { assets, guiWidth: GUI_W, guiHeight: GUI_H, width: widgetWidth, focused: widgetFocused });
  } else if (mode === 'inventory') {
    drawInventory(ctx, { assets, guiWidth: GUI_W, guiHeight: GUI_H });
  } else if (mode === 'container') {
    if (screenId === 'creative') {
      drawCreativeInventory(ctx, { assets, guiWidth: GUI_W, guiHeight: GUI_H, selectedTab: creativeTab, scroll: creativeScroll });
    } else {
      drawContainer(ctx, { assets, screenId, guiWidth: GUI_W, guiHeight: GUI_H, litProgress, burnProgress, storageColumns });
    }
  } else {
    drawHud(ctx, {
      assets, guiWidth: GUI_W, guiHeight: GUI_H, selectedSlot,
      health: s.health, absorption: s.absorption, armor: s.armor, food: s.food,
      airSupply: s.airSupply, maxAir: s.maxAir, xpProgress: s.xpProgress, xpLevel: s.xpLevel,
      ...effectFlags(s.effect),
    });
  }
  ctx.restore();

  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.classList.toggle('act', b.dataset.mode === mode);
  });
  document.getElementById('hotbar-controls').hidden = mode === 'inventory' || mode === 'container' || mode === 'widgets' || mode === 'overlays';
  document.getElementById('overlay-controls').hidden = mode !== 'overlays';
  document.getElementById('widget-controls').hidden = mode !== 'widgets';
  if (widgetWidthInput) widgetWidthInput.value = String(widgetWidth);
  if (overlayKindInput) overlayKindInput.value = overlayKind;
  if (bossProgressInput) bossProgressInput.value = String(bossProgress);
  if (toastSlideInput) toastSlideInput.value = String(toastSlide);
  if (waypointYawInput) waypointYawInput.value = String(waypointYaw);
  const bossProgressOut = document.getElementById('boss-progress-out');
  const toastSlideOut = document.getElementById('toast-slide-out');
  const waypointYawOut = document.getElementById('waypoint-yaw-out');
  if (bossProgressOut) bossProgressOut.value = bossProgress.toFixed(2);
  if (toastSlideOut) toastSlideOut.value = toastSlide.toFixed(2);
  if (waypointYawOut) waypointYawOut.value = `${waypointYaw}°`;
  if (widgetFocusInput) widgetFocusInput.checked = widgetFocused;
  const widgetWidthOut = document.getElementById('widget-width-out');
  if (widgetWidthOut) widgetWidthOut.value = String(widgetWidth);
  document.getElementById('container-controls').hidden = mode !== 'container';
  document.getElementById('furnace-controls').hidden = mode !== 'container' || !['furnace', 'blast_furnace', 'smoker'].includes(screenId);
  document.getElementById('horse-controls').hidden = mode !== 'container' || screenId !== 'horse';
  document.getElementById('creative-controls').hidden = mode !== 'container' || screenId !== 'creative';
  if (creativeTabInput) creativeTabInput.value = String(creativeTab);
  if (creativeScrollInput) creativeScrollInput.value = String(creativeScroll);
  const creativeScrollOut = document.getElementById('creative-scroll-out');
  if (creativeScrollOut) creativeScrollOut.value = creativeScroll.toFixed(2);
  if (storageInput) storageInput.value = String(storageColumns);
  const storageOut = document.getElementById('storage-out');
  if (storageOut) storageOut.value = String(storageColumns);
  if (litInput) litInput.value = String(litProgress);
  if (burnInput) burnInput.value = String(burnProgress);
  const litOut = document.getElementById('lit-out');
  const burnOut = document.getElementById('burn-out');
  if (litOut) litOut.value = litProgress.toFixed(2);
  if (burnOut) burnOut.value = burnProgress.toFixed(2);
  document.querySelectorAll('[data-stat]').forEach((el) => {
    const out = document.getElementById(`stat-${el.dataset.stat}-out`);
    if (out) out.value = String(el.value);
  });
  slotInput.value = String(selectedSlot);
  slotOut.value = String(selectedSlot);
  scaleInput.value = String(scale);

  const L = mode === 'hotbar'
    ? hotbarLayout(BASE_GUI.w, BASE_GUI.h, selectedSlot)
    : mode === 'widgets'
      ? { w: BASE_GUI.w, h: BASE_GUI.h, width: widgetWidth }
      : mode === 'overlays'
        ? { w: OVERLAY_GUI.w, h: OVERLAY_GUI.h }
      : mode === 'inventory'
      ? inventoryLayout(BASE_GUI.w, BASE_GUI.h)
      : mode === 'container'
        ? (screenId === 'creative'
          ? creativeLayout(BASE_GUI.w, BASE_GUI.h, { selectedTab: creativeTab, scroll: creativeScroll })
          : containerLayout(screenId, BASE_GUI.w, BASE_GUI.h, { storageColumns }))
        : statusLayout(BASE_GUI.w, BASE_GUI.h, { ...s, attackIndicator: 'crosshair' });
  if (mode === 'hotbar') {
    status.textContent = `快捷栏 · ${L.w}×${L.h} · 选中 ${selectedSlot} · selection ${L.selection.w}×${L.selection.h} · ${scale}×`;
  } else if (mode === 'widgets') {
    status.textContent = `控件 · 26.4 widget · 宽度 ${widgetWidth} · 九宫格 · ${scale}×`;
  } else if (mode === 'overlays') {
    status.textContent = `叠加 · ${overlayKind} · ${OVERLAY_GUI.w}×${OVERLAY_GUI.h} · Boss ${bossProgress.toFixed(2)} · Toast ${toastSlide.toFixed(2)} · yaw ${waypointYaw}° · ${scale}×`;
  } else if (mode === 'inventory') {
    status.textContent = `物品栏 · ${L.w}×${L.h} · ${L.all.length} 槽 · 槽位步进 18 · ${scale}×`;
  } else if (mode === 'container') {
    if (screenId === 'creative') {
      status.textContent = `创造 · ${L.selectedTab.title} · ${L.w}×${L.h} · ${L.all.length} 槽 · tab ${L.selectedTabIndex} · scroll ${L.scroll.toFixed(2)} · ${scale}×`;
    } else {
      status.textContent = `容器 · ${screenId} · ${L.w}×${L.h} · ${L.all.length} 槽${L.progress ? ` · lit ${litProgress.toFixed(2)} / burn ${burnProgress.toFixed(2)}` : ''}${screenId === 'horse' ? ` · 储物 ${L.storageColumns} 列` : ''} · ${scale}×`;
    }
  } else {
    status.textContent = `状态 HUD · 生命 ${s.health}/20 · 护甲 ${s.armor} · 饥饿 ${s.food}/20 · 氧气 ${s.airSupply}/300 · XP ${Math.round(s.xpProgress * 100)}% · ${scale}×`;
  }
  screenInput.value = screenId;
  window.__hudState = { mode, scale, selectedSlot, screenId, litProgress, burnProgress, storageColumns, creativeTab, creativeScroll, widgetWidth, widgetFocused, overlayKind, bossProgress, toastSlide, waypointYaw, ...s };
}


const OVERLAY_EFFECTS = Object.freeze([
  { name: 'Speed', duration: '1:30', icon: 'minecraft:mob_effect/speed' },
  { name: 'Regeneration', duration: '0:45', icon: 'minecraft:mob_effect/regeneration' },
  { name: 'Night Vision', duration: '3:00', icon: 'minecraft:mob_effect/night_vision' },
  { name: 'Absorption', duration: '2:00', icon: 'minecraft:mob_effect/absorption' },
  { name: 'Poison', duration: '0:12', icon: 'minecraft:mob_effect/poison' },
]);

const OVERLAY_TOASTS = Object.freeze([
  { kind: 'system', slot: 0, title: 'World Saved', message: 'Minecraft saved the world' },
  { kind: 'advancement', slot: 1, type: 'Advancement Made!', title: 'Stone Age' },
  { kind: 'recipe', slot: 2, title: 'Recipe Unlocked', description: 'New recipes are available' },
]);

let playerSkins = [];
let bundleItems = [];

const OVERLAY_PLAYERS = [
  { name: 'Alex', latency: 42, health: 20 },
  { name: 'Steve', latency: 180, health: 17 },
  { name: 'Noor', latency: 340, health: 12 },
  { name: 'Kai', latency: 720, health: 8 },
  { name: 'Mina', latency: 1200, health: 4 },
  { name: 'Rin', latency: -1, health: 19 },
  { name: 'Tao', latency: 90, health: 20, gameMode: 'spectator' },
  { name: 'Yuki', latency: 250, health: 6 },
];

const OVERLAY_TOOLTIP = {
  title: 'Enchanted Golden Apple',
  lines: [
    'When eaten, grants Resistance,',
    'Fire Resistance, Regeneration,',
    'Absorption and Night Vision.',
    '',
  ],
};

/* 26.4 附魔/药水工具提示：标题按 Rarity + CUSTOM_NAME，正文按
 * Enchantment#getFullname / PotionContents#addPotionTooltip 的样式。 */
const OVERLAY_TOOLTIP_ENCHANTED = {
  title: itemNameLine('Excalibur', { rarity: 'epic', custom: true }),
  lines: [
    enchantmentLine('Sharpness', 5, { maxLevel: 5 }),
    enchantmentLine('Unbreaking', 3, { maxLevel: 3 }),
    enchantmentLine('Mending', 1, { maxLevel: 1 }),
    enchantmentLine('Curse of Vanishing', 1, { maxLevel: 1, curse: true }),
  ],
};

const OVERLAY_TOOLTIP_POTION = {
  title: itemNameLine('Potion of Strength'),
  lines: [
    effectLine('Strength (3:00)', 'beneficial'),
    emptyLine(),
    whenAppliedLine(),
    attributeLine('+3 Attack Damage'),
  ],
};

const ACTIVE_PLAYERS = [
  { name: 'Alex' },
  { name: 'Steve' },
  { name: 'Noor' },
];

const BUNDLE_ITEMS = [
  { id: 'diamond_sword', count: 1 },
  { id: 'golden_apple', count: 2 },
  { id: 'bread', count: 8 },
  { id: 'diamond', count: 12 },
  { id: 'emerald', count: 4 },
  { id: 'coal', count: 16 },
  { id: 'iron_ingot', count: 6 },
  { id: 'redstone', count: 9 },
  { id: 'paper', count: 3 },
];

const OVERLAY_SPECTATOR = [
  { kind: 'close', enabled: true, keyLabel: '1' },
  { kind: 'scroll_left', enabled: false, keyLabel: '2' },
  { kind: 'teleport_player', enabled: true, keyLabel: '3' },
  { kind: 'player', enabled: true, keyLabel: '4', name: 'Alex' },
  { kind: 'player', enabled: true, keyLabel: '5', name: 'Steve' },
  { kind: 'player', enabled: true, keyLabel: '6', name: 'Noor' },
  { kind: 'teleport_team', enabled: true, keyLabel: '7' },
  { kind: 'player', enabled: true, keyLabel: '8', name: 'Kai' },
  { kind: 'scroll_right', enabled: true, keyLabel: '9' },
];

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`skin failed: ${src}`));
    img.src = src;
  });
}


function drawOverlayScene(context, guiWidth, guiHeight) {
  if (overlayKind === 'boss') {
    drawBossBars(context, {
      assets, guiWidth, guiHeight,
      bars: [
        { title: 'Ender Dragon', color: 'pink', overlay: 'notched_6', progress: bossProgress },
        { title: 'Wither', color: 'purple', overlay: 'notched_10', progress: 0.42 },
      ],
    });
    return;
  }
  if (overlayKind === 'effects') {
    const container = inventoryLayout(guiWidth, guiHeight);
    drawInventory(context, { assets, guiWidth, guiHeight, labels: { title: 'Crafting' } });
    drawEffectsPanel(context, { assets, guiWidth, guiHeight, container, effects: OVERLAY_EFFECTS });
    return;
  }
  if (overlayKind === 'toasts') {
    drawToasts(context, {
      assets, guiWidth,
      toasts: OVERLAY_TOASTS.map((t) => ({ ...t, visiblePortion: toastSlide })),
    });
    return;
  }
  if (overlayKind === 'tooltip') {
    drawTooltip(context, {
      assets, guiWidth, guiHeight, mouseX: 168, mouseY: 92,
      title: OVERLAY_TOOLTIP.title, lines: OVERLAY_TOOLTIP.lines, extraAfterTitle: true,
    });
    return;
  }
  if (overlayKind === 'tooltipenchanted') {
    drawTooltip(context, {
      assets, guiWidth, guiHeight, mouseX: 168, mouseY: 78,
      title: OVERLAY_TOOLTIP_ENCHANTED.title, lines: OVERLAY_TOOLTIP_ENCHANTED.lines, extraAfterTitle: true,
    });
    return;
  }
  if (overlayKind === 'tooltippotion') {
    drawTooltip(context, {
      assets, guiWidth, guiHeight, mouseX: 168, mouseY: 92,
      title: OVERLAY_TOOLTIP_POTION.title, lines: OVERLAY_TOOLTIP_POTION.lines, extraAfterTitle: true,
    });
    return;
  }
  if (overlayKind === 'bundle') {
    drawBundleTooltip(context, {
      assets, guiWidth, guiHeight, mouseX: 168, mouseY: 92,
      items: bundleItems, selectedIndex: 1, progress: 0.67,
    });
    return;
  }
  if (overlayKind === 'activeplayers') {
    drawActivePlayersTooltip(context, {
      assets, guiWidth, guiHeight, mouseX: 168, mouseY: 92,
      players: ACTIVE_PLAYERS.map((p, i) => ({ ...p, skin: playerSkins[i % Math.max(1, playerSkins.length)] })),
    });
    return;
  }
  if (overlayKind === 'playerlist') {
    drawPlayerList(context, {
      assets, guiWidth, guiHeight,
      players: OVERLAY_PLAYERS.map((p, i) => ({ ...p, skin: playerSkins[i % Math.max(1, playerSkins.length)] })),
      headerLines: ['Players · 8'], footerLines: ['Minecraft 26.4 · tab list'],
      objectiveType: 'hearts', onlineMode: true,
    });
    return;
  }
  if (overlayKind === 'spectator') {
    drawSpectatorMenu(context, {
      assets, guiWidth, guiHeight, selectedSlot: 4, alpha: 1,
      items: OVERLAY_SPECTATOR.map((item) => (item.kind === 'player'
        ? { ...item, skin: playerSkins[(item.keyLabel.charCodeAt(0) - 49) % Math.max(1, playerSkins.length)] }
        : item)),
      actionLabel: 'Teleport to Steve',
    });
    return;
  }
  if (overlayKind === 'jumpbar') {
    drawHotbar(context, { assets, guiWidth, guiHeight, selectedSlot });
    drawJumpBar(context, { assets, guiWidth, guiHeight, progress: bossProgress });
    return;
  }
  drawHotbar(context, { assets, guiWidth, guiHeight, selectedSlot });
  drawLocatorBar(context, {
    assets, guiWidth, guiHeight,
    points: [
      { yaw: -42, pitch: 'down', dot: 'minecraft:hud/locator_bar_dot/default_0' },
      { yaw: waypointYaw, pitch: 'up', dot: 'minecraft:hud/locator_bar_dot/default_1' },
      { yaw: 38, pitch: null, dot: 'minecraft:hud/locator_bar_dot/default_2' },
    ],
  });
}

function bind() {
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.addEventListener('click', () => {
      mode = b.dataset.mode;
      render();
    });
  });
  slotInput.addEventListener('input', () => {
    selectedSlot = Math.max(0, Math.min(8, Number(slotInput.value) || 0));
    render();
  });
  scaleInput.addEventListener('change', () => {
    scale = Math.max(2, Math.min(4, Number(scaleInput.value) || 3));
    render();
  });
  screenInput.addEventListener('change', () => {
    screenId = screenInput.value;
    render();
  });
  if (litInput) litInput.addEventListener('input', () => {
    litProgress = Math.max(0, Math.min(1, Number(litInput.value) || 0));
    render();
  });
  if (burnInput) burnInput.addEventListener('input', () => {
    burnProgress = Math.max(0, Math.min(1, Number(burnInput.value) || 0));
    render();
  });
  if (creativeTabInput) creativeTabInput.addEventListener('change', () => {
    creativeTab = Math.max(0, Math.min(CREATIVE_TABS.length - 1, Number(creativeTabInput.value) || 0));
    render();
  });
  if (creativeScrollInput) creativeScrollInput.addEventListener('input', () => {
    creativeScroll = Math.max(0, Math.min(1, Number(creativeScrollInput.value) || 0));
    render();
  });
  if (storageInput) storageInput.addEventListener('input', () => {
    storageColumns = Math.max(0, Math.min(5, Number(storageInput.value) || 0));
    render();
  });
  if (widgetWidthInput) widgetWidthInput.addEventListener('input', () => {
    widgetWidth = Math.max(80, Math.min(280, Number(widgetWidthInput.value) || 200));
    render();
  });
  if (widgetFocusInput) widgetFocusInput.addEventListener('change', () => {
    widgetFocused = widgetFocusInput.checked;
    render();
  });
  if (overlayKindInput) overlayKindInput.addEventListener('change', () => {
    overlayKind = overlayKindInput.value;
    render();
  });
  if (bossProgressInput) bossProgressInput.addEventListener('input', () => {
    bossProgress = Math.max(0, Math.min(1, Number(bossProgressInput.value) || 0));
    render();
  });
  if (toastSlideInput) toastSlideInput.addEventListener('input', () => {
    toastSlide = Math.max(0, Math.min(1, Number(toastSlideInput.value) || 0));
    render();
  });
  if (waypointYawInput) waypointYawInput.addEventListener('input', () => {
    waypointYaw = Math.max(-60, Math.min(60, Number(waypointYawInput.value) || 0));
    render();
  });
  document.querySelectorAll('[data-stat], #stat-effect').forEach((el) => {
    el.addEventListener('input', render);
    el.addEventListener('change', render);
  });
}

async function boot() {
  try {
    if (creativeTabInput) {
      creativeTabInput.innerHTML = CREATIVE_TABS.map((t, i) => `<option value="${i}">${t.title}</option>`).join('');
      creativeTabInput.value = String(creativeTab);
    }
    assets = await loadHudAssets();
    await assets.preload([...H2_ASSETS, ...H3_ASSETS, ...H4_ASSETS, ...(assets.manifest.effects || []).map((a) => a.id)]);
    playerSkins = await Promise.all(['/skins/character.png', '/skins/default.png', '/skins/test_a.png', '/skins/test_b.png'].map(loadImage));
    bundleItems = (await Promise.all(BUNDLE_ITEMS.map((item) => itemIcon(item.id, 16).catch(() => null))))
      .map((icon, i) => ({ ...BUNDLE_ITEMS[i], icon }));
    await document.fonts.load('8px "MC Bitmap"');
    await document.fonts.load('8px "MC Unifont"');
    document.getElementById('asset-count').textContent = `${assets.manifest.count} assets · ${assets.manifest.mcmetaCount} meta · ${assets.manifest.effectCount} effects`;
  document.getElementById('gui-size').textContent = `GUI ${OVERLAY_GUI.w}×${OVERLAY_GUI.h}`;
    bind();
    render();
    window.__hud = { render, get mode() { return mode; }, get scale() { return scale; }, get slot() { return selectedSlot; }, get state() { return state; }, assets };
    window.__hudReady = true;
  } catch (e) {
    console.error(e);
    status.textContent = `资产加载失败：${e.message}`;
    window.__hudReady = true;
    window.__hudError = e.message;
  }
}
boot();
