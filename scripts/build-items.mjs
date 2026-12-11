/* 道具资产烘焙：client.jar → public/item/{items.json, atlas.png}
 *
 * 只做「元数据 + 贴图」，不做几何：
 *   - generated / handheld：记 layer0..N，运行时按 16×16 贴图体素化（正反两片 + 侧条）
 *   - block：记 blocks.json 里的同名方块 id，运行时复用世界那边烘好的面表
 *   - 其余（select / special / composite / condition / range_dispatch）：打标签，不烘
 *
 * 用法：node scripts/build-items.mjs [--jar dl/client.jar] [--out public/item]
 *   未给 --jar 时依次尝试 dl/client.jar、../mcworld/dl/client.jar
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { PNG } from 'pngjs';

/* ── 极简 zip 读取（只认 stored / deflate，够读 client.jar 里的 json+png） ── */
function openZip(file) {
  const buf = fs.readFileSync(file);
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是 zip：' + file);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    entries.set(name, { method, csize, usize, off });
    p += 46 + nlen + elen + clen;
  }
  return {
    has: (n) => entries.has(n),
    names: () => [...entries.keys()],
    read(n) {
      const e = entries.get(n);
      if (!e) return null;
      const lname = buf.readUInt16LE(e.off + 26);
      const lextra = buf.readUInt16LE(e.off + 28);
      const start = e.off + 30 + lname + lextra;
      const raw = buf.subarray(start, start + e.csize);
      if (e.method === 0) return raw;
      if (e.method === 8) return zlib.inflateRawSync(raw);
      throw new Error('不支持的压缩方式 ' + e.method + '：' + n);
    },
  };
}

/* ── 参数 ── */
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const CANDIDATES = [arg('jar'), 'dl/client.jar', '../mcworld/dl/client.jar'].filter(Boolean);
const JAR = CANDIDATES.find((p) => fs.existsSync(p));
if (!JAR) throw new Error('找不到 client.jar，用 --jar 指定');
const OUT = arg('out', 'public/item');
const ROOT = path.resolve('.');
const zip = openZip(JAR);

const readJson = (p) => { const b = zip.read(p); return b ? JSON.parse(b.toString('utf8')) : null; };
const strip = (s) => String(s).replace(/^minecraft:/, '');

/* ── 模型父链 ── */
const modelCache = new Map();
function model(id, depth = 0) {
  id = strip(id);
  if (modelCache.has(id)) return modelCache.get(id);
  const p = `assets/minecraft/models/${id}.json`;
  const raw = zip.has(p) ? readJson(p) : null;
  const out = { id, textures: {}, display: {}, guiLight: null, elements: null, parent: null, chain: [id] };
  if (raw) {
    if (raw.parent) {
      const par = model(raw.parent, depth + 1);
      out.textures = { ...par.textures };
      out.display = { ...par.display };
      out.guiLight = par.guiLight;
      out.elements = par.elements;
      out.chain = [id, ...par.chain];
      out.parent = strip(raw.parent);
    }
    if (raw.textures) out.textures = { ...out.textures, ...raw.textures };
    if (raw.display) {
      /* display 按 context 整体替换（子覆盖父），不做字段级合并 */
      for (const [k, v] of Object.entries(raw.display)) out.display[k] = { ...(out.display[k] || {}), ...v };
    }
    if (raw.gui_light) out.guiLight = raw.gui_light;
    if (raw.elements) out.elements = raw.elements;
  } else if (/^builtin\//.test(id)) {
    out.guiLight = null;   /* builtin/generated 只提供几何，display 在 item/generated 里 */
  }
  modelCache.set(id, out);
  return out;
}

/* #ref 解引用；26.x 起 textures 可以是对象 {sprite, force_translucent}，两种都要认 */
function texRef(map, ref, depth = 0) {
  if (!ref || depth > 8) return null;
  if (typeof ref === 'object') return texRef(map, ref.sprite, depth + 1);
  if (typeof ref !== 'string') return null;
  if (!ref.startsWith('#')) return strip(ref);
  return texRef(map, map[ref.slice(1)], depth + 1);
}

/* 轴对齐 elements → 面表（与 world/build-assets 同格式），给 blocks.json 里没有的方块兜底 */
const FACE_DEF = [
  ['down', (x0, y0, z0, x1, y1, z1) => [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]]],
  ['up', (x0, y0, z0, x1, y1, z1) => [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]],
  ['north', (x0, y0, z0, x1, y1, z1) => [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]]],
  ['south', (x0, y0, z0, x1, y1, z1) => [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]]],
  ['west', (x0, y0, z0, x1, y1, z1) => [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]]],
  ['east', (x0, y0, z0, x1, y1, z1) => [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]]],
];
function bakeFaces(resolved, texOut) {
  const els = resolved.elements;
  if (!els || !els.length) return null;
  const faces = [];
  for (const el of els) {
    if (el.rotation) continue;                     // 旋转元素先跳过，交给上层标 unresolved
    const [x0, y0, z0] = el.from, [x1, y1, z1] = el.to;
    for (const [dir, cornerOf] of FACE_DEF) {
      const f = el.faces && el.faces[dir];
      if (!f) continue;
      const t = texRef(resolved.textures, f.texture);
      if (!t) continue;
      const uv = f.uv || (dir === 'up' || dir === 'down'
        ? [x0, z0, x1, z1]
        : (dir === 'north' || dir === 'south' ? [x0, 16 - y1, x1, 16 - y0] : [z0, 16 - y1, z1, 16 - y0]));
      texOut.add(t);
      faces.push({ dir, corners: cornerOf(x0, y0, z0, x1, y1, z1), uv, tex: t });
    }
  }
  return faces.length ? faces : null;
}

/* ── 读世界方块表：判断哪些 block 道具能回指、哪些是十字 ── */
const blocksPath = path.join(ROOT, 'public/world/blocks.json');
const worldBlocks = fs.existsSync(blocksPath) ? JSON.parse(fs.readFileSync(blocksPath, 'utf8')).blocks : {};
console.log('世界方块表：', Object.keys(worldBlocks).length, '条', fs.existsSync(blocksPath) ? '' : '（缺失，block 道具将全部标记为 unresolved）');

/* ── 遍历道具定义 ── */
const itemFiles = zip.names().filter((n) => /^assets\/minecraft\/items\/.*\.json$/.test(n)).sort();
const items = {};
const kinds = {};
const needTex = new Set();
const layerStats = {};

for (const f of itemFiles) {
  const def = readJson(f);
  const id = 'minecraft:' + f.split('/').pop().replace('.json', '');
  let m = def && def.model;
  if (!m) continue;
  /* 26.4 盔甲是 select(trim_material)：默认形态取 fallback 模型，纹饰在运行时按材料叠 */
  if (m.type === 'minecraft:select' && m.property === 'minecraft:trim_material' && m.fallback && m.fallback.model) {
    m = m.fallback;
  }

  if (m.type && m.type !== 'minecraft:model') {
    const k = m.type.replace('minecraft:', '');
    items[id] = { k, m: null, t: [], d: {}, g: 'front' };
    kinds[k] = (kinds[k] || 0) + 1;
    continue;
  }

  const resolved = model(m.model);
  const chain = resolved.chain;
  const root = chain[chain.length - 1];
  let k;
  if (chain.some((c) => c === 'item/handheld' || c.startsWith('item/handheld_'))) k = 'handheld';
  else if (root === 'builtin/generated') k = 'generated';
  else if (root.startsWith('block/')) k = 'block';
  else k = 'other';

  /* layer0..4 */
  const t = [];
  for (let i = 0; i < 5; i++) {
    const key = 'layer' + i;
    if (resolved.textures[key] === undefined) break;
    const tt = texRef(resolved.textures, resolved.textures[key]);
    if (tt) t.push(tt);
  }
  if (k === 'generated' || k === 'handheld') {
    for (const x of t) needTex.add(x);
    layerStats[t.length] = (layerStats[t.length] || 0) + 1;
  }

  const rec = {
    k,
    m: strip(m.model),
    t,
    d: resolved.display || {},
    g: resolved.guiLight || (k === 'block' ? 'side' : 'front'),
  };

  if (k === 'block') {
    /* 方块道具：同名方块在 world/blocks.json 里就去指它（十字模型带 cross）；
       不在表里（比如 26.x 的对象式 textures 让世界那边漏掉的玻璃）就自己烘面表 */
    const blockId = id;
    const wb = worldBlocks[blockId];
    if (wb) {
      rec.b = blockId;
      if (wb.cross) rec.x = true;
    } else {
      const faces = bakeFaces(resolved, needTex);
      if (faces) rec.f = faces;
      else rec.k = 'block-unresolved';
    }
  }
  items[id] = rec;
  kinds[rec.k] = (kinds[rec.k] || 0) + 1;
}

/* 盔甲纹饰的物品蒙版（16×16 灰度，按材料染色的通用 trim）也要进图集 */
for (const t of ['trims/items/helmet_trim', 'trims/items/chestplate_trim', 'trims/items/leggings_trim', 'trims/items/boots_trim']) {
  if (zip.has(`assets/minecraft/textures/${t}.png`)) needTex.add(t);
}

/* ── 贴图图集：原生尺寸，按高度排序，1024 宽货架打包 ── */
const texList = [...needTex].filter((t) => zip.has(`assets/minecraft/textures/${t}.png`)).sort();
const ATLAS_W = 1024;
const decoded = [];
for (const t of texList) {
  let png;
  try { png = PNG.sync.read(zip.read(`assets/minecraft/textures/${t}.png`)); } catch { continue; }
  let { width: w, height: h } = png;
  /* 动画条带（16×(16n)）只取首帧，和 build-assets 的世界图集一致 */
  if (h > w && h % w === 0) h = w;
  decoded.push({ t, png, w, h });
}
decoded.sort((a, b) => b.h - a.h || a.t.localeCompare(b.t));

let cx = 0, cy = 0, rowH = 0;
for (const d of decoded) {
  if (cx + d.w > ATLAS_W) { cx = 0; cy += rowH; rowH = 0; }
  d.x = cx; d.y = cy;
  cx += d.w; rowH = Math.max(rowH, d.h);
}
const ATLAS_H = Math.max(16, cy + rowH);
const atlas = new PNG({ width: ATLAS_W, height: ATLAS_H });
atlas.data.fill(0);
for (const d of decoded) {
  for (let y = 0; y < d.h; y++) {
    for (let x = 0; x < d.w; x++) {
      const s = (y * d.png.width + x) * 4;
      const o = ((d.y + y) * ATLAS_W + (d.x + x)) * 4;
      atlas.data[o] = d.png.data[s]; atlas.data[o + 1] = d.png.data[s + 1];
      atlas.data[o + 2] = d.png.data[s + 2]; atlas.data[o + 3] = d.png.data[s + 3];
    }
  }
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'atlas.png'), PNG.sync.write(atlas));

const uv = {};
for (const d of decoded) {
  uv[d.t] = [
    +(d.x / ATLAS_W).toFixed(6), +(d.y / ATLAS_H).toFixed(6),
    +((d.x + d.w) / ATLAS_W).toFixed(6), +((d.y + d.h) / ATLAS_H).toFixed(6),
    d.w, d.h,
  ];
}

/* ── 版本号取 jar 里的 ── */
let version = '?';
try { version = JSON.parse(zip.read('version.json').toString('utf8')).id; } catch { /* 忽略 */ }

/* display 表去重：1,686 条里绝大多数共用 item/generated 或 block/block 的默认值 */
const displayPool = [];
const displayIndex = new Map();
for (const it of Object.values(items)) {
  const key = JSON.stringify(it.d || {});
  if (!displayIndex.has(key)) { displayIndex.set(key, displayPool.length); displayPool.push(it.d || {}); }
  it.d = displayIndex.get(key);
}

const out = {
  format: 'mccs-item-catalog/1',
  version,
  atlas: { w: ATLAS_W, h: ATLAS_H },
  uv,
  displays: displayPool,
  items,
};
const file = path.join(OUT, 'items.json');
fs.writeFileSync(file, JSON.stringify(out));

/* ── 报告 ── */
const size = (p) => (fs.statSync(p).size / 1024).toFixed(0) + 'KB';
console.log('jar          ', JAR, '→', version);
console.log('道具条目     ', Object.keys(items).length);
for (const [k, v] of Object.entries(kinds).sort((a, b) => b[1] - a[1])) console.log('  ', String(v).padStart(5), k);
console.log('贴图         ', decoded.length, '张 → atlas', `${ATLAS_W}×${ATLAS_H}`, size(path.join(OUT, 'atlas.png')));
console.log('层数分布     ', layerStats);
console.log('items.json   ', size(file));
