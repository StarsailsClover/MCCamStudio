/* 告示牌文字：把 SignRenderer 的文字平面搬进世界。
 *
 * 这里不新建材质：世界顶点格式的 uv=(-1,-1) 就是「纯色 + tint」，所以把
 * 26.4 字体光栅化后的像素按水平连续段拆成四边形，文字颜色走 tint。这样
 * 不需要给图集塞动态字纹理，也不会和方块图集的生命周期打架。
 *
 * 字体/字号/行高沿用 ItemStudio 的 signTextPixels：位图拉丁 8px、Unifont
 * 中日韩 11px；立牌/墙挂 90×10，悬挂牌 60×9，偏移量来自 SignRenderer。
 */
//    GitHub@StarsailsClover
import { BANNER_DYE, signTextPixels } from '../shared/signText.js';
import { spinFaces, SPIN } from '../assets/blocks.js';

/* 缓存：同一块牌的文字/颜色不变时，不重复跑 canvas 光栅化 */
const cache = new Map();
const cacheKey = (txt, color, glow, W, LH) => `${W}|${LH}|${color}|${glow ? 1 : 0}|${txt}`;
const cachedPixels = (txt, color, glow, W, LH) => {
  const key = cacheKey(txt, color, glow, W, LH);
  let p = cache.get(key);
  if (!p) {
    p = signTextPixels(txt, BANNER_DYE[color] || BANNER_DYE.black, glow, W, LH);
    cache.set(key, p);
    if (cache.size > 64) cache.delete(cache.keys().next().value);
  }
  return p;
};

function rotateDeg(faces, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return faces.map((f) => ({
    ...f,
    corners: f.corners.map(([x, y, z]) => {
      const X = x - 8, Z = z - 8;
      return [X * c - Z * s + 8, y, X * s + Z * c + 8];
    }),
  }));
}

const pushQuad = (out, corners, light, rgb, alpha) => out.push({ corners, light, rgb, alpha });

/* 一行像素 → 连续不透明段；文字颜色一致，段内 alpha 取最大值。 */
function pushSide(out, px, K, cy, cz, light, rgb, back) {
  const W = px.W, H = px.H;
  const wk = W * K, hk = H * K;
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      let a = px.data[(y * W + x) * 4 + 3];
      if (a < 10) { x++; continue; }
      const x0 = x;
      let maxA = a;
      while (x < W && px.data[(y * W + x) * 4 + 3] >= 10) {
        maxA = Math.max(maxA, px.data[(y * W + x) * 4 + 3]);
        x++;
      }
      const x1 = x;
      const X0 = 8 - wk / 2 + x0 * K;
      const X1 = 8 - wk / 2 + x1 * K;
      const Y0 = cy + hk / 2 - y * K;
      const Y1 = cy + hk / 2 - (y + 1) * K;
      /* front 朝 +Z（逆时针），back 反绕，朝向 -Z */
      const corners = back
        ? [[X0, Y0, cz], [X1, Y0, cz], [X1, Y1, cz], [X0, Y1, cz]]
        : [[X0, Y1, cz], [X1, Y1, cz], [X1, Y0, cz], [X0, Y0, cz]];
      pushQuad(out, corners, light, rgb, maxA / 255);
      /* 地形面是单面剔除的；文字平面很薄，正反绕各放一份，视角从哪边都不会整块消失。 */
      pushQuad(out, [corners[0], corners[3], corners[2], corners[1]], light, rgb, maxA / 255);
    }
  }
}

/* 返回一组世界空间四边形；调用方负责平移。 */
export function buildSignTextFaces({ name, props = {}, be, light = 15 * 16 }) {
  if (!be || (!be.front?.lines?.some(Boolean) && !be.back?.lines?.some(Boolean))) return [];
  const hang = /_hanging_sign$/.test(name || '');
  const wall = /_wall_sign$/.test(name || '') || /_wall_hanging_sign$/.test(name || '');
  const W = hang ? 60 : 90;
  const LH = hang ? 9 : 10;
  const K = hang ? 0.225 : 1 / 6;
  const cy = hang ? 4.88 : wall ? 8.333 : 13.333;
  const czF = hang ? 9.168 : wall ? 1.747 : 8.747;
  const czB = hang ? 6.832 : wall ? 0.253 : 7.253;
  const out = [];
  for (const [tag, face, cz] of [['front', be.front, czF], ['back', be.back, czB]]) {
    if (!face?.lines?.some(Boolean)) continue;
    /* glow 只提升自发光；canvas 的 shadowBlur 会把 8px 字放大成白块，世界端不用它。 */
    const px = cachedPixels(face.lines.join('\n'), face.color || 'black', false, W, LH);
    const rgbHex = BANNER_DYE[face.color] || BANNER_DYE.black;
    const rgb = [(rgbHex >> 16) & 255, (rgbHex >> 8) & 255, rgbHex & 255].map((v) => v / 255);
    const lit = face.glowing ? 1000 : light;
    pushSide(out, px, K, cy, cz, lit, rgb, tag === 'back');
  }
  let faces = out;
  /* 先处理悬挂牌的 22.5° 档，再处理墙挂朝向；和 ItemStudio 同一顺序。 */
  const rot = Number(props.rotation || 0);
  if (hang && rot) faces = rotateDeg(faces, rot * 22.5);
  if (wall) faces = spinFaces(faces, SPIN[props.facing] || 0);
  return faces;
}

/* 直接给 scene 用：已平移到世界坐标的纯色顶点。 */
export function buildSignTextVertices({ name, props, be, x, y, z, light }) {
  const faces = buildSignTextFaces({ name, props, be, light });
  const out = [];
  for (const f of faces) {
    /* 局部坐标是 texel（0..16），世界坐标是方块；整组除以 16 再平移。 */
    const c = f.corners.map(([cx, cy, cz]) => [cx / 16 + x, cy / 16 + y, cz / 16 + z]);
    for (const k of [0, 1, 2, 0, 2, 3]) {
      out.push(c[k][0], c[k][1], c[k][2], -1, -1, 1, f.alpha, f.rgb[0], f.rgb[1], f.rgb[2], f.light);
    }
  }
  return out;
}
