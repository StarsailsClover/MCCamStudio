/* 摄影棚地面 —— 没载入世界时，角色不该悬在虚空里
 *
 * 一块地板 + 网格，中轴两条用强调色。外围 alpha 渐隐到 0，
 * 地平线就自然融进天空，看起来是一块「无限延伸」的地面而不是一个浮空的黑方块。
 * 顶点只有 pos3 + col4：这条「studio」管线刻意做成最懒的一条，
 * 以后画坐标轴、包围盒、IK 目标点都能直接塞进来。
 */
//    GitHub@StarsailsClover

const GROUND = [0.140, 0.152, 0.176];
const LINE = [0.205, 0.228, 0.276];
const AXIS = [0.420, 0.560, 0.930];

const HALF = 120;   /* 地板铺到多远 */
const F0 = 34;      /* 这个距离内完全不透明 */
const F1 = 112;     /* 到这个距离 alpha 归零 */

/** 方形半径：同心环和网格线都用同一个度量，边角才不会提前变淡 */
const cheb = (dx, dz) => Math.max(Math.abs(dx), Math.abs(dz));
const alphaAt = (d) => (d <= F0 ? 1 : Math.max(0, 1 - (d - F0) / (F1 - F0)));

const vtx = (out, x, y, z, c, a) => out.push(x, y, z, c[0], c[1], c[2], a);

/** 一节带渐变的细矩形：两端 alpha 不同，宽度 w，铺在 y 平面上 */
function seg(out, x0, z0, x1, z1, y, w, c, a0, a1) {
  const dx = x1 - x0, dz = z1 - z0;
  const l = Math.hypot(dx, dz) || 1;
  const nx = (-dz / l) * (w / 2), nz = (dx / l) * (w / 2);
  const A = [x0 + nx, z0 + nz], B = [x0 - nx, z0 - nz];
  const C = [x1 + nx, z1 + nz], D = [x1 - nx, z1 - nz];
  vtx(out, A[0], y, A[1], c, a0); vtx(out, B[0], y, B[1], c, a0); vtx(out, C[0], y, C[1], c, a1);
  vtx(out, B[0], y, B[1], c, a0); vtx(out, D[0], y, D[1], c, a1); vtx(out, C[0], y, C[1], c, a1);
}

/**
 * @param {number} cx 角色脚下的 x（网格对齐到整数格）
 * @param {number} cz 角色脚下的 z
 * @param {number} y  地面高度，取角色脚底
 * @param {{step?:number}} opt
 * @returns {Float32Array} pos3 + col4 的三角形列表
 */
export function buildStudio(cx, cz, y, { step = 1 } = {}) {
  const out = [];
  const x0 = Math.floor(cx - HALF), x1 = Math.ceil(cx + HALF);
  const z0 = Math.floor(cz - HALF), z1 = Math.ceil(cz + HALF);
  const gcx = (x0 + x1) / 2, gcz = (z0 + z1) / 2;

  /* 地板先抬 1 mm，网格再抬 3 mm：同一高度会 z-fighting，远处闪成一片麻点 */
  const gy = y - 0.001;
  const ly = y + 0.003;

  /* 地板按同心方环铺：每环四个梯形，外圈 alpha 更低。
   * 环与环共享同一圈角点，所以渐变沿着半径是连续的，不会看到一环一环的接缝。 */
  const rings = [0, 6, 14, 24, 34, 46, 58, 70, 82, 94, 106, 120];
  const span = (Math.max(HALF, Math.abs(x1 - gcx)) + 0.001) / rings[rings.length - 1] * 1.001;
  for (let i = 0; i < rings.length - 1; i++) {
    const ri = rings[i] * span, ro = rings[i + 1] * span;
    const ai = alphaAt(rings[i] * span), ao = alphaAt(rings[i + 1] * span);
    const inner = [
      [gcx - ri, gcz - ri], [gcx + ri, gcz - ri], [gcx + ri, gcz + ri], [gcx - ri, gcz + ri],
    ];
    const outer = [
      [gcx - ro, gcz - ro], [gcx + ro, gcz - ro], [gcx + ro, gcz + ro], [gcx - ro, gcz + ro],
    ];
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      const p = inner[k], q = inner[k2], r = outer[k2], s = outer[k];
      vtx(out, p[0], gy, p[1], GROUND, ai); vtx(out, q[0], gy, q[1], GROUND, ai); vtx(out, r[0], gy, r[1], GROUND, ao);
      vtx(out, p[0], gy, p[1], GROUND, ai); vtx(out, r[0], gy, r[1], GROUND, ao); vtx(out, s[0], gy, s[1], GROUND, ao);
    }
  }

  /* 一条网格线，按 8 段拆开好让 alpha 跟着距离走 */
  const lineAt = (ax, az, bx, bz, w) => {
    const N = 8;
    const axis = Math.abs(ax - bx) < 1e-6 ? Math.abs(ax) < 1e-6 : Math.abs(az) < 1e-6;
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N;
      const px = ax + (bx - ax) * t0, pz = az + (bz - az) * t0;
      const qx = ax + (bx - ax) * t1, qz = az + (bz - az) * t1;
      const a0 = alphaAt(cheb(px - cx, pz - cz));
      const a1 = alphaAt(cheb(qx - cx, qz - cz));
      if (a0 < 0.004 && a1 < 0.004) continue;
      seg(out, px, pz, qx, qz, ly, axis ? w * 1.7 : w, axis ? AXIS : LINE, a0, a1);
    }
  };

  /* 近处 1 格细网格，远处 8 格粗网格。全画 1 格的话远段每格不到 1 px，
   * 走样成一片跳动的麻点；只画细网格又会在 16 格外直接断掉，边界很假。 */
  const w = Math.max(0.015, step * 0.02);
  const fine = 16;
  for (let x = Math.ceil(x0); x <= x1; x += step) {
    if (Math.abs(x) > fine) continue;
    lineAt(x, z0, x, z1, w);
  }
  for (let z = Math.ceil(z0); z <= z1; z += step) {
    if (Math.abs(z) > fine) continue;
    lineAt(x0, z, x1, z, w);
  }
  const coarse = 8;
  for (let x = Math.ceil(x0 / coarse) * coarse; x <= x1; x += coarse) {
    if (Math.abs(x) <= fine) continue;
    lineAt(x, z0, x, z1, w * 1.5);
  }
  for (let z = Math.ceil(z0 / coarse) * coarse; z <= z1; z += coarse) {
    if (Math.abs(z) <= fine) continue;
    lineAt(x0, z, x1, z, w * 1.5);
  }

  return Float32Array.from(out);
}
