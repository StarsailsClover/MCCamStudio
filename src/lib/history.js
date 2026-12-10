/* 撤销栈：编辑器里每一次「轨道被换掉」都留一份 before 快照
 *
 * 为什么不是命令式（undo = 反向操作）：这个编辑器所有改动都是不可变轨道
 * （每次都产出新对象），存快照比写 20 个反向操作便宜得多，也不会漏掉某个
 * 通道。代价是内存 —— 一条 50 帧的轨道序列化后约 5 KB，120 步就是 600 KB，
 * 对浏览器可以忽略；所以上限取 120 而不是无限。
 *
 * 合并（coalesce）不看计时器，看 key：
 *   拖一帧会连发几十次 applyCustom，如果每次都入栈，撤销一次只退一个像素。
 *   同 key 的连续记录只保留**最早**的 before —— 于是「一次拖动 = 一步撤销」。
 *   手势结束（pointerup）时把 key 清空，下一次拖动就是新的一步。
 *   用 key 而不是 debounce 是因为 debounce 会把「拖一下、停 300 ms、再拖」
 *   合成一步，而用户认为那是两步。 */

export const HISTORY_LIMIT = 120;

export function createHistory(limit = HISTORY_LIMIT) {
  return { stack: [], redo: [], key: null, limit };
}

/**
 * 记一步：prev 是**改动前**的轨道
 * @param {{stack:any[],redo:any[],key:string|null,limit:number}} h
 * @param {any} prev 改动前的轨道（可以为 null：说明之前根本没有自定义轨道）
 * @param {string|null} [key] 同 key 的连续记录会被合并成一步
 */
export function record(h, prev, key = null) {
  if (!h || prev === undefined) return h;
  if (key != null && h.key === key && h.stack.length) {
    /* 同一次手势的后续改动：栈里那条 before 已经是最早的状态，什么都不用做 */
    return h;
  }
  h.stack.push({ track: prev, key: key ?? null });
  if (h.stack.length > h.limit) h.stack.shift();
  h.redo.length = 0;          /* 新的改动会让「重做」失效，标准行为 */
  h.key = key ?? null;
  return h;
}

/** 手势结束：下一次改动即使 key 相同也算新的一步 */
export function endGesture(h) {
  if (h) h.key = null;
  return h;
}

/** @returns {{track:any}|null} null = 没得撤销 */
export function undo(h, current) {
  if (!h || !h.stack.length) return null;
  const e = h.stack.pop();
  h.redo.push({ track: current });
  if (h.redo.length > h.limit) h.redo.shift();
  h.key = null;
  return { track: e.track };
}

/** @returns {{track:any}|null} null = 没得重做 */
export function redo(h, current) {
  if (!h || !h.redo.length) return null;
  const e = h.redo.pop();
  h.stack.push({ track: current, key: null });
  h.key = null;
  return { track: e.track };
}

export const canUndo = (h) => !!h && h.stack.length > 0;
export const canRedo = (h) => !!h && h.redo.length > 0;
