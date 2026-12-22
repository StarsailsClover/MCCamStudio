/* StructDoc：结构编辑器的文档层（纯函数，node / 浏览器通用）
 *
 * 文档＝结构方块 .nbt 的内存形态：
 *   { format, version, size:[sx,sy,sz], palette:[{name,props}], blocks:Uint16Array(0=空气, i+1=palette[i]),
 *     blockEntities:Map<cellIndex, typedCompound>, entities:[typedCompound], dataVersion }
 * 原版结构 NBT（26.4）是 { DataVersion, size, palette:[{id,properties}], blocks:[{pos,state,nbt?}], entities:[...] }，
 * 方块实体（blocks[].nbt）和实体（entities[] 每项是 {nbt,pos,blockPos} 复合标签）必须带 NBT 类型原样带回，
 * 所以这里存的是 nbt.js 的 typed 节点；写回时 DataVersion 默认写 26.4 的 5141。
 *
 * 编辑口径：
 *   - 放置/删除/填充/替换都在 blocks 网格上做；格子里有方块实体时，改块会顺手清掉它（同值不动）
 *   - rotateY 顺时针 90°（俯视）：(x,y,z) → (sz-1-z, y, x)，新 size = [sz, sy, sx]，palette 的 props 跟着转
 *   - mirror('x'|'z') 翻 x / z 轴；实体的 pos / blockPos 同步变换
 *   - 调色板条目按 (name, props) 去重，属性键排序；空气条目不删，保持样本文档的可逆往返
 */
//    GitHub@StarsailsClover
import { TAG, parseTAG, untag, writeNBT, tag } from '../world/nbt.js';

export const STRUCT_FORMAT = 'mccs:struct@1';
export const STRUCT_VERSION = 1;
export const TARGET_DATA_VERSION = 5141;   // Minecraft 26.4
export const MAX_SIZE = 64;

const AIR = /(^|:)(air|void_air|cave_air)$/;
const DIRS = ['north', 'east', 'south', 'west'];

/* ── 小工具 ── */

export function normalizeName(name) {
  const s = String(name ?? 'minecraft:air');
  return s.includes(':') ? s : 'minecraft:' + s;
}

export function normProps(props) {
  if (!props) return null;
  const src = props instanceof Map ? Object.fromEntries(props) : props;
  const keys = Object.keys(src).sort();
  if (!keys.length) return null;
  const out = {};
  for (const k of keys) {
    if (src[k] === undefined || src[k] === null) continue;
    out[k] = String(src[k]);
  }
  return Object.keys(out).length ? out : null;
}

function sameProps(a, b) {
  if (!a || !b) return !a && !b;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}

function sizeOk(size) {
  if (!Array.isArray(size) || size.length !== 3) return false;
  for (const s of size) if (!Number.isInteger(s) || s < 1 || s > MAX_SIZE) return false;
  return true;
}

export function cellIndex(size, x, y, z) {
  return (y * size[2] + z) * size[0] + x;
}

export async function gunzipBytes(bytes) {
  const ds = new DecompressionStream('gzip');
  const w = ds.writable.getWriter();
  w.write(bytes); w.close();
  const parts = [];
  const rd = ds.readable.getReader();
  for (;;) { const r = await rd.read(); if (r.done) break; parts.push(r.value); }
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export async function gzipBytes(bytes) {
  const cs = new CompressionStream('gzip');
  const w = cs.writable.getWriter();
  w.write(bytes); w.close();
  const parts = [];
  const rd = cs.readable.getReader();
  for (;;) { const r = await rd.read(); if (r.done) break; parts.push(r.value); }
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function cloneTag(n) {
  switch (n.t) {
    case TAG.COMPOUND: { const v = {}; for (const k of Object.keys(n.v)) v[k] = cloneTag(n.v[k]); return { t: TAG.COMPOUND, v }; }
    case TAG.LIST: return { t: TAG.LIST, e: n.e, v: n.v.map(cloneTag) };
    case TAG.BYTE_ARRAY: return { t: TAG.BYTE_ARRAY, v: Uint8Array.from(n.v) };
    case TAG.INT_ARRAY: return { t: TAG.INT_ARRAY, v: Int32Array.from(n.v) };
    case TAG.LONG_ARRAY: return { t: TAG.LONG_ARRAY, v: BigInt64Array.from(n.v) };
    default: return { t: n.t, v: n.v };
  }
}

/* ── 文档工厂 ── */

export function createStructure(size) {
  if (!sizeOk(size)) throw new Error(`struct: 非法尺寸 ${JSON.stringify(size)}`);
  const [sx, sy, sz] = size;
  return {
    format: STRUCT_FORMAT, version: STRUCT_VERSION,
    size: [sx, sy, sz], palette: [], blocks: new Uint16Array(sx * sy * sz),
    blockEntities: new Map(), entities: [], dataVersion: TARGET_DATA_VERSION,
  };
}

/* 把旧接口产物（growTree / 老 parseStructure：没有 blockEntities / entities / format）补全成 StructDoc */
export function adoptStructure(raw) {
  if (!raw || !raw.size) throw new Error('struct: 缺少 size');
  if (!sizeOk(raw.size.map(Number))) throw new Error(`struct: 非法尺寸 ${JSON.stringify(raw.size)}`);
  const size = raw.size.map(Number);
  const doc = {
    format: STRUCT_FORMAT, version: STRUCT_VERSION,
    size,
    palette: (raw.palette || []).map((e) => ({ name: normalizeName(e.name), props: normProps(e.props) })),
    blocks: raw.blocks instanceof Uint16Array ? raw.blocks.slice() : Uint16Array.from(raw.blocks || []),
    blockEntities: raw.blockEntities instanceof Map ? new Map(raw.blockEntities) : new Map(),
    entities: Array.isArray(raw.entities) ? raw.entities : [],
    dataVersion: Number(raw.dataVersion ?? TARGET_DATA_VERSION) || TARGET_DATA_VERSION,
  };
  if (doc.blocks.length !== size[0] * size[1] * size[2]) throw new Error('struct: blocks 长度与 size 不符');
  return doc;
}

export function cloneStructure(doc) {
  return {
    format: doc.format || STRUCT_FORMAT, version: doc.version || STRUCT_VERSION,
    size: doc.size.slice(), palette: doc.palette.map((e) => ({ name: e.name, props: e.props ? { ...e.props } : null })),
    blocks: doc.blocks.slice(),
    blockEntities: new Map(doc.blockEntities || []),
    entities: (doc.entities || []).slice(),
    dataVersion: doc.dataVersion,
  };
}

/* ── 解析 / 序列化 ── */

/* gzip 或裸 NBT 字节 → StructDoc（async：gzip 走 DecompressionStream） */
export async function parseStructureDoc(input) {
  let bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzipBytes(bytes);
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const root = parseTAG(ab).value.v;

  const size = (root.size ? untag(root.size) : [0, 0, 0]).map(Number);
  if (!sizeOk(size)) throw new Error(`struct: 非法尺寸 ${JSON.stringify(size)}`);
  const [sx, sy, sz] = size;

  const palPlain = root.palette ? untag(root.palette) : [];
  const palette = palPlain.map((e) => ({
    name: normalizeName(e.id ?? e.Name ?? 'minecraft:air'),
    props: normProps(e.properties ?? e.Properties ?? null),
  }));

  /* state → grid 值：空气折 0，其余 i+1（与 palette 原下标保持对应） */
  const stateMap = new Int32Array(palette.length);
  for (let i = 0; i < palette.length; i++) stateMap[i] = AIR.test(palette[i].name) ? 0 : i + 1;

  const blocks = new Uint16Array(sx * sy * sz);
  const blockEntities = new Map();
  const list = root.blocks?.t === TAG.LIST ? root.blocks.v : [];
  for (const el of list) {
    if (!el || el.t !== TAG.COMPOUND) continue;
    const e = el.v;
    const pos = e.pos ? untag(e.pos) : null;
    if (!pos || pos.length !== 3) continue;
    const [x, y, z] = pos.map(Number);
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) continue;
    const state = e.state ? Number(e.state.v) : 0;
    if (state < 0 || state >= palette.length) continue;
    const idx = cellIndex(size, x, y, z);
    blocks[idx] = stateMap[state];
    if (e.nbt && e.nbt.t === TAG.COMPOUND) blockEntities.set(idx, e.nbt);
    else blockEntities.delete(idx);
  }

  const entities = (root.entities?.t === TAG.LIST ? root.entities.v : []).filter((e) => e && e.t === TAG.COMPOUND);

  return {
    format: STRUCT_FORMAT, version: STRUCT_VERSION,
    size, palette, blocks, blockEntities, entities,
    dataVersion: root.DataVersion ? Number(root.DataVersion.v) : 0,
  };
}

/* StructDoc → 未压缩结构 NBT（Uint8Array）。DataVersion 默认写 26.4 的 5141。
 * blocks 按 y,z,x 顺序写所有非空气格；带 blockEntities 的格把 typed nbt 原样挂回去。
 * 空空气格不写（结构方块/原版 StructureTemplate 加载时缺省就是空气）。 */
export function serializeStructure(doc, { dataVersion = TARGET_DATA_VERSION } = {}) {
  const size = doc.size;
  if (!sizeOk(size)) throw new Error(`struct: 非法尺寸 ${JSON.stringify(size)}`);
  const [sx, sy, sz] = size;
  const pal = doc.palette || [];
  const blocks = doc.blocks;
  const be = doc.blockEntities || new Map();
  if (blocks.length !== sx * sy * sz) throw new Error('struct: blocks 长度与 size 不符');

  const blockList = [];
  for (let y = 0; y < sy; y++) {
    for (let z = 0; z < sz; z++) {
      for (let x = 0; x < sx; x++) {
        const idx = (y * sz + z) * sx + x;
        const v = blocks[idx];
        if (!v) continue;
        if (v - 1 >= pal.length) throw new Error(`struct: 格子 (${x},${y},${z}) 引用了不存在的调色板条目 ${v}`);
        const f = {
          pos: tag.list([tag.int(x), tag.int(y), tag.int(z)]),
          state: tag.int(v - 1),
        };
        const nbt = be.get(idx);
        if (nbt) f.nbt = nbt;
        blockList.push(tag.compound(f));
      }
    }
  }

  const palList = pal.map((e) => {
    const f = { id: tag.string(normalizeName(e.name)) };
    const p = normProps(e.props);
    if (p) {
      const o = {};
      for (const k of Object.keys(p)) o[k] = tag.string(p[k]);
      f.properties = tag.compound(o);
    }
    return tag.compound(f);
  });

  const root = {
    DataVersion: tag.int(dataVersion),
    size: tag.list([tag.int(sx), tag.int(sy), tag.int(sz)]),
    palette: tag.list(palList),
    blocks: tag.list(blockList),
    entities: tag.list((doc.entities || []).map(cloneTag)),
  };
  return writeNBT(tag.compound(root), '');
}

/* StructDoc → gzip 结构 NBT（.nbt 文件字节） */
export async function gzipStructure(doc, opts = {}) {
  return gzipBytes(serializeStructure(doc, opts));
}

/* ── 调色板 / 格子读写 ── */

export function findBlock(doc, name, props = null) {
  const nm = normalizeName(name);
  const p = normProps(props);
  for (let i = 0; i < doc.palette.length; i++) {
    const e = doc.palette[i];
    if (e.name === nm && sameProps(e.props, p)) return i + 1;
  }
  return 0;
}

/* 把 (name, props) 塞进调色板（有就复用）返回 grid 值（i+1） */
export function internBlock(doc, name, props = null) {
  const hit = findBlock(doc, name, props);
  if (hit) return hit;
  doc.palette.push({ name: normalizeName(name), props: normProps(props) });
  return doc.palette.length;
}

/* grid 值 / 方块名 / {name,props} → grid 值（字符串与对象会 intern 进调色板） */
export function blockValue(doc, val) {
  if (typeof val === 'number') {
    if (!Number.isInteger(val) || val < 0 || val > doc.palette.length) throw new Error(`struct: 非法 grid 值 ${val}`);
    return val;
  }
  if (typeof val === 'string') return internBlock(doc, val, null);
  if (val && typeof val === 'object') return internBlock(doc, val.name, val.props ?? null);
  throw new Error('struct: 无法识别的方块值');
}

function inBounds(size, x, y, z) {
  return x >= 0 && y >= 0 && z >= 0 && x < size[0] && y < size[1] && z < size[2];
}

/* 越界返回 0（空气） */
export function getBlock(doc, x, y, z) {
  x |= 0; y |= 0; z |= 0;
  if (!inBounds(doc.size, x, y, z)) return 0;
  return doc.blocks[cellIndex(doc.size, x, y, z)];
}

/* 取某格调色板条目（空气/越界返回 null） */
export function getBlockEntry(doc, x, y, z) {
  const v = getBlock(doc, x, y, z);
  return v ? doc.palette[v - 1] : null;
}

/* 原地写一格；越界返回 false */
export function setBlock(doc, x, y, z, val) {
  x |= 0; y |= 0; z |= 0;
  if (!inBounds(doc.size, x, y, z)) return false;
  const v = blockValue(doc, val);
  const idx = cellIndex(doc.size, x, y, z);
  if (doc.blocks[idx] === v) return false;
  doc.blocks[idx] = v;
  if (doc.blockEntities) doc.blockEntities.delete(idx);
  return true;
}

/* 清掉某格的方块实体（保留方块本体） */
export function clearBlockEntity(doc, x, y, z) {
  x |= 0; y |= 0; z |= 0;
  if (!inBounds(doc.size, x, y, z)) return false;
  return doc.blockEntities ? doc.blockEntities.delete(cellIndex(doc.size, x, y, z)) : false;
}

function boxRange(size, a, b) {
  const lo = [0, 0, 0], hi = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    lo[i] = Math.max(0, Math.min(a[i], b[i]) | 0);
    hi[i] = Math.min(size[i] - 1, Math.max(a[i], b[i]) | 0);
  }
  return { lo, hi };
}

/* 两角（含端点，自动排序、裁剪到边界）写长方体；filter(cur, x, y, z) 可选过滤。返回改动格数 */
export function setBox(doc, a, b, val, filter = null) {
  const v = blockValue(doc, val);
  const { lo, hi } = boxRange(doc.size, a, b);
  let n = 0;
  for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (let x = lo[0]; x <= hi[0]; x++) {
    const idx = cellIndex(doc.size, x, y, z);
    const cur = doc.blocks[idx];
    if (filter && !filter(cur, x, y, z)) continue;
    if (cur === v) continue;
    doc.blocks[idx] = v;
    if (doc.blockEntities) doc.blockEntities.delete(idx);
    n++;
  }
  return n;
}

/* 只往空气格里填（保留已有方块）；filter 可选 */
export function fillBox(doc, a, b, val, filter = null) {
  const guard = filter;
  return setBox(doc, a, b, val, (cur, x, y, z) => cur === 0 && (!guard || guard(cur, x, y, z)));
}

export function eraseBox(doc, a, b, filter = null) {
  return setBox(doc, a, b, 0, filter);
}

/* 全局把 fromVal 换成 toVal（from 可为 grid 值 / 名称 / {name,props}；不存在返回 0） */
export function replaceBlock(doc, fromVal, toVal) {
  const from = typeof fromVal === 'number' ? fromVal : findBlock(doc, typeof fromVal === 'string' ? fromVal : fromVal.name, typeof fromVal === 'string' ? null : fromVal.props ?? null);
  if (!from) return 0;
  const to = blockValue(doc, toVal);
  if (from === to) return 0;
  let n = 0;
  const blocks = doc.blocks;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i] !== from) continue;
    blocks[i] = to;
    if (doc.blockEntities) doc.blockEntities.delete(i);
    n++;
  }
  return n;
}

/* 调色板里清掉没有被引用的条目（含空气条目）；顺带把 grid 值重映射 */
export function pruneAir(doc) {
  const used = new Set();
  for (let i = 0; i < doc.blocks.length; i++) if (doc.blocks[i]) used.add(doc.blocks[i]);
  const remap = new Uint16Array(doc.palette.length + 1);
  const palette = [];
  for (let i = 0; i < doc.palette.length; i++) {
    if (!used.has(i + 1)) continue;
    remap[i + 1] = palette.length + 1;
    palette.push({ name: doc.palette[i].name, props: doc.palette[i].props ? { ...doc.palette[i].props } : null });
  }
  if (palette.length === doc.palette.length) return cloneStructure(doc);
  const blocks = new Uint16Array(doc.blocks.length);
  for (let i = 0; i < blocks.length; i++) blocks[i] = remap[doc.blocks[i]];
  return {
    ...cloneStructure(doc), palette, blocks,
  };
}

/* ── 属性旋转 / 镜像 ── */

function rotDir(v, steps) {
  const i = DIRS.indexOf(v);
  return i < 0 ? v : DIRS[(i + steps) % 4];
}

function canonRailShape(v) {
  const toks = v.split('_');
  if (toks.length !== 2) return v;
  const [a, b] = toks;
  const z = (t) => t === 'north' || t === 'south';
  const x = (t) => t === 'east' || t === 'west';
  if (z(a) && z(b)) return 'north_south';
  if (x(a) && x(b)) return 'east_west';
  /* 拐角：南北向在前（原版枚举名 south_east / south_west / north_west / north_east） */
  if (z(a) && x(b)) return a + '_' + b;
  if (x(a) && z(b)) return b + '_' + a;
  return v;
}

/* 绕 Y 轴顺时针转 steps×90°：改 palette 条目里的方向类属性（facing / axis / rotation / north..west 键 / rail shape）。
 * 楼梯 shape 的 left/right 是相对 facing 的手性，旋转不变；门的 hinge 同理。 */
export function rotateProps(props, steps) {
  steps = ((steps % 4) + 4) % 4;
  if (!props) return null;
  if (!steps) return normProps(props);
  const out = {};
  for (const k of Object.keys(props)) {
    const v = String(props[k]);
    let nk = k, nv = v;
    if (k === 'facing') nv = rotDir(v, steps);
    else if (k === 'axis') nv = steps % 2 ? (v === 'x' ? 'z' : v === 'z' ? 'x' : v) : v;
    else if (k === 'rotation' || k === 'sign_rotation') { if (/^\d+$/.test(v)) nv = String((Number(v) + 4 * steps) % 16); }
    else if (k === 'north' || k === 'east' || k === 'south' || k === 'west') {
      if (/^(true|false)$/.test(v)) nk = rotDir(k, steps);
    } else if (k === 'shape' && /north|south|east|west/.test(v)) {
      nv = canonRailShape(v.split('_').map((tok) => (DIRS.includes(tok) ? rotDir(tok, steps) : tok)).join('_'));
    }
    out[nk] = nv;
  }
  return normProps(out);
}

/* 镜像：axis='x' 翻 x 轴（east↔west），axis='z' 翻 z 轴（north↔south） */
export function mirrorProps(props, axis) {
  if (!props) return null;
  if (axis !== 'x' && axis !== 'z') throw new Error(`struct: axis 只能是 x|z`);
  const flip = (v) => (axis === 'x'
    ? (v === 'east' ? 'west' : v === 'west' ? 'east' : v)
    : (v === 'north' ? 'south' : v === 'south' ? 'north' : v));
  const out = {};
  for (const k of Object.keys(props)) {
    const v = String(props[k]);
    let nk = k, nv = v;
    if (k === 'facing') nv = flip(v);
    else if (k === 'rotation' || k === 'sign_rotation') {
      if (/^\d+$/.test(v)) nv = String((axis === 'x' ? 16 - Number(v) : 8 - Number(v)) & 15);
    } else if (k === 'north' || k === 'east' || k === 'south' || k === 'west') {
      if (/^(true|false)$/.test(v)) nk = flip(k);
    } else if (k === 'shape') {
      if (/_left$|_right$/.test(v)) nv = v.replace(/_left$|_right$/, (m) => (m === '_left' ? '_right' : '_left'));
      else if (/north|south|east|west/.test(v)) nv = v.split('_').map((tok) => (DIRS.includes(tok) ? flip(tok) : tok)).join('_');
    } else if (k === 'hinge') nv = v === 'left' ? 'right' : v === 'right' ? 'left' : v;
    out[nk] = nv;
  }
  return normProps(out);
}

/* ── 整体变换（返回新文档，不改入参） ── */

/* 实体 / 生物：wrapper { nbt, pos, blockPos } 是 typed 节点。pos 用连续坐标映射，blockPos 用格子映射。 */
function moveEntity(ent, fnPos, fnBlock) {
  const out = cloneTag(ent);
  const c = out.v;
  if (c.pos && c.pos.t === TAG.LIST && c.pos.v.length === 3 && (c.pos.e === TAG.DOUBLE || c.pos.e === TAG.FLOAT)) {
    const q = fnPos(c.pos.v.map((x) => x.v));
    for (let i = 0; i < 3; i++) c.pos.v[i] = { t: c.pos.e, v: q[i] };
  }
  if (c.blockPos && c.blockPos.t === TAG.LIST && c.blockPos.v.length === 3 && c.blockPos.e === TAG.INT) {
    const q = fnBlock(c.blockPos.v.map((x) => x.v));
    for (let i = 0; i < 3; i++) c.blockPos.v[i] = { t: TAG.INT, v: q[i] };
  }
  return out;
}

export function rotateY(doc, steps = 1) {
  steps = ((steps % 4) + 4) % 4;
  if (!steps) return cloneStructure(doc);
  const [sx, sy, sz] = doc.size;
  const outSize = steps % 2 ? [sz, sy, sx] : [sx, sy, sz];
  const [ox, oy, oz] = outSize;
  const map = (x, y, z) => {
    if (steps === 1) return [sz - 1 - z, y, x];
    if (steps === 2) return [sx - 1 - x, y, sz - 1 - z];
    return [z, y, sx - 1 - x];
  };
  const posMap = steps === 1 ? (p) => [sz - p[2], p[1], p[0]]
    : steps === 2 ? (p) => [sx - p[0], p[1], sz - p[2]]
      : (p) => [p[2], p[1], sx - p[0]];
  const blockMap = steps === 1 ? (p) => [sz - 1 - p[2], p[1], p[0]]
    : steps === 2 ? (p) => [sx - 1 - p[0], p[1], sz - 1 - p[2]]
      : (p) => [p[2], p[1], sx - 1 - p[0]];

  const blocks = new Uint16Array(ox * oy * oz);
  const be = new Map();
  for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) {
    const src = (y * sz + z) * sx + x;
    const v = doc.blocks[src];
    if (!v) continue;
    const [nx, ny, nz] = map(x, y, z);
    const dst = (ny * oz + nz) * ox + nx;
    blocks[dst] = v;
    const b = doc.blockEntities?.get(src);
    if (b) be.set(dst, b);
  }
  return {
    format: STRUCT_FORMAT, version: STRUCT_VERSION,
    size: outSize,
    palette: doc.palette.map((e) => ({ name: e.name, props: rotateProps(e.props, steps) })),
    blocks, blockEntities: be,
    entities: (doc.entities || []).map((e) => moveEntity(e, posMap, blockMap)),
    dataVersion: doc.dataVersion,
  };
}

export function mirror(doc, axis) {
  if (axis !== 'x' && axis !== 'z') throw new Error(`struct: axis 只能是 x|z`);
  const [sx, sy, sz] = doc.size;
  const map = (x, y, z) => (axis === 'x' ? [sx - 1 - x, y, z] : [x, y, sz - 1 - z]);
  const posMap = axis === 'x' ? (p) => [sx - p[0], p[1], p[2]] : (p) => [p[0], p[1], sz - p[2]];
  const blockMap = axis === 'x' ? (p) => [sx - 1 - p[0], p[1], p[2]] : (p) => [p[0], p[1], sz - 1 - p[2]];

  const blocks = new Uint16Array(doc.blocks.length);
  const be = new Map();
  for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) {
    const src = (y * sz + z) * sx + x;
    const v = doc.blocks[src];
    if (!v) continue;
    const [nx, ny, nz] = map(x, y, z);
    const dst = (ny * sz + nz) * sx + nx;
    blocks[dst] = v;
    const b = doc.blockEntities?.get(src);
    if (b) be.set(dst, b);
  }
  return {
    format: STRUCT_FORMAT, version: STRUCT_VERSION,
    size: doc.size.slice(),
    palette: doc.palette.map((e) => ({ name: e.name, props: mirrorProps(e.props, axis) })),
    blocks, blockEntities: be,
    entities: (doc.entities || []).map((e) => moveEntity(e, posMap, blockMap)),
    dataVersion: doc.dataVersion,
  };
}

/* 改尺寸：以 (0,0,0) 为锚点，保留重叠区域；超出的方块/方块实体丢弃 */
export function resize(doc, newSize) {
  const ns = newSize.map((n) => Math.trunc(Number(n)));
  if (!sizeOk(ns)) throw new Error(`struct: 非法尺寸 ${JSON.stringify(newSize)}（每轴 1..${MAX_SIZE}）`);
  if (ns[0] === doc.size[0] && ns[1] === doc.size[1] && ns[2] === doc.size[2]) return cloneStructure(doc);
  const [sx, sy, sz] = doc.size;
  const [nx, ny, nz] = ns;
  const mx = Math.min(sx, nx), my = Math.min(sy, ny), mz = Math.min(sz, nz);
  const blocks = new Uint16Array(nx * ny * nz);
  const be = new Map();
  for (let y = 0; y < my; y++) for (let z = 0; z < mz; z++) for (let x = 0; x < mx; x++) {
    const src = (y * sz + z) * sx + x;
    const v = doc.blocks[src];
    if (!v) continue;
    const dst = (y * nz + z) * nx + x;
    blocks[dst] = v;
    const b = doc.blockEntities?.get(src);
    if (b) be.set(dst, b);
  }
  return {
    format: STRUCT_FORMAT, version: STRUCT_VERSION,
    size: ns, palette: doc.palette.map((e) => ({ name: e.name, props: e.props ? { ...e.props } : null })),
    blocks, blockEntities: be, entities: (doc.entities || []).slice(), dataVersion: doc.dataVersion,
  };
}