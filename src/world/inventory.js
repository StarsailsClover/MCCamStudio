/* 物品栏：26.4 `Inventory` 的最小可用子集——快捷栏 9 格 + 主物品栏 27 格。
 *
 * 只实现游玩需要的三件事：选中格、放进一格（先堆同 id 的堆）、消耗手上 1 个。
 * 堆叠上限按 `ItemStack.DEFAULT_MAX_STACK_SIZE = 64`；工具/食物不可堆叠这个细节
 * 等 HUD 线把物品属性表接进来再按 `max_stack_size` 数据驱动，这里统一按 64 处理。
 */
//    GitHub@StarsailsClover

export const HOTBAR_SIZE = 9;
export const INV_SIZE = 36;
export const MAX_STACK = 64;

function emptySlots(n) {
  return Array.from({ length: n }, () => null);
}

export class Inventory {
  constructor({ hotbar = [], main = [], selected = 0, creative = false } = {}) {
    /* 36 格：0..8 是快捷栏，9..35 是主栏（原版顺序） */
    this.slots = emptySlots(INV_SIZE);
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const it = hotbar[i];
      if (it) this.slots[i] = { id: it.id || it[0], count: it.count ?? it[1] ?? 1 };
    }
    for (let i = 0; i < main.length && i < INV_SIZE - HOTBAR_SIZE; i++) {
      const it = main[i];
      if (it) this.slots[HOTBAR_SIZE + i] = { id: it.id || it[0], count: it.count ?? it[1] ?? 1 };
    }
    this.selected = Math.max(0, Math.min(HOTBAR_SIZE - 1, selected));
    this.creative = creative;
  }

  get held() { return this.slots[this.selected]; }
  get heldId() { return this.slots[this.selected]?.id || null; }
  get heldCount() { return this.slots[this.selected]?.count || 0; }

  select(i) {
    const n = Number(i);
    if (!Number.isFinite(n)) return this.selected;
    this.selected = Math.max(0, Math.min(HOTBAR_SIZE - 1, Math.floor(n)));
    return this.selected;
  }

  /* 滚轮：原版是「向上滚一格、到头回绕」 */
  scroll(dir) {
    if (!dir) return this.selected;
    this.selected = (this.selected + (dir > 0 ? 1 : -1) + HOTBAR_SIZE) % HOTBAR_SIZE;
    return this.selected;
  }

  /* `Inventory.add`：先填同类未满的堆（快捷栏优先），再找空格。返回没放下的数量。 */
  add(id, count = 1) {
    if (!id || count <= 0) return count;
    let left = count;
    const order = [];
    for (let i = 0; i < HOTBAR_SIZE; i++) order.push(i);
    for (let i = HOTBAR_SIZE; i < INV_SIZE; i++) order.push(i);
    for (const i of order) {
      const s = this.slots[i];
      if (s && s.id === id && s.count < MAX_STACK) {
        const put = Math.min(MAX_STACK - s.count, left);
        s.count += put; left -= put;
        if (left <= 0) return 0;
      }
    }
    for (const i of order) {
      if (!this.slots[i]) {
        const put = Math.min(MAX_STACK, left);
        this.slots[i] = { id, count: put };
        left -= put;
        if (left <= 0) return 0;
      }
    }
    return left;
  }

  /* 消耗选中格 1 个；创造模式不扣。返回是否成功。 */
  consumeSelected(n = 1) {
    if (this.creative) return true;
    const s = this.slots[this.selected];
    if (!s || s.count < n) return false;
    s.count -= n;
    if (s.count <= 0) this.slots[this.selected] = null;
    return true;
  }

  /* 丢出：整组丢（原版 Q 丢 1 个、Ctrl+Q 丢整组；这里只做整组） */
  dropSelected(all = true) {
    const s = this.slots[this.selected];
    if (!s) return null;
    const n = all ? s.count : 1;
    s.count -= n;
    if (s.count <= 0) this.slots[this.selected] = null;
    return { id: s.id, count: n };
  }

  countOf(id) {
    let n = 0;
    for (const s of this.slots) if (s && s.id === id) n += s.count;
    return n;
  }
}

/* 默认开局：一把剑、一把镐、几组方块和食物——够把每个交互都试一遍 */
export const DEFAULT_KIT = [
  ['diamond_sword', 1], ['diamond_pickaxe', 1], ['grass_block', 32], ['oak_log', 16],
  ['torch', 16], ['crafting_table', 1], ['furnace', 1], ['bread', 8], ['apple', 8],
];

export function defaultInventory(opts = {}) {
  return new Inventory({ hotbar: DEFAULT_KIT, ...opts });
}
