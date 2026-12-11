/* HUDStudio H2 入口：快捷栏 / 玩家物品栏预览，不接玩法状态。 */
//    GitHub@StarsailsClover
import { loadHudAssets, H2_ASSETS } from './assets.js';
import { drawHotbar, drawInventory } from './draw.js';
import { inventoryLayout, hotbarLayout } from './layout.js';

const GUI_W = 320;
const GUI_H = 240;
const q = new URLSearchParams(location.search);
const canvas = document.getElementById('hud-canvas');
const ctx = canvas.getContext('2d');
const status = document.getElementById('hud-status');
const slotInput = document.getElementById('slot');
const slotOut = document.getElementById('slot-out');
const scaleInput = document.getElementById('scale');

let assets = null;
let mode = q.get('mode') === 'hotbar' ? 'hotbar' : 'inventory';
let scale = Math.max(2, Math.min(4, Number(q.get('scale')) || 3));
let selectedSlot = Math.max(0, Math.min(8, Number(q.get('slot')) || 0));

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
  canvas.width = GUI_W * scale;
  canvas.height = GUI_H * scale;
  backdrop();
  ctx.save();
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = false;
  if (mode === 'hotbar') {
    drawHotbar(ctx, { assets, guiWidth: GUI_W, guiHeight: GUI_H, selectedSlot });
  } else {
    drawInventory(ctx, { assets, guiWidth: GUI_W, guiHeight: GUI_H });
  }
  ctx.restore();

  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.classList.toggle('act', b.dataset.mode === mode);
  });
  document.getElementById('hotbar-controls').hidden = mode !== 'hotbar';
  slotInput.value = String(selectedSlot);
  slotOut.value = String(selectedSlot);
  scaleInput.value = String(scale);

  const L = mode === 'hotbar'
    ? hotbarLayout(GUI_W, GUI_H, selectedSlot)
    : inventoryLayout(GUI_W, GUI_H);
  status.textContent = mode === 'hotbar'
    ? `快捷栏 · ${L.w}×${L.h} · 选中 ${selectedSlot} · selection ${L.selection.w}×${L.selection.h} · ${scale}×`
    : `物品栏 · ${L.w}×${L.h} · ${L.all.length} 槽 · 槽位步进 18 · ${scale}×`;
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
}

async function boot() {
  try {
    assets = await loadHudAssets();
    await assets.preload(H2_ASSETS);
    await document.fonts.load('8px "MC Bitmap"');
    await document.fonts.load('8px "MC Unifont"');
    document.getElementById('asset-count').textContent = `${assets.manifest.count} assets · ${assets.manifest.mcmetaCount} meta`;
    bind();
    render();
    window.__hud = { render, get mode() { return mode; }, get scale() { return scale; }, get slot() { return selectedSlot; }, assets };
    window.__hudReady = true;
  } catch (e) {
    console.error(e);
    status.textContent = `资产加载失败：${e.message}`;
    window.__hudReady = true;
    window.__hudError = e.message;
  }
}
boot();
