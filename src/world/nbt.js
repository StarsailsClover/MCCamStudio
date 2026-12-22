/* 浏览器 / node 通用 NBT 编解码（DataView 版）+ zlib 解压（DecompressionStream）
 *
 * 两套读法：
 *   parseNBT(buf) → 纯 JS 值（chunk / 区域文件 / 只读消费走它：数字不区分 byte/short/int/double）
 *   parseTAG(buf) → 带类型节点 {t, v}（LIST 额外带 e=元素类型；LONG 用 BigInt）
 *                   结构写回、编辑器保留方块实体 / 实体 nbt 原样往返时必须用它
 * 写：
 *   writeNBT(value, name) → Uint8Array（根是 compound；typed 节点原样写，纯 JS 值自动推断：
 *     整数→INT、小数→DOUBLE、bool→BYTE、Uint8Array→BYTE_ARRAY、Int32Array→INT_ARRAY、
 *     BigInt64Array→LONG_ARRAY、空数组→LIST(END)、对象→COMPOUND）
 *   tag.* 构造助手：要精确控制 byte/short/float/double/list 时用
 * 序列化口径与 Java NBT 一致：大端、TAG_String 用 u16 长度 + 修改版 UTF-8（这里直接用 UTF-8 编码，与原版 ASCII/常见中文名一致）
 */
//    GitHub@StarsailsClover

export const TAG = { END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6, BYTE_ARRAY: 7, STRING: 8, LIST: 9, COMPOUND: 10, INT_ARRAY: 11, LONG_ARRAY: 12 };

const ENC = new TextEncoder();
const DEC = new TextDecoder();

class R {
  constructor(buf, pos = 0) { this.d = new DataView(buf); this.u = new Uint8Array(buf); this.buf = buf; this.p = pos; }
  u8() { return this.d.getUint8(this.p++); }
  i8() { return this.d.getInt8(this.p++); }
  i16() { const v = this.d.getInt16(this.p); this.p += 2; return v; }
  u16() { const v = this.d.getUint16(this.p); this.p += 2; return v; }
  i32() { const v = this.d.getInt32(this.p); this.p += 4; return v; }
  i64() { const v = this.d.getBigInt64(this.p); this.p += 8; return Number(v); }
  i64b() { const v = this.d.getBigInt64(this.p); this.p += 8; return v; }
  f32() { const v = this.d.getFloat32(this.p); this.p += 4; return v; }
  f64() { const v = this.d.getFloat64(this.p); this.p += 8; return v; }
  str() { const n = this.u16(); const s = DEC.decode(this.u.subarray(this.p, this.p + n)); this.p += n; return s; }
  bytes(n) { const v = this.u.subarray(this.p, this.p + n); this.p += n; return v; }
}

/* ── 带类型读取 ── */

function tagPayload(r, t) {
  switch (t) {
    case TAG.BYTE: return { t, v: r.i8() };
    case TAG.SHORT: return { t, v: r.i16() };
    case TAG.INT: return { t, v: r.i32() };
    case TAG.LONG: return { t, v: r.i64b() };
    case TAG.FLOAT: return { t, v: r.f32() };
    case TAG.DOUBLE: return { t, v: r.f64() };
    case TAG.BYTE_ARRAY: { const n = r.i32(); return { t, v: r.bytes(n).slice() }; }
    case TAG.STRING: return { t, v: r.str() };
    case TAG.LIST: {
      const e = r.u8(); const n = r.i32(); const a = new Array(n);
      for (let i = 0; i < n; i++) a[i] = e === TAG.END ? { t: TAG.END, v: null } : tagPayload(r, e);
      return { t, e, v: a };
    }
    case TAG.COMPOUND: return { t, v: tagCompound(r) };
    case TAG.INT_ARRAY: { const n = r.i32(); const a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = r.i32(); return { t, v: a }; }
    case TAG.LONG_ARRAY: { const n = r.i32(); const a = new BigInt64Array(n); for (let i = 0; i < n; i++) a[i] = r.i64b(); return { t, v: a }; }
    default: throw new Error('tag ' + t);
  }
}

function tagCompound(r) {
  const o = {};
  for (;;) {
    const t = r.u8(); if (t === TAG.END) break;
    const k = r.str();
    o[k] = tagPayload(r, t);
  }
  return o;
}

/* 解析成带类型节点。返回 { name, value: compound 节点 } */
export function parseTAG(buf) {
  const r = new R(buf, 0);
  const t = r.u8(); if (t !== TAG.COMPOUND) throw new Error('root ' + t);
  const name = r.str();
  return { name, value: { t: TAG.COMPOUND, v: tagCompound(r) } };
}

/* typed → plain JS（与旧 parseNBT 输出完全一致：LONG→Number、BYTE_ARRAY→Uint8Array…） */
export function untag(n) {
  switch (n.t) {
    case TAG.BYTE: case TAG.SHORT: case TAG.INT: case TAG.FLOAT: case TAG.DOUBLE: case TAG.STRING: return n.v;
    case TAG.LONG: return Number(n.v);
    case TAG.BYTE_ARRAY: return Uint8Array.from(n.v);
    case TAG.INT_ARRAY: return Int32Array.from(n.v);
    case TAG.LONG_ARRAY: return BigInt64Array.from(n.v);
    case TAG.LIST: return n.v.map(untag);
    case TAG.COMPOUND: { const o = {}; for (const k of Object.keys(n.v)) o[k] = untag(n.v[k]); return o; }
    case TAG.END: return null;
    default: throw new Error('tag ' + n.t);
  }
}

export function parseNBT(buf) {
  return untag(parseTAG(buf).value);
}

/* ── 带类型写出 ── */

const isNode = (x) => x !== null && typeof x === 'object' && typeof x.t === 'number' && 'v' in x;

/* 纯 JS 值 → typed 节点（推断规则见文件头） */
export function asTag(x) {
  if (isNode(x)) return x;
  if (typeof x === 'boolean') return { t: TAG.BYTE, v: x ? 1 : 0 };
  if (typeof x === 'number') return Number.isInteger(x) && x >= -2147483648 && x <= 2147483647 ? { t: TAG.INT, v: x } : { t: TAG.DOUBLE, v: x };
  if (typeof x === 'bigint') return { t: TAG.LONG, v: x };
  if (typeof x === 'string') return { t: TAG.STRING, v: x };
  if (x instanceof Uint8Array) return { t: TAG.BYTE_ARRAY, v: x };
  if (x instanceof Int8Array) return { t: TAG.BYTE_ARRAY, v: new Uint8Array(x.buffer, x.byteOffset, x.byteLength) };
  if (x instanceof Int32Array) return { t: TAG.INT_ARRAY, v: x };
  if (x instanceof BigInt64Array) return { t: TAG.LONG_ARRAY, v: x };
  if (Array.isArray(x)) {
    const a = x.map(asTag);
    return { t: TAG.LIST, e: a.length ? a[0].t : TAG.END, v: a };
  }
  if (x && typeof x === 'object') {
    const v = {};
    for (const k of Object.keys(x)) v[k] = asTag(x[k]);
    return { t: TAG.COMPOUND, v };
  }
  throw new TypeError('nbt: 无法推断类型 ' + typeof x);
}

class W {
  constructor() { this.b = new Uint8Array(1024); this.p = 0; this._f = new DataView(new ArrayBuffer(8)); }
  need(n) {
    if (this.p + n <= this.b.length) return;
    let len = this.b.length * 2;
    while (len < this.p + n) len *= 2;
    const nb = new Uint8Array(len); nb.set(this.b.subarray(0, this.p)); this.b = nb;
  }
  u8(v) { this.need(1); this.b[this.p++] = v & 0xff; }
  u16(v) { this.need(2); this.b[this.p++] = (v >>> 8) & 0xff; this.b[this.p++] = v & 0xff; }
  i32(v) { v |= 0; this.need(4); this.b[this.p++] = (v >>> 24) & 0xff; this.b[this.p++] = (v >>> 16) & 0xff; this.b[this.p++] = (v >>> 8) & 0xff; this.b[this.p++] = v & 0xff; }
  i64(v) {
    let b; try { b = BigInt(v); } catch { b = 0n; }
    b = BigInt.asUintN(64, b); this.need(8);
    for (let i = 7; i >= 0; i--) this.b[this.p++] = Number((b >> BigInt(i * 8)) & 0xffn);
  }
  f32(v) { this._f.setFloat32(0, v); this.raw(4); }
  f64(v) { this._f.setFloat64(0, v); this.raw(8); }
  raw(n) { this.need(n); this.b.set(new Uint8Array(this._f.buffer, 0, n), this.p); this.p += n; }
  bytes(u) { this.need(u.length); this.b.set(u, this.p); this.p += u.length; }
  str(s) { const u = ENC.encode(String(s)); if (u.length > 65535) throw new Error('nbt: 字符串超过 65535 字节'); this.u16(u.length); this.bytes(u); }
  done() { return this.b.slice(0, this.p); }
}

function writePayload(w, node) {
  const n = asTag(node);
  const { t, v } = n;
  switch (t) {
    case TAG.BYTE: w.u8(v & 0xff); break;
    case TAG.SHORT: w.u16(v & 0xffff); break;
    case TAG.INT: w.i32(v); break;
    case TAG.LONG: w.i64(v); break;
    case TAG.FLOAT: w.f32(v); break;
    case TAG.DOUBLE: w.f64(v); break;
    case TAG.BYTE_ARRAY: w.i32(v.length); w.bytes(v instanceof Uint8Array ? v : Uint8Array.from(v)); break;
    case TAG.STRING: w.str(v); break;
    case TAG.LIST: {
      const items = v.map(asTag);
      let e = n.e;
      if (e === undefined) e = items.length ? items[0].t : TAG.END;
      if (e === TAG.END && items.length) throw new Error('nbt: 空类型 LIST 不能带元素');
      w.u8(e); w.i32(items.length);
      for (const it of items) {
        if (it.t !== e) throw new Error(`nbt: LIST 元素类型不一致（${it.t} ≠ ${e}）`);
        if (e !== TAG.END) writePayload(w, it);
      }
      break;
    }
    case TAG.COMPOUND: writeCompound(w, v); break;
    case TAG.INT_ARRAY: w.i32(v.length); for (let i = 0; i < v.length; i++) w.i32(v[i]); break;
    case TAG.LONG_ARRAY: w.i32(v.length); for (let i = 0; i < v.length; i++) w.i64(v[i]); break;
    default: throw new Error('nbt: 未知 tag ' + t);
  }
}

function writeCompound(w, map) {
  for (const k of Object.keys(map)) {
    const node = asTag(map[k]);
    w.u8(node.t); w.str(k); writePayload(w, node);
  }
  w.u8(TAG.END);
}

/* 写 NBT（未压缩）。根必须是 compound（typed 或纯 JS 对象都行） */
export function writeNBT(value, name = '') {
  const root = asTag(value);
  if (root.t !== TAG.COMPOUND) throw new Error('nbt: 根必须是 compound');
  const w = new W();
  w.u8(TAG.COMPOUND); w.str(name);
  writeCompound(w, root.v);
  return w.done();
}

/* typed 构造助手 */
export const tag = {
  byte: (v = 0) => ({ t: TAG.BYTE, v: Number(v) | 0 }),
  short: (v = 0) => ({ t: TAG.SHORT, v: Number(v) | 0 }),
  int: (v = 0) => ({ t: TAG.INT, v: Number(v) | 0 }),
  long: (v = 0) => ({ t: TAG.LONG, v: typeof v === 'bigint' ? v : typeof v === 'string' ? BigInt(v) : BigInt(Math.trunc(Number(v) || 0)) }),
  float: (v = 0) => ({ t: TAG.FLOAT, v: Number(v) }),
  double: (v = 0) => ({ t: TAG.DOUBLE, v: Number(v) }),
  string: (v = '') => ({ t: TAG.STRING, v: String(v) }),
  byteArray: (a = []) => ({ t: TAG.BYTE_ARRAY, v: a instanceof Uint8Array ? a : Uint8Array.from(a) }),
  intArray: (a = []) => ({ t: TAG.INT_ARRAY, v: a instanceof Int32Array ? a : Int32Array.from(a) }),
  longArray: (a = []) => ({ t: TAG.LONG_ARRAY, v: a instanceof BigInt64Array ? a : BigInt64Array.from(a.map((x) => BigInt(x))) }),
  list: (items = [], e) => {
    const a = items.map(asTag);
    return { t: TAG.LIST, e: e ?? (a.length ? a[0].t : TAG.END), v: a };
  },
  compound: (obj = {}) => {
    const v = {};
    for (const k of Object.keys(obj)) v[k] = asTag(obj[k]);
    return { t: TAG.COMPOUND, v };
  },
};

/* ── 原有：zlib / 区域文件（保持不动） ── */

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