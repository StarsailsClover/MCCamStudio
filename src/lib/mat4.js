/* 4×4 矩阵（列主序）：透视 / 视 / 平移旋转缩放 / 绕枢轴刚体变换
 * 从 scene.js 抽出来，pose.js 与 scene.js 共用，避免循环依赖
 */
//    GitHub@StarsailsClover
export const mat = {
  ident: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),

  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  },

  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  },

  lookAt(eye, center, up) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const z = norm(sub(eye, center)), x = norm(cross(up, z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  },

  /* 平移 · Y 轴旋转 · 均匀缩放 */
  /* 缩放可以是标量或 [sx, sy, sz]：苦力怕膨胀在原版是各向异性的（x/z 1.4、y 1.1） */
  trs(t, yaw, s) {
    const c = Math.cos(yaw), n = Math.sin(yaw);
    const sx = Array.isArray(s) ? s[0] : s, sy = Array.isArray(s) ? s[1] : s, sz = Array.isArray(s) ? s[2] : s;
    return new Float32Array([c * sx, 0, -n * sz, 0, 0, sy, 0, 0, n * sx, 0, c * sz, 0, t[0], t[1], t[2], 1]);
  },

  /* 绕枢轴 (px,py,pz) 的 Z→Y→X 旋转，外加模型空间的绝对平移 t
   * M = T(pv + t) · Rz · Ry · Rx · T(-pv)
   * 平移取「绝对」而非「局部」，是为了让躯干上下浮动这类动作写起来直观；
   * 子骨通过层级累乘自然继承父骨位移。
   */
  pivotTrs(pv, rx = 0, ry = 0, rz = 0, t = [0, 0, 0]) {
    const c1 = Math.cos(rx), s1 = Math.sin(rx);
    const c2 = Math.cos(ry), s2 = Math.sin(ry);
    const c3 = Math.cos(rz), s3 = Math.sin(rz);
    const Rx = new Float32Array([1, 0, 0, 0, 0, c1, s1, 0, 0, -s1, c1, 0, 0, 0, 0, 1]);
    const Ry = new Float32Array([c2, 0, -s2, 0, 0, 1, 0, 0, s2, 0, c2, 0, 0, 0, 0, 1]);
    const Rz = new Float32Array([c3, s3, 0, 0, -s3, c3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const R = mat.mul(mat.mul(Rz, Ry), Rx);
    R[12] = pv[0] + t[0] - (R[0] * pv[0] + R[4] * pv[1] + R[8] * pv[2]);
    R[13] = pv[1] + t[1] - (R[1] * pv[0] + R[5] * pv[1] + R[9] * pv[2]);
    R[14] = pv[2] + t[2] - (R[2] * pv[0] + R[6] * pv[1] + R[10] * pv[2]);
    return R;
  },

  /* 旧签名：绕枢轴的 X/Y 小角度旋转（点头 / 转头），保留给既有调用点 */
  pivot(pv, rx, ry) {
    return mat.pivotTrs(pv, rx, ry, 0);
  },
};
