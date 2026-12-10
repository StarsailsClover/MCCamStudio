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
import { evaluateTrack } from './timeline.js';

export const EDIT_BONES = ['body', 'head', 'rarm', 'larm', 'rleg', 'lleg'];
export const EDIT_AXES = ['rx', 'ry', 'rz'];
/* 只有四肢能弯：bend 不是骨矩阵的通道，交给顶点着色器折下半段（见 lib/bend.js） */
export const BEND_BONES = ['rarm', 'larm', 'rleg', 'lleg'];
export const FACE_CHANNELS = [
  { id: 'blinkL', name: '闭眼 L', min: 0, max: 1, step: 0.01 },
  { id: 'blinkR', name: '闭眼 R', min: 0, max: 1, step: 0.01 },
  { id: 'gazeX', name: '视线 X', min: -1, max: 1, step: 0.01 },
  { id: 'gazeY', name: '视线 Y', min: -1, max: 1, step: 0.01 },
];

const clone = (o) => JSON.parse(JSON.stringify(o));
const clean = (v) => (Math.abs(v) < 1e-4 ? 0 : v);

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
 *  插空帧等于把角色按回静止位，所以这里取求值结果。 */
export function insertKey(track, t) {
  const got = evaluateTrack(track, t);
  const tt = Math.round(Math.max(0, Math.min(track.duration, t)) * 100) / 100;
  if (track.keys.some((k) => Math.abs(k.t - tt) < 0.005)) return { track, index: -1 };
  const keys = [...track.keys, { t: tt, pose: got.pose, face: got.face }].sort((a, b) => a.t - b.t);
  return { track: { ...track, keys }, index: keys.findIndex((k) => Math.abs(k.t - tt) < 1e-6) };
}

export function removeKey(track, i) {
  if (track.keys.length <= 1) return track;
  return { ...track, keys: track.keys.filter((_, j) => j !== i) };
}

export function moveKey(track, i, t) {
  const tt = Math.round(Math.max(0, Math.min(track.duration, t)) * 100) / 100;
  const keys = track.keys.map((k, j) => (j === i ? { ...k, t: tt } : k)).sort((a, b) => a.t - b.t);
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
  const moved = track.keys.map((k, j) => (set.has(j) ? { ...k, t: Math.round((k.t + d) * 1000) / 1000 } : k));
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
export function removeKeys(track, indices) {
  const set = new Set(indices);
  const keys = track.keys.filter((_, j) => !set.has(j));
  if (!keys.length) return track;
  return { ...track, keys };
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

export function setMeta(track, patch) {
  return { ...track, ...patch };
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
    .map((k) => ({ t: Math.max(0, Math.min(duration, +k.t || 0)), pose: k.pose || {}, face: k.face || {} }))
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
