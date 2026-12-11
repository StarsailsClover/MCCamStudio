/* 读 region → 展开 palette → 世界块数组 */
import { regionEntries, readChunk } from './nbt.js';

export async function loadRegion(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ' ' + res.status);
  const buf = await res.arrayBuffer();
  const entries = regionEntries(buf);
  const out = [];
  for (const e of entries) {
    try { out.push(await readChunk(buf, e)); } catch (err) { console.warn('skip chunk', e.cx, e.cz, err.message); }
  }
  return out;
}

export const SECTION = 4096;

export function paletteOf(section) {
  const bs = section.block_states;
  if (!bs) return null;
  const pal = bs.palette.map((p) => (typeof p === 'string' ? p : p.Name));
  /* 属性单独留一份：楼梯朝向、门上下半这些只存在于 palette 里，
   * 之前在入口就被压成名字，mesher 永远只能画默认形状。 */
  const props = bs.palette.map((p) => (typeof p === 'string' ? null : p.Properties || null));
  if (!bs.data) {
    // 单一块：palette 只有一项
    return { pal, props, ids: null, single: 0, nonAir: pal[0] === 'minecraft:air' ? 0 : SECTION };
  }
  const n = pal.length;
  const bits = Math.max(4, Math.ceil(Math.log2(Math.max(2, n))));
  const longs = bs.data;                    // BigInt64Array
  const per = Math.floor(64 / bits);
  const mask = (1n << BigInt(bits)) - 1n;
  const ids = new Uint16Array(SECTION);
  let nonAir = 0, airIdx = -1;
  for (let i = 0; i < pal.length; i++) if (pal[i] === 'minecraft:air') airIdx = i;
  for (let i = 0; i < SECTION; i++) {
    const li = (i / per) | 0, sh = BigInt((i % per) * bits);
    const v = Number((longs[li] >> sh) & mask);
    ids[i] = v;
    if (v !== airIdx) nonAir++;
  }
  return { pal, props, ids, single: -1, nonAir };
}

/* 群系：26.4 起每个 section 存 16×16×16（Strategy.createForBiomes 的 bitsPerAxis = 4），
 * 不再是老的 4×4×4。位宽 = ceillog2(palette)，1 项时没有 data。
 * 索引 (y<<4|z)<<4|x，与 Strategy.getIndex 一致。 */
export const BIO = 16 * 16 * 16;

export function biomeOfSection(section) {
  const b = section.biomes;
  if (!b) return null;
  const pal = (b.palette || []).map((p) => (typeof p === 'string' ? p : p.Name));
  if (!pal.length) return null;
  if (!b.data || pal.length === 1) return { pal, ids: null, single: 0 };
  const bits = Math.max(1, Math.ceil(Math.log2(Math.max(2, pal.length))));
  const longs = b.data;
  const per = Math.floor(64 / bits);
  const mask = (1n << BigInt(bits)) - 1n;
  const ids = new Uint8Array(BIO);
  for (let i = 0; i < BIO; i++) {
    const li = (i / per) | 0, sh = BigInt((i % per) * bits);
    ids[i] = Number((longs[li] >> sh) & mask);
  }
  return { pal, ids, single: -1 };
}
