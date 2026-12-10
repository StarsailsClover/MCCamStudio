/* 浏览器端 NBT 读取（DataView 版）+ zlib 解压（DecompressionStream） */

const T = { END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6, BYTE_ARRAY: 7, STRING: 8, LIST: 9, COMPOUND: 10, INT_ARRAY: 11, LONG_ARRAY: 12 };

class R {
  constructor(buf, pos = 0) { this.d = new DataView(buf); this.u = new Uint8Array(buf); this.buf = buf; this.p = pos; }
  u8() { return this.d.getUint8(this.p++); }
  i8() { return this.d.getInt8(this.p++); }
  i16() { const v = this.d.getInt16(this.p); this.p += 2; return v; }
  u16() { const v = this.d.getUint16(this.p); this.p += 2; return v; }
  i32() { const v = this.d.getInt32(this.p); this.p += 4; return v; }
  i64() { const v = this.d.getBigInt64(this.p); this.p += 8; return Number(v); }
  f32() { const v = this.d.getFloat32(this.p); this.p += 4; return v; }
  f64() { const v = this.d.getFloat64(this.p); this.p += 8; return v; }
  str() { const n = this.u16(); const s = new TextDecoder().decode(this.u.subarray(this.p, this.p + n)); this.p += n; return s; }
  bytes(n) { const v = this.u.subarray(this.p, this.p + n); this.p += n; return v; }
}

function readLongArray(r) {
  const n = r.i32(); const out = new BigInt64Array(n);
  for (let i = 0; i < n; i++) { out[i] = r.d.getBigInt64(r.p); r.p += 8; }
  return out;
}

function payload(r, t) {
  switch (t) {
    case T.BYTE: return r.i8();
    case T.SHORT: return r.i16();
    case T.INT: return r.i32();
    case T.LONG: return r.i64();
    case T.FLOAT: return r.f32();
    case T.DOUBLE: return r.f64();
    case T.BYTE_ARRAY: { const n = r.i32(); return r.bytes(n); }
    case T.STRING: return r.str();
    case T.LIST: { const et = r.u8(); const n = r.i32(); const a = []; for (let i = 0; i < n; i++) a.push(et === T.COMPOUND ? compound(r) : payload(r, et)); return a; }
    case T.COMPOUND: return compound(r);
    case T.INT_ARRAY: { const n = r.i32(); const a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = r.i32(); return a; }
    case T.LONG_ARRAY: return readLongArray(r);
    default: throw new Error('tag ' + t);
  }
}

function compound(r) {
  const o = {};
  for (;;) { const t = r.u8(); if (t === T.END) break; const k = r.str(); o[k] = payload(r, t); }
  return o;
}

export function parseNBT(buf) {
  const r = new R(buf, 0);
  const t = r.u8(); if (t !== T.COMPOUND) throw new Error('root ' + t);
  r.str();
  return compound(r);
}

export async function inflateZlib(bytes) {
  const ds = new DecompressionStream('deflate');
  const w = ds.writable.getWriter();
  w.write(bytes); w.close();
  const parts = []; const rd = ds.readable.getReader();
  let len = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); len += value.length; }
  const out = new Uint8Array(len); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out.buffer;
}

export function regionEntries(buf) {
  const d = new DataView(buf); const list = [];
  for (let i = 0; i < 1024; i++) {
    const off = (d.getUint8(i * 4) << 16) | (d.getUint8(i * 4 + 1) << 8) | d.getUint8(i * 4 + 2);
    const cnt = d.getUint8(i * 4 + 3);
    if (off || cnt) list.push({ i, cx: i % 32, cz: (i / 32) | 0, off });
  }
  return list;
}

export async function readChunk(buf, entry) {
  const d = new DataView(buf);
  const start = entry.off * 4096;
  const len = d.getUint32(start);
  const comp = d.getUint8(start + 4);
  const slice = new Uint8Array(buf, start + 5, len - 1);
  let raw;
  if (comp === 2) raw = await inflateZlib(slice);
  else if (comp === 1 || comp === 3) raw = slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
  else throw new Error('comp ' + comp);
  return parseNBT(raw);
}
