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
  }

  /* tex: 'item/apple' / 'block/stone'（不带命名空间） */
  get(tex) {
    if (this.cache.has(tex)) return this.cache.get(tex);
    let s = null;
    if (this.au[tex]) s = { ...this.a, uv: this.au[tex] };
    else if (this.b && this.bu[tex]) s = { ...this.b, uv: this.bu[tex] };
    this.cache.set(tex, s);
    return s;
  }

  /* 贴图空间 (0..16) 上的一点 → RGBA；u/v 是 0..16 的连续坐标 */
  at(s, u, v) {
    const [u0, v0, u1, v1] = s.uv;
    const x = Math.min(s.W - 1, Math.max(0, Math.floor((u0 + (u / 16) * (u1 - u0)) * s.W)));
    const y = Math.min(s.H - 1, Math.max(0, Math.floor((v0 + (v / 16) * (v1 - v0)) * s.H)));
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
  return { ...cat, blocks: worldBlocks.blocks, sampler };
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
