/* 本地动作库：把编好的轨道存进 localStorage，刷新之后还在
 *
 * 在此之前自定义轨道只活在 React state 里 —— 关掉标签页，一小时的编排就没了。
 * 这是「能做出动作」和「能当工作台用」之间最硬的那条线：不能存的东西没人会认真做。
 *
 * 三条原则：
 * ① 读的时候一律过一遍 `fromFile()`：存储是用户可改的（也见过旧版本写进去的东西），
 *    脏数据必须在进门处丢掉，不能一路带进求值里。
 * ② 坏了就当空库。一个解析不了的 localStorage 不该让整个页面打不开 ——
 *    动画工具的第一职责是能打开，不是能报错。
 * ③ 同名即覆盖。一个动作存两遍（「走路」「走路」）在列表里分不出谁是谁，
 *    覆盖是唯一说得通的行为，调用方负责把「覆盖了旧的」说出来。
 */
import { fromFile, toFile } from './editor.js';

export const LIB_KEY = 'mccam:library:v1';
/* 一条 20 KB 上下，40 条 800 KB，稳在 localStorage 的 5 MB 预算里 */
export const LIB_MAX = 40;

const NAME_MAX = 40;

const clip = (s) => String(s == null ? '' : s).trim().slice(0, NAME_MAX);

function parse(raw) {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/* 从存储里读：返回归一化后的条目数组，永不抛 */
export function readLibrary(store) {
  if (!store) return [];
  let raw = null;
  try { raw = store.getItem(LIB_KEY); } catch { return []; }
  const data = parse(raw);
  if (!Array.isArray(data)) return [];
  const out = [];
  for (const e of data) {
    if (!e || typeof e !== 'object') continue;
    const r = fromFile(e.track);
    if (!r || r.error || !r.track) continue;
    const name = clip(e.name) || `未命名 ${out.length + 1}`;
    out.push({
      id: String(e.id || `l${out.length}`),
      name,
      savedAt: Number.isFinite(+e.savedAt) ? +e.savedAt : 0,
      track: { ...r.track, name, builtin: false },
      /* 存的时候那份 `mccam-track/1` 原件留着：下拉里显示靠 track，
       * 但重新写回存储（改名、重排）必须原样带回去，不能二次归一化 */
      file: toFile({ ...r.track, name }),
    });
    if (out.length >= LIB_MAX) break;
  }
  return out;
}

/* 写回存储：只存 id/name/savedAt/track，别把 UI 状态一起腌进去 */
export function writeLibrary(store, list) {
  if (!store) return false;
  const data = (list || []).slice(0, LIB_MAX).map((e) => ({
    id: e.id, name: e.name, savedAt: e.savedAt, track: e.file || toFile(e.track),
  }));
  try { store.setItem(LIB_KEY, JSON.stringify(data)); return true; } catch { return false; }
}

/* 加一条（纯函数）：空名给个默认名，同名覆盖并置顶，超上限丢最旧的 */
export function addEntry(list, name, track, now = Date.now()) {
  const cur = list || [];
  const nm = clip(name) || `未命名 ${cur.length + 1}`;
  const hit = cur.find((e) => e.name === nm);
  const entry = {
    id: hit ? hit.id : `l${now.toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}`,
    name: nm,
    savedAt: now,
    track: { ...track, name: nm, builtin: false },
    file: toFile({ ...track, name: nm }),
  };
  const rest = cur.filter((e) => e.name !== nm);
  return { list: [entry, ...rest].slice(0, LIB_MAX), entry, replaced: !!hit };
}

export function dropEntry(list, id) {
  return (list || []).filter((e) => e.id !== id);
}

export function findEntry(list, id) {
  return (list || []).find((e) => e.id === id) || null;
}

/* 下拉里那一行字：名字 + 帧数，帧数是最快的「这是不是我那条」的判断 */
export function entryLabel(e) {
  if (!e) return '';
  const n = e.track && Array.isArray(e.track.keys) ? e.track.keys.length : 0;
  return `${e.name} · ${n} 帧`;
}
