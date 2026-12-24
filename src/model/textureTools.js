/* ModelStudio B7 · 贴图工具纯逻辑（像素笔触/橡皮/油漆桶/吸管 + UV 矩形拖拽/缩放）
 * 不依赖 DOM：直接操作 { width, height, data: Uint8ClampedArray|number[] }（ImageData 同构），
 * 供 UI canvas 与 node 回归复用。UV 口径与 Blockbench v5.2.4 `js/uv/uv.js` 一致：
 * 拖矩形整体平移、拖边/角改对应端点，坐标按 texel 对齐并夹在 [0, uv_width] × [0, uv_height]。 */
//    GitHub@StarsailsClover

export function hexToRgba(hex, alpha = 255) {
  const s = String(hex || '').trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) {
    const [r, g, b] = m[1].split('').map((c) => parseInt(c + c, 16));
    return [r, g, b, alpha];
  }
  m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
  }
  return null;
}

export function rgbaToHex(rgba) {
  if (!rgba) return '#000000';
  const h = (v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0))).toString(16).padStart(2, '0');
  return `#${h(rgba[0] ?? rgba.r)}${h(rgba[1] ?? rgba.g)}${h(rgba[2] ?? rgba.b)}`;
}

const idxOf = (img, x, y) => (y * img.width + x) * 4;

function putRgba(data, i, rgba, erase) {
  if (erase) { data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = 0; return; }
  data[i] = rgba[0]; data[i + 1] = rgba[1]; data[i + 2] = rgba[2]; data[i + 3] = rgba[3] ?? 255;
}

export function paintPixel(img, x, y, rgba, { erase = false } = {}) {
  const px = Math.trunc(x), py = Math.trunc(y);
  if (!img || px < 0 || py < 0 || px >= img.width || py >= img.height) return false;
  if (!erase && !rgba) return false;
  putRgba(img.data, idxOf(img, px, py), rgba, erase);
  return true;
}

/* Bresenham 像素直线：指针快速拖动时补齐中间像素（Blockbench 草图画笔拖拽不丢点）。 */
export function paintLine(img, x0, y0, x1, y1, rgba, { erase = false } = {}) {
  if (!img || (!erase && !rgba)) return 0;
  let ax = Math.trunc(x0), ay = Math.trunc(y0), bx = Math.trunc(x1), by = Math.trunc(y1);
  const dx = Math.abs(bx - ax), sx = ax < bx ? 1 : -1;
  const dy = -Math.abs(by - ay), sy = ay < by ? 1 : -1;
  let err = dx + dy, count = 0;
  for (let guard = 0; guard < 100000; guard++) {
    if (paintPixel(img, ax, ay, rgba, { erase })) count++;
    if (ax === bx && ay === by) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; ax += sx; }
    if (e2 <= dx) { err += dx; ay += sy; }
  }
  return count;
}

function samePixel(data, i, target) {
  return data[i] === target[0] && data[i + 1] === target[1] && data[i + 2] === target[2] && data[i + 3] === target[3];
}

/* 油漆桶：4 邻接、精确 RGBA 匹配的连通区域填充（Blockbench fill_tool 的 Color Connected 语义）。
 * erase=true 时把连通区域清成透明。返回改变的像素数。 */
export function floodFill(img, x, y, rgba, { erase = false } = {}) {
  if (!img || (!erase && !rgba)) return 0;
  const w = img.width, h = img.height, px = Math.trunc(x), py = Math.trunc(y);
  if (px < 0 || py < 0 || px >= w || py >= h) return 0;
  const data = img.data;
  const start = idxOf(img, px, py);
  const target = [data[start], data[start + 1], data[start + 2], data[start + 3]];
  const replacement = erase ? [0, 0, 0, 0] : [rgba[0], rgba[1], rgba[2], rgba[3] ?? 255];
  if (target[0] === replacement[0] && target[1] === replacement[1] && target[2] === replacement[2] && target[3] === replacement[3]) return 0;
  const seen = new Uint8Array(w * h);
  const stack = [px + py * w];
  seen[px + py * w] = 1;
  let count = 0;
  while (stack.length) {
    const p = stack.pop();
    const cx = p % w, cy = (p - cx) / w;
    const i = p * 4;
    if (!samePixel(data, i, target)) continue;
    putRgba(data, i, replacement, false);
    count++;
    const push = (nx, ny) => {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
      const np = nx + ny * w;
      if (seen[np]) return;
      seen[np] = 1;
      if (samePixel(data, np * 4, target)) stack.push(np);
    };
    push(cx - 1, cy); push(cx + 1, cy); push(cx, cy - 1); push(cx, cy + 1);
  }
  return count;
}

export function pickPixel(img, x, y) {
  const px = Math.trunc(x), py = Math.trunc(y);
  if (!img || px < 0 || py < 0 || px >= img.width || py >= img.height) return null;
  const i = idxOf(img, px, py), d = img.data;
  return { r: d[i], g: d[i + 1], b: d[i + 2], a: d[i + 3] };
}

export function normalizeUVRect(uv) {
  const a = Array.isArray(uv) ? uv.map((v) => Number(v) || 0) : [0, 0, 0, 0];
  const [u0, v0, u1, v1] = [a[0], a[1], a[2] ?? a[0], a[3] ?? a[1]];
  return {
    u0, v0, u1, v1,
    minU: Math.min(u0, u1), maxU: Math.max(u0, u1),
    minV: Math.min(v0, v1), maxV: Math.max(v0, v1),
    width: Math.abs(u1 - u0), height: Math.abs(v1 - v0),
    invertedU: u0 > u1, invertedV: v0 > v1,
  };
}

/* 物理边/角 → 要改的端点下标：min 边改当前较小值所在的端点，max 边改较大值所在的端点（保持反转 UV 语义）。 */
export function uvHandleIndices(uv, edges = {}) {
  const r = normalizeUVRect(uv);
  let uIndex = null, vIndex = null;
  if (edges.u === 'min') uIndex = r.u0 <= r.u1 ? 0 : 1;
  else if (edges.u === 'max') uIndex = r.u0 > r.u1 ? 0 : 1;
  if (edges.v === 'min') vIndex = r.v0 <= r.v1 ? 0 : 1;
  else if (edges.v === 'max') vIndex = r.v0 > r.v1 ? 0 : 1;
  return { uIndex, vIndex };
}

const snapVal = (v, snap) => (snap > 0 ? Math.round(v / snap) * snap : v);
const clampVal = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const sameUv = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

/* 整体平移 UV 矩形：按 snap 取整并夹在 UV 域内（保持宽高，Blockbench move UV 的 clamped 行为）。 */
export function moveUVRect(uv, du, dv, { uvWidth = 16, uvHeight = 16, snap = 1, clamp = true } = {}) {
  const orig = [Number(uv[0]) || 0, Number(uv[1]) || 0, Number(uv[2]) || 0, Number(uv[3]) || 0];
  const r = normalizeUVRect(orig);
  let dx = snapVal(Number(du) || 0, snap), dy = snapVal(Number(dv) || 0, snap);
  if (clamp) {
    if (r.maxU - r.minU >= uvWidth) dx = snapVal(-r.minU, snap);
    else dx = clampVal(dx, -r.minU, uvWidth - r.maxU);
    if (r.maxV - r.minV >= uvHeight) dy = snapVal(-r.minV, snap);
    else dy = clampVal(dy, -r.minV, uvHeight - r.maxV);
  }
  const out = [orig[0] + dx, orig[1] + dy, orig[2] + dx, orig[3] + dy];
  return sameUv(out, orig) ? orig : out;
}

/* 拖角/边缩放：uIndex/vIndex 由 uvHandleIndices 在 pointerdown 时确定（0=端点(u0,v0)，1=端点(u2,v2)）。 */
export function resizeUVRect(uv, du, dv, { uIndex = null, vIndex = null, uvWidth = 16, uvHeight = 16, snap = 1, clamp = true } = {}) {
  const orig = [Number(uv[0]) || 0, Number(uv[1]) || 0, Number(uv[2]) || 0, Number(uv[3]) || 0];
  const out = orig.slice();
  if (uIndex === 0 || uIndex === 1) {
    const idx = uIndex === 0 ? 0 : 2;
    let v = snapVal(orig[idx] + (Number(du) || 0), snap);
    if (clamp) v = clampVal(v, 0, uvWidth);
    out[idx] = v;
  }
  if (vIndex === 0 || vIndex === 1) {
    const idx = vIndex === 0 ? 1 : 3;
    let v = snapVal(orig[idx] + (Number(dv) || 0), snap);
    if (clamp) v = clampVal(v, 0, uvHeight);
    out[idx] = v;
  }
  return sameUv(out, orig) ? orig : out;
}

/* 面板像素移动 → texel 位移（面板按 uv_width × uv_height 比例显示整个 UV 域）。 */
export function uvDeltaFromPixels(dxPx, dyPx, panelWidth, panelHeight, uvWidth, uvHeight) {
  return {
    du: (Number(dxPx) || 0) / Math.max(1, panelWidth) * uvWidth,
    dv: (Number(dyPx) || 0) / Math.max(1, panelHeight) * uvHeight,
  };
}
