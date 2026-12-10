/* 把资源包烘焙成「方块 → 面列表 + 图集」
 * 只处理轴对齐的 elements（MC 里 95% 的方块），跳过 rotation / 交叉模型
 * 输出：web/atlas.png（16px 图块，网格排布）+ web/blocks.json */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const A = 'assets/assets/minecraft';
const OUT = 'web';
const readJ = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const exists = (p) => fs.existsSync(p);

const blockstates = fs.readdirSync(`${A}/blockstates`).filter((f) => f.endsWith('.json'));
const modelCache = new Map();

function loadModel(name) {
  const id = name.replace(/^minecraft:/, '');
  if (modelCache.has(id)) return modelCache.get(id);
  const p = `${A}/models/${id}.json`;
  if (!exists(p)) { modelCache.set(id, null); return null; }
  const raw = readJ(p);
  let parentTex = {};
  let parentEls = null;
  if (raw.parent) {
    const par = loadModel(raw.parent);
    if (par) { parentTex = par.textures || {}; parentEls = par.elements || null; }
  }
  const out = {
    textures: { ...parentTex, ...(raw.textures || {}) },
    elements: raw.elements || parentEls,
  };
  modelCache.set(id, out);
  return out;
}

/* 解析 #ref 链 */
function texName(map, ref, depth = 0) {
  if (!ref) return null;
  if (typeof ref !== 'string') return null;
  if (!ref.startsWith('#')) return ref.replace(/^minecraft:/, '');
  if (depth > 8) return null;
  return texName(map, map[ref.slice(1)], depth + 1);
}

const FACES = [
  ['down', [0, -1, 0]], ['up', [0, 1, 0]],
  ['north', [0, 0, -1]], ['south', [0, 0, 1]],
  ['west', [-1, 0, 0]], ['east', [1, 0, 0]],
];

/* 每个 variant 可能带 x/y 旋转，简化为：只取 y 旋转，做顶点坐标变换 */
function rotY(v, deg) {
  const r = ((deg % 360) + 360) % 360;
  if (r === 0) return v;
  const [x, y, z] = v;
  if (r === 90) return [z, y, 16 - x];
  if (r === 180) return [16 - x, y, 16 - z];
  return [16 - z, y, x];
}
function rotFaceName(name, deg) {
  const r = ((deg % 360) + 360) % 360;
  const order = ['north', 'east', 'south', 'west'];
  if (!order.includes(name)) return name;
  return order[(order.indexOf(name) + r / 90) % 4];
}

/** 返回 { faces:[{dir, corners:[[x,y,z]...], uv:[u0,v0,u1,v1], tex}] , used:Set } */
function bakeBlock(stateJson, used) {
  const variants = stateJson.variants || (stateJson.multipart && { '': stateJson.multipart[0].apply });
  if (!variants) return null;
  const first = Object.values(variants)[0];
  const v0 = Array.isArray(first) ? first[0] : first;
  if (!v0 || !v0.model) return null;
  const model = loadModel(v0.model);
  if (!model || !model.elements) return null;
  const ry = v0.y || 0;

  const faces = [];
  for (const el of model.elements) {
    if (el.rotation) continue;                       // 斜坡/旋转块先跳过
    const [x0, y0, z0] = el.from, [x1, y1, z1] = el.to;
    for (const [dir, n] of FACES) {
      const f = el.faces && el.faces[dir];
      if (!f) continue;
      const t = texName(model.textures, f.texture);
      if (!t) continue;
      if (f.cullface === dir) { /* 仍然是完整立方体面，交给邻接剔除 */ }
      let corners;
      if (dir === 'up') corners = [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]];
      else if (dir === 'down') corners = [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]];
      else if (dir === 'north') corners = [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]];
      else if (dir === 'south') corners = [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]];
      else if (dir === 'west') corners = [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]];
      else corners = [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]];
      if (ry) corners = corners.map((c) => rotY(c, ry));
      const uv = f.uv || (() => {
        const t0 = el.from, t1 = el.to;
        if (dir === 'up' || dir === 'down') return [t0[0], t0[2], t1[0], t1[2]];
        if (dir === 'north' || dir === 'south') return [t0[0], 16 - t1[1], t1[0], 16 - t0[1]];
        return [t0[2], 16 - t1[1], t1[2], 16 - t0[1]];
      })();
      used.add(t);
      faces.push({ dir: rotFaceName(dir, ry), corners, uv, tex: t, cull: f.cullface ? rotFaceName(f.cullface, ry) : null });
    }
  }
  return faces.length ? faces : null;
}

/* ---- 遍历所有方块状态，收集贴图 ---- */
const blocks = {};
const used = new Set();
for (const f of blockstates) {
  const name = 'minecraft:' + f.replace('.json', '');
  const baked = bakeBlock(readJ(`${A}/blockstates/${f}`), used);
  if (baked) blocks[name] = { faces: baked };
}
console.log('blocks baked', Object.keys(blocks).length, 'textures used', used.size);

/* ---- 打包图集 ---- */
const TILE = 16, COLS = 32;
const texList = [...used].sort();
const rows = Math.ceil(texList.length / COLS);
const atlas = new PNG({ width: COLS * TILE, height: Math.max(1, rows) * TILE });
atlas.data.fill(0);
const tileIndex = {};
texList.forEach((t, i) => { tileIndex[t] = i; });

for (let i = 0; i < texList.length; i++) {
  const t = texList[i];
  const p = `${A}/textures/${t}.png`;
  if (!exists(p)) continue;
  let img;
  try { img = PNG.sync.read(fs.readFileSync(p)); } catch { continue; }
  const tx = (i % COLS) * TILE, ty = Math.floor(i / COLS) * TILE;
  // 只取左上 16×16（动画贴图取首帧）
  for (let y = 0; y < Math.min(TILE, img.height); y++) {
    for (let x = 0; x < Math.min(TILE, img.width); x++) {
      const s = (y * img.width + x) * 4;
      const d = ((ty + y) * atlas.width + (tx + x)) * 4;
      atlas.data[d] = img.data[s]; atlas.data[d + 1] = img.data[s + 1];
      atlas.data[d + 2] = img.data[s + 2]; atlas.data[d + 3] = img.data[s + 3];
    }
  }
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/atlas.png`, PNG.sync.write(atlas));

/* 贴图名 → 图集内 UV（半像素内缩，防止采样串色） */
const inset = 0.5 / (COLS * TILE);
const atlasUV = {};
for (const [t, i] of Object.entries(tileIndex)) {
  const u0 = ((i % COLS) * TILE) / atlas.width, v0 = Math.floor(i / COLS) * TILE / atlas.height;
  atlasUV[t] = [u0 + inset, v0 + inset, u0 + TILE / atlas.width - inset, v0 + TILE / atlas.height - inset];
}
fs.writeFileSync(`${OUT}/blocks.json`, JSON.stringify({ tile: TILE, cols: COLS, atlasW: atlas.width, atlasH: atlas.height, uv: atlasUV, blocks }));
console.log('atlas', atlas.width + 'x' + atlas.height, 'blocks.json', (fs.statSync(`${OUT}/blocks.json`).size / 1024).toFixed(0) + 'KB');
