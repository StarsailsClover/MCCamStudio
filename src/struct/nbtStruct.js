/* 原版结构 NBT（26.4）→ 方块网格
 *
 * 26.4 的调色板条目是 { id, properties }，不是 1.20 之前的 { Name, Properties }，
 * 两种都认。结构本体是 gzip 包着的 NBT（jar 里直接 -p 出来的就是 gzip 字节）。
 * 网格用 Uint16 存调色板下标：0 = 空气，i+1 = palette[i]。
 */
//    GitHub@StarsailsClover
import { parseNBT } from '../world/nbt.js';

const AIR = /(^|:)(air|void_air|cave_air)$/;

async function gunzip(bytes) {
  const ds = new DecompressionStream('gzip');
  const w = ds.writable.getWriter();
  w.write(bytes); w.close();
  const parts = [];
  const rd = ds.readable.getReader();
  for (;;) {
    const r = await rd.read();
    if (r.done) break;
    parts.push(r.value);
  }
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/* ArrayBuffer | Uint8Array → { size, palette, blocks, dataVersion } */
export async function parseStructure(buf) {
  let bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzip(bytes);
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const d = parseNBT(ab);

  const size = (d.size || [0, 0, 0]).map(Number);
  const [sx, sy, sz] = size;
  const palette = (d.palette || []).map((e) => {
    const name = String(e.id ?? e.Name ?? 'minecraft:air');
    const props = e.properties ?? e.Properties ?? null;
    return { name: name.includes(':') ? name : 'minecraft:' + name, props };
  });

  const blocks = new Uint16Array(sx * sy * sz);
  for (const b of d.blocks || []) {
    const [x, y, z] = b.pos || [];
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) continue;
    blocks[(y * sz + z) * sx + x] = (b.state ?? 0) + 1;
  }

  /* 空气条目统一折成 0，省得后面每次判断 */
  for (let i = 0; i < palette.length; i++) {
    if (AIR.test(palette[i].name)) {
      for (let k = 0; k < blocks.length; k++) if (blocks[k] === i + 1) blocks[k] = 0;
    }
  }

  return { size, palette, blocks, dataVersion: Number(d.DataVersion ?? 0) };
}
