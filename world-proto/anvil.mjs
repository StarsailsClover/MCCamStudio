/* Anvil (.mca) + NBT 解析：Node 与浏览器共用
 * 浏览器：inflate 用 DecompressionStream('deflate')；Node：zlib.inflateSync
 * 这里只实现渲染需要的 tag，其余原样跳过。 */

export const SECTOR = 4096;

/* ---------- NBT ---------- */
const T = { END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6, BYTE_ARRAY: 7, STRING: 8, LIST: 9, COMPOUND: 10, INT_ARRAY: 11, LONG_ARRAY: 12 };

class Reader {
  constructor(buf, pos = 0) { this.b = buf; this.p = pos; }
  u8() { return this.b[this.p++]; }
  i8() { const v = this.b.readInt8(this.p); this.p += 1; return v; }
  i16() { const v = this.b.readInt16BE(this.p); this.p += 2; return v; }
  u16() { const v = this.b.readUInt16BE(this.p); this.p += 2; return v; }
  i32() { const v = this.b.readInt32BE(this.p); this.p += 4; return v; }
  i64() { return Number(this.b.readBigInt64BE(this.p += 8, this.p - 8)); }
  f32() { const v = this.b.readFloatBE(this.p); this.p += 4; return v; }
  f64() { const v = this.b.readDoubleBE(this.p); this.p += 8; return v; }
  str() { const n = this.u16(); const s = this.b.toString('utf8', this.p, this.p + n); this.p += n; return s; }
  bytes(n) { const v = this.b.subarray(this.p, this.p + n); this.p += n; return v; }
}

function readPayload(r, type) {
  switch (type) {
    case T.BYTE: return r.i8();
    case T.SHORT: return r.i16();
    case T.INT: return r.i32();
    case T.LONG: return r.i64();
    case T.FLOAT: return r.f32();
    case T.DOUBLE: return r.f64();
    case T.BYTE_ARRAY: { const n = r.i32(); return r.bytes(n); }
    case T.STRING: return r.str();
    case T.LIST: {
      const et = r.u8(); const n = r.i32(); const out = [];
      for (let i = 0; i < n; i++) out.push(et === T.COMPOUND ? readCompound(r) : readPayload(r, et));
      return out;
    }
    case T.COMPOUND: return readCompound(r);
    case T.INT_ARRAY: { const n = r.i32(); const out = new Int32Array(n); for (let i = 0; i < n; i++) out[i] = r.i32(); return out; }
    case T.LONG_ARRAY: return readLongArray(r);
    default: throw new Error('bad tag ' + type);
  }
}

function readCompound(r) {
  const out = {};
  for (;;) {
    const t = r.u8();
    if (t === T.END) break;
    const name = r.str();
    out[name] = readPayload(r, t);
  }
  return out;
}

/* LONG_ARRAY 单独写一版（上面那个三元表达式不好读） */
function readLongArray(r) {
  const n = r.i32();
  const out = new BigInt64Array(n);
  for (let i = 0; i < n; i++) { out[i] = r.b.readBigInt64BE(r.p); r.p += 8; }
  return out;
}

export function parseNBT(buf, pos = 0) {
  const r = new Reader(buf, pos);
  const type = r.u8();
  if (type !== T.COMPOUND) throw new Error('root not compound: ' + type);
  r.str();                       // root name，通常是空串
  const value = readPayload(r, T.COMPOUND);
  return { value, end: r.p };
}

/* ---------- 区域文件 ---------- */
export function regionInfo(buf) {
  const locations = [];
  for (let i = 0; i < 1024; i++) {
    const off = buf.readUIntBE(i * 4, 3), cnt = buf[i * 4 + 3];
    if (off || cnt) locations.push({ i, cx: i % 32, cz: (i / 32) | 0, off, cnt });
  }
  return locations;
}

export async function readChunk(buf, entry, inflate) {
  const start = entry.off * SECTOR;
  const len = buf.readUInt32BE(start);
  const comp = buf[start + 4];
  const data = buf.subarray(start + 5, start + 4 + len);
  let raw;
  if (comp === 1) raw = data;                        // gzip
  else if (comp === 2) raw = await inflate(data);     // zlib
  else if (comp === 3) raw = data;                    // 未压缩
  else throw new Error('compression ' + comp);
  return parseNBT(Buffer.from(raw)).value;
}

/* ---------- block_states 解包 ---------- */
export function unpackPalette(longs, bits, count) {
  const out = new Uint16Array(count);
  const perLong = Math.floor(64 / bits);
  const mask = (1n << BigInt(bits)) - 1n;
  for (let i = 0; i < count; i++) {
    const li = Math.floor(i / perLong), sh = BigInt((i % perLong) * bits);
    out[i] = Number((longs[li] >> sh) & mask);
  }
  return out;
}
