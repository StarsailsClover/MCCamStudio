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

export const EASINGS = { smooth: '平滑', linear: '线性', hold: '恒定', bezier: '贝塞尔' };

export function initialShot() {
  return {
    range: [0, 180],
    easings: { az: 'smooth', el: 'smooth', dist: 'smooth', yaw: 'smooth' },
    autoClamp: true,   /* 贝塞尔的自动切线：拖一侧把手，另一侧按切线跟着走 */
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

const cubic = (p0, p1, p2, p3, t) => {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
};

/* 贝塞尔段：控制点 = 端点的把手（没设就用段长的 1/3，等价于一条平直的缓动）。
 * 帧 → 参数 t 没有解析解，二分 24 次足够（曲线每 2px 采一个点，误差看不出来）。 */
/* 自动切线（Blender 的 auto-clamped）：斜率取前后邻键的差商；
 * 本键是局部极值时压成水平，否则曲线会在峰谷处冲出去再折回来。
 * 只给「没手动拖过」的那一侧用，拖过的把手永远优先。 */
export function autoHandle(keys, i, side) {
  const k = keys[i], prev = keys[i - 1], next = keys[i + 1];
  const gapIn = prev ? k.f - prev.f : 0;
  const gapOut = next ? next.f - k.f : 0;
  let slope = 0;
  if (prev && next) slope = (next.v - prev.v) / (next.f - prev.f);
  else if (next) slope = (next.v - k.v) / (next.f - k.f);
  else if (prev) slope = (k.v - prev.v) / (k.f - prev.f);
  const extreme = prev && next && (k.v - prev.v) * (next.v - k.v) <= 0;
  const m = extreme ? 0 : slope;
  const df = side === 'out' ? (gapOut || 10) / 3 : -(gapIn || 10) / 3;
  return { df, dv: m * df };
}

function bezierAt(a, b, f, ha, hb) {
  const x0 = a.f, y0 = a.v, x3 = b.f, y3 = b.v;
  const gap = x3 - x0;
  const hr = ha || { df: gap / 3, dv: 0 };
  const hl = hb || { df: -gap / 3, dv: 0 };
  const x1 = x0 + hr.df, y1 = y0 + hr.dv;
  const x2 = x3 + hl.df, y2 = y3 + hl.dv;
  let lo = 0, hi = 1, t = 0.5;
  for (let i = 0; i < 24; i++) {
    t = (lo + hi) / 2;
    if (cubic(x0, x1, x2, x3, t) < f) lo = t; else hi = t;
  }
  return cubic(y0, y1, y2, y3, t);
}

export function evalTrack(keys, f, mode = 'smooth', auto = false) {
  if (!keys.length) return 0;
  if (f <= keys[0].f) return keys[0].v;
  const last = keys[keys.length - 1];
  if (f >= last.f) return last.v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (f >= a.f && f <= b.f) {
      if (mode === 'bezier') {
        const ha = a.hr || (auto ? autoHandle(keys, i, 'out') : null);
        const hb = b.hl || (auto ? autoHandle(keys, i + 1, 'in') : null);
        return bezierAt(a, b, f, ha, hb);
      }
      const t = b.f === a.f ? 0 : (f - a.f) / (b.f - a.f);
      return a.v + (b.v - a.v) * (EASE[mode] || EASE.smooth)(t);
    }
  }
  return last.v;
}

export function evalShot(shot, f) {
  const out = {};
  for (const c of CHANNELS) out[c.id] = evalTrack(shot.keys[c.id], f, shot.easings?.[c.id], shot.autoClamp !== false);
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

/* 把手：'out' 是键右侧那个，'in' 是左侧那个；存的是相对键的帧/值偏移 */
export function setHandle(shot, ch, f, side, df, dv) {
  const list = shot.keys[ch].map((k) => (Math.round(k.f) === Math.round(f)
    ? { ...k, [side === 'out' ? 'hr' : 'hl']: { df, dv } }
    : k));
  return { ...shot, keys: { ...shot.keys, [ch]: list } };
}

/* 段控制点（没设把手时给默认值），UI 画把手线要用同一套 */
export function handlesOf(a, b) {
  const gap = Math.max(1, b.f - a.f);
  return {
    a: { x: a.f + (a.hr?.df ?? gap / 3), y: a.v + (a.hr?.dv ?? 0) },
    b: { x: b.f + (b.hl?.df ?? -gap / 3), y: b.v + (b.hl?.dv ?? 0) },
  };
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
