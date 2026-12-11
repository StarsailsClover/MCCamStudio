/* 物品图标：把 items.json 的道具/方块画成小方块图，给快捷栏用。
 *
 * 道具是贴图（`kind:"sprite"`），方块是模型（`kind:"model"`，带 gui.rot 30/225）。
 * 这里不搭 GPU 管线：方块用三个平行四边形做等轴测投影，按面贴 16×16 原图，
 * 和原版 GUI 里那几个角度一致，缩放也照 `gui.scale` 走。
 */
//    GitHub@StarsailsClover

const MANIFEST_URL = 'items/items.json';
const TEX_BASE = 'items/tex/';
let manifestPromise = null;
const imgCache = new Map();
const iconCache = new Map();

function loadImage(url) {
  if (imgCache.has(url)) return imgCache.get(url);
  const p = new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('icon: ' + url));
    img.src = url;
  });
  imgCache.set(url, p);
  return p;
}

export function loadItemManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch(MANIFEST_URL).then((r) => {
      if (!r.ok) throw new Error('items.json HTTP ' + r.status);
      return r.json();
    });
  }
  return manifestPromise;
}

function pickTexs(entry) {
  const t = entry.texs || [];
  const top = t.find((x) => /_top$/.test(x)) || t[0];
  const front = t.find((x) => /_front$/.test(x)) || t.find((x) => /_side$/.test(x)) || t[0];
  const side = t.find((x) => /_side$/.test(x)) || t[0];
  return { top, front, side };
}

/* 平行四边形贴图：O + u·s + v·t（s,t ∈ [0,1]） */
function texturedQuad(ctx, img, O, U, V, shade = 0) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(O[0], O[1]);
  ctx.lineTo(O[0] + U[0], O[1] + U[1]);
  ctx.lineTo(O[0] + U[0] + V[0], O[1] + U[1] + V[1]);
  ctx.lineTo(O[0] + V[0], O[1] + V[1]);
  ctx.closePath();
  ctx.clip();
  ctx.transform(U[0] / w, U[1] / w, V[0] / h, V[1] / h, O[0], O[1]);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  if (shade > 0) {
    ctx.fillStyle = `rgba(0,0,0,${shade})`;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

function drawSprite(ctx, img, S) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const k = Math.min((S * 0.82) / w, (S * 0.82) / h);
  const dw = w * k, dh = h * k;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, (S - dw) / 2, (S - dh) / 2, dw, dh);
}

function drawCube(ctx, top, front, side, S) {
  const cx = S / 2;
  const halfW = S * 0.44;
  const halfH = S * 0.22;
  const topY = S * 0.06;
  const sideH = S * 0.46;
  const T = [cx, topY];
  const R = [cx + halfW, topY + halfH];
  const B = [cx, topY + halfH * 2];
  const L = [cx - halfW, topY + halfH];
  /* 顶面：O=L, U=T-L, V=B-T */
  texturedQuad(ctx, top, L, [T[0] - L[0], T[1] - L[1]], [B[0] - T[0], B[1] - T[1]], 0);
  /* 左面（侧面纹理）、右面（正面纹理） */
  texturedQuad(ctx, side, L, [B[0] - L[0], B[1] - L[1]], [0, sideH], 0.18);
  texturedQuad(ctx, front, B, [R[0] - B[0], R[1] - B[1]], [0, sideH], 0.08);
}

/* 拿到一张画好的图标 canvas（缓存）。失败时返回 null，由调用方画占位。 */
export async function itemIcon(id, size = 48) {
  if (!id) return null;
  const key = id + '@' + size;
  if (iconCache.has(key)) return iconCache.get(key);
  const promise = (async () => {
    const man = await loadItemManifest();
    const entry = man.items?.[id];
    if (!entry) return null;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    const tex = (p) => loadImage(TEX_BASE + p + '.png');
    if (entry.kind === 'sprite' || (entry.texs || []).length <= 1) {
      drawSprite(ctx, await tex((entry.texs || [])[0]), size);
    } else {
      const { top, front, side } = pickTexs(entry);
      const [a, b, c] = await Promise.all([tex(top), tex(front), tex(side)]);
      drawCube(ctx, a, b, c, size);
    }
    return cv;
  })().catch(() => null);
  iconCache.set(key, promise);
  return promise;
}

/* 给 DOM 用：把图标贴到一个 canvas 元素上 */
export async function paintIcon(canvas, id, size = 48) {
  if (!canvas) return;
  const src = await itemIcon(id, size);
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  if (src) ctx.drawImage(src, 0, 0, size, size);
}
