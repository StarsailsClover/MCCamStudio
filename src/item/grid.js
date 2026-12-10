/* TexelGrid：一个道具/方块 = w×h×d 个体素（1 体素 = 1 texel = 1/16 格）
 * color 存基色；over 只给「同一体素不同面不同色」的情况（草方块那种壳）留覆盖。
 */
//    GitHub@StarsailsClover

/* 面序：0 +X(east) 1 -X(west) 2 +Y(up) 3 -Y(down) 4 +Z(south) 5 -Z(north) */
export const FACE = [
  { n: [1, 0, 0], name: 'east', shade: 0.62 },
  { n: [-1, 0, 0], name: 'west', shade: 0.62 },
  { n: [0, 1, 0], name: 'up', shade: 1.0 },
  { n: [0, -1, 0], name: 'down', shade: 0.5 },
  { n: [0, 0, 1], name: 'south', shade: 0.8 },
  { n: [0, 0, -1], name: 'north', shade: 0.8 },
];
export const FACE_BY_NAME = Object.fromEntries(FACE.map((f, i) => [f.name, i]));

export class Grid {
  constructor(w, h, d) {
    this.w = w; this.h = h; this.d = d;
    this.color = new Uint8Array(w * h * d * 4);
    this.over = new Map();          // idx → Uint8Array(24)，每面 RGBA，a=0 表示用基色
  }

  idx(x, y, z) { return (z * this.h + y) * this.w + x; }
  inBounds(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < this.w && y < this.h && z < this.d; }

  alphaAt(x, y, z) {
    if (!this.inBounds(x, y, z)) return 0;
    return this.color[this.idx(x, y, z) * 4 + 3];
  }
  solid(x, y, z) { return this.alphaAt(x, y, z) > 0; }

  get(x, y, z) {
    if (!this.inBounds(x, y, z)) return null;
    const i = this.idx(x, y, z) * 4;
    const a = this.color[i + 3];
    return a ? [this.color[i], this.color[i + 1], this.color[i + 2], a] : null;
  }

  set(x, y, z, rgba) {
    if (!this.inBounds(x, y, z)) return false;
    const p = this.idx(x, y, z);
    this.color.set(rgba, p * 4);
    if (this.over.has(p)) this.over.delete(p);
    return true;
  }

  clear(x, y, z) {
    if (!this.inBounds(x, y, z)) return false;
    const p = this.idx(x, y, z);
    this.color.fill(0, p * 4, p * 4 + 4);
    this.over.delete(p);
    return true;
  }

  /* 给某个面单独上色（草方块壳用） */
  setFace(x, y, z, f, rgba) {
    if (!this.inBounds(x, y, z)) return false;
    const p = this.idx(x, y, z);
    if (!this.color[p * 4 + 3]) return false;
    let o = this.over.get(p);
    if (!o) { o = new Uint8Array(24); this.over.set(p, o); }
    o.set(rgba, f * 4);
    return true;
  }

  /* 抹掉某个面的单独上色，回到基色 */
  clearFace(x, y, z, f) {
    const p = this.idx(x, y, z);
    const o = this.over.get(p);
    if (!o) return false;
    o[f * 4 + 3] = 0;
    let any = false;
    for (let i = 3; i < 24; i += 4) if (o[i]) { any = true; break; }
    if (!any) this.over.delete(p);
    return true;
  }

  /* 面颜色：over 有就用，没有退回基色 */
  faceColor(x, y, z, f) {
    const p = this.idx(x, y, z);
    const o = this.over.get(p);
    if (o && o[f * 4 + 3]) return [o[f * 4], o[f * 4 + 1], o[f * 4 + 2], o[f * 4 + 3]];
    const i = p * 4;
    return [this.color[i], this.color[i + 1], this.color[i + 2], this.color[i + 3]];
  }

  count() {
    let n = 0;
    for (let i = 3; i < this.color.length; i += 4) if (this.color[i]) n++;
    return n;
  }

  clone() {
    const g = new Grid(this.w, this.h, this.d);
    g.color.set(this.color);
    for (const [k, v] of this.over) g.over.set(k, new Uint8Array(v));
    return g;
  }

  /* 在 z 之后插入一层（复制 z 层的内容），d+1 —— 这就是「加厚一格」 */
  insertLayer(z) {
    const g = new Grid(this.w, this.h, this.d + 1);
    const L = this.w * this.h * 4;
    const sub = (zi) => this.color.subarray(zi * L, (zi + 1) * L);
    for (let zi = 0; zi < this.d; zi++) g.color.set(sub(zi), (zi <= z ? zi : zi + 1) * L);
    g.color.set(sub(z), (z + 1) * L);
    for (const [p, o] of this.over) {
      const zi = Math.floor(p / (this.w * this.h));
      const rest = p % (this.w * this.h);
      g.over.set(((zi <= z ? zi : zi + 1) * this.w * this.h) + rest, new Uint8Array(o));
      if (zi === z) g.over.set(((z + 1) * this.w * this.h) + rest, new Uint8Array(o));
    }
    return g;
  }

  removeLayer(z) {
    if (this.d <= 1) return this;
    const g = new Grid(this.w, this.h, this.d - 1);
    const L = this.w * this.h;
    for (let zi = 0; zi < this.d; zi++) {
      if (zi === z) continue;
      const dst = zi > z ? zi - 1 : zi;
      g.color.set(this.color.subarray(zi * L * 4, (zi + 1) * L * 4), dst * L * 4);
    }
    for (const [p, o] of this.over) {
      const zi = Math.floor(p / L);
      if (zi === z) continue;
      g.over.set(((zi > z ? zi - 1 : zi) * L) + (p % L), new Uint8Array(o));
    }
    return g;
  }

  mirror(axis) {
    const g = new Grid(this.w, this.h, this.d);
    for (let z = 0; z < this.d; z++) for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (!this.solid(x, y, z)) continue;
      const nx = axis === 'x' ? this.w - 1 - x : x;
      const ny = axis === 'y' ? this.h - 1 - y : y;
      const nz = axis === 'z' ? this.d - 1 - z : z;
      g.set(nx, ny, nz, this.get(x, y, z));
      for (let f = 0; f < 6; f++) {
        const c = this.faceColor(x, y, z, f);
        if (this.over.has(this.idx(x, y, z))) {
          /* 镜像后法线取反：0↔1, 2↔3, 4↔5 */
          g.setFace(nx, ny, nz, f ^ 1, c);
        }
      }
    }
    return g;
  }

  toJSON() {
    return {
      w: this.w, h: this.h, d: this.d,
      px: b64encode(rle(this.color)),
      over: [...this.over].map(([p, o]) => [p, b64encode(o)]),
    };
  }

  static fromJSON(j) {
    const g = new Grid(j.w, j.h, j.d);
    g.color.set(unrle(b64decode(j.px), g.color.length));
    for (const [p, s] of j.over || []) g.over.set(p, b64decode(s));
    return g;
  }
}

/* 体素数组 → run-length（RGBA 四字节一起比），再 base64 */
function rle(bytes) {
  const out = [];
  const n = bytes.length / 4;
  let i = 0;
  while (i < n) {
    const r = bytes[i * 4], g = bytes[i * 4 + 1], b = bytes[i * 4 + 2], a = bytes[i * 4 + 3];
    let run = 1;
    while (i + run < n && bytes[(i + run) * 4] === r && bytes[(i + run) * 4 + 1] === g
      && bytes[(i + run) * 4 + 2] === b && bytes[(i + run) * 4 + 3] === a && run < 255) run++;
    out.push(run, r, g, b, a);
    i += run;
  }
  return new Uint8Array(out);
}

function unrle(bytes, len) {
  const out = new Uint8Array(len);
  let p = 0;
  for (let i = 0; i < bytes.length; i += 5) {
    const run = bytes[i];
    for (let k = 0; k < run && p < len; k++, p += 4) {
      out[p] = bytes[i + 1]; out[p + 1] = bytes[i + 2]; out[p + 2] = bytes[i + 3]; out[p + 3] = bytes[i + 4];
    }
  }
  return out;
}

export function b64encode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64decode(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
