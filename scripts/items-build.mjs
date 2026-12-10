/* ItemStudio 资产烘焙：从 client.jar 抽模型 + 贴图，烘成 items.json
 *
 *   node scripts/items-build.mjs                      # 默认找 /tmp/client.jar
 *   node scripts/items-build.mjs --jar=D:/client.jar   # 本地给路径
 *   node scripts/items-build.mjs --list                # 只报 jar 里有哪些模型
 *
 * 输出：
 *   public/items/items.json          每个物品的四边形（已归一化到 1 格 = 1.0）
 *   public/items/tex/<path>.png      贴图原样复制（不重编码，像素不会被碰）
 *
 * 不用第三方 zip 库：自己读中央目录 + inflateRaw，Windows 上也不用装 unzip。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const arg = (k, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : d;
};
const JAR = arg('jar', '/tmp/client.jar');
const OUT = arg('out', 'public/items');
const LIST = process.argv.includes('--list');

/* ── 最小 zip 读取 ── */
function readZip(file) {
  const buf = fs.readFileSync(file);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是 zip：找不到 EOCD');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const elen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    entries.set(name, { method, csize, lho });
    p += 46 + nlen + elen + clen;
  }
  const get = (name) => {
    const e = entries.get(name);
    if (!e) return null;
    const nl = buf.readUInt16LE(e.lho + 26);
    const el = buf.readUInt16LE(e.lho + 28);
    const start = e.lho + 30 + nl + el;
    const raw = buf.subarray(start, start + e.csize);
    return e.method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw);
  };
  return { entries, get };
}

const zip = readZip(JAR);
if (LIST) {
  const items = [...zip.entries.keys()].filter((n) => /^assets\/minecraft\/models\/item\/[^/]+\.json$/.test(n));
  console.log(items.length, 'item models');
  console.log(items.slice(0, 40).map((n) => path.basename(n, '.json')).join(' '));
  process.exit(0);
}

/* ── 模型解析：沿 parent 链合贴图，子模型的 elements / display 覆盖父级 ── */
const NS = 'minecraft:';
const strip = (s) => s.replace(NS, '').replace(/^assets\/minecraft\//, '');
const modelPath = (id) => `assets/minecraft/models/${strip(id)}.json`;

function loadModel(id, depth = 0) {
  if (depth > 12) return null;
  const raw = zip.get(modelPath(id));
  if (!raw) return null;
  const own = JSON.parse(raw.toString('utf8'));
  const parentId = own.parent;
  const base = parentId && parentId !== 'builtin/generated' ? loadModel(parentId, depth + 1) : null;
  return {
    id: strip(id),
    generated: parentId === 'builtin/generated' || (base && base.generated),
    textures: { ...(base?.textures || {}), ...(own.textures || {}) },
    elements: own.elements || base?.elements || null,
    display: own.display || base?.display || null,
    guiLight: own.gui_light || base?.guiLight || 'side',
  };
}

const resolveTex = (ref, textures) => {
  let v = ref, guard = 0;
  while (v && typeof v === 'object' && v.sprite) v = v.sprite;
  while (typeof v === 'string' && v.startsWith('#') && guard++ < 8) {
    v = textures[v.slice(1)];
    if (v && typeof v === 'object' && v.sprite) v = v.sprite;
  }
  return typeof v === 'string' ? strip(v) : null;
};

/* 面 → 四个顶点（模型坐标 0..16，y 朝上，z 朝南）
 * UV 不靠「顶点顺序对 UV 顺序」这种拍脑袋的配对，而是按每个面自己的
 * (u 轴, v 轴) 算 (s,t)：u 往右、v 往下，和 MC 的烘焙规则一致。
 * 法线为 0 的平面物品单独走 builtin/generated 分支。
 */
const FACES = {
  north: { n: [0, 0, -1], v: (a, b) => [[b[0], a[1], a[2]], [a[0], a[1], a[2]], [a[0], b[1], a[2]], [b[0], b[1], a[2]]] },
  south: { n: [0, 0, 1], v: (a, b) => [[a[0], a[1], b[2]], [b[0], a[1], b[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]] },
  west: { n: [-1, 0, 0], v: (a, b) => [[a[0], a[1], a[2]], [a[0], a[1], b[2]], [a[0], b[1], b[2]], [a[0], b[1], a[2]]] },
  east: { n: [1, 0, 0], v: (a, b) => [[b[0], a[1], b[2]], [b[0], a[1], a[2]], [b[0], b[1], a[2]], [b[0], b[1], b[2]]] },
  up: { n: [0, 1, 0], v: (a, b) => [[a[0], b[1], b[2]], [b[0], b[1], b[2]], [b[0], b[1], a[2]], [a[0], b[1], a[2]]] },
  down: { n: [0, -1, 0], v: (a, b) => [[a[0], a[1], a[2]], [b[0], a[1], a[2]], [b[0], a[1], b[2]], [a[0], a[1], b[2]]] },
};

/* 每个角在贴图里的 (s,t)：s 沿 u 轴向右，t 沿 v 轴向下 */
function cornerST(face, p, a, b) {
  const [x, y, z] = p;
  const [x1, y1, z1] = a, [x2, y2, z2] = b;
  const dx = x2 - x1 || 1, dy = y2 - y1 || 1, dz = z2 - z1 || 1;
  switch (face) {
    case 'north': return [(x2 - x) / dx, (y2 - y) / dy];
    case 'south': return [(x - x1) / dx, (y2 - y) / dy];
    case 'east': return [(z2 - z) / dz, (y2 - y) / dy];
    case 'west': return [(z - z1) / dz, (y2 - y) / dy];
    case 'up': return [(x - x1) / dx, (z - z1) / dz];
    default: return [(x - x1) / dx, (z2 - z) / dz];   // down
  }
}

/* 没写 uv 时按面在盒子上的格子取（v 以上边为 0） */
function defaultUV(face, a, b) {
  const [x1, y1, z1] = a, [x2, y2, z2] = b;
  if (face === 'north' || face === 'south') return [x1, 16 - y2, x2, 16 - y1];
  if (face === 'west' || face === 'east') return [z1, 16 - y2, z2, 16 - y1];
  return [x1, z1, x2, z2];
}

const px = (v) => +(v / 16 - 0.5).toFixed(4);
const GRASS_TINT = [0.569, 0.741, 0.349];

function bakeQuads(model, texs) {
  const quads = [];
  const push = (texName, corners, uvs, n, tint) => {
    let ti = texs.indexOf(texName);
    if (ti < 0) { ti = texs.length; texs.push(texName); }
    quads.push({
      t: ti,
      p: corners.flatMap((c) => [px(c[0]), px(c[1]), px(c[2])]),
      u: uvs.flatMap((uv) => [+(uv[0] / 16).toFixed(4), +(uv[1] / 16).toFixed(4)]),   // GL 的 v=0 是图片首行
      n,
      ...(tint ? { c: tint } : {}),
    });
  };

  if (model.generated) {
    /* builtin/generated：一张（或多层）16×16 的贴图正面朝向 +Z，层之间错开一点防 z-fighting */
    const layers = Object.keys(model.textures)
      .filter((k) => /^layer\d$/.test(k))
      .sort()
      .map((k) => resolveTex(model.textures[k], model.textures))
      .filter(Boolean);
    layers.forEach((t, i) => {
      const z = 8 + i * 0.05;
      push(t,
        [[0, 0, z], [16, 0, z], [16, 16, z], [0, 16, z]],
        [[0, 16], [16, 16], [16, 0], [0, 0]],
        [0, 0, 0]);   // 法线 0 → 着色器按「front 光照」平涂
    });
    return quads;
  }

  for (const el of model.elements || []) {
    const a = el.from, b = el.to;
    for (const [face, def] of Object.entries(FACES)) {
      const f = el.faces?.[face];
      if (!f) continue;
      const tex = resolveTex(f.texture, model.textures);
      if (!tex) continue;
      const [u1, v1, u2, v2] = f.uv || defaultUV(face, a, b);
      const corners = def.v(a, b);
      const rot = (((f.rotation || 0) / 90) | 0) & 3;
      const uvs = corners.map((p) => {
        let [s0, t0] = cornerST(face, p, a, b);
        if (rot === 1) [s0, t0] = [t0, 1 - s0];
        else if (rot === 2) [s0, t0] = [1 - s0, 1 - t0];
        else if (rot === 3) [s0, t0] = [1 - t0, s0];
        return [u1 + s0 * (u2 - u1), v1 + t0 * (v2 - v1)];
      });
      /* tintindex 在游戏里由群系上色；这里钉成平原草色，ItemStudio 里能改 */
      push(tex, corners, uvs, def.n, f.tintindex !== undefined ? GRASS_TINT : null);
    }
  }
  return quads;
}

const LABELS = {
  diamond_sword: '钻石剑', iron_sword: '铁剑', golden_sword: '金剑', wooden_sword: '木剑', stone_sword: '石剑',
  netherite_sword: '下界合金剑', diamond_pickaxe: '钻石镐', diamond_axe: '钻石斧', diamond_shovel: '钻石锹',
  diamond_hoe: '钻石锄', bow: '弓', arrow: '箭', apple: '苹果', golden_apple: '金苹果', bread: '面包',
  diamond: '钻石', emerald: '绿宝石', coal: '煤炭', iron_ingot: '铁锭', gold_ingot: '金锭',
  netherite_ingot: '下界合金锭', ender_pearl: '末影珍珠', blaze_rod: '烈焰棒', stick: '木棍',
  redstone: '红石', wheat: '小麦', paper: '纸', book: '书', totem_of_undying: '不死图腾',
  amethyst_shard: '紫水晶碎片', echo_shard: '回响碎片', slime_ball: '黏液球', gunpowder: '火药',
  grass_block: '草方块', stone: '石头', dirt: '泥土', oak_log: '橡木原木', oak_planks: '橡木木板',
  crafting_table: '工作台', furnace: '熔炉', chest: '箱子', torch: '火把', tnt: 'TNT',
  glass: '玻璃', bricks: '砖块', sandstone: '砂岩', obsidian: '黑曜石', lantern: '灯笼',
};

const WANT = Object.keys(LABELS);

const out = { meta: { jar: path.basename(JAR), built: new Date().toISOString(), count: 0 }, items: {} };
const texDir = path.join(OUT, 'tex');
fs.mkdirSync(texDir, { recursive: true });
const copied = new Set();

for (const name of WANT) {
  const model = loadModel(`item/${name}`) || loadModel(`block/${name}`);
  if (!model) { console.warn('skip (no model):', name); continue; }
  if (!model.generated && !model.elements) { console.warn('skip (no geometry):', name); continue; }
  const texs = [];
  const quads = bakeQuads(model, texs);
  if (!quads.length) { console.warn('skip (no quads):', name); continue; }

  for (const t of texs) {
    if (copied.has(t)) continue;
    const buf = zip.get(`assets/minecraft/textures/${t}.png`);
    if (!buf) { console.warn('missing texture', t); continue; }
    const dest = path.join(texDir, `${t}.png`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    copied.add(t);
  }

  const gui = model.display?.gui || null;
  out.items[name] = {
    label: LABELS[name],
    kind: model.generated ? 'sprite' : 'model',
    guiLight: model.guiLight,
    ...(gui ? { gui: { rot: gui.rotation || [0, 0, 0], scale: (gui.scale || [1, 1, 1])[0] } } : {}),
    texs,
    quads,
  };
  out.meta.count++;
}

fs.writeFileSync(path.join(OUT, 'items.json'), JSON.stringify(out));
const bytes = fs.statSync(path.join(OUT, 'items.json')).size;
console.log(`${out.meta.count} items · ${copied.size} textures · items.json ${(bytes / 1024).toFixed(0)} KB`);
