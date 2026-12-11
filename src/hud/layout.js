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
