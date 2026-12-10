/* pack.js · 把 Texel 网格烘焙成原版能直接吃的资源包
 *
 * 原版做法（ItemModelGenerator.bakeExtrudedSprite + bakeSideFaces）：
 *   - 正反两面 = 整张 sprite，板厚 7.5 → 8.5（正好 1 texel）
 *   - 侧面按 run 合并（SideFace），邻居透明才长
 * 这里思路一致，只是把「颜色」换成我们网格里逐面上色后的烘焙图：
 *   每个朝向烘一张小图（面内像素 = 该面颜色），再在面内做贪心矩形合并，
 *   一个矩形 = 一个 0.01 厚的单面 element。
 *
 * 输出 assets/mccs/{items,models/item,textures/item} + pack.mcmeta + 说明
 */
//    GitHub@StarsailsClover
import { FACE, FACE_BY_NAME } from './grid.js';

const DIRS = ['north', 'south', 'east', 'west', 'up', 'down'];

/* 每个朝向的「面内坐标系」：u 向右、v 向下（都从外面看），
 * 返回该朝向的网格尺寸与 (x,y,z) → (u,v) 的映射 */
export function faceLayout(dir, { w, h, d }) {
  switch (dir) {
    case 'south': return { cols: w, rows: h, plane: 'z', uv: (x, y, z) => [x, h - 1 - y] };
    case 'north': return { cols: w, rows: h, plane: 'z', uv: (x, y, z) => [w - 1 - x, h - 1 - y] };
    case 'east': return { cols: d, rows: h, plane: 'x', uv: (x, y, z) => [d - 1 - z, h - 1 - y] };
    case 'west': return { cols: d, rows: h, plane: 'x', uv: (x, y, z) => [z, h - 1 - y] };
    case 'up': return { cols: w, rows: d, plane: 'y', uv: (x, y, z) => [x, z] };
    case 'down': return { cols: w, rows: d, plane: 'y', uv: (x, y, z) => [x, d - 1 - z] };
    default: throw new Error('bad dir ' + dir);
  }
}

/* 某个朝向、某一平面上，某格是否露出（邻居不实心） */
function exposed(g, x, y, z, dir) {
  const n = FACE[FACE_BY_NAME[dir]].n;
  const nx = x + n[0], ny = y + n[1], nz = z + n[2];
  if (!g.solid(x, y, z)) return false;
  return !g.solid(nx, ny, nz);
}

/* 把一个朝向上所有露面按平面分组，烤成 RGBA 图 + 记录「该面颜色」给合并用 */
function bakeDir(g, dir) {
  const L = faceLayout(dir, g);
  const fi = FACE_BY_NAME[dir];        // FACE_BY_NAME 的值就是面序号
  const planes = new Map();          // planeIndex → { cols, rows, color: Uint8Array(4*n), any }
  const step = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[L.plane];
  const planeN = { x: g.w, y: g.h, z: g.d }[L.plane];
  for (let p = 0; p < planeN; p++) {
    const color = new Uint8Array(L.cols * L.rows * 4);
    let any = false;
    for (let a = 0; a < L.cols; a++) {
      for (let b = 0; b < L.rows; b++) {
        /* 反解 (u,v) → 体素 */
        const i = a, j = b;
        let x, y, z;
        if (dir === 'south' || dir === 'north') {
          x = dir === 'south' ? i : g.w - 1 - i;
          y = g.h - 1 - j; z = p;
        } else if (dir === 'east' || dir === 'west') {
          z = dir === 'east' ? g.d - 1 - i : i;
          y = g.h - 1 - j; x = p;
        } else {
          x = i; z = dir === 'up' ? j : g.d - 1 - j; y = p;
        }
        void step;
        if (!exposed(g, x, y, z, dir)) continue;
        const c = g.faceColor(x, y, z, fi);
        const o = (b * L.cols + a) * 4;
        color[o] = c[0]; color[o + 1] = c[1]; color[o + 2] = c[2]; color[o + 3] = 255;
        any = true;
      }
    }
    if (any) planes.set(p, { cols: L.cols, rows: L.rows, color });
  }
  return { dir, layout: L, planes };
}

/* 2D 贪心矩形合并：同色相邻合成一块，减少 element 数量 */
function greedyRects(cols, rows, color) {
  const used = new Uint8Array(cols * rows);
  const same = (a, b) => {
    const o = a * 4, p = b * 4;
    return color[o + 3] > 0 && color[p + 3] > 0
      && color[o] === color[p] && color[o + 1] === color[p + 1] && color[o + 2] === color[p + 2];
  };
  const out = [];
  for (let b = 0; b < rows; b++) {
    for (let a = 0; a < cols; a++) {
      const k = b * cols + a;
      if (used[k] || !color[k * 4 + 3]) continue;
      let cw = 1;
      while (a + cw < cols && !used[b * cols + a + cw] && same(k, b * cols + a + cw)) cw++;
      let ch = 1;
      outer: while (b + ch < rows) {
        for (let i = 0; i < cw; i++) {
          const kk = (b + ch) * cols + a + i;
          if (used[kk] || !same(k, kk)) break outer;
        }
        ch++;
      }
      for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) used[(b + j) * cols + a + i] = 1;
      out.push([a, b, cw, ch]);
    }
  }
  return out;
}

const r2 = (v) => Math.round(v * 1000) / 1000;

/* 网格 → 模型 elements + 每个朝向的烘焙贴图
 * 每个「朝向 × 平面」一张贴图，所以多平面不会串色 */
export function buildModelData(g, { name, textureName, display, guiLight }) {
  const zBase = 8 - g.d / 2;
  const elements = [];
  const textures = {};
  const files = [];

  const seenHash = new Map();      // 内容相同的小图只存一份（16×16×1 的侧面常常整批一模一样）

  for (const dir of DIRS) {
    const { layout, planes } = bakeDir(g, dir);
    for (const [p, { cols, rows, color }] of planes) {
      const hash = `${dir}:${cols}x${rows}:${fnv(color)}`;
      let key = seenHash.get(hash);
      if (!key) {
        key = `${dir}_${L_planeTag(layout, p)}`;
        seenHash.set(hash, key);
        textures[key] = `mccs:item/${textureName}_${key}`;
        files.push({
          path: `assets/mccs/textures/item/${textureName}_${key}.png`,
          rgba: color, width: cols, height: rows,
        });
      }

      for (const [u0, v0, cw, ch] of greedyRects(cols, rows, color)) {
        const u1 = u0 + cw, v1 = v0 + ch;
        /* uv 以「整张贴图 = 16 单位」计 */
        const uv = [r2((u0 * 16) / cols), r2((v0 * 16) / rows), r2((u1 * 16) / cols), r2((v1 * 16) / rows)];
        let from; let to;
        if (dir === 'south') {
          from = [u0, g.h - v1, zBase + p + 1 - 0.01]; to = [u1, g.h - v0, zBase + p + 1];
        } else if (dir === 'north') {
          from = [g.w - u1, g.h - v1, zBase + p]; to = [g.w - u0, g.h - v0, zBase + p + 0.01];
        } else if (dir === 'east') {
          from = [p + 1 - 0.01, g.h - v1, g.d - u1]; to = [p + 1, g.h - v0, g.d - u0];
        } else if (dir === 'west') {
          from = [p, g.h - v1, u0]; to = [p + 0.01, g.h - v0, u1];
        } else if (dir === 'up') {
          from = [u0, p + 1 - 0.01, v0]; to = [u1, p + 1, v1];
        } else {
          from = [u0, p, g.d - v1]; to = [u1, p + 0.01, g.d - v0];
        }
        elements.push({
          from: from.map(r2),
          to: to.map(r2),
          faces: { [dir]: { uv, texture: '#' + key } },
        });
      }
    }
  }

  const model = {
    credit: `MCCS ItemStudio · ${name}`,
    gui_light: guiLight || 'front',
    textures,
    elements,
    ...(display ? { display } : {}),
  };
  return { model, files };
}

function fnv(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16);
}

function L_planeTag(layout, p) {
  return `${layout.plane}${p}`;
}

/* ── PNG 编码（走 canvas，同步拿不到字节，所以整条链是 async） ── */
function canvasPng(rgba, w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(w, h);
  img.data.set(rgba);
  ctx.putImageData(img, 0, 0);
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b.arrayBuffer().then((x) => new Uint8Array(x))) : rej(new Error('toBlob 失败'))), 'image/png'));
}

/* ── 极简 zip（store，不压缩；原版读得动，体积可接受） ── */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zipStore(entries) {
  const enc = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { path, data } of entries) {
    const name = enc.encode(path);
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0, true);
    lh.setUint16(8, 0, true);           // store
    lh.setUint16(10, 0, true);
    lh.setUint16(12, 0, true);
    lh.setUint32(14, crc, true);
    lh.setUint32(18, data.length, true);
    lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true);
    lh.setUint16(28, 0, true);
    chunks.push(new Uint8Array(lh.buffer), name, data);

    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0, true);
    ch.setUint16(10, 0, true);
    ch.setUint16(12, 0, true);
    ch.setUint16(14, 0, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, data.length, true);
    ch.setUint32(24, data.length, true);
    ch.setUint16(28, name.length, true);
    ch.setUint16(30, 0, true);
    ch.setUint16(32, 0, true);
    ch.setUint16(34, 0, true);
    ch.setUint16(36, 0, true);
    ch.setUint32(38, 0, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);

    offset += 30 + name.length + data.length;
  }
  let cdSize = 0;
  for (const c of central) cdSize += c.length;
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true);
  eocd.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(eocd.buffer)];
  let total = 0;
  for (const c of all) total += c.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of all) { out.set(c, o); o += c.length; }
  return out;
}

/* ── 整包：一个 zip 里放若干件 MCCS Only 物品 ── */
export async function buildPack(input, opts = {}) {
  /* 兼容单件调用：buildPack(grid, meta) */
  const items = Array.isArray(input) ? input : [{ grid: input, meta: opts }];
  const packName = items[0]?.meta?.id || 'mccs';
  const version = items[0]?.meta?.version || '26.4';
  const packFormat = items[0]?.meta?.packFormat || 104;
  const enc = new TextEncoder();
  const entries = [];
  const built = [];

  for (const it of items) {
    const meta = it.meta || {};
    const name = safeName(meta.id || 'item');
    if (!it.grid) continue;
    const { model, files } = buildModelData(it.grid, {
      name, textureName: name, display: meta.display, guiLight: meta.guiLight,
    });
    entries.push({
      path: `assets/mccs/items/${name}.json`,
      data: enc.encode(JSON.stringify({ model: { type: 'minecraft:model', model: `mccs:item/${name}` } }, null, 2)),
    });
    entries.push({
      path: `assets/mccs/models/item/${name}.json`,
      data: enc.encode(JSON.stringify(model, null, 1)),
    });
    for (const f of files) entries.push({ path: f.path, data: await canvasPng(f.rgba, f.width, f.height) });
    built.push({ name, model, files, meta, grid: it.grid });
  }

  entries.unshift({
    path: 'pack.mcmeta',
    data: enc.encode(JSON.stringify({
      pack: { pack_format: packFormat, description: `MCCS ItemStudio · ${built.length} 件 · MC ${version}` },
    }, null, 2)),
  });

  const lines = [
    `MCCS ItemStudio 导出的物品包（${built.length} 件）`,
    '',
    '安装：把本 zip 放进 .minecraft/resourcepacks/，在「资源包」里启用。',
    '',
    '取得物品（原版 26.4 的 item_model 组件，载体任意）：',
  ];
  for (const b of built) {
    lines.push(`  /give @s minecraft:paper[minecraft:item_model="mccs:${b.name}"]`);
    lines.push(`      ${b.meta.base || 'blank'} · ${b.grid.w}×${b.grid.h}×${b.grid.d} · ${b.grid.count()} 个 texel cube`);
  }
  lines.push('', '由 MCCamStudio / ItemStudio 生成 · GitHub@StarsailsClover');
  entries.push({ path: 'README.txt', data: enc.encode(lines.join('\n')) });

  return { zip: zipStore(entries), entries, items: built, name: safeName(packName), model: built[0]?.model, files: built[0]?.files };
}

export function safeName(id) {
  return String(id || 'item')
    .replace(/^minecraft:/, '')
    .replace(/^mccs:/, '')
    .replace(/[^a-z0-9_/.-]/gi, '_')
    .replace(/\//g, '_')
    .toLowerCase() || 'item';
}

