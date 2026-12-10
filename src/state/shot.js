/* 镜头：一条极简的关键帧轨道
 * 只有 4 条通道（相机方位 / 俯仰 / 距离、角色朝向），每条是一串 {f, v}。
 * 插值和 Blender 默认的贝塞尔曲线一个意思（smoothstep），时间轴上的菱形就是这些点。
 */
export const CHANNELS = [
  { id: 'az', group: 'Camera', label: '方位', min: -3.3, max: 3.3, step: 0.01, digits: 2, color: '#7fa8e8' },
  { id: 'el', group: 'Camera', label: '俯仰', min: -0.25, max: 1.25, step: 0.005, digits: 2, color: '#7dc9a4' },
  { id: 'dist', group: 'Camera', label: '距离', min: 1.5, max: 60, step: 0.05, digits: 1, color: '#e0b25f' },
  { id: 'yaw', group: 'Character', label: '朝向', min: -3.2, max: 3.2, step: 0.01, digits: 2, color: '#cf8fd0' },
];

export const GROUPS = ['Camera', 'Character'];

export const FPS = 30;

export const EASINGS = { smooth: '平滑', linear: '线性', hold: '恒定' };

export function initialShot() {
  return {
    range: [0, 180],
    easings: { az: 'smooth', el: 'smooth', dist: 'smooth', yaw: 'smooth' },
    keys: {
      az: [{ f: 0, v: 0.55 }, { f: 180, v: 1.75 }],
      el: [{ f: 0, v: 0.32 }, { f: 180, v: 0.16 }],
      dist: [{ f: 0, v: 11.5 }, { f: 180, v: 6.8 }],
      yaw: [{ f: 0, v: 0.45 }, { f: 180, v: 3.6 }],
    },
  };
}

const EASE = {
  smooth: (t) => t * t * (3 - 2 * t),
  linear: (t) => t,
  hold: () => 0,
};

export function evalTrack(keys, f, mode = 'smooth') {
  if (!keys.length) return 0;
  if (f <= keys[0].f) return keys[0].v;
  const last = keys[keys.length - 1];
  if (f >= last.f) return last.v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (f >= a.f && f <= b.f) {
      const t = b.f === a.f ? 0 : (f - a.f) / (b.f - a.f);
      return a.v + (b.v - a.v) * (EASE[mode] || EASE.smooth)(t);
    }
  }
  return last.v;
}

export function evalShot(shot, f) {
  const out = {};
  for (const c of CHANNELS) out[c.id] = evalTrack(shot.keys[c.id], f, shot.easings?.[c.id]);
  return out;
}

export function setKey(shot, ch, f, v) {
  const list = shot.keys[ch].filter((k) => Math.round(k.f) !== Math.round(f));
  list.push({ f: Math.round(f), v });
  list.sort((a, b) => a.f - b.f);
  return { ...shot, keys: { ...shot.keys, [ch]: list } };
}

export function removeKey(shot, ch, f) {
  const list = shot.keys[ch].filter((k) => Math.round(k.f) !== Math.round(f));
  return { ...shot, keys: { ...shot.keys, [ch]: list } };
}

/* 图编辑器里拖动一个点：帧和价值一起改，不能分两步（先改帧会把键名弄丢） */
export function editKey(shot, ch, from, to, v) {
  const list = shot.keys[ch]
    .filter((k) => Math.round(k.f) !== Math.round(from))
    .concat([{ f: Math.round(to), v }])
    .sort((a, b) => a.f - b.f);
  return { ...shot, keys: { ...shot.keys, [ch]: list } };
}

/* 一次搬一批键：先把所有旧帧摘掉，再统一插回去。
 * 逐个调用 editKey 会在「A→B 而 B 本来也有键」时把 B 的键吃掉，所以必须两段式。 */
export function moveKeys(shot, moves) {
  const keys = { ...shot.keys };
  for (const m of moves) keys[m.ch] = keys[m.ch].filter((k) => Math.round(k.f) !== Math.round(m.from));
  for (const m of moves) {
    const list = keys[m.ch].filter((k) => Math.round(k.f) !== Math.round(m.to));
    list.push({ f: Math.round(m.to), v: m.v });
    keys[m.ch] = list;
  }
  for (const ch of Object.keys(keys)) keys[ch].sort((a, b) => a.f - b.f);
  return { ...shot, keys };
}

export function hasKey(shot, ch, f) {
  return shot.keys[ch].some((k) => Math.round(k.f) === Math.round(f));
}

export function moveKey(shot, ch, from, to) {
  const list = shot.keys[ch].map((k) => (Math.round(k.f) === Math.round(from) ? { ...k, f: Math.round(to) } : k));
  list.sort((a, b) => a.f - b.f);
  return { ...shot, keys: { ...shot.keys, [ch]: list } };
}

export const shotSeconds = (shot) => (shot.range[1] - shot.range[0]) / FPS;
