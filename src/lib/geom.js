/* 实体几何构建：盒子 / 管道 / 圆盘，输出 [x,y,z, nx,ny,nz, r,g,b] */
const norm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

export class MeshBuilder {
  constructor() { this.d = []; }

  vtx(p, n, c) { this.d.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2]); }

  tri(a, b, c, n, col) {
    const nn = n || norm(cross(sub(b, a), sub(c, a)));
    this.vtx(a, nn, col); this.vtx(b, nn, col); this.vtx(c, nn, col);
  }

  /* 平面四边形，逆序不影响（关闭了剔除），法线按参数给 */
  quad(a, b, c, d, n, col) {
    this.tri(a, b, c, n, col);
    this.tri(a, c, d, n, col);
  }

  box(cx, cy, cz, sx, sy, sz, col, shade = 1) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2;
    const y0 = cy - sy / 2, y1 = cy + sy / 2;
    const z0 = cz - sz / 2, z1 = cz + sz / 2;
    const C = (k) => [col[0] * k, col[1] * k, col[2] * k];
    const P = (x, y, z) => [x, y, z];
    this.quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), [0, 1, 0], C(1.0 * shade));
    this.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y0, z0), P(x0, y0, z0), [0, -1, 0], C(0.55 * shade));
    this.quad(P(x0, y1, z1), P(x1, y1, z1), P(x1, y0, z1), P(x0, y0, z1), [0, 0, 1], C(0.95 * shade));
    this.quad(P(x1, y1, z0), P(x0, y1, z0), P(x0, y0, z0), P(x1, y0, z0), [0, 0, -1], C(0.75 * shade));
    this.quad(P(x1, y1, z1), P(x1, y1, z0), P(x1, y0, z0), P(x1, y0, z1), [1, 0, 0], C(0.85 * shade));
    this.quad(P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z1), P(x0, y0, z0), [-1, 0, 0], C(0.7 * shade));
  }

  /* 沿折线扫出的管道，法线按径向平滑 */
  tube(pts, radius, sides, col, taper = 1) {
    if (pts.length < 2) return;
    const rings = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const t = norm(sub(next, prev));
      let up = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const u = norm(cross(t, up));
      const v = norm(cross(t, u));
//  GitHub@StarsailsClover
      const r = radius * (1 - (1 - taper) * (i / (pts.length - 1)));
      const ring = [];
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const dir = add(mul(u, Math.cos(a)), mul(v, Math.sin(a)));
        ring.push({ p: add(pts[i], mul(dir, r)), n: dir });
      }
      rings.push(ring);
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides;
        const a = rings[i][k], b = rings[i][k2], c = rings[i + 1][k2], d = rings[i + 1][k];
        this.vtx(a.p, a.n, col); this.vtx(b.p, b.n, col); this.vtx(c.p, c.n, col);
        this.vtx(a.p, a.n, col); this.vtx(c.p, c.n, col); this.vtx(d.p, d.n, col);
      }
    }
  }

  /* 朝 +Z 的圆盘（虹膜 / 角膜） */
  disc(cx, cy, cz, r, sides, col, z = 1) {
    const n = [0, 0, z];
//  GitHub@StarsailsClover
    const c = [cx, cy, cz];
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * Math.PI * 2, a1 = ((k + 1) / sides) * Math.PI * 2;
      this.vtx(c, n, col);
      this.vtx([cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, cz], n, col);
      this.vtx([cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cz], n, col);
    }
  }

  build() { return new Float32Array(this.d); }
}
