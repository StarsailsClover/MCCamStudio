/* 关键帧编辑：就地改轨道，不改原对象
 *
 * 轨道是纯数据（{ duration, loop, keys:[{t, pose, face}] }），所以编辑就是
 * 「复制一份、改一个通道、返回新对象」。React 那边 setState 拿新引用就能重渲染，
 * 不需要监听或脏标记。
 *
 * 一个刻意的取舍：设成 0 的通道会被删掉，而不是留一个 `rx: 0`。这样导出的 JSON
 * 只写真正动过的关节，读起来和手写的轨道一模一样。
 */
//    GitHub@StarsailsClover
import { evaluateTrack, EASE_IDS, BONE_KEYS } from './timeline.js';

export const EDIT_BONES = ['body', 'head', 'rarm', 'larm', 'rleg', 'lleg'];
export const EDIT_AXES = ['rx', 'ry', 'rz'];
/* 只有四肢能弯：bend 不是骨矩阵的通道，交给顶点着色器折下半段（见 lib/bend.js） */
export const BEND_BONES = ['rarm', 'larm', 'rleg', 'lleg'];
export const FACE_CHANNELS = [
  { id: 'blinkL', name: '闭眼 L', min: 0, max: 1, step: 0.01 },
  { id: 'blinkR', name: '闭眼 R', min: 0, max: 1, step: 0.01 },
  { id: 'gazeX', name: '视线 X', min: -1, max: 1, step: 0.01 },
  { id: 'gazeY', name: '视线 Y', min: -1, max: 1, step: 0.01 },
  /* 表情：两个连续量而不是「几套贴图」。贴图只能硬切，插值时整张脸会闪；
   * 连续量插出来就是「慢慢笑开」，而且能叠（笑着张嘴）。 */
  { id: 'mouth', name: '嘴形', min: -1, max: 1, step: 0.01 },
  { id: 'open', name: '张嘴', min: 0, max: 1, step: 0.01 },
  /* 眉毛：8×8 的脸上「生气」和「难过」的嘴角是同一条弧，只有眉毛分得开 */
  { id: 'brow', name: '眉毛', min: -1, max: 1, step: 0.01 },
  { id: 'browH', name: '抬眉', min: 0, max: 1, step: 0.01 },
];

/* 表情预设：一组 (mouth, open) 常数。只是把两个通道一起写进某一帧，
 * 所以关键帧之间照样插值、照样能撤销。 */
export const EXPR_PRESETS = [
  { id: 'neutral', name: '自然', mouth: 0, open: 0, brow: 0, browH: 0 },
  { id: 'smile', name: '微笑', mouth: 1, open: 0, brow: 0, browH: 0 },
  { id: 'laugh', name: '大笑', mouth: 1, open: 0.8, brow: 0.15, browH: 0.3 },
  { id: 'open', name: '张嘴', mouth: 0, open: 0.8, brow: 0, browH: 0.6 },
  { id: 'sad', name: '难过', mouth: -1, open: 0, brow: 0.9, browH: 0 },
  { id: 'angry', name: '生气', mouth: -0.5, open: 0.2, brow: -1, browH: 0 },
  { id: 'surprise', name: '惊讶', mouth: 0, open: 0.7, brow: 0, browH: 1 },
];

const clone = (o) => JSON.parse(JSON.stringify(o));
const clean = (v) => (Math.abs(v) < 1e-4 ? 0 : v);

/* 在 t 处求每个通道的一阶导（单位：值/秒）。端点用单边差分。
 *
 * 用途只有一处：样条段被切开时，把「切开前那一点的切线」钉在相邻三帧上。
 * 不钉的话切线会按新的邻居重算一遍，曲线形状跟着变（实测 0.06 rad）；
 * 钉住之后偏差 4e-4，等于没动。
 *
 * 这就是 Hermite 的手柄，只是现在不给拖 —— 曲线编辑器要拖的就是这个数。 */
const DERIV_H = 0.002;
function tanAt(track, t) {
  const d = track.duration || 1;
  const lo = Math.max(0, t - DERIV_H), hi = Math.min(d, t + DERIV_H);
  if (hi - lo < 1e-9) return null;
  const A = evaluateTrack(track, lo), B = evaluateTrack(track, hi);

  /* 通道集合按「整条轨道里有没有出现过这个通道」来定，而不是看这一帧：
   * 从 1 走到 -1 的中间那帧值是 0（被 clean 掉了），导数可不为 0。
   * 值可以是 0 —— 相位顶点那一点导数为 0 恰恰是要钉住的东西。 */
  const live = {};
  for (const k of track.keys) {
    for (const [bone, ch] of Object.entries(k.pose || {})) {
      for (const ax of Object.keys(ch || {})) {
        if (Math.abs(ch[ax]) > 1e-6) (live[bone] = live[bone] || new Set()).add(ax);
      }
    }
  }
  const out = {};
  for (const [bone, axes] of Object.entries(live)) {
    const o = {};
    for (const key of BONE_KEYS) {
      if (!axes.has(key)) continue;
      const a = (A.pose[bone] && A.pose[bone][key]) || 0;
      const b = (B.pose[bone] && B.pose[bone][key]) || 0;
      o[key] = (b - a) / (hi - lo);
    }
    if (Object.keys(o).length) out[bone] = o;
  }
  return Object.keys(out).length ? out : null;
}

/** 内置动作 → 可编辑副本。source 记住来源，方便「放弃修改」时说得清 */
export function cloneTrack(track) {
  const t = clone(track);
  return { ...t, id: 'custom', builtin: false, source: track.id, name: (track.name || '动作') + '·改' };
}

/** 改第 i 帧某骨的某个轴 */
export function setChannel(track, i, bone, axis, value) {
  const keys = track.keys.map((k, j) => {
    if (j !== i) return k;
    const pose = { ...(k.pose || {}) };
    const b = { ...(pose[bone] || {}) };
    const v = clean(value);
    if (v) b[axis] = v; else delete b[axis];
    if (Object.keys(b).length) pose[bone] = b; else delete pose[bone];
    return { ...k, pose };
  });
  return { ...track, keys };
}

/** 改第 i 帧的面部通道（blinkL / blinkR / gazeX / gazeY） */
export function setFace(track, i, ch, value) {
  const keys = track.keys.map((k, j) => {
    if (j !== i) return k;
    const face = { ...(k.face || {}) };
    if (ch === 'gazeX' || ch === 'gazeY') {
      const g = { x: 0, y: 0, ...(face.gaze || {}) };
      g[ch === 'gazeX' ? 'x' : 'y'] = clean(value);
      if (g.x || g.y) face.gaze = g; else delete face.gaze;
    } else {
      const v = clean(value);
      if (v) face[ch] = v; else delete face[ch];
    }
    return { ...k, face };
  });
  return { ...track, keys };
}

/** 在当前时刻插一帧，内容是「此刻求值出来的姿势」。
 *  插空帧等于把角色按回静止位，所以这里取求值结果。
 *
 *  新帧继承**左边那一帧**的曲线：在一条定格段中间插帧，多半是想「从这里开始改」，
 *  而不是想把前半段从定格变成平滑。继承之后「插一帧」对现有运动是个真正的空操作
 *  （左右两端值相同、两侧曲线也相同），符合「插帧只是加个控制点」的直觉。 */
export function insertKey(track, t) {
  const got = evaluateTrack(track, t);
  const tt = Math.round(Math.max(0, Math.min(track.duration, t)) * 100) / 100;
  if (track.keys.some((k) => Math.abs(k.t - tt) < 0.005)) return { track, index: -1 };
  const prev = [...track.keys].reverse().find((k) => k.t < tt - 0.005);
  const next = track.keys.find((k) => k.t > tt + 0.005);
  const key = { t: tt, pose: got.pose, face: got.face };
  if (prev && prev.ease && prev.ease !== 'smooth') key.ease = prev.ease;

  /* 样条段被切开时，把这三帧的切线先量出来钉住：切线会按新邻居重算，
   * 不钉的话曲线形状会跟着变（实测 0.06 rad —— 胳膊上看得见）。 */
  const pins = new Map();
  if (prev && prev.ease === 'spline') {
    key.tan = tanAt(track, tt) || null;
    for (const k of [prev, next]) if (k) pins.set(k, tanAt(track, k.t) || null);
  }

  const base = track.keys.map((k) => {
    if (!pins.has(k)) return k;
    const tan = pins.get(k);
    const out = { ...k };
    if (tan) out.tan = tan; else delete out.tan;
    return out;
  });
  const keys = [...base, key].sort((a, b) => a.t - b.t);
  return { track: { ...track, keys }, index: keys.findIndex((k) => Math.abs(k.t - tt) < 1e-6) };
}

export function removeKey(track, i) {
  if (track.keys.length <= 1) return track;
  return { ...track, keys: track.keys.filter((_, j) => j !== i) };
}

export function moveKey(track, i, t) {
  const tt = Math.round(Math.max(0, Math.min(track.duration, t)) * 100) / 100;
  const keys = track.keys.map((k, j) => {
    if (j !== i) return k;
    const out = { ...k, t: tt };
    delete out.tan;
    return out;
  }).sort((a, b) => a.t - b.t);
  return { track: { ...track, keys }, index: keys.findIndex((k) => Math.abs(k.t - tt) < 1e-6) };
}

/* ── 多选 ────────────────────────────────────────────────────────────────
 * 批量移动的夹取规则是「整组不越界」，不是「逐帧夹」。逐帧夹会在撞到 0 或
 * duration 时把整组帧挤到同一个 t 上，那组动作的节奏（相对间距）就没了 ——
 * 而相对间距正是多选拖动唯一的意义。所以先算出「谁都不越界」的最大位移，
 * 再整组平移。
 *
 * 位移每次都从**拖拽开始时的快照**算（调用方传 base），不逐帧累加：
 * 累加会因为每一帧都重新夹取/吸附而漂移到用户没想去的格子上。 */
export function moveKeys(track, indices, dt, primary) {
  const idx = [...new Set(indices)].filter((i) => i >= 0 && i < track.keys.length);
  if (!idx.length || !dt) return { track, index: primary ?? idx[0] ?? 0, indices: idx };

  const ts = idx.map((i) => track.keys[i].t);
  const lo = Math.min(...ts), hi = Math.max(...ts);
  const d0 = Math.max(-lo, Math.min(track.duration - hi, dt));
  /* 吸附到 20 fps 帧格：以主动帧为锚点，其余帧保持跟它的相对距离 */
  const anchor = track.keys[primary ?? idx[0]]?.t ?? ts[0];
  const snapped = Math.round((anchor + d0) * 20) / 20 - anchor;
  const d = Math.round(Math.max(-lo, Math.min(track.duration - hi, snapped)) * 1000) / 1000;

  const set = new Set(idx);
  const moved = track.keys.map((k, j) => {
    if (!set.has(j)) return k;
    const out = { ...k, t: Math.round((k.t + d) * 1000) / 1000 };
    /* 挪过位置，钉住的切线就过期了 —— 丢掉，回到自动切线 */
    delete out.tan;
    return out;
  });
  const keys = moved.sort((a, b) => a.t - b.t);
  const anchorT = Math.round((anchor + d) * 1000) / 1000;
  const index = Math.max(0, keys.findIndex((k) => Math.abs(k.t - anchorT) < 1e-6));
  const newIdx = ts
    .map((t) => keys.findIndex((k) => Math.abs(k.t - Math.round((t + d) * 1000) / 1000) < 1e-6))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  return { track: { ...track, keys }, index, indices: newIdx };
}

/** 批量删帧。至少留一帧，否则时间轴就没有可求值的东西了 */
/** 把第 i 帧挪到 t 秒（角色关键帧在时间轴上拖动）。
 *  夹在左右邻居之间：越过邻居会让排序和「第 i 帧」这个引用一起失效。 */
export function moveKeyTime(track, i, t) {
  const keys = track?.keys;
  if (!keys || !keys[i]) return track;
  const lo = i > 0 ? keys[i - 1].t + 0.01 : 0;
  const hi = i < keys.length - 1 ? keys[i + 1].t - 0.01 : (track.duration || 0);
  const nt = Math.round(Math.max(lo, Math.min(hi, t)) * 100) / 100;
  if (Math.abs(nt - keys[i].t) < 0.005) return track;
  return { ...track, keys: keys.map((k, j) => (j === i ? { ...k, t: nt } : k)) };
}

/* ── 复制 / 粘贴关键帧 ───────────────────────────────────────────────────
 * 复制的是**整帧**：pose、face、ease、切线一起带走，相对时间以第一帧为 0。
 * 粘贴到已有帧上时整帧覆盖（但保留它的 t 和 seam 标记），
 * 粘到空位就按时间插进去 —— 这样「复制一段姿势」在中间也能落得下。 */
const deep = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

export function copyKeys(track, indices) {
  const list = [...new Set(indices)].filter((i) => track?.keys?.[i]).sort((a, b) => a - b);
  if (!list.length) return null;
  const t0 = track.keys[list[0]].t;
  const items = list.map((i) => {
    const k = track.keys[i];
    const it = { dt: Math.round((k.t - t0) * 100) / 100, pose: deep(k.pose) || {}, face: deep(k.face) || {} };
    if (k.ease) it.ease = k.ease;
    if (k.tan) it.tan = deep(k.tan);
    return it;
  });
  return { span: Math.round((track.keys[list[list.length - 1]].t - t0) * 100) / 100, items };
}

export function pasteKeys(track, clip, at) {
  if (!track || !clip?.items?.length) return { track, ids: [] };
  const dur = track.duration || 0;
  const span = clip.span || 0;
  const base = Math.max(0, Math.min(at, Math.max(0, dur - span)));
  let keys = [...track.keys];
  const ids = [];
  for (const it of clip.items) {
    const t = Math.round((base + it.dt) * 100) / 100;
    const data = { pose: deep(it.pose) || {}, face: deep(it.face) || {} };
    if (it.ease) data.ease = it.ease;
    if (it.tan) data.tan = deep(it.tan);
    const hit = keys.findIndex((k) => Math.abs(k.t - t) < 0.006);
    if (hit >= 0) {
      keys[hit] = { ...keys[hit], ...data, ease: it.ease, tan: it.tan };
      ids.push(hit);
      continue;
    }
    let pos = keys.findIndex((k) => k.t > t);
    if (pos < 0) pos = keys.length;
    keys.splice(pos, 0, { t, ...data });
    for (let j = 0; j < ids.length; j++) if (ids[j] >= pos) ids[j] += 1;
    ids.push(pos);
  }
  return { track: { ...track, keys }, ids };
}

export function removeKeys(track, indices) {
  const set = new Set(indices);
  const keys = track.keys.filter((_, j) => !set.has(j));
  if (!keys.length) return track;
  return { ...track, keys };
}

/* ── 抠掉一段时间 / 插入空档 ─────────────────────────────────────────────
 * 这两件事是同一个动作的两面：**改的是时间轴本身，不是某一帧的值**。
 * 掐掉 [a,b]，后面的帧整体前移 (b-a)，时长变短 —— 剪掉一段废动作，
 * 不该留下 1 秒「什么都没发生」的空转。
 *
 * 三个必须说清的边界：
 * ① 空区间（a==b）原样返回：调用方拿它当「什么都没做」的判据；
 * ② 整条都会被掐掉时不干：轨道至少要留一帧，否则求值里没有任何可读的姿态；
 * ③ 跨过切口的那一帧丢掉 `tan`：它的左邻居换人了，钉住的切线是按旧邻居算的，
 *    留着会让曲线在切口处甩一下（值对、形状错，最难查）。
 */
export function cutRange(track, a, b) {
  const lo = Math.max(0, Math.min(a, b));
  const hi = Math.min(track.duration, Math.max(a, b));
  const span = hi - lo;
  if (!(span > 1e-6)) return track;
  const EPS = 1e-9;
  /* 切口两边都得有东西留下：整条都在区间里就不是「掐一段」而是「清空」，
   * 那件事该由删帧/新建轨道去做 —— 这里静默返回，让调用方说清原因 */
  const hasLeft = track.keys.some((k) => k.t < lo - EPS);
  const hasRight = track.keys.some((k) => k.t > hi + EPS);
  const inside = track.keys.filter((k) => k.t > lo + EPS && k.t < hi - 1e-6);
  const before = track.keys.filter((k) => k.t <= lo + EPS);
  const after = track.keys.filter((k) => k.t >= hi - 1e-6);
  if (!hasLeft && !hasRight) return track;
  if (!before.length && !after.length) return track;
  const keys = [...before];
  for (const k of after) {
    const t = +(k.t - span).toFixed(6);
    /* 落在已有帧上就不加：边界那一帧是「留下的」那一侧说了算，
     * 否则掐尾巴会在同一个时刻留下两帧（值对、操作手感全乱） */
    if (keys.some((x) => Math.abs(x.t - t) < 1e-6)) continue;
    const shifted = { ...k, t };
    if (shifted.tan) delete shifted.tan;
    keys.push(shifted);
  }
  if (!keys.length) return track;
  const duration = +Math.max(0.1, track.duration - span).toFixed(6);
  return {
    ...track,
    duration,
    keys: keys
      .map((k) => ({ ...k, t: Math.min(duration, Math.max(0, k.t)) }))
      .sort((x, y) => x.t - y.t),
  };
}

/* 在 at 秒插入 span 秒空档：t >= at 的帧整体后移，时长变长。
 * 正好落在 at 上的那一帧也后移 —— 「在这里留白」的直觉是这一帧之后才发生，
 * 把它留在原地等于空档被塞进了前一帧和它之间，看起来像前一帧突然被拉长。 */
export function insertTime(track, at, span) {
  const t0 = Math.max(0, Math.min(track.duration, at));
  if (!(span > 1e-6)) return track;
  const keys = track.keys.map((k) => (k.t >= t0 - 1e-9 ? { ...k, t: +(k.t + span).toFixed(6) } : k));
  return { ...track, duration: +(track.duration + span).toFixed(6), keys };
}

/* ── 区间缩放 ────────────────────────────────────────────────────────────
 * 与 moveKeys 互补：平移保间距，缩放改间距。把一组帧的时间按 factor 拉长/压短，
 * **左端不动**（lo 是锚点）—— 动画里调节奏都是「起手不变，收势提前/延后」，
 * 把整段居中缩放会让起始帧也动，等于顺手改了入点。
 *
 * 不吸附 0.05 网格：缩放本来就落在任意小数上，硬吸会把 3 帧的等比关系弄歪。
 * 这是它和 moveKeys 唯一的约定差别，是有意的。
 *
 * 夹取只夹「涨」的方向：拉长到超过 duration 就停在 duration（clamped=true 交给
 * UI 提示），因为时长是用户显式设的属性，不该被一次拖动偷偷改掉。 */
export function scaleKeys(track, indices, factor) {
  const idx = [...new Set(indices)].filter((i) => i >= 0 && i < track.keys.length).sort((a, b) => a - b);
  const noop = (clamped = false) => ({ track, index: Math.max(0, idx[0] ?? 0), indices: idx, factor: 1, clamped });
  if (idx.length < 2) return noop();
  if (!Number.isFinite(factor) || factor <= 0) return noop();

  const ts = idx.map((i) => track.keys[i].t);
  const lo = Math.min(...ts), hi = Math.max(...ts);
  const span = hi - lo;
  if (span < 1e-6) return noop();

  const maxF = (track.duration - lo) / span;
  const f = Math.min(factor, maxF);
  const clamped = f < factor - 1e-9;
  if (Math.abs(f - 1) < 1e-9) return noop(clamped);

  const r3 = (x) => Math.round(x * 1000) / 1000;
  const set = new Set(idx);
  const keys = track.keys
    .map((k, j) => (set.has(j) ? { ...k, t: r3(lo + (k.t - lo) * f) } : k))
    .sort((a, b) => a.t - b.t);

  const newIdx = ts
    .map((t) => keys.findIndex((k) => Math.abs(k.t - r3(lo + (t - lo) * f)) < 1e-6))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  return { track: { ...track, keys }, index: newIdx[0] ?? 0, indices: newIdx, factor: f, clamped };
}

/* ── 区间复制 / 粘贴 ────────────────────────────────────────────────────
 * 剪贴板是纯数据：`{ span, keys:[{dt, pose, face, ease}] }`。存的是**相对左端**
 * 的偏移 dt 而不是绝对时间 —— 绝对时间只在原来那条轨道里成立，贴到别处就必须
 * 整体平移，所以一开始就不存它。
 *
 * 复制不碰轨道；粘贴返回新轨道 + 贴进去的那些帧的下标（UI 立刻选中，方便接着
 * 拖或缩放）+ 覆盖了几处已有帧 + 为了放下而回挪了多少。 */
export function copyRange(track, indices) {
  const idx = [...new Set(indices)].filter((i) => i >= 0 && i < track.keys.length).sort((a, b) => a - b);
  if (!idx.length) return null;
  const lo = track.keys[idx[0]].t;
  const hi = track.keys[idx[idx.length - 1]].t;
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return {
    span: r3(hi - lo),
    keys: idx.map((i) => {
      const k = track.keys[i];
      const out = { dt: r3(k.t - lo), pose: clone(k.pose || {}), face: clone(k.face || {}) };
      if (k.ease && k.ease !== 'smooth') out.ease = k.ease;
      return out;
    }),
  };
}

/**
 * 把剪贴板贴到 at 秒（吸 20 fps 帧格）。
 * 落点放不下就**整段回挪**（保持内部间距），和 moveKeys 撞边时同一套规矩。
 * 目标时刻上已经有帧就整帧覆盖（含曲线）—— 粘贴是显式的「放这里」。
 */
export function pasteClip(track, clip, at) {
  const base0 = { track, index: 0, indices: [], replaced: 0, shift: 0 };
  if (!clip || !Array.isArray(clip.keys) || !clip.keys.length) return { ...base0, error: '剪贴板是空的' };
  const dur = track.duration;
  const span = Math.max(0, +clip.span || 0);
  if (span > dur + 1e-9) return { ...base0, error: `这一段 ${span.toFixed(2)}s，比轨道还长，先把「时长」调大` };

  const r3 = (x) => Math.round(x * 1000) / 1000;
  const want = Math.max(0, Math.round(at * 20) / 20);
  let base = want;
  let shift = 0;
  if (base + span > dur + 1e-9) {
    base = r3(dur - span);
    shift = r3(base - want);
  }

  const keys = [...track.keys];
  const placed = [];
  let replaced = 0;
  for (const ck of clip.keys) {
    const t = r3(Math.max(0, Math.min(dur, base + (+ck.dt || 0))));
    const key = { t, pose: clone(ck.pose || {}), face: clone(ck.face || {}) };
    if (ck.ease && ck.ease !== 'smooth') key.ease = ck.ease;
    const j = keys.findIndex((k) => Math.abs(k.t - t) < 0.005);
    if (j >= 0) { keys[j] = key; replaced++; } else keys.push(key);
    placed.push(t);
  }
  keys.sort((a, b) => a.t - b.t);
  const indices = [...new Set(placed
    .map((t) => keys.findIndex((k) => Math.abs(k.t - t) < 1e-6))
    .filter((i) => i >= 0))].sort((a, b) => a - b);
  return { track: { ...track, keys }, index: indices[0] ?? 0, indices, replaced, shift, base };
}

/* ── 时间反向 ────────────────────────────────────────────────────────────
 * 把一组帧在**它自己的区间**里反过来：t' = lo + hi - t。区间外的帧不动，
 * 所以「挑两段中的一段倒放」是可行的。
 *
 * 曲线要跟着换向：时间反着走，缓入就是缓出。hold/linear/smooth 是自反的，
 * 原样保留。 */
const EASE_FLIP = { in: 'out', out: 'in' };

export function mirrorTime(track, indices) {
  const idx = [...new Set(indices)].filter((i) => i >= 0 && i < track.keys.length).sort((a, b) => a - b);
  const noop = { track, index: Math.max(0, idx[0] ?? 0), indices: idx };
  if (idx.length < 2) return noop;
  const lo = track.keys[idx[0]].t;
  const hi = track.keys[idx[idx.length - 1]].t;
  if (hi - lo < 1e-6) return noop;

  const r3 = (x) => Math.round(x * 1000) / 1000;
  const set = new Set(idx);
  const ts = idx.map((i) => track.keys[i].t);
  const keys = track.keys.map((k, j) => {
    if (!set.has(j)) return k;
    const out = { ...k, t: r3(lo + hi - k.t) };
    /* 时间反着走，切线跟着反号（导数的定义就在这儿） */
    if (k.tan) out.tan = negTan(k.tan);
    if (EASE_FLIP[out.ease]) out.ease = EASE_FLIP[out.ease];
    else if (out.ease === 'smooth') delete out.ease;
    return out;
  }).sort((a, b) => a.t - b.t);

  const newIdx = ts
    .map((t) => keys.findIndex((k) => Math.abs(k.t - r3(lo + hi - t)) < 1e-6))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  return { track: { ...track, keys }, index: newIdx[0] ?? 0, indices: newIdx };
}

/* ── 左右镜像 ────────────────────────────────────────────────────────────
 * 关于 x=0 平面镜像：手臂/腿互换，ry / rz / tx 反号，rx 与 bend 不变。
 *
 * 为什么 ry/rz 反号而 rx 不变：旋转在镜像下按**伪向量**变换，垂直于镜面
 * （x 轴）的分量保号，镜像面内的两个分量反号。直觉上也是这样——「往前抬
 * 胳膊」镜像过去还是「往前抬」，而「往外张」镜像过去变成「往另一侧张」。
 *
 * 面部不动：镜像的是身体姿势，眼睛看哪儿是另一回事（那是世界方向的量，
 * 存在头部局部空间里，头没动它就不该动）。 */
const LR_SWAP = { rarm: 'larm', larm: 'rarm', rleg: 'lleg', lleg: 'rleg' };
const LR_SIGN = { ry: -1, rz: -1, tx: -1 };

/* tan 与 pose 同构：{骨:{轴:导数}}。镜像/倒放时跟着一起变 */
function negTan(tan) {
  const out = {};
  for (const [bone, ch] of Object.entries(tan)) {
    const o = {};
    /* 0 也要留着：顶点那一点的切线就是 0，丢了就变回自动切线 */
    for (const [ax, v] of Object.entries(ch || {})) if (Number.isFinite(v)) o[ax] = -v;
    if (Object.keys(o).length) out[bone] = o;
  }
  return out;
}
function mirrorTan(tan) {
  const out = {};
  for (const [bone, ch] of Object.entries(tan)) {
    const target = LR_SWAP[bone] || bone;
    const o = {};
    for (const [ax, v] of Object.entries(ch || {})) {
      if (!Number.isFinite(v)) continue;
      const nv = Math.round((LR_SIGN[ax] ? -v : v) * 1e6) / 1e6;
      o[ax] = nv;
    }
    if (Object.keys(o).length) out[target] = o;
  }
  return out;
}

export function mirrorLR(track, indices) {
  const idx = [...new Set(indices)].filter((i) => i >= 0 && i < track.keys.length);
  if (!idx.length) return track;
  const set = new Set(idx);
  let touched = false;
  const keys = track.keys.map((k, j) => {
    if (!set.has(j) || !k.pose) return k;
    const pose = {};
    for (const [bone, ch] of Object.entries(k.pose)) {
      const target = LR_SWAP[bone] || bone;
      const o = {};
      for (const [ax, v] of Object.entries(ch || {})) {
        const nv = Math.round((LR_SIGN[ax] ? -v : v) * 1e6) / 1e6;
        if (Math.abs(nv) > 1e-6) o[ax] = nv;
      }
      if (Object.keys(o).length) pose[target] = o;
    }
    if (Object.keys(k.pose).length) touched = true;
    const out = { ...k, pose };
    /* 切线是导数的容器，跟着姿势走同一套变换（换骨 + ry/rz/tx 反号） */
    if (k.tan) out.tan = mirrorTan(k.tan);
    return out;
  });
  return touched ? { ...track, keys } : track;
}

export function setMeta(track, patch) {
  return { ...track, ...patch };
}

/* ── 过渡曲线 ────────────────────────────────────────────────────────────
 * 改一批帧的「出向」曲线（这一帧走到下一帧的方式）。多选时整批改，因为
 * 曲线是节奏的一部分，一段加速里不该有半截还在用默认曲线。
 *
 * 'smooth' 是缺省值，所以存成「把字段删掉」而不是存 'smooth'：导出的 JSON
 * 里只有真正偏离默认的帧才带 ease，和这套代码里「0 通道不写」的取舍一致，
 * 手写的动作文件也不会因为多了个字段看上去像另一个格式。 */
export function setEase(track, indices, mode) {
  const idx = [...new Set(indices)].filter((i) => i >= 0 && i < track.keys.length);
  if (!idx.length || !EASE_IDS.includes(mode)) return track;
  const set = new Set(idx);
  const keys = track.keys.map((k, j) => {
    if (!set.has(j)) return k;
    const rest = { ...k };
    delete rest.ease;
    return mode === 'smooth' ? rest : { ...rest, ease: mode };
  });
  return { ...track, keys };
}

/* 动作文件：自带格式号，导入时先认格式再认内容 */
export const TRACK_FORMAT = 'mccam-track/1';

export function toFile(track) {
  return {
    format: TRACK_FORMAT,
    name: track.name,
    nameEn: track.nameEn,
    duration: track.duration,
    loop: track.loop !== false,
    keys: track.keys,
  };
}

/** @returns {{track:object} | {error:string}} */
export function fromFile(data) {
  if (!data || data.format !== TRACK_FORMAT) return { error: '不是 mccam-track/1 动作文件' };
  if (!Array.isArray(data.keys) || !data.keys.length) return { error: '没有关键帧' };
  const duration = +data.duration;
  if (!(duration > 0)) return { error: '时长无效' };
  const keys = data.keys
    .map((k) => {
      const out = { t: Math.max(0, Math.min(duration, +k.t || 0)), pose: k.pose || {}, face: k.face || {} };
      /* 认不出的曲线值当没写，别让它一路带进渲染里去 */
      if (EASE_IDS.includes(k.ease) && k.ease !== 'smooth') out.ease = k.ease;
      /* 手写的动作文件常带这一项：样条段切分时钉住的切线（单位：值/秒）。
       * 认不出的通道/非数直接丢，别让脏数据一路带进求值 */
      if (k.tan && typeof k.tan === 'object') {
        const tan = {};
        for (const [bone, ch] of Object.entries(k.tan)) {
          const o = {};
          for (const [ax, v] of Object.entries(ch || {})) {
            const n = +v;
            if (Number.isFinite(n)) o[ax] = n;
          }
          if (Object.keys(o).length) tan[bone] = o;
        }
        if (Object.keys(tan).length) out.tan = tan;
      }
      return out;
    })
    .sort((a, b) => a.t - b.t);
  return {
    track: {
      id: 'custom',
      builtin: false,
      name: data.name || '导入的动作',
      nameEn: data.nameEn,
      duration,
      loop: data.loop !== false,
      keys,
    },
  };
}
