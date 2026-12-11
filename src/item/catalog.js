/* 道具目录：items.json + 两张图集（道具 / 世界方块）
 * 只做「取色」——渲染端不需要纹理，体素颜色在建网格时已经烘进顶点。
 */
//    GitHub@StarsailsClover
import { fetchBlocks } from '../assets/decode.js';

export function loadImage(url) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('image ' + url));
    i.src = url;
  });
}

/* 画到 canvas 里取出像素，之后按 uv 直接采样 */
function pixels(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingEnabled = false;
  x.drawImage(img, 0, 0);
  return { data: x.getImageData(0, 0, c.width, c.height).data, W: c.width, H: c.height };
}

export class Sampler {
  constructor(itemAtlas, itemUv, worldAtlas, worldUv) {
    this.a = pixels(itemAtlas);
    this.au = itemUv;
    this.b = worldAtlas ? pixels(worldAtlas) : null;
    this.bu = worldUv || {};
    this.cache = new Map();
    this.raw = {};          // 运行时合成的贴图（花纹叠加等），不进图集
  }

  /* 运行时加载一张独立贴图（头颅等实体贴图不在图集里）。
   * 返回的是 Sampler 的内部键，faces.tex 直接用它即可。 */
  async addImage(name, url) {
    if (this.raw[name]) return name;
    const img = await loadImage(url);
    const p = pixels(img);
    this.raw[name] = { data: p.data, W: p.W, H: p.H, uv: [0, 0, 1, 1, p.W, p.H] };
    this.cache.delete(name);
    return name;
  }

  /* tex: 'item/apple' / 'block/stone'（不带命名空间） */
  /* 把 over 按 alpha 叠到 base 上，得到一张 16×16 的虚拟贴图。
   * 陶片花纹、旗帜图案都是这个形状：底图 + 半透明覆盖层。 */
  /* 把图集里的一块贴图裁成独立图像：纸片资产按整张图上传，省掉图集偏移换算 */
  crop(tex) {
    const s = this.get(tex);
    if (!s) return null;
    const [u0, v0, u1, v1] = s.uv;
    const w = s.uv[4] || 16, h = s.uv[5] || 16;
    const x0 = Math.round(u0 * s.W), y0 = Math.round(v0 * s.H);
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = ((y0 + y) * s.W + (x0 + x)) * 4;
        const j = (y * w + x) * 4;
        out[j] = s.data[i]; out[j + 1] = s.data[i + 1]; out[j + 2] = s.data[i + 2]; out[j + 3] = s.data[i + 3];
      }
    }
    return { W: w, H: h, data: out };
  }

  sizeOf(tex) {
    if (this.raw[tex]) return [this.raw[tex].W, this.raw[tex].H];
    /* Sampler 里图集 uv 分两张表（au 道具、bu 世界），别去读不存在的 this.uv */
    const u = (this.bu && this.bu[tex]) || (this.au && this.au[tex]);
    return u ? [u[4] || 16, u[5] || 16] : [16, 16];
  }

  compose(name, baseTex, overTex, tint) {
    if (this.raw[name]) return name;
    const b = this.get(baseTex), o = this.get(overTex);
    if (!b || !o) return null;
    /* 底图可以不是 16×16：旗帜布面是 20×40 的 UV 落在 64×64 上，
     * 叠加必须按底图真实尺寸来，否则图案会被压进左上角一小块。 */
    const W = b.uv[4] || 16, H = b.uv[5] || 16;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const cb = this.at(b, x + 0.5, y + 0.5), co = this.at(o, x + 0.5, y + 0.5);
        /* 原版的图案是白色蒙版，真正的颜色来自 NBT 里的染料色，所以蒙版本身要乘一次 tint。
         * 盔甲纹饰的 8 段材料调色板走 overlay()，不要塞进 compose()：这里没有 pal 参数。 */
        if (tint) { co[0] *= tint[0]; co[1] *= tint[1]; co[2] *= tint[2]; }
        const a = co[3] / 255;
        const i = (y * W + x) * 4;
        data[i] = cb[0] * (1 - a) + co[0] * a;
        data[i + 1] = cb[1] * (1 - a) + co[1] * a;
        data[i + 2] = cb[2] * (1 - a) + co[2] * a;
        data[i + 3] = Math.max(cb[3], co[3]);
      }
    }
    /* 侧面贴图是给「一整面」画的，四周留了透明圆角；贴到方块的四个独立侧面后，
     * 这些透明像素会在体素化时被丢掉，四个墙就互不相连（看起来像散架）。
     * 方块面不该有洞：透明像素用底图的主色补上。 */
    let ar = 0, ag = 0, ab = 0, n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 200) { ar += data[i]; ag += data[i + 1]; ab += data[i + 2]; n++; }
    }
    if (n) {
      ar /= n; ag /= n; ab /= n;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] >= 8) continue;
        data[i] = ar; data[i + 1] = ag; data[i + 2] = ab; data[i + 3] = 255;
      }
    }
    this.raw[name] = { data, W, H, uv: [0, 0, 1, 1, W, H] };
    return name;
  }

  /* 叠加层（不做「透明补洞」）：盔甲纹饰是灰阶蒙版，按材料色乘上去再盖到底图上。
   * compose() 会把全透明像素补成平均色（那是给方块墙面用的），物品图标必须保留透明边。 */
  overlay(name, baseTex, overTex, tint) {
    /* tint 可以是 [r,g,b]（乘色），也可以是 8 段调色板（trim_base 的灰阶梯子 → 材料色） */
    const pal = Array.isArray(tint) && Array.isArray(tint[0]) ? tint : null;
    const LEVELS = [224, 192, 160, 128, 96, 64, 32, 0];
    if (this.raw[name]) return name;
    const b = this.get(baseTex), o = this.get(overTex);
    if (!b || !o) return null;
    const W = b.uv[4] || 16, H = b.uv[5] || 16;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const cb = this.at(b, x + 0.5, y + 0.5), co = this.at(o, x + 0.5, y + 0.5);
        if (pal) {
          let bi = 0, bd = 1e9;
          for (let k = 0; k < 8; k++) { const d = Math.abs(co[0] - LEVELS[k]); if (d < bd) { bd = d; bi = k; } }
          co[0] = pal[bi][0] * 255; co[1] = pal[bi][1] * 255; co[2] = pal[bi][2] * 255;
        } else if (tint) { co[0] *= tint[0]; co[1] *= tint[1]; co[2] *= tint[2]; }
        const a = co[3] / 255;
        const i = (y * W + x) * 4;
        data[i] = cb[0] * (1 - a) + co[0] * a;
        data[i + 1] = cb[1] * (1 - a) + co[1] * a;
        data[i + 2] = cb[2] * (1 - a) + co[2] * a;
        data[i + 3] = Math.max(cb[3], co[3]);
      }
    }
    this.raw[name] = { data, W, H, uv: [0, 0, 1, 1, W, H] };
    return name;
  }

  get(tex) {
    if (this.cache.has(tex)) return this.cache.get(tex);
    if (this.raw[tex]) { this.cache.set(tex, this.raw[tex]); return this.raw[tex]; }
    let s = null;
    if (this.au[tex]) s = { ...this.a, uv: this.au[tex] };
    else if (this.b && this.bu[tex]) s = { ...this.b, uv: this.bu[tex] };
    this.cache.set(tex, s);
    return s;
  }

  /* 贴图空间 (0..16) 上的一点 → RGBA；u/v 是 0..16 的连续坐标 */
  at(s, u, v) {
    const [u0, v0, u1, v1] = s.uv;
    const tw = s.uv[4] || 16, th = s.uv[5] || 16;
    const x = Math.min(s.W - 1, Math.max(0, Math.floor((u0 + (u / tw) * (u1 - u0)) * s.W)));
    const y = Math.min(s.H - 1, Math.max(0, Math.floor((v0 + (v / th) * (v1 - v0)) * s.H)));
    const i = (y * s.W + x) * 4;
    return [s.data[i], s.data[i + 1], s.data[i + 2], s.data[i + 3]];
  }

  /* 第 (tx,ty) 个 texel 的颜色；tw/th 是该贴图的 texel 数 */
  texel(s, tx, ty, tw, th) {
    return this.at(s, ((tx + 0.5) / tw) * 16, ((ty + 0.5) / th) * 16);
  }
}

export async function loadCatalog(base = '') {
  const [cat, atlas, worldBlocks, worldAtlas] = await Promise.all([
    fetch(`${base}item/items.json`).then((r) => r.json()),
    loadImage(`${base}item/atlas.png`),
    fetchBlocks(`${base}world/blocks.min.json`),
    loadImage(`${base}world/atlas.png`),
  ]);
  const sampler = new Sampler(atlas, cat.uv, worldAtlas, worldBlocks.uv);
  return { ...cat, blocks: worldBlocks.blocks, uv: worldBlocks.uv || {}, sampler };
}

/* 目录里能编辑的类别（其余灰掉） */
export const EDITABLE = new Set(['generated', 'handheld', 'block']);
export const KIND_LABEL = {
  generated: '平板',
  handheld: '手持',
  block: '方块',
  select: 'select',
  special: '实体',
  composite: '合成',
  condition: '条件',
  range_dispatch: '范围',
  other: '其他',
  'block-unresolved': '未解析',
};
