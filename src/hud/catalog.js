/* HUDStudio 资产表：只列已经从 26.4 client.jar 取出的原版 GUI 贴图。
 * 路径相对于 public/，source 保留 jar 内的真实位置，方便回查/重新提取。
 */
//    GitHub@StarsailsClover

export const HUD_CATS = [
  { id: 'hud', name: 'HUD', hint: '快捷栏 / 状态 / 准星' },
  { id: 'container', name: '容器', hint: '物品栏 / 箱子 / 工作台' },
  { id: 'widget', name: '控件', hint: '按钮 / 输入框 / 滑块' },
];

export const HUD_ASSETS = [
  { id: 'hotbar', cat: 'hud', name: '快捷栏', file: 'hud/hotbar.png', w: 182, h: 22, scale: 2, source: 'textures/gui/sprites/hud/hotbar.png', note: '9 格 × 20px；左右各留 1px 边框' },
  { id: 'hotbar-selection', cat: 'hud', name: '快捷栏选中框', file: 'hud/hotbar_selection.png', w: 24, h: 23, scale: 3, source: 'textures/gui/sprites/hud/hotbar_selection.png', note: '比槽位大 2px，选中时叠在 hotbar 上' },
  { id: 'offhand-left', cat: 'hud', name: '副手槽 · 左', file: 'hud/hotbar_offhand_left.png', w: 29, h: 24, scale: 3, source: 'textures/gui/sprites/hud/hotbar_offhand_left.png', note: '副手在快捷栏左侧时使用' },
  { id: 'offhand-right', cat: 'hud', name: '副手槽 · 右', file: 'hud/hotbar_offhand_right.png', w: 29, h: 24, scale: 3, source: 'textures/gui/sprites/hud/hotbar_offhand_right.png', note: '副手在快捷栏右侧时使用' },
  { id: 'crosshair', cat: 'hud', name: '准星', file: 'hud/crosshair.png', w: 15, h: 15, scale: 4, source: 'textures/gui/sprites/hud/crosshair.png', note: '屏幕正中，15×15；反色混合由游戏层处理' },
  { id: 'heart-container', cat: 'hud', name: '心 · 底槽', file: 'hud/heart_container.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/heart/container.png', note: '空血底槽；每 10 颗一行' },
  { id: 'heart-full', cat: 'hud', name: '心 · 满', file: 'hud/heart_full.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/heart/full.png', note: '红心，满 2 点生命' },
  { id: 'heart-half', cat: 'hud', name: '心 · 半', file: 'hud/heart_half.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/heart/half.png', note: '半颗心，1 点生命' },
  { id: 'heart-poisoned', cat: 'hud', name: '心 · 中毒', file: 'hud/heart_poisoned_full.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/heart/poisoned_full.png', note: '中毒变体；另有 frozen / wither / absorbing' },
  { id: 'heart-frozen', cat: 'hud', name: '心 · 冰冻', file: 'hud/heart_frozen_full.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/heart/frozen_full.png', note: '细雪冻结变体' },
  { id: 'food-full', cat: 'hud', name: '饥饿 · 满', file: 'hud/food_full.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/food_full.png', note: '鸡腿，满 2 点饥饿' },
  { id: 'food-half', cat: 'hud', name: '饥饿 · 半', file: 'hud/food_half.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/food_half.png', note: '半个鸡腿，1 点饥饿' },
  { id: 'food-empty', cat: 'hud', name: '饥饿 · 空', file: 'hud/food_empty.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/food_empty.png', note: '空底槽' },
  { id: 'armor-full', cat: 'hud', name: '护甲 · 满', file: 'hud/armor_full.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/armor_full.png', note: '胸甲图标，满 2 点护甲' },
  { id: 'armor-half', cat: 'hud', name: '护甲 · 半', file: 'hud/armor_half.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/armor_half.png', note: '半护甲' },
  { id: 'armor-empty', cat: 'hud', name: '护甲 · 空', file: 'hud/armor_empty.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/armor_empty.png', note: '空底槽' },
  { id: 'air', cat: 'hud', name: '氧气 · 泡', file: 'hud/air.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/air.png', note: '水下氧气泡' },
  { id: 'air-empty', cat: 'hud', name: '氧气 · 空', file: 'hud/air_empty.png', w: 9, h: 9, scale: 5, source: 'textures/gui/sprites/hud/air_empty.png', note: '氧气底槽' },
  { id: 'xp-background', cat: 'hud', name: '经验条 · 底', file: 'hud/experience_bar_background.png', w: 182, h: 5, scale: 3, source: 'textures/gui/sprites/hud/experience_bar_background.png', note: '182×5，和快捷栏同宽' },
  { id: 'xp-progress', cat: 'hud', name: '经验条 · 进度', file: 'hud/experience_bar_progress.png', w: 182, h: 5, scale: 3, source: 'textures/gui/sprites/hud/experience_bar_progress.png', note: '按 0..1 裁左段叠加' },
  { id: 'inventory', cat: 'container', name: '玩家物品栏', file: 'hud/inventory_panel.png', w: 176, h: 166, scale: 2, source: 'textures/gui/container/inventory.png（裁 176×166）', note: '原图 256×256 图集，实际 blit 176×166；2×2 合成与盔甲槽都在左上' },
  { id: 'generic-54', cat: 'container', name: '箱子 / 54 格', file: 'hud/generic_54_panel.png', w: 176, h: 166, scale: 2, source: 'textures/gui/container/generic_54.png（裁 176×166）', note: '6×9 大箱子；槽位 18×18' },
  { id: 'furnace', cat: 'container', name: '熔炉', file: 'hud/furnace_panel.png', w: 176, h: 166, scale: 2, source: 'textures/gui/container/furnace.png（裁 176×166）', note: '燃烧 / 进度箭头 / 输入输出槽' },
  { id: 'crafting-table', cat: 'container', name: '工作台', file: 'hud/crafting_table_panel.png', w: 176, h: 166, scale: 2, source: 'textures/gui/container/crafting_table.png（裁 176×166）', note: '3×3 合成 + 结果槽' },
  { id: 'slot', cat: 'container', name: '槽位', file: 'hud/slot.png', w: 18, h: 18, scale: 5, source: 'textures/gui/sprites/container/slot.png', note: '18×18 单槽；容器图里按 18px 间距排' },
  { id: 'button', cat: 'widget', name: '按钮', file: 'hud/button.png', w: 200, h: 20, scale: 2, source: 'textures/gui/sprites/widget/button.png', note: '9-slice：左右各 4px，中间可拉伸' },
  { id: 'text-field', cat: 'widget', name: '文本输入框', file: 'hud/text_field.png', w: 200, h: 20, scale: 2, source: 'textures/gui/sprites/widget/text_field.png', note: '9-slice；聚焦时换成 highlighted 变体' },
  { id: 'slider', cat: 'widget', name: '滑块', file: 'hud/slider.png', w: 200, h: 20, scale: 2, source: 'textures/gui/sprites/widget/slider.png', note: '轨道 9-slice，手柄单独一张 slider_handle' },
  { id: 'tab', cat: 'widget', name: '页签', file: 'hud/tab.png', w: 130, h: 24, scale: 2, source: 'textures/gui/sprites/widget/tab.png', note: '选中态用 tab_selected；顶部导航/创造页签共用' },
];

export const HUD_BY_ID = Object.fromEntries(HUD_ASSETS.map((a) => [a.id, a]));
