/* HUD 资产加载：manifest 是唯一入口，图片按需懒加载。
 *
 * public/hud/assets.json 由 scripts/bake-hud.mjs 生成；浏览器不碰 client.jar。
 * 路径使用 base 相对解析，部署到子目录也不会写死 /hud/。
 */
//    GitHub@StarsailsClover

/* 应用根目录（hud.html 所在目录）；manifest 路径本身带 hud/。 */
const DEFAULT_BASE = () => new URL('./', document.baseURI).href;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`HUD image failed: ${url}`));
    img.src = url;
  });
}

export class HudAssets {
  constructor(manifest, base) {
    this.manifest = manifest;
    this.base = base;
    this.byId = new Map([...manifest.assets, ...(manifest.effects || [])].map((a) => [a.id, a]));
    this.images = new Map();
  }

  asset(id) {
    return this.byId.get(id) || null;
  }

  /** 同步取已加载图片；未预加载会抛错，避免悄悄画空。 */
  get(id) {
    const img = this.images.get(id);
    if (!img) throw new Error(`HUD image not loaded: ${id}`);
    return img;
  }

  has(id) {
    return this.images.has(id);
  }

  async load(id) {
    if (this.images.has(id)) return this.images.get(id);
    const a = this.asset(id);
    if (!a) throw new Error(`HUD asset not in manifest: ${id}`);
    const img = await loadImage(new URL(a.path, this.base).href);
    this.images.set(id, img);
    return img;
  }

  async preload(ids) {
    await Promise.all([...new Set(ids)].map((id) => this.load(id)));
    return this;
  }
}

export async function loadHudAssets(base = DEFAULT_BASE()) {
  const url = new URL('hud/assets.json', base).href;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HUD manifest failed: ${url} (${res.status})`);
  const manifest = await res.json();
  if (!Array.isArray(manifest.assets)) throw new Error('HUD manifest missing assets[]');
  return new HudAssets(manifest, base);
}

/** H2 预览需要的固定资产；drawInventory 用空盔甲槽图标，drawHotbar 用底部条。 */
export const H2_ASSETS = Object.freeze([
  'minecraft:hud/hotbar',
  'minecraft:hud/hotbar_selection',
  'minecraft:hud/hotbar_offhand_left',
  'minecraft:hud/hotbar_offhand_right',
  'mccs:gui/container/inventory',
  'minecraft:container/slot/helmet',
  'minecraft:container/slot/chestplate',
  'minecraft:container/slot/leggings',
  'minecraft:container/slot/boots',
  'minecraft:container/slot/shield',
]);

/** H3 状态条 / 准星 / 经验条所需资产；心形变体一次全载，避免状态切换时闪空。 */
export const H3_CONTAINER_ASSETS = Object.freeze([
  'mccs:gui/container/crafting_table',
  'mccs:gui/container/furnace',
  'mccs:gui/container/blast_furnace',
  'mccs:gui/container/smoker',
  'mccs:gui/container/hopper',
  'mccs:gui/container/dispenser',
  'mccs:gui/container/brewing_stand',
  'mccs:gui/container/anvil',
  'mccs:gui/container/enchanting_table',
  'mccs:gui/container/beacon',
  'mccs:gui/container/stonecutter',
  'mccs:gui/container/loom',
  'mccs:gui/container/cartography_table',
  'mccs:gui/container/grindstone',
  'mccs:gui/container/smithing',
  'mccs:gui/container/crafter',
  'mccs:gui/container/villager',
  'mccs:gui/container/generic_54',
  'mccs:gui/container/shulker_box',
  'mccs:gui/container/horse',
  'mccs:gui/container/nautilus',
  'minecraft:container/horse/chest_slots',
  'minecraft:container/slot',
  'minecraft:container/slot/saddle',
  'minecraft:container/slot/horse_armor',
  'minecraft:container/slot/nautilus_armor_inventory',
  'mccs:gui/container/creative_inventory/tab_items',
  'mccs:gui/container/creative_inventory/tab_item_search',
  'mccs:gui/container/creative_inventory/tab_inventory',
  'minecraft:container/creative_inventory/scroller',
  'minecraft:container/creative_inventory/scroller_disabled',
  'minecraft:container/creative_inventory/tab_top_selected_1',
  'minecraft:container/creative_inventory/tab_top_selected_2',
  'minecraft:container/creative_inventory/tab_top_selected_3',
  'minecraft:container/creative_inventory/tab_top_selected_4',
  'minecraft:container/creative_inventory/tab_top_selected_5',
  'minecraft:container/creative_inventory/tab_top_selected_6',
  'minecraft:container/creative_inventory/tab_top_selected_7',
  'minecraft:container/creative_inventory/tab_top_unselected_1',
  'minecraft:container/creative_inventory/tab_top_unselected_2',
  'minecraft:container/creative_inventory/tab_top_unselected_3',
  'minecraft:container/creative_inventory/tab_top_unselected_4',
  'minecraft:container/creative_inventory/tab_top_unselected_5',
  'minecraft:container/creative_inventory/tab_top_unselected_6',
  'minecraft:container/creative_inventory/tab_top_unselected_7',
  'minecraft:container/creative_inventory/tab_bottom_selected_1',
  'minecraft:container/creative_inventory/tab_bottom_selected_2',
  'minecraft:container/creative_inventory/tab_bottom_selected_3',
  'minecraft:container/creative_inventory/tab_bottom_selected_4',
  'minecraft:container/creative_inventory/tab_bottom_selected_5',
  'minecraft:container/creative_inventory/tab_bottom_selected_6',
  'minecraft:container/creative_inventory/tab_bottom_selected_7',
  'minecraft:container/creative_inventory/tab_bottom_unselected_1',
  'minecraft:container/creative_inventory/tab_bottom_unselected_2',
  'minecraft:container/creative_inventory/tab_bottom_unselected_3',
  'minecraft:container/creative_inventory/tab_bottom_unselected_4',
  'minecraft:container/creative_inventory/tab_bottom_unselected_5',
  'minecraft:container/creative_inventory/tab_bottom_unselected_6',
  'minecraft:container/creative_inventory/tab_bottom_unselected_7',
  'minecraft:container/furnace/lit_progress',
  'minecraft:container/furnace/burn_progress',
  'minecraft:container/blast_furnace/lit_progress',
  'minecraft:container/blast_furnace/burn_progress',
  'minecraft:container/smoker/lit_progress',
  'minecraft:container/smoker/burn_progress',
]);

export const H3_ASSETS = Object.freeze([
  'minecraft:hud/experience_bar_background',
  'minecraft:hud/experience_bar_progress',
  'minecraft:hud/crosshair',
  'minecraft:hud/crosshair_attack_indicator_background',
  'minecraft:hud/crosshair_attack_indicator_progress',
  'minecraft:hud/crosshair_attack_indicator_full',
  'minecraft:hud/hotbar_attack_indicator_background',
  'minecraft:hud/hotbar_attack_indicator_progress',
  'minecraft:hud/food_empty', 'minecraft:hud/food_half', 'minecraft:hud/food_full',
  'minecraft:hud/food_empty_hunger', 'minecraft:hud/food_half_hunger', 'minecraft:hud/food_full_hunger',
  'minecraft:hud/armor_empty', 'minecraft:hud/armor_half', 'minecraft:hud/armor_full',
  'minecraft:hud/air', 'minecraft:hud/air_empty', 'minecraft:hud/air_bursting',
  'minecraft:hud/heart/container', 'minecraft:hud/heart/container_blinking',
  'minecraft:hud/heart/container_hardcore', 'minecraft:hud/heart/container_hardcore_blinking',
  'minecraft:hud/heart/vehicle_container', 'minecraft:hud/heart/vehicle_full', 'minecraft:hud/heart/vehicle_half',
  ...['', 'poisoned_', 'withered_', 'frozen_', 'absorbing_'].flatMap((prefix) =>
    ['full', 'half'].flatMap((half) =>
      [false, true].flatMap((hardcore) =>
        [false, true].map((blinking) =>
          `minecraft:hud/heart/${prefix}${hardcore ? 'hardcore_' : ''}${half}${blinking ? '_blinking' : ''}`)))),
  ...H3_CONTAINER_ASSETS,
]);

/** H4 控件层：按钮/输入框/滑杆/复选框；九宫格元数据在 manifest 的 meta.gui.scaling。 */
export const H4_ASSETS = Object.freeze([
  'minecraft:widget/button', 'minecraft:widget/button_highlighted', 'minecraft:widget/button_disabled',
  'minecraft:widget/text_field', 'minecraft:widget/text_field_highlighted',
  'minecraft:widget/slider', 'minecraft:widget/slider_highlighted',
  'minecraft:widget/slider_handle', 'minecraft:widget/slider_handle_highlighted',
  'minecraft:widget/checkbox', 'minecraft:widget/checkbox_highlighted',
  'minecraft:widget/checkbox_selected', 'minecraft:widget/checkbox_selected_highlighted',
  'minecraft:widget/tab', 'minecraft:widget/tab_selected',
  'minecraft:widget/tab_highlighted', 'minecraft:widget/tab_selected_highlighted',
  'minecraft:widget/scroller', 'minecraft:widget/scroller_background',
  'mccs:gui/menu_background',
  'minecraft:container/bundle/bundle_progressbar_border',
  'minecraft:container/bundle/bundle_progressbar_fill',
  'minecraft:container/bundle/bundle_progressbar_full',
  'minecraft:container/bundle/slot_background',
  'minecraft:container/bundle/slot_highlight_back',
  'minecraft:container/bundle/slot_highlight_front',
  ...['pink', 'blue', 'red', 'green', 'yellow', 'purple', 'white'].flatMap((c) => [
    `minecraft:boss_bar/${c}_background`, `minecraft:boss_bar/${c}_progress`,
  ]),
  ...['notched_6', 'notched_10', 'notched_12', 'notched_20'].flatMap((o) => [
    `minecraft:boss_bar/${o}_background`, `minecraft:boss_bar/${o}_progress`,
  ]),
  'minecraft:toast/system', 'minecraft:toast/advancement', 'minecraft:toast/recipe', 'minecraft:toast/now_playing',
  'minecraft:icon/music_notes',
  'minecraft:icon/ping_unknown', 'minecraft:icon/ping_1', 'minecraft:icon/ping_2',
  'minecraft:icon/ping_3', 'minecraft:icon/ping_4', 'minecraft:icon/ping_5',
  'minecraft:spectator/close', 'minecraft:spectator/scroll_left', 'minecraft:spectator/scroll_right',
  'minecraft:spectator/teleport_to_player', 'minecraft:spectator/teleport_to_team',
  'minecraft:tooltip/background', 'minecraft:tooltip/frame',
  'minecraft:hud/jump_bar_background', 'minecraft:hud/jump_bar_cooldown', 'minecraft:hud/jump_bar_progress',
  'minecraft:container/inventory/effect_background',
  'minecraft:container/inventory/effect_background_ambient',
  'minecraft:hud/locator_bar_background',
  'minecraft:hud/locator_bar_arrow_up', 'minecraft:hud/locator_bar_arrow_down',
  'minecraft:hud/locator_bar_dot/default_0', 'minecraft:hud/locator_bar_dot/default_1',
  'minecraft:hud/locator_bar_dot/default_2', 'minecraft:hud/locator_bar_dot/default_3',
  'minecraft:mob_effect/speed', 'minecraft:mob_effect/regeneration',
  'minecraft:mob_effect/night_vision', 'minecraft:mob_effect/absorption', 'minecraft:mob_effect/poison',
]);
