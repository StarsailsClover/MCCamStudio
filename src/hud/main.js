/* HUDStudio：H2 快捷栏/物品栏 + H3 状态条预览，不接玩法状态。 */
//    GitHub@StarsailsClover
import { loadHudAssets, H2_ASSETS, H3_ASSETS } from './assets.js';
import { drawHotbar, drawInventory, drawHud, drawContainer } from './draw.js';
import { inventoryLayout, hotbarLayout, statusLayout, containerLayout, CONTAINER_IDS } from './layout.js';

const GUI_W = 320;
const GUI_H = 240;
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

let assets = null;
const validMode = ['hotbar', 'inventory', 'hud', 'container'];
let mode = validMode.includes(q.get('mode')) ? q.get('mode') : 'hud';
let scale = Math.max(2, Math.min(4, Number(q.get('scale')) || 3));
let selectedSlot = Math.max(0, Math.min(8, Number(q.get('slot')) || 0));
let screenId = q.get('screen') || 'crafting_table';
if (!CONTAINER_IDS.includes(screenId)) screenId = 'crafting_table';
let litProgress = Math.max(0, Math.min(1, Number(q.get('lit')) || 0.65));
let burnProgress = Math.max(0, Math.min(1, Number(q.get('burn')) || 0.45));
let storageColumns = Math.max(0, Math.min(5, Number(q.get('storage') ?? 5) || 0));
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
  canvas.width = GUI_W * scale;
  canvas.height = GUI_H * scale;
  backdrop();
  ctx.save();
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = false;
  if (mode === 'hotbar') {
    drawHotbar(ctx, { assets, guiWidth: GUI_W, guiHeight: GUI_H, selectedSlot });
  } else if (mode === 'inventory') {
    drawInventory(ctx, { assets, guiWidth: GUI_W, guiHeight: GUI_H });
  } else if (mode === 'container') {
    drawContainer(ctx, { assets, screenId, guiWidth: GUI_W, guiHeight: GUI_H, litProgress, burnProgress, storageColumns });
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
  document.getElementById('hotbar-controls').hidden = mode === 'inventory' || mode === 'container';
  document.getElementById('container-controls').hidden = mode !== 'container';
  document.getElementById('furnace-controls').hidden = mode !== 'container' || !['furnace', 'blast_furnace', 'smoker'].includes(screenId);
  document.getElementById('horse-controls').hidden = mode !== 'container' || screenId !== 'horse';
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
    ? hotbarLayout(GUI_W, GUI_H, selectedSlot)
    : mode === 'inventory'
      ? inventoryLayout(GUI_W, GUI_H)
      : mode === 'container'
        ? containerLayout(screenId, GUI_W, GUI_H, { storageColumns })
        : statusLayout(GUI_W, GUI_H, { ...s, attackIndicator: 'crosshair' });
  if (mode === 'hotbar') {
    status.textContent = `快捷栏 · ${L.w}×${L.h} · 选中 ${selectedSlot} · selection ${L.selection.w}×${L.selection.h} · ${scale}×`;
  } else if (mode === 'inventory') {
    status.textContent = `物品栏 · ${L.w}×${L.h} · ${L.all.length} 槽 · 槽位步进 18 · ${scale}×`;
  } else if (mode === 'container') {
    status.textContent = `容器 · ${screenId} · ${L.w}×${L.h} · ${L.all.length} 槽${L.progress ? ` · lit ${litProgress.toFixed(2)} / burn ${burnProgress.toFixed(2)}` : ''}${screenId === 'horse' ? ` · 储物 ${L.storageColumns} 列` : ''} · ${scale}×`;
  } else {
    status.textContent = `状态 HUD · 生命 ${s.health}/20 · 护甲 ${s.armor} · 饥饿 ${s.food}/20 · 氧气 ${s.airSupply}/300 · XP ${Math.round(s.xpProgress * 100)}% · ${scale}×`;
  }
  screenInput.value = screenId;
  window.__hudState = { mode, scale, selectedSlot, screenId, litProgress, burnProgress, storageColumns, ...s };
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
  if (storageInput) storageInput.addEventListener('input', () => {
    storageColumns = Math.max(0, Math.min(5, Number(storageInput.value) || 0));
    render();
  });
  document.querySelectorAll('[data-stat], #stat-effect').forEach((el) => {
    el.addEventListener('input', render);
    el.addEventListener('change', render);
  });
}

async function boot() {
  try {
    assets = await loadHudAssets();
    await assets.preload([...H2_ASSETS, ...H3_ASSETS]);
    await document.fonts.load('8px "MC Bitmap"');
    await document.fonts.load('8px "MC Unifont"');
    document.getElementById('asset-count').textContent = `${assets.manifest.count} assets · ${assets.manifest.mcmetaCount} meta`;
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
