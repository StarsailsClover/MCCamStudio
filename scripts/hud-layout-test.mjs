/* HUD H2 布局回归：对着 26.4 的 Gui / AbstractContainerScreen / InventoryMenu 常量。
 * 纯 node；不依赖浏览器或图片解码。
 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  hotbarLayout, inventoryLayout, INVENTORY, statusLayout, heartSprite, foodSprite, armorSprite, airSprite,
  containerLayout, creativeLayout, CONTAINER_IDS, CREATIVE_TABS,
  bossBarLayout, effectsLayout, toastLayout, systemToastWidth, systemToastHeight, locatorBarLayout,
  tooltipLayout, bundleTooltipLayout, activePlayersTooltipLayout, playerListLayout, spectatorLayout, jumpBarLayout, createHealthState, updateHealthState, isHealthStateBlinking,
} from '../src/hud/layout.js';
import { H3_ASSETS, H4_ASSETS } from '../src/hud/assets.js';
import { buttonLayout, editBoxLayout, sliderLayout, checkboxLayout, tabLayout, scrollAreaLayout, widgetShowcaseLayout, drawNineSlice } from '../src/hud/widgets.js';

const h0 = hotbarLayout(320, 240, 0);
assert.equal(h0.x, 69, 'hotbar x = 160 - 91');
assert.equal(h0.y, 218, 'hotbar y = 240 - 22');
assert.equal(h0.w, 182);
assert.equal(h0.h, 22);
assert.deepEqual(h0.selection, { x: 68, y: 217, w: 24, h: 23 }, 'slot 0 selection');
assert.equal(h0.slots.length, 9, 'hotbar 9 slots');
assert.deepEqual(h0.slots[0], { id: 'hotbar.0', x: 72, y: 221, w: 16, h: 16 }, 'slot 0 item');
assert.deepEqual(h0.slots[8], { id: 'hotbar.8', x: 232, y: 221, w: 16, h: 16 }, 'slot 8 item');
assert.equal(h0.offhand.side, 'left', 'right main hand -> left offhand');
assert.deepEqual(h0.offhand.frame, { x: 40, y: 217, w: 29, h: 24 });
assert.deepEqual(h0.offhand.item, { x: 43, y: 221, w: 16, h: 16 });

const h8 = hotbarLayout(320, 240, 8);
assert.deepEqual(h8.selection, { x: 228, y: 217, w: 24, h: 23 }, 'slot 8 selection');
assert.equal(h8.selectedSlot, 8);
assert.equal(hotbarLayout(320, 240, 99).selectedSlot, 8, 'slot clamp high');
assert.equal(hotbarLayout(320, 240, -3).selectedSlot, 0, 'slot clamp low');
assert.equal(hotbarLayout(320, 240, 0, 'left').offhand.side, 'right', 'left main hand -> right offhand');

const inv = inventoryLayout(320, 240);
assert.equal(inv.x, 72, 'inventory centered x');
assert.equal(inv.y, 37, 'inventory centered y');
assert.equal(inv.w, 176);
assert.equal(inv.h, 166);
assert.equal(inv.all.length, 46, 'InventoryMenu has 46 slots');
assert.deepEqual(inv.slots.result, { id: 'result', x: 226, y: 65, w: 16, h: 16 });
assert.deepEqual(inv.slots.crafting[0], { id: 'craft.0.0', x: 170, y: 55, w: 16, h: 16 });
assert.deepEqual(inv.slots.crafting[3], { id: 'craft.1.1', x: 188, y: 73, w: 16, h: 16 });
assert.deepEqual(inv.slots.armor[0], { id: 'armor.helmet', x: 80, y: 45, w: 16, h: 16 });
assert.deepEqual(inv.slots.armor[3], { id: 'armor.boots', x: 80, y: 99, w: 16, h: 16 });
assert.deepEqual(inv.slots.main[0], { id: 'main.0.0', x: 80, y: 121, w: 16, h: 16 });
assert.deepEqual(inv.slots.main[26], { id: 'main.2.8', x: 224, y: 157, w: 16, h: 16 });
assert.deepEqual(inv.slots.hotbar[0], { id: 'hotbar.0', x: 80, y: 179, w: 16, h: 16 });
assert.deepEqual(inv.slots.hotbar[8], { id: 'hotbar.8', x: 224, y: 179, w: 16, h: 16 });
assert.deepEqual(inv.slots.offhand, { id: 'offhand', x: 149, y: 99, w: 16, h: 16 });
assert.deepEqual(inv.title, [169, 43]);
assert.deepEqual(inv.inventoryTitle, [80, 109]);
assert.equal(inv.emptyIcons['armor.helmet'], 'minecraft:container/slot/helmet');
assert.equal(inv.emptyIcons.offhand, 'minecraft:container/slot/shield');
assert.equal(INVENTORY.imageW, 176);
assert.equal(INVENTORY.imageH, 166);

/* H3 固定资产必须在 manifest 里，不能在预览时才发现缺图。 */
const manifest = JSON.parse(fs.readFileSync('public/hud/assets.json', 'utf8'));
const manifestIds = new Set(manifest.assets.map((a) => a.id));
const effectIds = new Set((manifest.effects || []).map((a) => a.id));
for (const id of H3_ASSETS) assert.ok(manifestIds.has(id), `H3 asset missing: ${id}`);
for (const id of H4_ASSETS) assert.ok(manifestIds.has(id) || effectIds.has(id), `H4 asset missing: ${id}`);

/* 绘制顺序：背景先画，槽位/空图标后画。用假 ctx 记录 drawImage。 */
const { drawHotbar, drawInventory, drawStatus, drawContainer, drawBossBars, drawEffectsPanel, drawToasts, drawLocatorBar, drawTooltip, drawPlayerList, drawSpectatorMenu, drawJumpBar } = await import('../src/hud/draw.js');
const calls = [];
const labels = [];
const ctx = {
  save() {}, restore() {}, imageSmoothingEnabled: true, font: '', textBaseline: '', textAlign: '', fillStyle: '',
  beginPath() {}, rect() {}, clip() {}, translate() {}, rotate() {}, scale() {}, fillRect(...args) { calls.push(['fillRect', ...args]); },
  globalAlpha: 1,
  drawImage(img, ...args) { calls.push([img.id, ...args]); },
  measureText(text) { return { width: String(text).length * 6 }; },
  fillText(text, x, y) { labels.push([text, x, y]); },
};
const fake = (id) => ({ id, width: 16, height: 16 });
const assets = { get: fake, asset: () => null };
const hl = drawHotbar(ctx, { assets, guiWidth: 320, guiHeight: 240, selectedSlot: 0 });
assert.deepEqual(calls[0], ['minecraft:hud/hotbar', 69, 218, 182, 22], 'hotbar draw first');
assert.deepEqual(calls[1], ['minecraft:hud/hotbar_selection', 68, 217, 24, 23], 'selection draw second');
assert.equal(calls.length, 2, 'empty hotbar has no item/frame');
assert.equal(hl.slots.length, 9);

calls.length = 0;
const il = drawInventory(ctx, { assets, guiWidth: 320, guiHeight: 240 });
assert.deepEqual(calls[0], ['mccs:gui/container/inventory', 0, 0, 176, 166, 72, 37, 176, 166], 'inventory crop');
assert.equal(calls.length, 6, 'background + 4 armor + offhand empty icons');
assert.deepEqual(labels, [['Crafting', 169, 43]], 'InventoryScreen 只画 Crafting 标题');
assert.equal(il.all.length, 46);

/* H3：状态条 / 准星 / 经验条，常量来自 Hud + ContextualBar。 */
const st = statusLayout(320, 240, { health: 16, absorption: 4, armor: 12, food: 14, airSupply: 180, xpProgress: 0.62, xpLevel: 7 });
assert.equal(st.left, 69);
assert.equal(st.right, 251);
assert.equal(st.hearts.y, 201, 'hearts base = 240 - 39');
assert.equal(st.hearts.count, 10, '8 health + 2 absorption hearts');
assert.equal(st.hearts.rows, 2);
assert.equal(st.hearts.rowHeight, 10);
assert.equal(st.armor.y, 181, 'armor above two heart rows');
assert.equal(st.food.y, 201);
assert.equal(st.air.y, 181, 'air shares the armor row');
assert.equal(st.air.y, st.armor.y, 'armor and air stay on the same row');
assert.deepEqual(st.xp, { x: 69, y: 211, w: 182, h: 5, progress: 0.62, level: 7, barW: 113, levelY: 205 });
assert.deepEqual(st.crosshair, { x: 152, y: 112, w: 15, h: 15 });
assert.deepEqual(st.attack, { x: 152, y: 129, w: 16, h: 4, indicator: 'crosshair', progress: 0, full: false, pixels: 0 });
assert.deepEqual(st.hotbarAttack, { y: 220, x: 47, w: 18, h: 18, indicator: 'crosshair', progress: 0, pixels: 0 });
assert.equal(statusLayout(320, 240, { health: 20, absorption: 0 }).armor.y, 191, 'single row armor = 240 - 49');
assert.equal(statusLayout(320, 240, { health: 20, absorption: 0 }).air.y, 191, 'single row air shares armor row');
assert.equal(statusLayout(320, 240, { health: 40, absorption: 20 }).armor.y, 173, 'three rows armor shifts up');
assert.equal(statusLayout(320, 240, { health: 40, absorption: 20 }).air.y, 173, 'three rows air shares armor row');
assert.equal(heartSprite('normal', { hardcore: true, half: true, blinking: true }), 'minecraft:hud/heart/hardcore_half_blinking');
assert.equal(heartSprite('poisoned', { half: true }), 'minecraft:hud/heart/poisoned_half');
assert.equal(heartSprite('absorbing', { hardcore: true }), 'minecraft:hud/heart/absorbing_hardcore_full');
assert.equal(heartSprite('vehicle', { container: true }), 'minecraft:hud/heart/vehicle_container');
assert.equal(heartSprite('normal', { container: true }), 'minecraft:hud/heart/container');
assert.equal(foodSprite('full', true), 'minecraft:hud/food_full_hunger');
assert.equal(armorSprite('half'), 'minecraft:hud/armor_half');
assert.equal(airSprite('empty'), 'minecraft:hud/air_empty');

calls.length = 0;
labels.length = 0;
const sx = drawStatus(ctx, { assets, guiWidth: 320, guiHeight: 240, health: 20, absorption: 0, armor: 20, food: 20, airSupply: 300, xpProgress: 0.5, xpLevel: 7 });
assert.equal(sx.hearts.count, 10);
assert.equal(calls.filter((c) => c[0] === 'minecraft:hud/armor_full').length, 10, '10 full armor icons');
assert.equal(calls.filter((c) => c[0] === 'minecraft:hud/heart/container').length, 10, '10 heart containers');
assert.equal(calls.filter((c) => c[0] === 'minecraft:hud/heart/full').length, 10, '10 full hearts');
assert.equal(calls.filter((c) => c[0] === 'minecraft:hud/food_empty').length, 10, '10 food backgrounds');
assert.equal(calls.filter((c) => c[0] === 'minecraft:hud/food_full').length, 10, '10 full food');
assert.equal(calls.filter((c) => c[0] === 'minecraft:hud/crosshair').length, 1);
assert.equal(labels.filter((l) => l[0] === '7').length, 5, 'XP level 7 has 4 shadows + 1 fill');
/* H3 容器族：工作台 / 熔炉 / 箱子 / 潜影盒。 */
const ct = containerLayout('crafting_table', 320, 240);
assert.equal(ct.x, 72); assert.equal(ct.y, 37); assert.equal(ct.w, 176); assert.equal(ct.h, 166);
assert.deepEqual(ct.slots.result, { id: 'result', x: 196, y: 72, w: 16, h: 16 });
assert.deepEqual(ct.slots.crafting[0], { id: 'craft.0.0', x: 102, y: 54, w: 16, h: 16 });
assert.deepEqual(ct.slots.crafting[8], { id: 'craft.2.2', x: 138, y: 90, w: 16, h: 16 });
assert.deepEqual(ct.slots.main[0], { id: 'main.0.0', x: 80, y: 121, w: 16, h: 16 });
assert.deepEqual(ct.title, [101, 43]);
assert.deepEqual(ct.inventoryTitle, [80, 109]);

const fu = containerLayout('furnace', 320, 240);
assert.deepEqual(fu.slots.input, { id: 'input', x: 128, y: 54, w: 16, h: 16 });
assert.deepEqual(fu.slots.fuel, { id: 'fuel', x: 128, y: 90, w: 16, h: 16 });
assert.deepEqual(fu.slots.result, { id: 'result', x: 188, y: 72, w: 16, h: 16 });
assert.equal(fu.title, null, 'furnace title is centered at render time');

const chest = containerLayout('generic_54', 320, 240);
assert.equal(chest.h, 222); assert.equal(chest.y, 9);
assert.equal(chest.slots.chest.length, 54);
assert.deepEqual(chest.slots.chest[0], { id: 'chest.0.0', x: 80, y: 27, w: 16, h: 16 });
assert.deepEqual(chest.slots.main[0], { id: 'main.0.0', x: 80, y: 148, w: 16, h: 16 });
assert.deepEqual(chest.slots.hotbar[0], { id: 'hotbar.0', x: 80, y: 206, w: 16, h: 16 });
assert.equal(chest.inventoryTitle[1], 137);

const sh = containerLayout('shulker_box', 320, 240);
assert.equal(sh.h, 167); assert.equal(sh.y, 36);
assert.equal(sh.slots.shulker.length, 27);
assert.deepEqual(sh.slots.main[0], { id: 'main.0.0', x: 80, y: 120, w: 16, h: 16 });

calls.length = 0;
labels.length = 0;
const cl = drawContainer(ctx, { assets, screenId: 'furnace', guiWidth: 320, guiHeight: 240 });
assert.deepEqual(calls[0], ['mccs:gui/container/furnace', 0, 0, 176, 166, 72, 37, 176, 166]);
assert.equal(cl.all.length, 39);
assert.deepEqual(labels, [['Furnace', 139, 43], ['Inventory', 80, 109]]);

calls.length = 0;
labels.length = 0;
drawContainer(ctx, { assets, screenId: 'generic_54', guiWidth: 320, guiHeight: 240 });
assert.deepEqual(calls, [
  ['mccs:gui/container/generic_54', 0, 0, 176, 125, 72, 9, 176, 125],
  ['mccs:gui/container/generic_54', 0, 126, 176, 96, 72, 134, 176, 96],
], 'generic_54 必须按 Screen 两段 blit');
assert.deepEqual(labels, [['Chest', 80, 15], ['Inventory', 80, 137]]);

/* H3.6：其余标准容器 + 熔炉家族进度 */
assert.ok(CONTAINER_IDS.length >= 25, 'all standard container ids registered');
for (const id of CONTAINER_IDS) {
  const L = containerLayout(id, 320, 240);
  assert.ok(L.w > 0 && L.h > 0 && L.all.length > 0, `container layout ${id}`);
  assert.ok(manifestIds.has(L.texture), `container texture missing: ${id} -> ${L.texture}`);
  calls.length = 0;
  drawContainer(ctx, { assets, screenId: id, guiWidth: 320, guiHeight: 240 });
  assert.ok(calls.length >= 1, `container draw ${id}`);
}
const ho = containerLayout('hopper', 320, 240);
assert.deepEqual([ho.w, ho.h, ho.y], [176, 133, 53]);
assert.equal(ho.slots.hopper.length, 5);
assert.deepEqual(ho.slots.hopper[0], { id: 'hopper.0.0', x: 116, y: 73, w: 16, h: 16 });
assert.deepEqual(ho.slots.main[0], { id: 'main.0.0', x: 80, y: 104, w: 16, h: 16 });
assert.equal(ho.inventoryTitle[1], 92);

const di = containerLayout('dispenser', 320, 240);
assert.equal(di.slots.dispenser.length, 9);
assert.deepEqual(di.slots.dispenser[0], { id: 'dispenser.0.0', x: 134, y: 54, w: 16, h: 16 });

const br = containerLayout('brewing_stand', 320, 240);
assert.deepEqual(br.slots['potion.0'], { id: 'potion.0', x: 128, y: 88, w: 16, h: 16 });
assert.deepEqual(br.slots['potion.1'], { id: 'potion.1', x: 151, y: 95, w: 16, h: 16 });
assert.deepEqual(br.slots.ingredient, { id: 'ingredient', x: 151, y: 54, w: 16, h: 16 });
assert.deepEqual(br.slots.fuel, { id: 'fuel', x: 89, y: 54, w: 16, h: 16 });

const an = containerLayout('anvil', 320, 240);
assert.deepEqual(an.slots['input.0'], { id: 'input.0', x: 99, y: 84, w: 16, h: 16 });
assert.deepEqual(an.slots['input.1'], { id: 'input.1', x: 148, y: 84, w: 16, h: 16 });
assert.deepEqual(an.slots.result, { id: 'result', x: 206, y: 84, w: 16, h: 16 });
assert.deepEqual(an.title, [132, 43]);
assert.equal(an.labels, true);

const be = containerLayout('beacon', 320, 240);
assert.deepEqual([be.w, be.h, be.x, be.y], [230, 219, 45, 10]);
assert.deepEqual(be.slots.payment, { id: 'payment', x: 181, y: 120, w: 16, h: 16 });
assert.deepEqual(be.slots.main[0], { id: 'main.0.0', x: 81, y: 147, w: 16, h: 16 });
assert.equal(be.labels, false, 'BeaconScreen 自己画效果标签，不画 title/inventory');

const me = containerLayout('merchant', 320, 240);
assert.deepEqual([me.w, me.h, me.x, me.y], [276, 166, 22, 37]);
assert.deepEqual(me.slots['buy.0'], { id: 'buy.0', x: 158, y: 74, w: 16, h: 16 });
assert.deepEqual(me.slots.result, { id: 'result', x: 242, y: 74, w: 16, h: 16 });
assert.deepEqual(me.slots.main[0], { id: 'main.0.0', x: 130, y: 121, w: 16, h: 16 });
assert.deepEqual(me.inventoryTitle, [129, 109]);

const hr = containerLayout('horse', 320, 240);
assert.deepEqual([hr.w, hr.h, hr.x, hr.y], [176, 166, 72, 37]);
assert.deepEqual(hr.slots.saddle, { id: 'saddle', x: 80, y: 55, w: 16, h: 16 });
assert.deepEqual(hr.slots.armor, { id: 'armor', x: 80, y: 73, w: 16, h: 16 });
assert.equal(hr.slots.storage.length, 15);
assert.deepEqual(hr.slots.storage[0], { id: 'storage.0.0', x: 152, y: 55, w: 16, h: 16 });
assert.deepEqual(hr.slots.storage[14], { id: 'storage.2.4', x: 224, y: 91, w: 16, h: 16 });
assert.deepEqual(hr.slots.main[0], { id: 'main.0.0', x: 80, y: 121, w: 16, h: 16 });
assert.deepEqual(hr.overlays[0], { id: 'minecraft:container/horse/chest_slots', x: 151, y: 54, w: 90, h: 54 });
assert.equal(hr.emptyIcons.armor, 'minecraft:container/slot/horse_armor');

const hr3 = containerLayout('horse', 320, 240, { storageColumns: 3 });
assert.equal(hr3.slots.storage.length, 9);
assert.equal(hr3.overlays[0].w, 54);
assert.equal(hr3.storageColumns, 3);
const hr0 = containerLayout('horse', 320, 240, { storageColumns: 0 });
assert.equal(hr0.slots.storage, undefined);
assert.equal(hr0.overlays.length, 2);

const na = containerLayout('nautilus', 320, 240);
assert.equal(na.slots.storage, undefined);
assert.deepEqual(na.slots.armor, { id: 'armor', x: 80, y: 73, w: 16, h: 16 });
assert.equal(na.overlays.length, 2);
assert.equal(na.emptyIcons.armor, 'minecraft:container/slot/nautilus_armor_inventory');

const sm = containerLayout('smithing', 320, 240);
assert.deepEqual(sm.slots.template, { id: 'template', x: 80, y: 85, w: 16, h: 16 });
assert.deepEqual(sm.slots.result, { id: 'result', x: 170, y: 85, w: 16, h: 16 });
assert.deepEqual(sm.title, [116, 52]);

calls.length = 0;
labels.length = 0;
calls.length = 0;
labels.length = 0;
drawContainer(ctx, { assets, screenId: 'beacon', guiWidth: 320, guiHeight: 240 });
assert.equal(labels.length, 0, 'beacon draws no title/labels');

calls.length = 0;
labels.length = 0;
const fp = drawContainer(ctx, { assets, screenId: 'furnace', guiWidth: 320, guiHeight: 240, litProgress: 0.65, burnProgress: 0.45 });
assert.deepEqual(calls[0], ['mccs:gui/container/furnace', 0, 0, 176, 166, 72, 37, 176, 166]);
assert.deepEqual(calls[1], ['minecraft:container/furnace/lit_progress', 0, 4, 14, 10, 128, 77, 14, 10]);
assert.deepEqual(calls[2], ['minecraft:container/furnace/burn_progress', 0, 0, 11, 16, 151, 71, 11, 16]);
assert.deepEqual(fp.progress.lit, { x: 128, y: 73, w: 14, h: 14 });
assert.deepEqual(fp.progress.burn, { x: 151, y: 71, w: 24, h: 16 });

const cr = creativeLayout(320, 240, { selectedTab: 0, scroll: 0 });
assert.deepEqual([cr.x, cr.y, cr.w, cr.h], [62, 52, 195, 136]);
assert.equal(cr.tabs.top.length, 7);
assert.equal(cr.tabs.bottom.length, 7);
assert.deepEqual(cr.tabs.top[0].button, { x: 62, y: 24, w: 26, h: 32 });
assert.deepEqual(cr.tabs.top[4].button, { x: 170, y: 24, w: 26, h: 32 });
assert.deepEqual(cr.tabs.top[5].button, { x: 204, y: 24, w: 26, h: 32 });
assert.deepEqual(cr.tabs.top[6].button, { x: 231, y: 24, w: 26, h: 32 });
assert.deepEqual(cr.tabs.bottom[0].button, { x: 62, y: 184, w: 26, h: 32 });
assert.deepEqual(cr.tabs.bottom[5].button, { x: 204, y: 184, w: 26, h: 32 });
assert.deepEqual(cr.tabs.bottom[6].button, { x: 231, y: 184, w: 26, h: 32 });
assert.deepEqual(cr.grid[0], { id: 'creative.0.0', x: 71, y: 70, w: 16, h: 16 });
assert.deepEqual(cr.grid[44], { id: 'creative.4.8', x: 215, y: 142, w: 16, h: 16 });
assert.deepEqual(cr.hotbar[0], { id: 'hotbar.0', x: 71, y: 164, w: 16, h: 16 });
assert.deepEqual(cr.hotbar[8], { id: 'hotbar.8', x: 215, y: 164, w: 16, h: 16 });
assert.equal(cr.texture, 'mccs:gui/container/creative_inventory/tab_items');
assert.deepEqual(cr.title, [70, 58]);
assert.equal(cr.searchBox.visible, false);
assert.deepEqual([cr.scrollbar.x, cr.scrollbar.y, cr.scrollbar.w, cr.scrollbar.h, cr.scrollbar.trackH], [237, 70, 12, 15, 112]);
assert.equal(cr.scrollbar.thumbY, 70);
assert.equal(cr.all.length, 54);

const crs = creativeLayout(320, 240, { selectedTab: 6, scroll: 0.5 });
assert.equal(crs.texture, 'mccs:gui/container/creative_inventory/tab_item_search');
assert.equal(crs.searchBox.visible, true);
assert.equal(crs.searchBox.x, 144);
assert.equal(crs.scrollbar.thumbY, 70 + Math.floor((112 - 15) * 0.5));
assert.equal(crs.tabs.top[6].selected, true);
assert.equal(crs.tabs.top[6].sprite, 'minecraft:container/creative_inventory/tab_top_selected_7');

const cri = creativeLayout(320, 240, { selectedTab: 13 });
assert.equal(cri.texture, 'mccs:gui/container/creative_inventory/tab_inventory');
assert.equal(cri.title, null);
assert.equal(cri.grid.length, 0);
assert.equal(cri.all.length, 41);
assert.deepEqual(cri.all[0], { id: 'armor.helmet', x: 116, y: 58, w: 16, h: 16 });
assert.deepEqual(cri.all[1], { id: 'armor.chestplate', x: 116, y: 85, w: 16, h: 16 });
assert.deepEqual(cri.all[4], { id: 'offhand', x: 97, y: 72, w: 16, h: 16 });
assert.deepEqual(cri.all[5], { id: 'main.0.0', x: 71, y: 106, w: 16, h: 16 });
assert.deepEqual(cri.all[32], { id: 'hotbar.0', x: 71, y: 164, w: 16, h: 16 });
assert.equal(cri.selectedTab.title, 'Inventory');
assert.equal(CREATIVE_TABS.length, 14);

const wb = buttonLayout({ x: 10, y: 20, state: 'hovered' });
assert.deepEqual([wb.x, wb.y, wb.w, wb.h], [10, 20, 200, 20]);
assert.equal(wb.texture, 'minecraft:widget/button_highlighted');
assert.equal(buttonLayout({ state: 'disabled' }).texture, 'minecraft:widget/button_disabled');

const we = editBoxLayout({ x: 10, y: 20, w: 100, focused: true });
assert.equal(we.texture, 'minecraft:widget/text_field_highlighted');
assert.deepEqual(we.text, { x: 14, y: 26, w: 92, h: 8 });
assert.equal(editBoxLayout({ x: 0, y: 0, h: 9 }).text.y, 0, '9 px search box text at y+0');

const ws = sliderLayout({ x: 10, y: 20, w: 100, value: 0.5 });
assert.deepEqual(ws.handle, { x: 56, y: 20, w: 8, h: 20 });
assert.equal(ws.value, 0.5);
assert.equal(sliderLayout({ value: 2 }).value, 1, 'slider clamps');

assert.equal(checkboxLayout({ checked: true }).texture, 'minecraft:widget/checkbox_selected');
const showcase = widgetShowcaseLayout(320, 240, { width: 200, focused: true });
assert.equal(showcase.buttons.length, 3);
assert.equal(showcase.editBoxes[1].focused, true);
assert.equal(showcase.tabs.length, 3);
assert.equal(tabLayout({ selected: true }).texture, 'minecraft:widget/tab_selected');
assert.equal(tabLayout({ hovered: true }).texture, 'minecraft:widget/tab_highlighted');
assert.equal(tabLayout({ selected: true, hovered: true }).texture, 'minecraft:widget/tab_selected_highlighted');
const sc = scrollAreaLayout({ x: 10, y: 20, w: 100, h: 100, contentHeight: 300, scroll: 0.5 });
assert.deepEqual(sc.scroller, { x: 104, y: 53, w: 6, h: 33 });
assert.deepEqual(sc.background, { x: 104, y: 20, w: 6, h: 100 });
assert.equal(sc.scrollable, true);
const scShort = scrollAreaLayout({ x: 10, y: 20, w: 100, h: 100, contentHeight: 80 });
assert.equal(scShort.scrollable, false, '内容不足时不画滚动条');
assert.equal(scShort.scroller.h, 32);


/* H4 叠加层：Boss 条 / 效果列 / Toast / 定位条。 */
const boss = bossBarLayout(480, 320, [
  { title: 'Ender Dragon', color: 'pink', overlay: 'notched_6', progress: 0.72 },
  { title: 'Wither', color: 'purple', overlay: 'notched_10', progress: 0.42 },
]);
assert.equal(boss.x, 149);
assert.equal(boss.bars[0].y, 12);
assert.equal(boss.bars[0].progressWidth, 131);
assert.equal(boss.bars[0].titleY, 3);
assert.equal(boss.bars[0].background, 'minecraft:boss_bar/pink_background');
assert.equal(boss.bars[0].overlayBackground, 'minecraft:boss_bar/notched_6_background');
assert.equal(boss.bars[1].y, 31);
assert.equal(boss.bars[1].progressWidth, 76);
assert.equal(boss.nextY, 50);
assert.equal(bossBarLayout(480, 240, Array.from({ length: 8 }, () => ({ progress: 1 }))).bars.length, 4, 'Boss 条只画到 guiHeight/3');

const effInv = inventoryLayout(480, 320);
assert.deepEqual([effInv.x, effInv.y], [152, 77]);
const effects = effectsLayout(480, 320, effInv, [
  { name: 'Speed', duration: '1:30', icon: 'minecraft:mob_effect/speed' },
  { name: 'Regeneration', duration: '0:45', icon: 'minecraft:mob_effect/regeneration' },
  { name: 'Night Vision', duration: '3:00', icon: 'minecraft:mob_effect/night_vision' },
  { name: 'Absorption', duration: '2:00', icon: 'minecraft:mob_effect/absorption' },
  { name: 'Poison', duration: '0:12', icon: 'minecraft:mob_effect/poison' },
]);
assert.equal(effects.visible, true);
assert.deepEqual([effects.x, effects.space, effects.w, effects.gap], [330, 150, 143, 33]);
assert.deepEqual(effects.rows[0].iconBox, { x: 337, y: 84, w: 18, h: 18 });
assert.deepEqual(effects.rows[0].nameBox, { x: 362, y: 84, maxWidth: 104 });
assert.deepEqual(effects.rows[0].durationBox, { x: 362, y: 93, maxWidth: 104 });
assert.equal(effects.rows[4].y, 209);
const invisibleEffects = effectsLayout(320, 240, { x: 300, y: 37, w: 176, h: 166 }, [{ name: 'Speed', duration: '1:30' }]);
assert.equal(invisibleEffects.visible, false, 'space < 32 不画');
const narrowButVisible = effectsLayout(320, 240, inventoryLayout(320, 240), [{ name: 'Speed', duration: '1:30' }]);
assert.equal(narrowButVisible.w, 32, 'space < 120 只留 32 宽图标列');
assert.equal(narrowButVisible.rows[0].nameBox.maxWidth, 0);
const manyEffects = effectsLayout(480, 320, effInv, Array.from({ length: 6 }, (_, i) => ({ name: `e${i}` })));
assert.equal(manyEffects.gap, 26, '超过 5 个时 132/(n-1)');

assert.equal(systemToastHeight(1, 0), 32);
assert.equal(systemToastHeight(1, 1), 32);
assert.equal(systemToastHeight(2, 1), 44);
assert.equal(systemToastWidth(0), 190);
assert.equal(systemToastWidth(100), 190);
assert.equal(systemToastWidth(201), 231);
assert.deepEqual(toastLayout(480, { width: 160, height: 32, slot: 2, visiblePortion: 1 }), {
  kind: 'system', x: 320, y: 64, w: 160, h: 32, slot: 2, visiblePortion: 1,
});
assert.equal(toastLayout(480, { width: 160, height: 32, slot: 0, visiblePortion: 0.5 }).x, 400);
assert.equal(toastLayout(480, { kind: 'now_playing', width: 160, height: 30, visiblePortion: 1 }).x, 0);
assert.equal(toastLayout(480, { kind: 'now_playing', width: 160, height: 30, visiblePortion: 0.5 }).x, -80);

const loc = locatorBarLayout(480, 320, [
  { yaw: -60, pitch: 'down', dot: 'minecraft:hud/locator_bar_dot/default_0' },
  { yaw: 0, pitch: 'up', dot: 'minecraft:hud/locator_bar_dot/default_1' },
  { yaw: 60, pitch: null, dot: 'minecraft:hud/locator_bar_dot/default_2' },
  { yaw: 61, dot: 'minecraft:hud/locator_bar_dot/default_3' },
]);
assert.deepEqual([loc.x, loc.y, loc.w, loc.h], [149, 291, 182, 5]);
assert.equal(loc.dots.length, 3, '±60° 外不画');
assert.deepEqual(loc.dots[0].dotBox, { x: 149, y: 289, w: 9, h: 9 });
assert.deepEqual(loc.dots[0].arrow, { id: 'minecraft:hud/locator_bar_arrow_down', x: 150, y: 297, w: 7, h: 5 });
assert.deepEqual(loc.dots[1].dotBox, { x: 236, y: 289, w: 9, h: 9 });
assert.deepEqual(loc.dots[1].arrow, { id: 'minecraft:hud/locator_bar_arrow_up', x: 237, y: 285, w: 7, h: 5 });
assert.equal(loc.dots[2].arrow, null);

/* 26.4 九宫格：边最多占目标高/宽的一半；SystemToast 32 高时 top 30 -> 16。 */
const nineCalls = [];
const nineCtx = { drawImage(...args) { nineCalls.push(args); } };
const nineAssets = {
  get: () => ({ width: 160, height: 64 }),
  asset: () => ({ meta: { gui: { scaling: { type: 'nine_slice', border: { left: 17, top: 30, right: 4, bottom: 4 } } } } }),
};
const nine = drawNineSlice(nineCtx, nineAssets, 'toast/system', 0, 0, 190, 32);
assert.equal(nine.h, 32, '九宫格目标高保持 32');
assert.equal(nineCalls.length, 9, '九宫格 3×3 块');

calls.length = 0;
labels.length = 0;
const bl = drawBossBars(ctx, { assets, guiWidth: 480, guiHeight: 320, bars: [{ title: 'Ender Dragon', color: 'pink', overlay: 'notched_6', progress: 0.72 }] });
assert.equal(calls[0][0], 'minecraft:boss_bar/pink_background');
assert.deepEqual(calls[0].slice(1), [149, 12, 182, 5]);
assert.equal(calls.filter((c) => c[0] === 'minecraft:boss_bar/pink_progress').length, 1);
assert.equal(bl.bars[0].progressWidth, 131);

calls.length = 0;
labels.length = 0;
const el = drawEffectsPanel(ctx, { assets, guiWidth: 480, guiHeight: 320, container: effInv, effects: [{ name: 'Speed', duration: '1:30', icon: 'minecraft:mob_effect/speed' }] });
assert.equal(el.visible, true);
assert.equal(calls[0][0], 'minecraft:container/inventory/effect_background');
assert.equal(calls[1][0], 'minecraft:mob_effect/speed');
assert.ok(labels.some((l) => l[0] === 'Speed'));

calls.length = 0;
labels.length = 0;
const tl = drawToasts(ctx, { assets, guiWidth: 480, toasts: [
  { kind: 'system', slot: 0, title: 'World Saved', message: 'Minecraft saved the world', visiblePortion: 1 },
  { kind: 'advancement', slot: 1, type: 'Advancement Made!', title: 'Stone Age', visiblePortion: 1 },
  { kind: 'recipe', slot: 2, title: 'Recipe Unlocked', description: 'New recipes are available', visiblePortion: 1 },
] });
assert.equal(tl.length, 3);
assert.equal(tl[0].w, 190, 'SystemToast 最低 190 宽');
assert.equal(tl[0].h, 32);
assert.ok(labels.some((l) => l[0] === 'World Saved'));
assert.ok(labels.some((l) => l[0] === 'Advancement Made!'));
assert.ok(labels.some((l) => l[0] === 'Recipe Unlocked'));

calls.length = 0;
const ll = drawLocatorBar(ctx, { assets, guiWidth: 480, guiHeight: 320, points: [{ yaw: 0, pitch: 'up', dot: 'minecraft:hud/locator_bar_dot/default_1' }] });
assert.equal(calls[0][0], 'minecraft:hud/locator_bar_background');
assert.equal(calls[1][0], 'minecraft:hud/locator_bar_dot/default_1');
assert.equal(calls[2][0], 'minecraft:hud/locator_bar_arrow_up');
assert.equal(ll.dots.length, 1);


/* H4.2 工具提示 / 玩家列表 / 旁观者 / 跳跃条。 */
const tip = tooltipLayout(480, 320, { mouseX: 168, mouseY: 92, width: 100, height: 30 });
assert.deepEqual([tip.x, tip.y, tip.w, tip.h], [180, 80, 100, 30]);
assert.deepEqual(tip.background, { x: 168, y: 68, w: 124, h: 54 });
assert.equal(tooltipLayout(480, 320, { mouseX: 450, mouseY: 92, width: 100, height: 30 }).x, 326);
assert.equal(tooltipLayout(480, 320, { mouseX: 168, mouseY: 300, width: 100, height: 30 }).y, 287);

const tab = playerListLayout(480, 320, [
  { name: 'Alex', scoreText: '7' }, { name: 'Steve', scoreText: '12' },
  { name: 'Noor', scoreText: '3' }, { name: 'Kai', scoreText: '19' },
  { name: 'Mina', scoreText: '1' }, { name: 'Rin', scoreText: '8' },
  { name: 'Tao', scoreText: '15' }, { name: 'Yuki', scoreText: '4' },
], { onlineMode: true, objectiveType: 'integer' });
assert.equal(tab.columnWidth, 64);
assert.equal(tab.tabWidth, 64);
assert.equal(tab.startX, 208);
assert.deepEqual([tab.rowsTop, tab.rows], [10, 8]);
assert.deepEqual(tab.cells[0].face, { x: 208, y: 10, w: 8, h: 8 });
assert.deepEqual(tab.cells[0].nameBox, { x: 217, y: 10, w: 30, h: 9 });
assert.deepEqual(tab.cells[0].scoreBox, { x: 248, y: 10, w: 12, h: 9 });
assert.deepEqual(tab.cells[0].pingBox, { x: 270, y: 10, w: 10, h: 8 });
const tabHeader = playerListLayout(480, 320, [{ name: 'Alex' }], { headerLines: ['Players'] });
assert.deepEqual([tabHeader.header.y, tabHeader.rowsTop], [9, 20]);
const tabMany = playerListLayout(480, 320, Array.from({ length: 21 }, (_, i) => ({ name: `p${i}` })));
assert.deepEqual([tabMany.cols, tabMany.rows], [2, 11], '21 人分两列');
const bundle = bundleTooltipLayout(480, 320, {
  mouseX: 168, mouseY: 92, items: Array.from({ length: 9 }, (_, i) => ({ count: i + 1 })),
});
assert.deepEqual([bundle.x, bundle.y, bundle.w, bundle.h], [180, 80, 96, 93]);
assert.equal(bundle.gridRows, 3);
assert.deepEqual([bundle.gridH, bundle.progress.x, bundle.progress.y], [72, 180, 156]);
assert.deepEqual(
  [bundle.slots[0].x, bundle.slots[0].y, bundle.slots[0].itemIndex],
  [252, 128, 8],
  '收纳袋从右下开始排，第一个格子是最后一个物品',
);
const bundleEmpty = bundleTooltipLayout(480, 320, { mouseX: 168, mouseY: 92, empty: true, emptyLines: ['Empty', 'Bundle'] });
assert.equal(bundleEmpty.h, 39);
assert.equal(bundleEmpty.progress.y, 102);
const activePlayers = activePlayersTooltipLayout(480, 320, {
  mouseX: 168, mouseY: 92, players: [{ name: 'Alex' }, { name: 'Steve' }, { name: 'Noor' }],
  measureName: (text) => text.length * 6,
});
assert.deepEqual([activePlayers.x, activePlayers.y, activePlayers.w, activePlayers.h], [180, 80, 46, 38]);
assert.deepEqual(activePlayers.players[0].face, { x: 182, y: 82, w: 10, h: 10 });
assert.deepEqual(activePlayers.players[1].namePos, { x: 194, y: 96 });
const tabHearts = playerListLayout(480, 320, [{ name: 'Alex', health: 17 }], { objectiveType: 'hearts' });
assert.equal(tabHearts.columnWidth, 136);
assert.deepEqual([tabHearts.startX, tabHearts.cells[0].scoreBox.w], [172, 90]);

const spec = spectatorLayout(480, 320, { selectedSlot: 4, alpha: 1, items: Array.from({ length: 9 }, () => ({ enabled: true })) });
assert.deepEqual([spec.hotbar.x, spec.hotbar.y, spec.hotbar.w, spec.hotbar.h], [149, 298, 182, 22]);
assert.deepEqual(spec.selection, { x: 228, y: 297, w: 24, h: 23 });
assert.deepEqual([spec.slots[0].x, spec.slots[0].y], [152, 301]);
assert.equal(spec.slots[8].x, 312);
assert.equal(spec.action.y, 285);

const jump = jumpBarLayout(480, 320, { progress: 0.72 });
assert.deepEqual([jump.x, jump.y, jump.w, jump.h, jump.progressWidth], [149, 291, 182, 5, 131]);

calls.length = 0;
labels.length = 0;
const tipDraw = drawTooltip(ctx, { assets, guiWidth: 480, guiHeight: 320, mouseX: 168, mouseY: 92, title: 'Title', lines: ['line one', 'line two'], extraAfterTitle: true });
assert.ok(tipDraw);
assert.equal(calls[0][0], 'minecraft:tooltip/background');
assert.equal(calls[1][0], 'minecraft:tooltip/frame');
assert.ok(labels.some((l) => l[0] === 'Title'));

calls.length = 0;
labels.length = 0;
const tabDraw = drawPlayerList(ctx, { assets, guiWidth: 480, guiHeight: 320, players: [
  { name: 'Alex', latency: 42, scoreText: '7', skin: { id: 'skin.alex', width: 64, height: 64 } },
  { name: 'Steve', latency: 210, scoreText: '12', skin: { id: 'skin.steve', width: 64, height: 64 } },
], headerLines: ['Players'], objectiveType: 'integer' });
assert.equal(tabDraw.cells.length, 2);
assert.ok(calls.some((c) => c[0] === 'skin.alex'));
assert.ok(calls.some((c) => c[0] === 'minecraft:icon/ping_5'));
assert.ok(labels.some((l) => l[0] === 'Alex'));
calls.length = 0;
const tabHeartsDraw = drawPlayerList(ctx, { assets, guiWidth: 480, guiHeight: 320, players: [{ name: 'Alex', latency: 42, health: 17, skin: { id: 'skin.alex', width: 64, height: 64 } }], objectiveType: 'hearts' });
assert.ok(tabHeartsDraw.cells[0].scoreBox);
assert.ok(calls.some((c) => c[0] === 'minecraft:hud/heart/container'));
assert.ok(calls.some((c) => c[0] === 'minecraft:hud/heart/full'));
assert.ok(calls.some((c) => c[0] === 'minecraft:hud/heart/half'));
const hs = createHealthState(20);
updateHealthState(hs, 8, 0);
assert.equal(hs.displayedValue, 20, '首次掉血先保留显示值');
assert.equal(isHealthStateBlinking(hs, 4), true, 'blinkUntil - tick 的 6 tick 周期');
updateHealthState(hs, 8, 21);
assert.equal(hs.displayedValue, 8, '超过 20 tick 后追上真实值');
calls.length = 0;
drawPlayerList(ctx, {
  assets, guiWidth: 480, guiHeight: 320,
  players: [{ name: 'Blink', latency: 42, health: 8, displayedHealth: 20, blinking: true }],
  objectiveType: 'hearts',
});
assert.ok(calls.some((c) => c[0] === 'minecraft:hud/heart/container_blinking'));
assert.ok(calls.some((c) => c[0] === 'minecraft:hud/heart/full_blinking'));

calls.length = 0;
labels.length = 0;
const specDraw = drawSpectatorMenu(ctx, { assets, guiWidth: 480, guiHeight: 320, selectedSlot: 4, items: [
  { kind: 'close', enabled: true, keyLabel: '1' },
  { kind: 'player', enabled: true, keyLabel: '2', skin: { id: 'skin.player', width: 64, height: 64 } },
  { kind: 'teleport_player', enabled: true, keyLabel: '3' },
], actionLabel: 'Teleport' });
assert.equal(specDraw.slots.length, 9);
assert.ok(calls.some((c) => c[0] === 'minecraft:hud/hotbar'));
assert.ok(calls.some((c) => c[0] === 'minecraft:spectator/close'));
assert.ok(calls.some((c) => c[0] === 'skin.player'));
assert.ok(labels.some((l) => l[0] === 'Teleport'));

calls.length = 0;
const jumpDraw = drawJumpBar(ctx, { assets, guiWidth: 480, guiHeight: 320, progress: 0.72 });
assert.equal(jumpDraw.progressWidth, 131);
assert.equal(calls[0][0], 'minecraft:hud/jump_bar_background');
assert.equal(calls[1][0], 'minecraft:hud/jump_bar_progress');

console.log(`hud layout: hotbar 9 / inventory 46 / status 10 hearts / ${CONTAINER_IDS.length} containers / creative 195x136 / 14 tabs / widgets / boss/effects/toast/locator / tooltip+bundle+activeplayers/playerlist/spectator/jumpbar · 坐标通过`);
