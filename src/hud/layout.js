/* HUD / 物品栏布局：只写 26.4 原版常量，不按截图量。
 *
 * 出处（反编译 client.jar，javap -c -p -constants）：
 *   - 快捷栏：net.minecraft.client.gui.Hud#extractItemHotbar
 *     x = guiWidth/2 - 91, y = guiHeight - 22, 182×22
 *     selection = (guiWidth/2 - 92 + slot*20, guiHeight - 23), 24×23
 *     item = (guiWidth/2 - 88 + slot*20, guiHeight - 19), 16×16
 *   - 物品栏：net.minecraft.client.gui.screens.inventory.AbstractContainerScreen
 *     image 176×166；leftPos=(guiWidth-176)/2，topPos=(guiHeight-166)/2
 *   - 槽位：net.minecraft.world.inventory.InventoryMenu / AbstractContainerMenu
 *     result (154,28)、craft (98,18) 2×2、armor (8,8+i*18)、main (8,84) 3×9、
 *     hotbar (8,142) 1×9、offhand (77,62)；槽位步进 18。
 *
 * 这里全是 GUI 像素；渲染时统一整数倍缩放，别在布局层乘 scale。
 */
//    GitHub@StarsailsClover

export const HOTBAR = Object.freeze({
  texW: 182,
  texH: 22,
  slotStep: 20,
  itemSize: 16,
  selectionW: 24,
  selectionH: 23,
  textures: Object.freeze({
    background: 'minecraft:hud/hotbar',
    selection: 'minecraft:hud/hotbar_selection',
    offhandLeft: 'minecraft:hud/hotbar_offhand_left',
    offhandRight: 'minecraft:hud/hotbar_offhand_right',
  }),
});

export const INVENTORY = Object.freeze({
  imageW: 176,
  imageH: 166,
  texture: 'mccs:gui/container/inventory',
  title: Object.freeze([97, 6]),
  inventoryTitle: Object.freeze([8, 72]),
  slotStep: 18,
  itemSize: 16,
});

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const intDiv2 = (n) => Math.floor(n / 2);

/** 快捷栏布局。mainArm 为玩家主手，副手框在另一侧（原版 getOpposite()）。 */
export function hotbarLayout(guiWidth, guiHeight, selectedSlot = 0, mainArm = 'right') {
  const slot = clamp(Number(selectedSlot) || 0, 0, 8);
  const cx = intDiv2(guiWidth);
  const x = cx - 91;
  const y = guiHeight - 22;
  const slots = Array.from({ length: 9 }, (_, i) => ({
    id: `hotbar.${i}`,
    x: cx - 90 + i * HOTBAR.slotStep + 2,
    y: guiHeight - 19,
    w: HOTBAR.itemSize,
    h: HOTBAR.itemSize,
  }));
  const left = mainArm !== 'left';
  const offhand = {
    side: left ? 'left' : 'right',
    frame: left
      ? { x: cx - 91 - 29, y: guiHeight - 23, w: 29, h: 24 }
      : { x: cx + 91, y: guiHeight - 23, w: 29, h: 24 },
    item: left
      ? { x: cx - 117, y: guiHeight - 19, w: 16, h: 16 }
      : { x: cx + 101, y: guiHeight - 19, w: 16, h: 16 },
  };
  return {
    x, y, w: HOTBAR.texW, h: HOTBAR.texH,
    selection: { x: x - 1 + slot * HOTBAR.slotStep, y: y - 1, w: HOTBAR.selectionW, h: HOTBAR.selectionH },
    slots,
    offhand,
    attack: {
      x: left ? cx - 91 - 22 : cx + 91 + 6,
      y: guiHeight - 20,
      w: STATUS.hotbarAttackW,
      h: STATUS.hotbarAttackH,
    },
    selectedSlot: slot,
    textures: HOTBAR.textures,
  };
}

const slot = (id, x, y, w = 16, h = 16) => ({ id, x, y, w, h });

/** 物品栏布局；坐标是 GUI 像素，不含屏幕缩放。 */
export function inventoryLayout(guiWidth, guiHeight) {
  const x = intDiv2(guiWidth - INVENTORY.imageW);
  const y = intDiv2(guiHeight - INVENTORY.imageH);
  const main = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 9; col++) {
      main.push(slot(`main.${row}.${col}`, x + 8 + col * 18, y + 84 + row * 18));
    }
  }
  const hotbar = Array.from({ length: 9 }, (_, col) => slot(`hotbar.${col}`, x + 8 + col * 18, y + 142));
  const armor = [
    slot('armor.helmet', x + 8, y + 8),
    slot('armor.chestplate', x + 8, y + 26),
    slot('armor.leggings', x + 8, y + 44),
    slot('armor.boots', x + 8, y + 62),
  ];
  const crafting = [];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 2; col++) {
      crafting.push(slot(`craft.${row}.${col}`, x + 98 + col * 18, y + 18 + row * 18));
    }
  }
  const result = slot('result', x + 154, y + 28);
  const offhand = slot('offhand', x + 77, y + 62);
  const all = [result, ...crafting, ...armor, ...main, ...hotbar, offhand];
  return {
    x, y, w: INVENTORY.imageW, h: INVENTORY.imageH,
    texture: INVENTORY.texture,
    title: [x + INVENTORY.title[0], y + INVENTORY.title[1]],
    inventoryTitle: [x + INVENTORY.inventoryTitle[0], y + INVENTORY.inventoryTitle[1]],
    slots: { result, crafting, armor, main, hotbar, offhand },
    all,
    emptyIcons: {
      'armor.helmet': 'minecraft:container/slot/helmet',
      'armor.chestplate': 'minecraft:container/slot/chestplate',
      'armor.leggings': 'minecraft:container/slot/leggings',
      'armor.boots': 'minecraft:container/slot/boots',
      offhand: 'minecraft:container/slot/shield',
    },
  };
}

/** 原版 ContainerScreen 的标题/背包标题位置。H2 不画文本，但布局先留。 */
export const INVENTORY_LABELS = Object.freeze({
  title: INVENTORY.title,
  inventoryTitle: INVENTORY.inventoryTitle,
});

/* -------------------------------------------------------------------------
 * H3 状态条 / 准星 / 经验条
 *
 * 出处（反编译 26.4 client.jar）：
 *   - net.minecraft.client.gui.Hud#extractPlayerHealth
 *     left = guiWidth/2 - 91，right = guiWidth/2 + 91
 *     hearts 基准 y = guiHeight - 39；armor y = guiHeight - 49（多行时再上移）
 *     food   y = guiHeight - 39；air y = guiHeight - 49
 *     心/饥饿/护甲 stride = 8，图标 9×9
 *   - net.minecraft.client.gui.Hud#extractCrosshair
 *     crosshair = ((guiWidth-15)/2, (guiHeight-15)/2)，15×15
 *     crosshair 攻击指示器 = (guiWidth/2-8, guiHeight/2+9)，16×4 / 16×16
 *   - net.minecraft.client.gui.contextualbar.ContextualBar / ExperienceBar
 *     xp = ((guiWidth-182)/2, guiHeight-24-5)，182×5
 *     等级文本 y = guiHeight-24-9-2；进度宽 = floor(progress*183)
 *   - net.minecraft.client.gui.Hud#extractItemHotbar（hotbar 攻击指示器）
 *     y = guiHeight-20；右手时 x = guiWidth/2-91-22，否则 +97；18×18
 * ---------------------------------------------------------------------- */

export const STATUS = Object.freeze({
  heartSize: 9,
  iconStride: 8,
  heartsBaseY: 39,
  armorOffsetY: 10,
  airOffsetY: 10,
  foodIcons: 10,
  armorIcons: 10,
  airIcons: 10,
  xpW: 182,
  xpH: 5,
  xpMarginBottom: 24,
  levelHeight: 9,
  levelGap: 2,
  crosshairSize: 15,
  attackW: 16,
  attackH: 4,
  attackFullH: 16,
  hotbarAttackW: 18,
  hotbarAttackH: 18,
});

const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0));

/** 状态条布局；只依赖数值，不依赖贴图。 */
export function statusLayout(guiWidth, guiHeight, {
  health = 20,
  maxHealth = 20,
  absorption = 0,
  armor = 0,
  food = 20,
  airSupply = 300,
  maxAir = 300,
  xpProgress = 0,
  xpLevel = 0,
  attackIndicator = 'crosshair',
  attackProgress = 0,
  attackFull = false,
  showAir = null,
  mainArm = 'right',
} = {}) {
  const cx = intDiv2(guiWidth);
  const left = cx - 91;
  const right = cx + 91;
  const heartsY = guiHeight - STATUS.heartsBaseY;
  const healthRows = Math.max(1, Math.ceil((Math.max(Number(maxHealth) || 0, Number(health) || 0) + Math.max(0, Number(absorption) || 0)) / 2 / 10));
  const rowHeight = Math.max(10 - (healthRows - 2), 3);
  const armorY = heartsY - (healthRows - 1) * rowHeight - STATUS.armorOffsetY;
  /* 氧气和护甲都在心/饥饿上一行；多行生命时一起上移，保持同行。 */
  const airY = heartsY - (healthRows - 1) * rowHeight - STATUS.airOffsetY;
  const xpX = intDiv2(guiWidth - STATUS.xpW);
  const xpY = guiHeight - STATUS.xpMarginBottom - STATUS.xpH;
  const crossX = intDiv2(guiWidth - STATUS.crosshairSize);
  const crossY = intDiv2(guiHeight - STATUS.crosshairSize);
  const hotbarAttack = {
    y: guiHeight - 20,
    x: mainArm === 'left' ? cx + 91 + 6 : cx - 91 - 22,
    w: STATUS.hotbarAttackW,
    h: STATUS.hotbarAttackH,
  };
  return {
    left, right, cx,
    hearts: {
      x: left, y: heartsY, w: STATUS.heartSize, h: STATUS.heartSize,
      count: Math.ceil((Number(health) || 0) / 2) + Math.ceil((Number(absorption) || 0) / 2),
      rows: healthRows, rowHeight,
    },
    armor: { x: left, y: armorY, value: Math.max(0, Number(armor) || 0) },
    food: { x: right, y: heartsY, value: Math.max(0, Math.min(20, Number(food) || 0)) },
    air: {
      x: right, y: airY, value: Math.max(0, Number(airSupply) || 0),
      max: Math.max(1, Number(maxAir) || 300),
      visible: showAir == null ? Number(airSupply) < Number(maxAir) : !!showAir,
    },
    xp: {
      x: xpX, y: xpY, w: STATUS.xpW, h: STATUS.xpH,
      progress: clamp01(xpProgress), level: Math.max(0, Math.floor(Number(xpLevel) || 0)),
      barW: Math.min(STATUS.xpW, Math.floor(clamp01(xpProgress) * 183)),
      levelY: guiHeight - STATUS.xpMarginBottom - STATUS.levelHeight - STATUS.levelGap,
    },
    crosshair: { x: crossX, y: crossY, w: STATUS.crosshairSize, h: STATUS.crosshairSize },
    attack: {
      x: cx - 8, y: intDiv2(guiHeight) + 9,
      w: STATUS.attackW, h: STATUS.attackH,
      indicator: attackIndicator,
      progress: clamp01(attackProgress),
      full: !!attackFull,
      pixels: Math.min(17, Math.floor(clamp01(attackProgress) * 17)),
    },
    hotbarAttack: {
      ...hotbarAttack,
      indicator: attackIndicator,
      progress: clamp01(attackProgress),
      pixels: Math.min(19, Math.floor(clamp01(attackProgress) * 19)),
    },
  };
}

/** 心形 sprite 名；type: normal / poisoned / withered / frozen / absorbing / vehicle。 */
export function heartSprite(type = 'normal', { hardcore = false, half = false, blinking = false, container = false } = {}) {
  if (type === 'vehicle') return `minecraft:hud/heart/vehicle_${container ? 'container' : (half ? 'half' : 'full')}`;
  if (container) return `minecraft:hud/heart/container${hardcore ? '_hardcore' : ''}${blinking ? '_blinking' : ''}`;
  const prefix = type === 'normal' ? '' : `${type}_`;
  return `minecraft:hud/heart/${prefix}${hardcore ? 'hardcore_' : ''}${half ? 'half' : 'full'}${blinking ? '_blinking' : ''}`;
}

/** 饥饿 sprite；hunger 效果换用 food_*_hunger。 */
export function foodSprite(kind = 'empty', hunger = false) {
  return `minecraft:hud/food_${kind}${hunger ? '_hunger' : ''}`;
}

export function armorSprite(kind = 'empty') {
  return `minecraft:hud/armor_${kind}`;
}

export function airSprite(kind = 'empty') {
  return kind === 'full' ? 'minecraft:hud/air' : `minecraft:hud/air_${kind}`;
}

/* -------------------------------------------------------------------------
 * H3 容器族：工作台 / 熔炉 / 箱子 / 潜影盒
 *
 * 槽位来自 26.4：
 *   - CraftingMenu：result (124,35)，3×3 craft (30,17)，player (8,84)
 *   - AbstractFurnaceMenu：input (56,17)，fuel (56,53)，result (116,35)，player (8,84)
 *   - ChestMenu：chest (8,18) 9×rows，player y = 18 + rows*18 + 13
 *   - ShulkerBoxMenu：shulker (8,18) 9×3，player (8,84)
 * 背景可见尺寸来自对应 Screen：crafting/furnace 176×166，generic_54 176×(114+rows*18)，
 * shulker 176×167；generic_54 必须按 Screen 的两段 blit，不能直接拉整张 256×256。
 * ---------------------------------------------------------------------- */

export const CONTAINERS = Object.freeze({
  crafting_table: Object.freeze({ texture: 'mccs:gui/container/crafting_table', w: 176, h: 166, title: [29, 6], inventoryY: 72 }),
  furnace: Object.freeze({ texture: 'mccs:gui/container/furnace', w: 176, h: 166, title: null, inventoryY: 72 }),
  generic_54: Object.freeze({ texture: 'mccs:gui/container/generic_54', w: 176, h: 222, title: [8, 6], inventoryY: 128, rows: 6 }),
  chest_3: Object.freeze({ texture: 'mccs:gui/container/generic_54', w: 176, h: 168, title: [8, 6], inventoryY: 74, rows: 3 }),
  shulker_box: Object.freeze({ texture: 'mccs:gui/container/shulker_box', w: 176, h: 167, title: [8, 6], inventoryY: 73 }),
});

function playerSlots(x, y) {
  const main = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 9; col++) main.push({ id: `main.${row}.${col}`, x: x + col * 18, y: y + row * 18, w: 16, h: 16 });
  }
  const hotbar = Array.from({ length: 9 }, (_, col) => ({ id: `hotbar.${col}`, x: x + col * 18, y: y + 58, w: 16, h: 16 }));
  return { main, hotbar };
}

function grid(prefix, x, y, cols, rows) {
  const out = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      out.push({ id: `${prefix}.${row}.${col}`, x: x + col * 18, y: y + row * 18, w: 16, h: 16 });
    }
  }
  return out;
}

/** 容器布局；返回 GUI 像素坐标。 */
export function containerLayout(screenId, guiWidth, guiHeight, { items = {} } = {}) {
  const def = CONTAINERS[screenId];
  if (!def) throw new Error(`containerLayout: unknown screen ${screenId}`);
  const x = intDiv2(guiWidth - def.w);
  const y = intDiv2(guiHeight - def.h);
  const player = playerSlots(x + 8, y + (screenId === 'crafting_table' || screenId === 'furnace' || screenId === 'shulker_box' ? 84 : (def.rows || 6) * 18 + 31));
  const slots = { main: player.main, hotbar: player.hotbar };
  let all = [...player.main, ...player.hotbar];
  if (screenId === 'crafting_table') {
    slots.result = { id: 'result', x: x + 124, y: y + 35, w: 16, h: 16 };
    slots.crafting = grid('craft', x + 30, y + 17, 3, 3);
    all = [slots.result, ...slots.crafting, ...all];
  } else if (screenId === 'furnace') {
    slots.input = { id: 'input', x: x + 56, y: y + 17, w: 16, h: 16 };
    slots.fuel = { id: 'fuel', x: x + 56, y: y + 53, w: 16, h: 16 };
    slots.result = { id: 'result', x: x + 116, y: y + 35, w: 16, h: 16 };
    all = [slots.input, slots.fuel, slots.result, ...all];
  } else if (screenId === 'generic_54' || screenId === 'chest_3') {
    const rows = def.rows;
    slots.chest = grid('chest', x + 8, y + 18, 9, rows);
    all = [...slots.chest, ...all];
  } else if (screenId === 'shulker_box') {
    slots.shulker = grid('shulker', x + 8, y + 18, 9, 3);
    all = [...slots.shulker, ...all];
  }
  const title = def.title ? [x + def.title[0], y + def.title[1]] : null;
  return {
    screenId, x, y, w: def.w, h: def.h,
    texture: def.texture, rows: def.rows || 0,
    title, inventoryTitle: [x + 8, y + def.inventoryY],
    slots, all,
    emptyIcons: {},
    items,
  };
}
