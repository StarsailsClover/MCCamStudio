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
 * H3 容器族：全部标准容器背景 + 熔炉家族进度
 *
 * 槽位来自 26.4 的 Menu 构造器；可见尺寸/标题来自对应 Screen。
 * 默认容器是 176×166；箱子按 rows 动态，漏斗 176×133，信标 230×219，
 * 商人 276×166。槽位步进 18，槽本身 16×16。
 * ---------------------------------------------------------------------- */

function screenDef(texture, groups, {
  w = 176,
  h = 166,
  title = [8, 6],
  inventoryTitle = [8, h - 94],
  player = [8, 84],
  progress = null,
  rows = 0,
  labels = true,
  overlays = [],
  emptyIcons = {},
} = {}) {
  return { texture, w, h, groups, title, inventoryTitle, player, progress, rows, labels, overlays, emptyIcons };
}

const FURNACE_GROUPS = [
  { key: 'input', x: 56, y: 17 },
  { key: 'fuel', x: 56, y: 53 },
  { key: 'result', x: 116, y: 35 },
];

const CONTAINERS = {
  crafting_table: screenDef('mccs:gui/container/crafting_table', [
    { key: 'result', x: 124, y: 35 },
    { key: 'crafting', prefix: 'craft', x: 30, y: 17, cols: 3, rows: 3 },
  ], { title: [29, 6], inventoryTitle: [8, 72] }),

  furnace: screenDef('mccs:gui/container/furnace', FURNACE_GROUPS, {
    title: null, inventoryTitle: [8, 72], progress: 'furnace',
  }),
  blast_furnace: screenDef('mccs:gui/container/blast_furnace', FURNACE_GROUPS, {
    title: null, inventoryTitle: [8, 72], progress: 'blast_furnace',
  }),
  smoker: screenDef('mccs:gui/container/smoker', FURNACE_GROUPS, {
    title: null, inventoryTitle: [8, 72], progress: 'smoker',
  }),

  hopper: screenDef('mccs:gui/container/hopper', [
    { key: 'hopper', x: 44, y: 20, cols: 5, rows: 1 },
  ], { h: 133, player: [8, 51], inventoryTitle: [8, 39] }),

  dispenser: screenDef('mccs:gui/container/dispenser', [
    { key: 'dispenser', x: 62, y: 17, cols: 3, rows: 3 },
  ], { title: null }),
  dropper: screenDef('mccs:gui/container/dispenser', [
    { key: 'dropper', x: 62, y: 17, cols: 3, rows: 3 },
  ], { title: null }),

  brewing_stand: screenDef('mccs:gui/container/brewing_stand', [
    { key: 'potion.0', x: 56, y: 51 },
    { key: 'potion.1', x: 79, y: 58 },
    { key: 'potion.2', x: 102, y: 51 },
    { key: 'ingredient', x: 79, y: 17 },
    { key: 'fuel', x: 17, y: 17 },
  ], { title: null }),

  anvil: screenDef('mccs:gui/container/anvil', [
    { key: 'input.0', x: 27, y: 47 },
    { key: 'input.1', x: 76, y: 47 },
    { key: 'result', x: 134, y: 47 },
  ], { title: [60, 6] }),

  enchanting_table: screenDef('mccs:gui/container/enchanting_table', [
    { key: 'item', x: 15, y: 47 },
    { key: 'lapis', x: 35, y: 47 },
  ]),

  beacon: screenDef('mccs:gui/container/beacon', [
    { key: 'payment', x: 136, y: 110 },
  ], { w: 230, h: 219, player: [36, 137], inventoryTitle: [8, 125], labels: false }),

  stonecutter: screenDef('mccs:gui/container/stonecutter', [
    { key: 'input', x: 20, y: 33 },
    { key: 'result', x: 143, y: 33 },
  ]),

  loom: screenDef('mccs:gui/container/loom', [
    { key: 'banner', x: 13, y: 26 },
    { key: 'dye', x: 33, y: 26 },
    { key: 'pattern', x: 23, y: 45 },
    { key: 'result', x: 143, y: 57 },
  ]),

  cartography_table: screenDef('mccs:gui/container/cartography_table', [
    { key: 'input', x: 15, y: 15 },
    { key: 'additional', x: 15, y: 52 },
    { key: 'result', x: 145, y: 39 },
  ]),

  grindstone: screenDef('mccs:gui/container/grindstone', [
    { key: 'input.0', x: 49, y: 19 },
    { key: 'input.1', x: 49, y: 40 },
    { key: 'result', x: 129, y: 34 },
  ]),

  smithing: screenDef('mccs:gui/container/smithing', [
    { key: 'template', x: 8, y: 48 },
    { key: 'base', x: 26, y: 48 },
    { key: 'addition', x: 44, y: 48 },
    { key: 'result', x: 98, y: 48 },
  ], { title: [44, 15] }),

  crafter: screenDef('mccs:gui/container/crafter', [
    { key: 'crafting', x: 26, y: 17, cols: 3, rows: 3 },
    { key: 'result', x: 134, y: 35 },
  ], { title: null }),

  merchant: screenDef('mccs:gui/container/villager', [
    { key: 'buy.0', x: 136, y: 37 },
    { key: 'buy.1', x: 162, y: 37 },
    { key: 'result', x: 220, y: 37 },
  ], { w: 276, h: 166, player: [108, 84], inventoryTitle: [107, 72] }),

  /* 马/鹦鹉螺：AbstractMountInventoryScreen；储物格固定按 5×3 预览（原版最多 15 格）。 */
  horse: screenDef('mccs:gui/container/horse', [
    { key: 'saddle', x: 8, y: 18 },
    { key: 'armor', x: 8, y: 36 },
    { key: 'storage', x: 80, y: 18, cols: 5, rows: 3 },
  ], {
    overlays: [
      { id: 'minecraft:container/horse/chest_slots', x: 79, y: 17, w: 90, h: 54 },
      { id: 'minecraft:container/slot', x: 7, y: 17, w: 18, h: 18 },
      { id: 'minecraft:container/slot', x: 7, y: 35, w: 18, h: 18 },
    ],
    emptyIcons: {
      saddle: 'minecraft:container/slot/saddle',
      armor: 'minecraft:container/slot/horse_armor',
    },
  }),
  nautilus: screenDef('mccs:gui/container/nautilus', [
    { key: 'saddle', x: 8, y: 18 },
    { key: 'armor', x: 8, y: 36 },
  ], {
    overlays: [
      { id: 'minecraft:container/slot', x: 7, y: 17, w: 18, h: 18 },
      { id: 'minecraft:container/slot', x: 7, y: 35, w: 18, h: 18 },
    ],
    emptyIcons: {
      saddle: 'minecraft:container/slot/saddle',
      armor: 'minecraft:container/slot/nautilus_armor_inventory',
    },
  }),

  shulker_box: screenDef('mccs:gui/container/shulker_box', [
    { key: 'shulker', x: 8, y: 18, cols: 9, rows: 3 },
  ], { h: 167, inventoryTitle: [8, 73] }),
};

/* 箱子：1–6 行都可由同一个 generic_54 背景裁出。 */
for (let rows = 1; rows <= 6; rows++) {
  const h = 114 + rows * 18;
  CONTAINERS[`chest_${rows}`] = screenDef('mccs:gui/container/generic_54', [
    { key: 'chest', x: 8, y: 18, cols: 9, rows },
  ], {
    h,
    rows,
    player: [8, 18 + rows * 18 + 13],
    inventoryTitle: [8, h - 94],
  });
}
CONTAINERS.generic_54 = CONTAINERS.chest_6;

Object.freeze(CONTAINERS);
export const CONTAINER_IDS = Object.freeze(Object.keys(CONTAINERS));

/** 容器可见尺寸；UI 只读尺寸，不复制坐标常量。 */
export function containerSize(screenId) {
  const def = CONTAINERS[screenId];
  return def ? { w: def.w, h: def.h } : null;
}

function playerSlots(x, y) {
  const main = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 9; col++) main.push({ id: `main.${row}.${col}`, x: x + col * 18, y: y + row * 18, w: 16, h: 16 });
  }
  const hotbar = Array.from({ length: 9 }, (_, col) => ({ id: `hotbar.${col}`, x: x + col * 18, y: y + 58, w: 16, h: 16 }));
  return { main, hotbar };
}

function grid(key, x, y, cols, rows) {
  const out = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      out.push({ id: `${key}.${row}.${col}`, x: x + col * 18, y: y + row * 18, w: 16, h: 16 });
    }
  }
  return out;
}

/** 容器布局；返回 GUI 像素坐标。 */
export function containerLayout(screenId, guiWidth, guiHeight, { items = {}, storageColumns = 5 } = {}) {
  const def = CONTAINERS[screenId];
  if (!def) throw new Error(`containerLayout: unknown screen ${screenId}`);
  const x = intDiv2(guiWidth - def.w);
  const y = intDiv2(guiHeight - def.h);
  const player = playerSlots(x + def.player[0], y + def.player[1]);
  const slots = {};
  let all = [];
  const horseColumns = screenId === 'horse'
    ? Math.max(0, Math.min(5, Math.floor(Number(storageColumns) || 0)))
    : null;
  const groups = def.groups
    .filter((g) => !(screenId === 'horse' && g.key === 'storage' && horseColumns === 0))
    .map((g) => (screenId === 'horse' && g.key === 'storage' ? { ...g, cols: horseColumns } : g));

  for (const g of groups) {
    const cols = g.cols || 1, rows = g.rows || 1;
    const idKey = g.prefix || g.key;
    const group = (cols === 1 && rows === 1)
      ? [{ id: idKey, x: x + g.x, y: y + g.y, w: 16, h: 16 }]
      : grid(idKey, x + g.x, y + g.y, cols, rows);
    slots[g.key] = group.length === 1 ? group[0] : group;
    all.push(...group);
  }
  slots.main = player.main;
  slots.hotbar = player.hotbar;
  all = [...all, ...player.main, ...player.hotbar];

  const overlays = def.overlays
    .map((o) => ({ ...o, x: x + o.x, y: y + o.y }))
    .filter((o) => !(screenId === 'horse' && o.id === 'minecraft:container/horse/chest_slots' && horseColumns === 0))
    .map((o) => (screenId === 'horse' && o.id === 'minecraft:container/horse/chest_slots'
      ? { ...o, w: horseColumns * 18 } : o));
  const title = def.title ? [x + def.title[0], y + def.title[1]] : null;
  const progress = def.progress ? {
    kind: def.progress,
    lit: { x: x + 56, y: y + 36, w: 14, h: 14 },
    burn: { x: x + 79, y: y + 34, w: 24, h: 16 },
  } : null;
  return {
    screenId, x, y, w: def.w, h: def.h,
    texture: def.texture, rows: def.rows,
    title, inventoryTitle: [x + def.inventoryTitle[0], y + def.inventoryTitle[1]],
    labels: def.labels, slots, all, emptyIcons: def.emptyIcons, overlays,
    storageColumns: horseColumns, items, progress,
  };
}

/* ------------------------------------------------------------------------- *
 * H3.8 创造模式物品栏：26.4 CreativeModeInventoryScreen / ItemPickerMenu
 *
 * 背景 195×136；物品格 5×9 从 (9,18) 起，步进 18；玩家快捷栏 (9,112)。
 * 顶栏 y=-28、底栏 y=132，tab 26×32、间距 1；选中 tab 的 sprite 决定背景：
 *   tab_items / tab_item_search / tab_inventory。
 * 滚动条 (175,18) 12×15，轨道高 112；滚动范围 (112-17)*scroll。
 * 搜索框 (82,6) 80×9，只有 search tab 可见。
 * ------------------------------------------------------------------------- */
export const CREATIVE = Object.freeze({
  imageW: 195,
  imageH: 136,
  slotStep: 18,
  gridOrigin: [9, 18],
  gridCols: 9,
  gridRows: 5,
  hotbarOrigin: [9, 112],
  scrollbar: { x: 175, y: 18, w: 12, h: 15, trackH: 112 },
  searchBox: { x: 82, y: 6, w: 80, h: 9 },
  tabW: 26,
  tabH: 32,
  tabSpacing: 1,
  topBarY: -28,
  bottomBarY: 132,
  backgrounds: Object.freeze({
    items: 'mccs:gui/container/creative_inventory/tab_items',
    search: 'mccs:gui/container/creative_inventory/tab_item_search',
    inventory: 'mccs:gui/container/creative_inventory/tab_inventory',
  }),
});

const CREATIVE_TAB_DEFS = Object.freeze([
  { id: 'building_blocks', row: 'top', col: 0, title: 'Building Blocks' },
  { id: 'colored_blocks', row: 'top', col: 1, title: 'Colored Blocks' },
  { id: 'natural_blocks', row: 'top', col: 2, title: 'Natural Blocks' },
  { id: 'functional_blocks', row: 'top', col: 3, title: 'Functional Blocks' },
  { id: 'redstone_blocks', row: 'top', col: 4, title: 'Redstone Blocks' },
  { id: 'hotbar', row: 'top', col: 5, title: 'Hotbar', alignedRight: true },
  { id: 'search', row: 'top', col: 6, title: 'Search Items', alignedRight: true, background: 'search' },
  { id: 'tools_and_utilities', row: 'bottom', col: 0, title: 'Tools & Utilities' },
  { id: 'combat', row: 'bottom', col: 1, title: 'Combat' },
  { id: 'food_and_drinks', row: 'bottom', col: 2, title: 'Food & Drinks' },
  { id: 'ingredients', row: 'bottom', col: 3, title: 'Ingredients' },
  { id: 'spawn_eggs', row: 'bottom', col: 4, title: 'Spawn Eggs' },
  { id: 'op_blocks', row: 'bottom', col: 5, title: 'Operator Utilities', alignedRight: true },
  { id: 'inventory', row: 'bottom', col: 6, title: 'Inventory', alignedRight: true, background: 'inventory', hideTitle: true },
]);

export const CREATIVE_TAB_IDS = Object.freeze(CREATIVE_TAB_DEFS.map((t) => t.id));
export const CREATIVE_TABS = Object.freeze(CREATIVE_TAB_DEFS.map(({ id, title, row }) => ({ id, title, row })));
const CREATIVE_TAB_COUNT = CREATIVE_TAB_DEFS.length;

function creativeTabSprite(tab, selected) {
  return `minecraft:container/creative_inventory/tab_${tab.row}_${selected ? 'selected' : 'unselected'}_${tab.col + 1}`;
}

/** 创造模式物品栏布局；selectedTab 是 0..13，scroll 为 0..1。 */
export function creativeLayout(guiWidth, guiHeight, { selectedTab = 0, scroll = 0 } = {}) {
  const x = intDiv2(guiWidth - CREATIVE.imageW);
  const y = intDiv2(guiHeight - CREATIVE.imageH);
  const selectedIndex = clamp(Math.floor(Number(selectedTab) || 0), 0, CREATIVE_TAB_COUNT - 1);
  const scrollOffs = Number.isFinite(Number(scroll)) ? clamp(Number(scroll), 0, 1) : 0;

  const rows = { top: [], bottom: [] };
  let index = 0;
  for (const row of ['top', 'bottom']) {
    const defs = CREATIVE_TAB_DEFS.filter((t) => t.row === row);
    const rightWidth = defs.filter((t) => t.alignedRight).length * CREATIVE.tabW
      + Math.max(0, defs.filter((t) => t.alignedRight).length - 1) * CREATIVE.tabSpacing;
    let leftX = x;
    let rightX = x + CREATIVE.imageW - rightWidth;
    const barY = y + (row === 'top' ? CREATIVE.topBarY : CREATIVE.bottomBarY);
    for (const def of defs) {
      const selected = index === selectedIndex;
      const buttonX = def.alignedRight ? rightX : leftX;
      const tab = {
        ...def,
        index,
        selected,
        button: { x: buttonX, y: barY, w: CREATIVE.tabW, h: CREATIVE.tabH },
        sprite: creativeTabSprite(def, selected),
        background: CREATIVE.backgrounds[def.background || 'items'],
        showTitle: !def.hideTitle,
        scrollable: def.id !== 'inventory',
        hasGrid: def.id !== 'inventory',
      };
      rows[row].push(tab);
      if (def.alignedRight) rightX += CREATIVE.tabW + CREATIVE.tabSpacing;
      else leftX += CREATIVE.tabW + CREATIVE.tabSpacing;
      index++;
    }
  }

  const gridSlots = [];
  for (let row = 0; row < CREATIVE.gridRows; row++) {
    for (let col = 0; col < CREATIVE.gridCols; col++) {
      gridSlots.push({
        id: `creative.${row}.${col}`,
        x: x + CREATIVE.gridOrigin[0] + col * CREATIVE.slotStep,
        y: y + CREATIVE.gridOrigin[1] + row * CREATIVE.slotStep,
        w: 16,
        h: 16,
      });
    }
  }
  const hotbar = Array.from({ length: 9 }, (_, col) => ({
    id: `hotbar.${col}`,
    x: x + CREATIVE.hotbarOrigin[0] + col * CREATIVE.slotStep,
    y: y + CREATIVE.hotbarOrigin[1],
    w: 16,
    h: 16,
  }));

  const tabs = [...rows.top, ...rows.bottom];
  const selected = tabs[selectedIndex];
  const inventorySlots = [];
  if (selected.id === 'inventory') {
    // showTab(INVENTORY)：InventoryMenu 槽 5..8 是四个护甲槽，按 2×2 围着头像；
    // 45 是副手 (35,20)，9..35 是主背包 (9,54)，36..44 是快捷栏 (9,112)。
    const armorPos = [[54, 6], [54, 33], [81, 6], [81, 33]];
    ['helmet', 'chestplate', 'leggings', 'boots'].forEach((part, i) => {
      inventorySlots.push({ id: `armor.${part}`, x: x + armorPos[i][0], y: y + armorPos[i][1], w: 16, h: 16 });
    });
    inventorySlots.push({ id: 'offhand', x: x + 35, y: y + 20, w: 16, h: 16 });
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 9; col++) {
        inventorySlots.push({ id: `main.${row}.${col}`, x: x + 9 + col * 18, y: y + 54 + row * 18, w: 16, h: 16 });
      }
    }
  }
  const thumbRange = CREATIVE.scrollbar.trackH - CREATIVE.scrollbar.h;
  return {
    screenId: 'creative',
    x,
    y,
    w: CREATIVE.imageW,
    h: CREATIVE.imageH,
    texture: selected.background,
    tabs: { top: rows.top, bottom: rows.bottom, all: tabs },
    selectedTab: selected,
    selectedTabIndex: selectedIndex,
    title: selected.showTitle ? [x + 8, y + 6] : null,
    searchBox: {
      x: x + CREATIVE.searchBox.x,
      y: y + CREATIVE.searchBox.y,
      w: CREATIVE.searchBox.w,
      h: CREATIVE.searchBox.h,
      visible: selected.id === 'search',
    },
    scrollbar: {
      x: x + CREATIVE.scrollbar.x,
      y: y + CREATIVE.scrollbar.y,
      w: CREATIVE.scrollbar.w,
      h: CREATIVE.scrollbar.h,
      trackH: CREATIVE.scrollbar.trackH,
      enabled: selected.scrollable,
      thumbY: y + CREATIVE.scrollbar.y + Math.floor(thumbRange * scrollOffs),
    },
    grid: selected.hasGrid ? gridSlots : [],
    hotbar,
    all: selected.hasGrid ? [...gridSlots, ...hotbar] : [...inventorySlots, ...hotbar],
    scroll: scrollOffs,
  };
}

/* -------------------------------------------------------------------------
 * H4 叠加层：Boss 条 / 背包侧效果 / Toast / 定位条
 *
 * 出处（反编译 26.4 client.jar）：
 *   - BossHealthOverlay#extractRenderState：x= guiWidth/2-91，y=12，182×5；
 *     每条 +font.lineHeight+10（MC 字体 9 => 19）；y<guiHeight/3 才画；
 *     名字 centered，y-9；progress = Mth.lerpDiscrete(progress,0,182)。
 *   - EffectsInInventory#extractRenderState：x=leftPos+imageWidth+2；
 *     可用宽 <32 不画；space<120 时宽 32，否则 space-7；
 *     每行 33，超过 5 个时 gap=132/(n-1)；图标 18×18 在 +7,+7；
 *     名字 +32,+7，时长 +32,+16。
 *   - Toast：默认 160×32；x=guiWidth-width*visiblePortion；
 *     y=firstSlotIndex*height。SystemToast 宽=max(160,最长行)+30，
 *     高=20+(titleLines-1)*12+max(1,messageLines)*12；文字 x=18。
 *   - LocatorBar：背景 182×5 在 ContextualBar 的居中位置；
 *     dot 9×9，x=ceil((guiWidth-9)/2)+floor(yaw*173/2/60)，y=top-2；
 *     箭头 7×5，x=dotX+1；上箭头 y=top-6，下箭头 y=top+6。
 * ---------------------------------------------------------------------- */

export const BOSS_BAR = Object.freeze({
  width: 182,
  height: 5,
  top: 12,
  titleOffsetY: 9,
  lineHeight: 19,
  colors: Object.freeze(['pink', 'blue', 'red', 'green', 'yellow', 'purple', 'white']),
  overlays: Object.freeze(['progress', 'notched_6', 'notched_10', 'notched_12', 'notched_20']),
});

/** Boss 条布局；bars 只给数据，不包含任何玩法更新逻辑。 */
export function bossBarLayout(guiWidth, guiHeight, bars = []) {
  const x = intDiv2(guiWidth) - 91;
  const list = [];
  let y = BOSS_BAR.top;
  for (let i = 0; i < bars.length; i++) {
    if (y >= guiHeight / 3) break;
    const bar = bars[i] || {};
    const color = BOSS_BAR.colors.includes(bar.color) ? bar.color : 'red';
    const overlay = BOSS_BAR.overlays.includes(bar.overlay) ? bar.overlay : 'progress';
    const progress = clamp01(bar.progress);
    const progressWidth = Math.min(BOSS_BAR.width, Math.floor(progress * BOSS_BAR.width));
    list.push({
      id: bar.id || `boss.${i}`,
      x, y, w: BOSS_BAR.width, h: BOSS_BAR.height,
      color, overlay,
      progress, progressWidth,
      background: `minecraft:boss_bar/${color}_background`,
      progressSprite: `minecraft:boss_bar/${color}_progress`,
      overlayBackground: overlay === 'progress' ? null : `minecraft:boss_bar/${overlay}_background`,
      overlayProgress: overlay === 'progress' ? null : `minecraft:boss_bar/${overlay}_progress`,
      title: bar.title || '',
      titleY: y - BOSS_BAR.titleOffsetY,
      centerX: intDiv2(guiWidth),
    });
    y += BOSS_BAR.lineHeight;
  }
  return { x, y: BOSS_BAR.top, w: BOSS_BAR.width, h: BOSS_BAR.height, bars: list, nextY: y };
}

export const EFFECT_PANEL = Object.freeze({
  backgroundW: 32,
  backgroundH: 32,
  iconSize: 18,
  iconOffset: 7,
  textOffset: 32,
  rowGap: 33,
  rowsMaxHeight: 132,
  minSpace: 32,
  wideSpace: 120,
  rightMargin: 7,
});

/**
 * 背包右侧效果图标列。measureName/measureDuration 接收字符串，返回像素宽；
 * 不传时按 6px/字符估算，仅用于纯 node 测试。
 */
export function effectsLayout(guiWidth, guiHeight, container, effects = [], {
  measureName = (s) => String(s).length * 6,
  measureDuration = (s) => String(s).length * 6,
} = {}) {
  const x = container.x + container.w + 2;
  const space = guiWidth - x;
  if (!effects.length || space < EFFECT_PANEL.minSpace) {
    return { visible: false, x, y: container.y, w: 0, h: 0, space, rows: [] };
  }
  const width = space < EFFECT_PANEL.wideSpace ? EFFECT_PANEL.backgroundW : space - EFFECT_PANEL.rightMargin;
  const gap = effects.length > 5 ? Math.floor(EFFECT_PANEL.rowsMaxHeight / (effects.length - 1)) : EFFECT_PANEL.rowGap;
  const rows = effects.map((effect, i) => {
    const y = container.y + i * gap;
    return {
      id: effect.id || `effect.${i}`,
      x, y, w: width, h: EFFECT_PANEL.backgroundH,
      name: effect.name || '',
      duration: effect.duration || '',
      ambient: !!effect.ambient,
      icon: effect.icon || null,
      background: effect.ambient
        ? 'minecraft:container/inventory/effect_background_ambient'
        : 'minecraft:container/inventory/effect_background',
      iconBox: { x: x + 7, y: y + 7, w: 18, h: 18 },
      nameBox: { x: x + 32, y: y + 7, maxWidth: Math.max(0, width - 39) },
      durationBox: { x: x + 32, y: y + 16, maxWidth: Math.max(0, width - 39) },
      nameWidth: measureName(effect.name || ''),
      durationWidth: measureDuration(effect.duration || ''),
    };
  });
  return { visible: true, x, y: container.y, w: width, h: rows.length ? rows[rows.length - 1].y - container.y + 32 : 0, space, gap, rows };
}

export const TOAST = Object.freeze({
  defaultWidth: 160,
  defaultHeight: 32,
  slotHeight: 32,
  slideMs: 600,
  systemMinWidth: 160,
  systemMargin: 30,
  systemTextX: 18,
  systemLineSpacing: 12,
  systemMaxLineWidth: 200,
});

/** SystemToast 的实际高度：title 行数、message 行数都参与。 */
export function systemToastHeight(titleLines = 1, messageLines = 0) {
  return 20 + Math.max(0, titleLines - 1) * TOAST.systemLineSpacing
    + Math.max(1, messageLines) * TOAST.systemLineSpacing;
}

/** SystemToast 宽度：最长行 + 30，最低 190（26.4 recalculateWidth 的 160+30）。 */
export function systemToastWidth(maxLineWidth = 0) {
  return Math.max(TOAST.systemMinWidth, Math.ceil(Number(maxLineWidth) || 0)) + TOAST.systemMargin;
}

/** Toast 绝对位置。visiblePortion 0..1；System 多行时 height 可能 44/56/64。 */
export function toastLayout(guiWidth, {
  kind = 'system',
  width = TOAST.defaultWidth,
  height = TOAST.defaultHeight,
  slot = 0,
  visiblePortion = 1,
} = {}) {
  const v = clamp01(visiblePortion);
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  if (kind === 'now_playing') {
    return { kind, x: w * v - w, y: 0, w, h, slot, visiblePortion: v };
  }
  return { kind, x: guiWidth - w * v, y: Math.floor(slot) * h, w, h, slot, visiblePortion: v };
}

export const LOCATOR_BAR = Object.freeze({
  width: 182,
  height: 5,
  marginBottom: 24,
  dotSize: 9,
  visibleDegrees: 60,
  arrowW: 7,
  arrowH: 5,
  arrowOffsetX: 1,
  arrowOffsetY: 6,
});

/** 定位条布局；points 只带 yaw/pitch/dot/arrow，不做实体追踪。 */
export function locatorBarLayout(guiWidth, guiHeight, points = []) {
  const x = intDiv2(guiWidth - LOCATOR_BAR.width);
  const y = guiHeight - LOCATOR_BAR.marginBottom - LOCATOR_BAR.height;
  const dotBaseX = Math.ceil((guiWidth - LOCATOR_BAR.dotSize) / 2);
  const dots = points
    .filter((p) => Math.abs(Number(p.yaw) || 0) <= LOCATOR_BAR.visibleDegrees)
    .map((p, i) => {
      const yaw = Number(p.yaw) || 0;
      const dotX = dotBaseX + Math.floor(yaw * 173 / 2 / LOCATOR_BAR.visibleDegrees);
      const pitch = p.pitch === 'up' || p.pitch === 'down' ? p.pitch : null;
      return {
        id: p.id || `waypoint.${i}`,
        yaw,
        dot: p.dot || 'minecraft:hud/locator_bar_dot/default_0',
        dotBox: { x: dotX, y: y - 2, w: LOCATOR_BAR.dotSize, h: LOCATOR_BAR.dotSize },
        arrow: pitch ? {
          id: pitch === 'down' ? 'minecraft:hud/locator_bar_arrow_down' : 'minecraft:hud/locator_bar_arrow_up',
          x: dotX + LOCATOR_BAR.arrowOffsetX,
          y: pitch === 'down' ? y + LOCATOR_BAR.arrowOffsetY : y - LOCATOR_BAR.arrowOffsetY,
          w: LOCATOR_BAR.arrowW, h: LOCATOR_BAR.arrowH,
        } : null,
      };
    });
  return {
    x, y, w: LOCATOR_BAR.width, h: LOCATOR_BAR.height,
    background: 'minecraft:hud/locator_bar_background',
    dots,
  };
}

/* -------------------------------------------------------------------------
 * H4.2 其余叠加层：工具提示 / 玩家列表 / 旁观者菜单 / 坐骑跳跃条
 *
 * 出处（26.4 client.jar）：
 *   - TooltipRenderUtil#extractTooltipBackground：内容原点 (x,y)，背景
 *     (x-12,y-12,w+24,h+24)；PADDING=3，MARGIN=9；tooltip/background 与
 *     tooltip/frame 都是九宫格（100×100，border 9 / 10）。
 *   - DefaultTooltipPositioner：x=mouseX+12,y=mouseY-12；右/下溢出时分别
 *     回退到 max(mouseX-24-w,4) / guiHeight-h-3。
 *   - PlayerTabOverlay#extractContents：行高 9，最多 20 行；列宽按
 *     skinWidth+maxNameWidth+scoreSpace+13 计算；列间距 5；名单顶 y=10。
 *   - SpectatorGui#extractPage：快捷栏 182×22，位于 guiWidth/2-91、
 *     floor(guiHeight-22*alpha)；9 个槽从 guiWidth/2-90+2 起，步进 20；
 *     选中框 24×23 在 -1,-1；动作名 y=guiHeight-35。
 *   - JumpableVehicleBar：182×5，与经验条同一 ContextualBar 位置。
 * ---------------------------------------------------------------------- */

export const TOOLTIP = Object.freeze({
  maxWidth: 170,
  mouseOffsetX: 12,
  mouseOffsetY: -12,
  padding: 3,
  margin: 9,
  backgroundInset: 12,
  lineHeight: 10,
  extraAfterTitle: 2,
});

/** 工具提示内容框；返回背景框（向外扩 12px）。 */
export function tooltipLayout(guiWidth, guiHeight, {
  mouseX = 0, mouseY = 0, width = 0, height = 0,
} = {}) {
  let x = mouseX + TOOLTIP.mouseOffsetX;
  let y = mouseY + TOOLTIP.mouseOffsetY;
  if (x + width > guiWidth) x = Math.max(mouseX - 24 - width, 4);
  if (y + 3 + height > guiHeight) y = guiHeight - height - 3;
  const inset = TOOLTIP.backgroundInset;
  return {
    x, y, w: width, h: height,
    background: { x: x - inset, y: y - inset, w: width + inset * 2, h: height + inset * 2 },
    backgroundSprite: 'minecraft:tooltip/background',
    frameSprite: 'minecraft:tooltip/frame',
  };
}


export const BUNDLE_TOOLTIP = Object.freeze({
  width: 96,
  slot: 24,
  gridColumns: 4,
  maxSlots: 12,
  progressHeight: 13,
  progressMarginY: 4,
});

/** 26.4 ClientBundleTooltip：固定 96 宽，12 格 4×3，格子从右下往左上排。 */
export function bundleTooltipLayout(guiWidth, guiHeight, {
  mouseX = 0, mouseY = 0, items = [], selectedIndex = 0,
  empty = false, emptyLines = [],
} = {}) {
  const shown = empty ? 0 : Math.min(BUNDLE_TOOLTIP.maxSlots, items.length);
  const gridRows = empty ? 0 : Math.ceil(shown / BUNDLE_TOOLTIP.gridColumns);
  const gridH = gridRows * BUNDLE_TOOLTIP.slot;
  const descH = empty ? emptyLines.length * 9 : 0;
  const height = (empty ? descH : gridH) + 13 + 8;
  const base = tooltipLayout(guiWidth, guiHeight, {
    mouseX, mouseY, width: BUNDLE_TOOLTIP.width, height,
  });
  const slots = [];
  if (!empty) {
    let ordinal = 0;
    for (let row = 1; row <= gridRows; row++) {
      for (let col = 1; col <= BUNDLE_TOOLTIP.gridColumns; col++) {
        const x = base.x + BUNDLE_TOOLTIP.width - col * BUNDLE_TOOLTIP.slot;
        const y = base.y + gridH - row * BUNDLE_TOOLTIP.slot;
        if (items.length > BUNDLE_TOOLTIP.maxSlots && row === 1 && col === 1) {
          const hidden = items.slice(BUNDLE_TOOLTIP.maxSlots)
            .reduce((sum, item) => sum + Math.max(1, Number(item.count) || 1), 0);
          slots.push({ x, y, w: 24, h: 24, kind: 'hidden', hidden });
        } else if (ordinal < shown) {
          const itemIndex = shown - 1 - ordinal;
          slots.push({
            x, y, w: 24, h: 24, kind: 'item', item: items[itemIndex], itemIndex,
            selected: itemIndex === selectedIndex,
          });
          ordinal += 1;
        }
      }
    }
  }
  return {
    ...base,
    empty, gridRows, gridH, slots,
    emptyLines: empty ? emptyLines.slice() : [],
    progress: {
      x: base.x, y: base.y + (empty ? descH : gridH) + BUNDLE_TOOLTIP.progressMarginY,
      w: BUNDLE_TOOLTIP.width, h: BUNDLE_TOOLTIP.progressHeight,
    },
  };
}


export const ACTIVE_PLAYERS_TOOLTIP = Object.freeze({
  rowHeight: 12,
  faceSize: 10,
  padding: 2,
  textX: 14,
  widthPadding: 16,
});

/** 26.4 ClientActivePlayersTooltip：每行 12px，头像 10×10，名字在头像右侧 2px。 */
export function activePlayersTooltipLayout(guiWidth, guiHeight, {
  mouseX = 0, mouseY = 0, players = [], measureName = (s) => String(s).length * 6,
} = {}) {
  const maxName = players.reduce((max, p) => Math.max(max, measureName(p.name || '')), 0);
  const width = maxName + ACTIVE_PLAYERS_TOOLTIP.widthPadding;
  const height = players.length * ACTIVE_PLAYERS_TOOLTIP.rowHeight + 2;
  const base = tooltipLayout(guiWidth, guiHeight, { mouseX, mouseY, width, height });
  return {
    ...base,
    players: players.map((player, i) => ({
      ...player,
      index: i,
      face: {
        x: base.x + ACTIVE_PLAYERS_TOOLTIP.padding,
        y: base.y + 2 + i * ACTIVE_PLAYERS_TOOLTIP.rowHeight,
        w: ACTIVE_PLAYERS_TOOLTIP.faceSize,
        h: ACTIVE_PLAYERS_TOOLTIP.faceSize,
      },
      namePos: {
        x: base.x + ACTIVE_PLAYERS_TOOLTIP.textX,
        y: base.y + 4 + i * ACTIVE_PLAYERS_TOOLTIP.rowHeight,
      },
    })),
  };
}

export const PLAYER_LIST = Object.freeze({
  top: 10,
  maxRows: 20,
  rowHeight: 9,
  columnGap: 5,
  faceSize: 8,
  skinWidth: 9,
  cellPadding: 13,
  pingWidth: 10,
  pingHeight: 8,
  headerBackground: 0x80000000,
  rowBackground: 0x80000000,
});

/**
 * 玩家列表。measureName/measureScore 接收字符串；header/footer 已按行给。
 * objectiveType='hearts' 时分数列按原版 90px；否则按最长分数字符串。
 */

/** 26.4 PlayerTabOverlay.HealthState：分数的显示值与闪烁都按 gui tick 推进。 */
export function createHealthState(health = 0) {
  const h = Math.max(0, Math.floor(Number(health) || 0));
  return { lastValue: h, displayedValue: h, lastUpdateTick: 0, blinkUntil: 0 };
}

export function updateHealthState(state, health, guiTicks = 0) {
  if (!state) return state;
  const h = Math.max(0, Math.floor(Number(health) || 0));
  const tick = Math.max(0, Math.floor(Number(guiTicks) || 0));
  if (h !== state.lastValue) {
    const duration = h < state.lastValue ? 20 : 10;
    state.blinkUntil = tick + duration;
    state.lastValue = h;
    state.lastUpdateTick = tick;
  }
  if (tick - state.lastUpdateTick > 20) state.displayedValue = h;
  return state;
}

export function isHealthStateBlinking(state, guiTicks = 0) {
  if (!state) return false;
  const tick = Math.max(0, Math.floor(Number(guiTicks) || 0));
  return state.blinkUntil > tick && (state.blinkUntil - tick) % 6 >= 3;
}

export function playerListLayout(guiWidth, guiHeight, players = [], {
  onlineMode = true,
  objectiveType = null,
  measureName = (s) => String(s).length * 6,
  measureScore = (s) => String(s).length * 6,
  headerLines = [],
  footerLines = [],
  guiTicks = 0,
  healthStates = null,
} = {}) {
  const maxNameWidth = players.reduce((max, p) => Math.max(max, measureName(p.name || '')), 0);
  const maxScoreWidth = players.reduce((max, p) => Math.max(max, measureScore(p.scoreText || '')), 0);
  const scoreSpace = objectiveType === 'hearts' ? 90 : maxScoreWidth;
  const count = players.length;
  let rows = count;
  let cols = 1;
  while (rows > PLAYER_LIST.maxRows) {
    cols += 1;
    rows = Math.ceil(count / cols);
  }
  const totalColumnWidth = (onlineMode ? PLAYER_LIST.skinWidth : 0) + maxNameWidth + scoreSpace + PLAYER_LIST.cellPadding;
  const columnWidth = Math.floor(Math.min(cols * totalColumnWidth, Math.max(0, guiWidth - 50)) / cols);
  const tabWidth = columnWidth * cols + (cols - 1) * PLAYER_LIST.columnGap;
  const headerWidth = headerLines.reduce((max, line) => Math.max(max, measureName(line)), 0);
  const footerWidth = footerLines.reduce((max, line) => Math.max(max, measureName(line)), 0);
  const contentWidth = Math.max(tabWidth, headerWidth, footerWidth);
  const center = intDiv2(guiWidth);
  const startX = center - intDiv2(tabWidth);
  let y = PLAYER_LIST.top;
  let header = null;
  if (headerLines.length) {
    header = {
      x: center - intDiv2(contentWidth) - 1, y: y - 1,
      w: contentWidth + 2, h: headerLines.length * PLAYER_LIST.rowHeight,
      color: PLAYER_LIST.headerBackground, lines: headerLines.slice(),
    };
    y += headerLines.length * PLAYER_LIST.rowHeight + 1;
  }
  const rowsTop = y;
  const rowsRect = {
    x: startX - 1, y: y - 1, w: contentWidth + 2, h: rows * PLAYER_LIST.rowHeight,
    color: PLAYER_LIST.headerBackground,
  };
  const stateFor = (player) => (healthStates instanceof Map
    ? healthStates.get(player.uuid || player.name)
    : healthStates?.[player.uuid || player.name]);
  const cells = players.map((player, i) => {
    const col = Math.floor(i / rows);
    const row = i % rows;
    const x = startX + col * columnWidth + col * PLAYER_LIST.columnGap;
    const cellY = rowsTop + row * PLAYER_LIST.rowHeight;
    const nameX = x + (onlineMode ? PLAYER_LIST.skinWidth : 0);
    return {
      ...player,
      index: i, col, row,
      x, y: cellY, w: columnWidth, h: PLAYER_LIST.rowHeight,
      face: onlineMode ? { x, y: cellY, w: 8, h: 8 } : null,
      nameBox: { x: nameX, y: cellY, w: maxNameWidth, h: PLAYER_LIST.rowHeight },
      scoreBox: objectiveType ? {
        x: nameX + maxNameWidth + 1, y: cellY, w: scoreSpace, h: PLAYER_LIST.rowHeight,
      } : null,
      pingBox: {
        x: nameX + columnWidth - 11, y: cellY,
        w: PLAYER_LIST.pingWidth, h: PLAYER_LIST.pingHeight,
      },
      nameColor: player.gameMode === 'spectator' ? 0x90FFFFFF : 0xFFFFFFFF,
    displayedHealth: (() => {
      const state = stateFor(player);
      if (!state) return player.displayedHealth ?? player.health;
      updateHealthState(state, player.health, guiTicks);
      return state.displayedValue;
    })(),
    blinking: (() => {
      const state = stateFor(player);
      return state ? isHealthStateBlinking(state, guiTicks) : !!player.blinking;
    })(),
    };
  });
  y = rowsTop + rows * PLAYER_LIST.rowHeight;
  let footer = null;
  if (footerLines.length) {
    y += 1;
    footer = {
      x: center - intDiv2(contentWidth) - 1, y: y - 1,
      w: contentWidth + 2, h: footerLines.length * PLAYER_LIST.rowHeight,
      color: PLAYER_LIST.headerBackground, lines: footerLines.slice(),
    };
  }
  return {
    x: startX, y: PLAYER_LIST.top, w: tabWidth, h: rows * PLAYER_LIST.rowHeight,
    center, startX, columnWidth, cols, rows, tabWidth, contentWidth, rowsTop,
    maxNameWidth, maxScoreWidth, scoreSpace, onlineMode, objectiveType,
    header, rowsRect, footer, cells,
    background: 0x20FFFFFF,
  };
}

export const SPECTATOR = Object.freeze({
  hotbarW: 182,
  hotbarH: 22,
  slotCount: 9,
  slotStep: 20,
  slotXOffset: 90,
  slotYOffset: 3,
  iconSize: 16,
  selectionW: 24,
  selectionH: 23,
  actionYFromBottom: 35,
});

/** 旁观者菜单快捷栏。items 0..8；alpha 为整个菜单淡入。 */
export function spectatorLayout(guiWidth, guiHeight, {
  selectedSlot = 0, alpha = 1, items = [], actionLabel = '',
} = {}) {
  const a = clamp01(alpha);
  const center = intDiv2(guiWidth);
  const y = Math.floor(guiHeight - SPECTATOR.hotbarH * a);
  const hotbar = { x: center - 91, y, w: 182, h: 22 };
  const selection = selectedSlot >= 0 && selectedSlot < SPECTATOR.slotCount ? {
    x: hotbar.x - 1 + selectedSlot * SPECTATOR.slotStep,
    y: y - 1, w: SPECTATOR.selectionW, h: SPECTATOR.selectionH,
  } : null;
  const slots = Array.from({ length: SPECTATOR.slotCount }, (_, i) => {
    const item = items[i] || null;
    const enabled = item ? item.enabled !== false : false;
    const x = center - SPECTATOR.slotXOffset + i * SPECTATOR.slotStep + 2;
    return {
      index: i,
      x, y: y + SPECTATOR.slotYOffset,
      w: SPECTATOR.iconSize, h: SPECTATOR.iconSize,
      item, enabled,
      alpha: a * (enabled ? 1 : 0.25),
      keyLabel: item?.keyLabel || String((i + 1) % 10),
      keyLabelX: x + 17,
      keyLabelY: y + 9,
    };
  });
  return {
    x: center, y, alpha: a, hotbar, selection, slots,
    action: { x: center, y: guiHeight - SPECTATOR.actionYFromBottom, label: actionLabel },
  };
}

export const JUMP_BAR = Object.freeze({
  width: 182, height: 5, marginBottom: 24,
});

/** 坐骑跳跃条与经验条/定位条共用 ContextualBar 位置。 */
export function jumpBarLayout(guiWidth, guiHeight, {
  progress = 0, cooldown = false,
} = {}) {
  return {
    x: intDiv2(guiWidth) - 91,
    y: guiHeight - JUMP_BAR.marginBottom - JUMP_BAR.height,
    w: JUMP_BAR.width, h: JUMP_BAR.height,
    progress: clamp01(progress),
    progressWidth: Math.floor(clamp01(progress) * JUMP_BAR.width),
    cooldown: !!cooldown,
    background: 'minecraft:hud/jump_bar_background',
    cooldownSprite: 'minecraft:hud/jump_bar_cooldown',
    progressSprite: 'minecraft:hud/jump_bar_progress',
  };
}
