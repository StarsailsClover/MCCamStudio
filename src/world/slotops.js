/* 背包屏的槽位搬运规则（纯数据，方便 node 下断言）。
 * 对应原版 AbstractContainerMenu.clicked 的三种分支：
 *   - PICKUP：光标没有就拿起整组，有就往槽里放/合并/交换
 *   - PICKUP 右键：拿一半 / 放一个
 *   - QUICK_MOVE（Shift）：在快捷栏与主栏之间快移，先合并同类再找空格
 */
//    GitHub@StarsailsClover
import { MAX_STACK } from './inventory.js';

/** Shift 点击：快捷栏 ↔ 主栏。返回是否移动过。 */
export function quickMove(inv, index) {
  const s = inv.slots[index];
  if (!s) return false;
  const isHotbar = index < 9;
  const from = isHotbar ? 9 : 0;
  const to = isHotbar ? 36 : 9;
  for (let i = from; i < to; i++) {
    const t = inv.slots[i];
    if (t && t.id === s.id && t.count < MAX_STACK) {
      const put = Math.min(MAX_STACK - t.count, s.count);
      t.count += put;
      s.count -= put;
      if (s.count <= 0) { inv.slots[index] = null; return true; }
    }
  }
  for (let i = from; i < to; i++) {
    if (!inv.slots[i]) {
      inv.slots[i] = { id: s.id, count: s.count };
      inv.slots[index] = null;
      return true;
    }
  }
  return false;
}

/**
 * 点一个槽。cursor 传 null 表示空手；返回新的 cursor（可能为 null）。
 */
export function slotMove(inv, index, cursor, { right = false, shift = false } = {}) {
  if (index < 0 || index >= inv.slots.length) return cursor;
  if (shift) { quickMove(inv, index); return cursor; }
  const s = inv.slots[index];
  if (!cursor) {
    if (!s) return null;
    const take = right ? Math.ceil(s.count / 2) : s.count;
    s.count -= take;
    if (s.count <= 0) inv.slots[index] = null;
    return { id: s.id, count: take };
  }
  if (!s) {
    const put = right ? 1 : cursor.count;
    inv.slots[index] = { id: cursor.id, count: put };
    cursor.count -= put;
    return cursor.count > 0 ? cursor : null;
  }
  if (s.id === cursor.id) {
    const put = Math.min(MAX_STACK - s.count, right ? 1 : cursor.count);
    s.count += put;
    cursor.count -= put;
    return cursor.count > 0 ? cursor : null;
  }
  inv.slots[index] = cursor;
  return { id: s.id, count: s.count };
}
