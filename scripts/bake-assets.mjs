/* 把原版资源包烘焙成「方块 → 面列表 + 图集」
 *
 * 用法（资源包目录来自解包的 client.jar）：
 *   MC_ASSETS=/path/to/assets/minecraft node scripts/bake-assets.mjs [输出目录]
 * 默认输出 public/world/{blocks.json,atlas.png}。
 *
 * 处理的东西：
 *  - 轴对齐 elements + 十字模型 + multipart 连接件（栅栏/墙）
 *  - 同一 blockstate 下换模型的多形状方块（楼梯 inner/outer、门上下半/铰链），见 `shapes`
 *  - y 旋转与 blockstate 同向（east → south），x:180 当作垂直翻转（门的上半）
 */
import fs from 'node:fs';
import { boxUV } from '../src/entity/boxUV.js';
import path from 'node:path';
import { PNG } from 'pngjs';

const A = process.env.MC_ASSETS || process.argv[3] || 'assets/assets/minecraft';
const OUT = process.argv[2] || 'public/world';
const readJ = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const exists = (p) => fs.existsSync(p);

/* 非方块资产：附魔台的书是 BlockEntityRenderer 的独立模型，但 UV 需要进图集。
 * 只加这一张，图集仍按原有方块贴图为主。 */
const EXTRA_TEX = ['entity/enchantment/enchanting_table_book', ...Array.from({ length: 8 }, (_, i) => `particle/spell_${i}`)];

/* L4 贴图帧动画：只挑场景里最常见的几张，避免把 100 多张植被摆动条全塞进图集。
 * 运行时只改图集里这些 tile 的像素，静态 UV 不变。 */
const ANIM_TEX = new Set([
  'block/lava_still', 'block/lava_flow',
  'block/fire_0', 'block/fire_1',
  'block/soul_fire_0', 'block/soul_fire_1',
  'block/campfire_fire', 'block/campfire_log_lit',
  'block/soul_campfire_fire', 'block/soul_campfire_log_lit',
  'block/magma', 'block/sea_lantern',
  'block/blast_furnace_front_on', 'block/smoker_front_on',
  'block/nether_portal',
]);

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

/* 26.x 起 textures 的层可以是对象 {sprite, force_translucent}，老代码只认字符串，
   于是玻璃、玻璃板这类整块方块被当成「没有贴图」直接跳过，blocks.json 里连条目都没有。 */
function deref(v) {
  if (v && typeof v === 'object') return v.sprite || null;
  return v;
}
function isForceTranslucent(v) {
  return !!(v && typeof v === 'object' && v.force_translucent);
}

/* 解析 #ref 链 */
function texName(map, ref, depth = 0) {
  if (!ref) return null;
  const r = deref(ref);
  if (typeof r !== 'string') return null;
  if (!r.startsWith('#')) return r.replace(/^minecraft:/, '');
  if (depth > 8) return null;
  return texName(map, map[r.slice(1)], depth + 1);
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
  /* 和 blockstate 的 y 同向：俯视顺时针（east → south）。
   * 之前这里是反的，导致所有带 y 的方块整体镜像 180°，楼梯拐角尤其明显。 */
  if (r === 90) return [16 - z, y, x];
  if (r === 180) return [16 - x, y, 16 - z];
  return [z, y, 16 - x];
}
function rotFaceName(name, deg) {
  const r = ((deg % 360) + 360) % 360;
  const order = ['north', 'east', 'south', 'west'];
  if (!order.includes(name)) return name;
  return order[(order.indexOf(name) + r / 90) % 4];
}

/** 返回 { faces:[{dir, corners:[[x,y,z]...], uv:[u0,v0,u1,v1], tex}] , used:Set } */
/* 绕 origin 的任意轴旋转（原版 elements[].rotation） */
function rotAbout(c, origin, axis, angle) {
  const rad = (angle * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  const [ox, oy, oz] = origin;
  const x = c[0] - ox, y = c[1] - oy, z = c[2] - oz;
  if (axis === 'x') return [ox + x, oy + y * cs - z * sn, oz + y * sn + z * cs];
  if (axis === 'y') return [ox + x * cs + z * sn, oy + y, oz - x * sn + z * cs];
  return [ox + x * cs - y * sn, oy + x * sn + y * cs, oz + z];
}

/* 模型 → 面列表。ry 是 blockstate 里的 y 旋转，flip 是 x:180（楼梯 top 半砖） */
function modelFaces(model, ry, flip, used) {
  const faces = [];
  let translucent = false;
  const flipDir = (d) => (d === 'up' ? 'down' : d === 'down' ? 'up' : d);
  for (const el of model.elements) {
    /* 元素自带旋转（火把、拉杆、按钮、铁链…）：把角点绕 origin 转过去。
     * 旋转后的面不再参与邻接剔除，光照方向仍用原朝向来近似。 */
    const rot = el.rotation;
    const [x0, y0, z0] = el.from, [x1, y1, z1] = el.to;
    for (const [dir, n] of FACES) {
      const f = el.faces && el.faces[dir];
      if (!f) continue;
      let t = texName(model.textures, f.texture);
      if (!t) continue;
      let corners;
      if (dir === 'up') corners = [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]];
      else if (dir === 'down') corners = [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]];
      else if (dir === 'north') corners = [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]];
      else if (dir === 'south') corners = [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]];
      else if (dir === 'west') corners = [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]];
      else corners = [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]];
      if (rot && rot.angle) corners = corners.map((c) => rotAbout(c, rot.origin, rot.axis, rot.angle));
      if (ry) corners = corners.map((c) => rotY(c, ry));
      let d2 = rotFaceName(dir, ry);
      let cull = f.cullface && !rot ? rotFaceName(f.cullface, ry) : null;
      if (flip) {
        corners = corners.map(([x, y, z]) => [x, 16 - y, z]);
        d2 = flipDir(d2);
        cull = cull ? flipDir(cull) : null;
      }
      let uv = f.uv || (() => {
        const t0 = el.from, t1 = el.to;
        if (dir === 'up' || dir === 'down') return [t0[0], t0[2], t1[0], t1[2]];
        if (dir === 'north' || dir === 'south') return [t0[0], 16 - t1[1], t1[0], 16 - t0[1]];
        return [t0[2], 16 - t1[1], t1[2], 16 - t0[1]];
      })();
      const sc = texW(t) / 16;
      if (sc !== 1) uv = uv.map((x) => x * sc);
      used.add(t);
      if (isForceTranslucent(model.textures[f.texture.slice(1)]) || isForceTranslucent(f.texture)) translucent = true;
      /* tintindex：26.4 的模型里一层一个下标，原版按 BlockColors 注册的图层取色。
       * 只留下标，不在这里判色——色是运行时按生物群系算的。 */
      const ti = typeof f.tintindex === 'number' ? f.tintindex : -1;
      faces.push({ dir: d2, corners, uv, tex: t, cull, ti, rot: ((Number(f.rotation) || 0) / 90) % 4 });
    }
  }
  return faces.length ? { faces, translucent } : null;
}

/* 「一份模型 + 若干朝向/半砖/开合」的方块（楼梯、门）：
 * blockstates 里同一组属性指向不同模型，统一按 facing=east 烘一份，
 * 运行时只补 facing 那 90° 的整数倍。形状键 = 去掉 facing 后的属性串（按字母序）。 */
function bakeShapes(stateJson, used) {
  const variants = stateJson.variants;
  if (!variants) return null;
  const keys = Object.keys(variants);
  if (!keys.length || !keys.every((k) => k.includes('facing='))) return null;
  const combos = new Map();
  for (const key of keys) {
    const p = Object.fromEntries(key.split(',').map((kv) => kv.split('=')));
    if (p.facing !== 'east') continue;
    const v = Array.isArray(variants[key]) ? variants[key][0] : variants[key];
    if (!v || !v.model) continue;
    const shape = Object.keys(p).filter((k) => k !== 'facing').sort().map((k) => `${k}=${p[k]}`).join(',');
    combos.set(shape, v);
  }
  if (combos.size < 2) return null;                    // facing 之外不换模型 → 老路径
  /* 默认 faces 取「blockstate 里第一个变体」的模型，和没做 shapes 时的观感一致；
   * 世界那边没有方块属性，只能吃这份默认值。 */
  const firstV = Object.values(variants)[0];
  const first = Array.isArray(firstV) ? firstV[0] : firstV;
  const shapes = {};
  let def = null;
  for (const [shape, v] of combos) {
    const model = loadModel(v.model);
    if (!model || !model.elements) continue;
    const b = modelFaces(model, v.y || 0, v.x === 180, used);
    if (!b) continue;
    shapes[shape] = b.faces;
    if (first && v.model === first.model) def = b.faces;
  }
  if (!Object.keys(shapes).length) return null;
  /* 楼梯优先用 straight:bottom 当默认（世界没有属性，画拐角会到处缺口） */
  const pref = Object.keys(shapes).find((k) => k.includes('shape=straight') && k.includes('half=bottom'));
  return { faces: (pref && shapes[pref]) || def || Object.values(shapes)[0], shapes };
}

/* 栅栏/墙：multipart = 一个柱子 + 四向连接件，条件就写在方块属性里（north=true / north=low…）。
 * 这里把「无条件件」烤成 faces，「条件件」连条件一起烤成 parts，运行时按 props 过滤。
 * 只认方向类条件（north/south/east/west/up），其他（flower_amount 之类）仍走单模型，免得多画。 */
const DIR_CONDS = new Set(['north', 'south', 'east', 'west', 'up']);
function bakeParts(stateJson, used) {
  const list = stateJson.multipart;
  const base = [];
  const parts = [];
  for (const entry of list) {
    const apply = Array.isArray(entry.apply) ? entry.apply[0] : entry.apply;
    if (!apply || !apply.model) continue;
    let cond = entry.when;
    if (Array.isArray(cond)) cond = cond[0];
    const keys = cond ? Object.keys(cond) : [];
    if (keys.some((k) => !DIR_CONDS.has(k))) return null;   // 不是连接类 multipart，交回老路径
    const model = loadModel(apply.model);
    if (!model || !model.elements) continue;
    const b = modelFaces(model, apply.y || 0, apply.x === 180, used);
    if (!b) continue;
    if (!cond) { base.push(...b.faces); continue; }
    const when = {};
    for (const [k, v] of Object.entries(cond)) when[k] = String(v);
    parts.push({ when, faces: b.faces });
  }
  if (!base.length && !parts.length) return null;
  return { faces: base, parts };
}

function bakeBlock(stateJson, used, defaultKey = null) {
  const variants = stateJson.variants || (stateJson.multipart && { '': stateJson.multipart[0].apply });
  if (!variants) return null;
  /* 方块默认状态不一定排在第一：营火默认 lit=true，第一变体却是 lit=false。
   * 世界没有属性时吃这份 faces，选错就会把营火画成没点火。 */
  const wanted = defaultKey && Object.keys(variants).find((k) => k.includes(defaultKey));
  const first = wanted ? variants[wanted] : Object.values(variants)[0];
  const v0 = Array.isArray(first) ? first[0] : first;
  if (!v0 || !v0.model) return null;
  const model = loadModel(v0.model);
  if (!model || !model.elements) return null;

  /* 十字模型（花草、火把、作物）：若干张零厚度、绕 Y 转 ±45° 的平面，单独标记，
   * 交给渲染端按 cross 画。
   * 判据不能只看「有没有 45° 旋转」—— 悬挂告示牌的链条也带 45° 旋转；也不能只看
   * 「元素数 ≤ 1」—— 原版 block/cross 是两片、block/crop 是四片。所以两个条件一起：
   * 每个元素都是零厚度平面，且每个元素要么是 ±45° 的 Y 旋转，要么整块只有一片。 */
  const isPlane = (el) => {
    const d = [el.to[0] - el.from[0], el.to[1] - el.from[1], el.to[2] - el.from[2]];
    return d.filter((v) => Math.abs(v) < 1e-6).length === 1;
  };
  const flat = model.elements.every(isPlane);
  const y45 = model.elements.every((el) => el.rotation && el.rotation.axis === 'y'
    && Math.abs(Math.abs(el.rotation.angle) - 45) < 1e-6);
  const rotEl = flat && (y45 || model.elements.length === 1)
    ? model.elements.find((el) => el.rotation && el.rotation.axis === 'y') || model.elements[0]
    : null;
  if (rotEl) {
    const faceRef = Object.values(rotEl.faces || {})[0];
    const t = texName(model.textures, (faceRef && faceRef.texture) || model.textures.particle || model.textures.cross);
    if (!t) return null;
    used.add(t);
    return { cross: true, tex: t, ti: typeof faceRef.tintindex === 'number' ? faceRef.tintindex : -1 };
  }

  if (stateJson.multipart) {
    const p = bakeParts(stateJson, used);
    if (p) return p;
  }

  /* defaultKey 只该改「默认 faces」，不能把 shapes 一起跳过：
   * 营火既有 facing 四向，也有 lit=true/false 两套模型，跳过 shapes 会让熄灭的营火仍带火。 */
  const sh = bakeShapes(stateJson, used);
  if (sh) {
    if (defaultKey) {
      const key = Object.keys(sh.shapes || {}).find((k) => k.includes(defaultKey));
      if (key) sh.faces = sh.shapes[key];
    }
    return sh;
  }

  const baked = modelFaces(model, v0.y || 0, v0.x === 180, used);
  if (!baked) return null;
  return { faces: baked.faces, ...(baked.translucent ? { t: 1 } : {}) };
}

/* 原版用实体渲染器画的方块（builtin/entity）：资源包里没有 elements，烘不出来。
 * 这里用「盒子近似」补上，比洋红占位强得多，并明确标记 synth: 1。
 * 尺寸按原版观感估的（箱体 14×10×14 + 盖 14×4×14 等），贴图借用同类方块。 */
function boxFaces(from, to, tex, skip = []) {
  const [x0, y0, z0] = from, [x1, y1, z1] = to;
  const F = [
    ['up', [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]]],
    ['down', [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]]],
    ['north', [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]]],
    ['south', [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]]],
    ['west', [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]]],
    ['east', [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]]],
  ];
  return F.filter(([d]) => !skip.includes(d)).map(([dir, corners]) => ({ dir, corners, uv: [0, 0, 16, 16], tex, cull: null }));
}

/* 头颅：方块实体，几何就是一个 8x8x8 的盒子，UV 走实体皮肤的展开图。
 * 贴图在 textures/entity/* 下，读图路径和方块贴图一致，只是名字不同。 */
const SKULL_TEX = (n) => {
  if (/skeleton/.test(n)) return [/skeleton/.test(n) && /wither/.test(n) ? 'entity/skeleton/wither_skeleton' : 'entity/skeleton/skeleton', 32];
  if (/piglin/.test(n)) return ['entity/piglin/piglin', 64];
  if (/zombie/.test(n)) return ['entity/zombie/zombie', 64];
  if (/creeper/.test(n)) return ['entity/creeper/creeper', 32];
  if (/dragon/.test(n)) return ['entity/enderdragon/dragon', 256];
  return ['entity/player/wide/steve', 64];
};
function skullFaces(tex, texH) {
  const uv = boxUV({ u: 0, v: 0, w: 8, h: 8, d: 8, texW: 64, texH });
  return boxFaces([4, 0, 4], [12, 8, 12], tex).map((f) => ({ ...f, uv: uv[f.dir] }));
}

const CHEST_TEX = (n) => (/copper/.test(n) ? 'block/oxidized_copper' : /ender/.test(n) ? 'block/obsidian' : 'block/oak_planks');
function synthBlock(name) {
  /* 告示牌：几何在 template_sign_rot_0 / template_wall_sign 里（立柱 + 板面，板面顶到 17.33）。
   * 之前 blockstate 没映射到模型，退化成了十字/平板图标。 */
  if (/(^|:)\w+_sign$/.test(name) || /(^|:)\w+_wall_sign$/.test(name)) {
    if (!/_hanging_sign$/.test(name)) {
      const isWall = /_wall_sign$/.test(name);
      const wood = name.replace(/^.*:/, '').replace(/_wall_sign$/, '').replace(/_sign$/, '');
      try {
        const tpl = isWall ? 'template_wall_sign' : 'template_sign_rot_0';
        const model = JSON.parse(fs.readFileSync(`${A}/models/block/${tpl}.json`, 'utf8'));
        model.textures = { all: `minecraft:block/${wood}_sign`, particle: `minecraft:block/${wood}_planks` };
        const r = modelFaces(model, 0, false, used);
        if (r) return { faces: r.faces, synth: 1 };
      } catch { /* 掉回通用流程 */ }
    }
  }
  /* 悬挂告示牌：pose 在 <wood>_hanging_sign_rot_0 / _attached_rot_0 / <wood>_wall_hanging_sign，
   * 板 14×10×2、链条上伸到 y=16，贴图是 32×32 的 *_hanging_sign。 */
  if (/(^|:)\w+_hanging_sign$/.test(name)) {
    const wood = name.replace(/^.*:/, '').replace(/_wall_hanging_sign$/, '').replace(/_hanging_sign$/, '');
    const tpl = /_wall_hanging_sign$/.test(name) ? `${wood}_wall_hanging_sign` : `${wood}_hanging_sign_rot_0`;
    try {
      const model = loadModel(`models/block/${tpl}`);
      if (model) {
        const r = modelFaces(model, 0, false, used);
        if (r) return { faces: r.faces, synth: 1 };
      }
    } catch { /* 掉回通用流程 */ }
  }
  /* 流体：blockstate 里没有 elements，原版靠流体渲染器；全方块近似 */
  if (/:(skeleton|wither_skeleton|zombie|creeper|dragon|player|piglin)_(wall_)?skull$|:(skeleton|wither_skeleton|zombie|creeper|dragon|player|piglin)_(wall_)?head$/.test(name)) {
    const [t, h] = SKULL_TEX(name);
    return { faces: skullFaces(t, h), synth: 1 };
  }
  if (/:conduit$/.test(name)) {
    /* 潮涌核心：3x3x3 的壳 + 中间的眼睛，这里按 8 夫的立方近似 */
    return { faces: boxFaces([4, 4, 4], [12, 12, 12], 'entity/conduit/base'), synth: 1 };
  }
  if (/(^|:)shulker_box$|_shulker_box$/.test(name)) {
    const short = name.replace(/^.*:/, '');
    const tex = `block/${short === 'shulker_box' ? 'shulker_box' : short}`;
    return {
      faces: [...boxFaces([1, 0, 1], [15, 14, 15], tex), ...boxFaces([1, 14, 1], [15, 16, 15], tex, ['down'])],
      synth: 1,
    };
  }
  if (/:decorated_pot$/.test(name)) {
    /* 陶罐：侧面直接用 decorated_pot_side（原版就是给 16x16 的一面画的），
     * 上下用 decorated_pot_base 的对应半格。之前把四个侧面硬塞进 32x32 的
     * BoxUV 区域，四块互相压边，出来是一团色块。 */
    const SIDE = 'entity/decorated_pot/decorated_pot_side';
    const BASE = 'entity/decorated_pot/decorated_pot_base';
    const side = (f) => ({ ...f, tex: SIDE, uv: [0, 0, 16, 16] });
    /* 顶/底用整块陶土：base 图里那两处有小块透明，体素化会当成洞，
     * 罐口的沿就碎成一片，看起来像散架。 */
    const cap = (f) => ({ ...f, tex: 'block/terracotta', uv: [0, 0, 16, 16] });
    /* 罐体只到 y=14，罐口再叠上去：两段不重叠，且口是封住的。
     * 之前罐体做到 16、罐口又盖在上面，重叠处 z-fighting，口又是通的，
     * 从外面能看进空壳里，看起来像四面墙散了。 */
    return {
      faces: [
        ...boxFaces([1, 0, 1], [15, 14, 15], SIDE).map((f) => (f.dir === 'up' || f.dir === 'down' ? cap(f) : side(f))),
        ...boxFaces([4, 14, 4], [12, 16, 12], SIDE).map((f) => (f.dir === 'up' || f.dir === 'down' ? cap(f) : side(f))),
      ],
      synth: 1,
    };
  }
  if (/:conduit$/.test(name)) {
    /* 潮涌核心：3x3x3 的壳 + 中间的眼睛，这里按 8 夫的立方近似 */
    return { faces: boxFaces([4, 4, 4], [12, 12, 12], 'entity/conduit/base'), synth: 1 };
  }
  if (/(^|:)shulker_box$|_shulker_box$/.test(name)) {
    const short = name.replace(/^.*:/, '');
    const tex = `block/${short === 'shulker_box' ? 'shulker_box' : short}`;
    return {
      faces: [...boxFaces([1, 0, 1], [15, 14, 15], tex), ...boxFaces([1, 14, 1], [15, 16, 15], tex, ['down'])],
      synth: 1,
    };
  }
  if (/:decorated_pot$/.test(name)) {
    /* 陶罐：罐身 + 罐口两段盒子，陶土色近似。
     * 实体贴图 decorated_pot_base 是 32x32 的专用展开图，不是方块式六面布局，
     * 按四等分贴过去会采到透明区（试过，voxelize 出 0 个 texel），所以暂不接。 */
    return {
      faces: [...boxFaces([1, 0, 1], [15, 14, 15], 'block/terracotta'),
        ...boxFaces([3, 14, 3], [13, 16, 13], 'block/terracotta', ['down'])],
      synth: 1,
    };
  }
  if (/:conduit$/.test(name)) {
    /* 潮涌核心：3x3x3 的壳 + 中间的眼睛，这里按 8 夫的立方近似 */
    return { faces: boxFaces([4, 4, 4], [12, 12, 12], 'entity/conduit/base'), synth: 1 };
  }
  if (/(^|:)shulker_box$|_shulker_box$/.test(name)) {
    const short = name.replace(/^.*:/, '');
    const tex = `block/${short === 'shulker_box' ? 'shulker_box' : short}`;
    return {
      faces: [...boxFaces([1, 0, 1], [15, 14, 15], tex), ...boxFaces([1, 14, 1], [15, 16, 15], tex, ['down'])],
      synth: 1,
    };
  }
  if (/:decorated_pot$/.test(name)) {
    /* 陶罐：一个 14x16x14 的盒子，四面各取 32x32 贴图的四分之一；
     * 陶片花纹需要额外的图案层，这里只做罐体本身。 */
    const T = 'entity/decorated_pot/decorated_pot_base';
    const quad = { north: [0, 0, 16, 16], south: [16, 0, 32, 16], east: [0, 16, 16, 32], west: [16, 16, 32, 32], up: [0, 0, 16, 8], down: [16, 24, 32, 32] };
    return { faces: boxFaces([1, 0, 1], [15, 16, 15], T).map((f) => ({ ...f, uv: quad[f.dir] })), synth: 1 };
  }
  if (/:conduit$/.test(name)) {
    /* 潮涌核心：3x3x3 的壳 + 中间的眼睛，这里按 8 夫的立方近似 */
    return { faces: boxFaces([4, 4, 4], [12, 12, 12], 'entity/conduit/base'), synth: 1 };
  }
  if (/(^|:)shulker_box$|_shulker_box$/.test(name)) {
    const short = name.replace(/^.*:/, '');
    const tex = `block/${short === 'shulker_box' ? 'shulker_box' : short}`;
    return {
      faces: [...boxFaces([1, 0, 1], [15, 14, 15], tex), ...boxFaces([1, 14, 1], [15, 16, 15], tex, ['down'])],
      synth: 1,
    };
  }
  if (/:decorated_pot$/.test(name)) {
    /* 陶罐：方块实体，几何=罐身 + 罐口；贴图借用陶土色，实体花纹未接 */
    return {
      faces: [...boxFaces([1, 0, 1], [15, 14, 15], 'block/terracotta'),
        ...boxFaces([3, 14, 3], [13, 16, 13], 'block/terracotta', ['down'])],
      synth: 1,
    };
  }
  if (/:(water|lava)$/.test(name)) {
    const t = name.endsWith('lava') ? 'block/lava_still' : 'block/water_still';
    return { faces: boxFaces([0, 0, 0], [16, 16, 16], t), synth: 1, ...(name.endsWith('water') ? { t: 1 } : {}) };
  }
  if (/(^|:)chest$|_chest$/.test(name)) {
    const t = CHEST_TEX(name);
    return { faces: [...boxFaces([1, 0, 1], [15, 10, 15], t), ...boxFaces([1, 10, 1], [15, 14, 15], t, ['down'])], synth: 1 };
  }
  if (/_wall_banner$/.test(name) || /_banner$/.test(name)) {
    /* 逆向 26.4 BannerModel / BannerFlagModel：
     *   flag addBox(-10,0,-2, 20,40,1) texOffs(0,0)
     *   bar  addBox(-10,-44,-1, 20,2,2) texOffs(0,42)
     *   pole addBox(-1,-42,-1, 2,42,2) texOffs(44,0)  仅立旗
     * 模型 y 向下，换算到方块像素坐标 y 向上后：布 4..44，杆 0..42，横杆 42..44。
     * 布比一个方块高（2.75 格），这是原版尺寸，不缩。 */
    const isWall = /_wall_banner$/.test(name);
    const color = name.replace(/^.*:/, '').replace(/_wall_banner$/, '').replace(/_banner$/, '');
    const DYE = {
      white: [249, 255, 254], orange: [240, 118, 19], magenta: [189, 68, 179], light_blue: [58, 175, 217],
      yellow: [248, 198, 39], lime: [112, 185, 25], pink: [237, 141, 172], gray: [62, 68, 71],
      light_gray: [142, 142, 134], cyan: [21, 137, 145], purple: [121, 42, 172], blue: [53, 57, 157],
      brown: [114, 71, 40], green: [84, 109, 27], red: [161, 39, 34], black: [20, 21, 25],
    };
    const clothTex = `entity/banner/cloth_${color}`;
    if (!GEN.has(clothTex)) {
      try {
        const baseImg = PNG.sync.read(fs.readFileSync(`${A}/textures/entity/banner/banner_base.png`));
        const c = DYE[color] || DYE.white;
        const out = new PNG({ width: baseImg.width, height: baseImg.height });
        for (let i = 0; i < baseImg.data.length; i += 4) {
          out.data[i] = baseImg.data[i] * c[0] / 255;
          out.data[i + 1] = baseImg.data[i + 1] * c[1] / 255;
          out.data[i + 2] = baseImg.data[i + 2] * c[2] / 255;
          out.data[i + 3] = baseImg.data[i + 3];
        }
        GEN.set(clothTex, out);
      } catch { GEN.set(clothTex, PNG.sync.read(fs.readFileSync(`${A}/textures/block/${color}_wool.png`))); }
    }
    used.add(clothTex);
    /* 44 张 64x64 图案：只有进了图集，ItemStudio 的 compose 才叠得上 */
    try {
      for (const f of fs.readdirSync(`${A}/textures/entity/banner`)) {
        if (/^banner_base\.png$/.test(f)) continue;
        used.add('entity/banner/' + f.replace(/\.png$/, ''));
      }
    } catch { /* 没有图案就只做素色 */ }
    const T = 'entity/banner/banner_base';
    const part = (box, tex, uvSet) => boxFaces(box[0], box[1], tex).map((f) => ({ ...f, uv: uvSet[f.dir] }));
    if (isWall) {
      /* 墙旗：挂在墙上，没有立杆，布从方块顶部往下垂 */
      const uvf = boxUV({ u: 0, v: 0, w: 20, h: 40, d: 1, texW: 64, texH: 64 });
      const uvb = boxUV({ u: 0, v: 42, w: 20, h: 2, d: 2, texW: 64, texH: 64 });
      return {
        faces: [
          ...part([[-2, 0, 1], [18, 40, 2]], clothTex, uvf),
          ...part([[-2, 40, 0.2], [18, 42, 1.2]], T, uvb),
        ],
        synth: 1,
      };
    }
    const uvf = boxUV({ u: 0, v: 0, w: 20, h: 40, d: 1, texW: 64, texH: 64 });
    const uvb = boxUV({ u: 0, v: 42, w: 20, h: 2, d: 2, texW: 64, texH: 64 });
    const uvp = boxUV({ u: 44, v: 0, w: 2, h: 42, d: 2, texW: 64, texH: 64 });
    return {
      faces: [
        ...part([[-2, 4, 7.4], [18, 44, 8.4]], clothTex, uvf),
        ...part([[-2, 42, 6], [18, 44, 7.4]], T, uvb),
        ...part([[7, 0, 6], [9, 42, 7.4]], T, uvp),
      ],
      synth: 1,
    };
  }
  if (/_golem_statue$/.test(name)) {
    return { faces: boxFaces([3, 0, 3], [13, 12, 13], 'block/copper_block'), synth: 1 };
  }
  return null;
}

const GEN = new Map();
/* 模型里的 uv 一律是 0..16 的空间，实际采样要按贴图宽度放大（32 的贴图 = ×2） */
const TEXW = new Map();
const texW = (t) => {
  if (GEN.has(t)) return GEN.get(t).width;
  if (TEXW.has(t)) return TEXW.get(t);
  let w = 16;
  try { const b = fs.readFileSync(`${A}/textures/${t}.png`); w = b.readUInt32BE(16); } catch { /* 缺图按 16 */ }
  TEXW.set(t, w);
  return w;
};   // 烘焙期生成的贴图（染色布面等）

/* ---- 遍历所有方块状态，收集贴图 ---- */
const blocks = {};
const used = new Set();
for (const f of blockstates) {
  const name = 'minecraft:' + f.replace('.json', '');
  /* 墙挂悬挂牌：blockstate 的默认变体带 y=270（贴墙朝向），预览里会把板转偏，
   * 文字层就跟不上；这里直接用未旋转的模型，板面和文字都在同一坐标系。 */
  if (/_wall_hanging_sign$/.test(name)) {
    const wood = name.replace(/^.*:/, '').replace(/_wall_hanging_sign$/, '');
    try {
      const m = loadModel(`block/${wood}_wall_hanging_sign`);
      const r = m && modelFaces(m, 0, false, used);
      if (r) { blocks[name] = { faces: r.faces }; continue; }
    } catch { /* 掉回通用流程 */ }
  }
  /* 悬挂告示牌：attached × rotation(0..15，22.5° 一档) 共 32 个姿态，
   * blockstate 里 rotation%4 选 rot_0..3、y=90*(rotation//4)，全部烤成 shapes。 */
  if (/(^|:)\w+_hanging_sign$/.test(name) && !/_wall_hanging_sign$/.test(name)) {
    try {
      const st = readJ(`${A}/blockstates/${f}`).variants || {};
      const shapes = {};
      let def = null;
      for (const [key, v0] of Object.entries(st)) {
        const v = Array.isArray(v0) ? v0[0] : v0;
        const m = v && loadModel(v.model);
        const r = m && modelFaces(m, v.y || 0, v.x === 180, used);
        if (!r) continue;
        shapes[key] = r.faces;
        if (!def) def = r.faces;
      }
      if (def && Object.keys(shapes).length > 1) {
        blocks[name] = { faces: def, shapes };
        continue;
      }
    } catch { /* 掉回通用流程 */ }
  }
  const syn = synthBlock(name);
  if (syn) { for (const fa of syn.faces) used.add(fa.tex); blocks[name] = syn; continue; }
  const defKey = /campfire/.test(name) ? 'lit=true' : null;
  const baked = bakeBlock(readJ(`${A}/blockstates/${f}`), used, defKey);
  if (!baked) continue;
  blocks[name] = baked.cross ? { cross: true, tex: baked.tex, ...(baked.ti >= 0 ? { ti: baked.ti } : {}) }
    : { faces: baked.faces, ...(baked.shapes ? { shapes: baked.shapes } : {}), ...(baked.parts ? { parts: baked.parts } : {}), ...(baked.translucent ? { t: 1 } : {}) };
}
/* 陶片花纹：物品/方块本身不带花纹，但挑花纹时要在运行时叠在侧面上，
 * 所以这些 16x16 的小图也要进图集，否则采样器拿不到像素。 */
let potPatterns = [];
try {
  potPatterns = fs.readdirSync(`${A}/textures/entity/decorated_pot`)
    .filter((f) => /_pottery_pattern\.png$/.test(f))
    .map((f) => 'entity/decorated_pot/' + f.replace(/\.png$/, ''));
  for (const t of potPatterns) used.add(t);
} catch { /* 资源里没有就跳过 */ }

console.log('blocks baked', Object.keys(blocks).length, 'textures used', used.size, 'pot patterns', potPatterns.length);
for (const t of EXTRA_TEX) used.add(t);
/* 银河文字用原版 SGA 字体图，不再拿 8×8 的 spell 粒子冒充。 */
used.add('font/ascii_sga');

/* ---- 打包图集 ---- */
const TILE = 16, COLS = 32;
const ATLAS_W = COLS * TILE;
const texList = [...used].sort();

/* 读每张图的真实尺寸：旗帜是 64x64、陶罐 32x32，硬按 16 裁会把它们切碎 */
const info = new Map();
/* 解包资源里没有 entity 皮肤（只抽了方块/物品贴图）；头颅/实体用 public/entity 下的原版字节补上，
 * 否则世界图集给它们留的是透明 16×16 占位，方块实体会渲染成空壳。 */
const ENTITY_FALLBACK = {
  'entity/skeleton/skeleton': 'public/entity/skull_skeleton.png',
  'entity/skeleton/wither_skeleton': 'public/entity/wither_skeleton.png',
  'entity/zombie/zombie': 'public/entity/zombie.png',
  'entity/creeper/creeper': 'public/entity/creeper.png',
  'entity/enderdragon/dragon': 'public/entity/skull_dragon.png',
  'entity/piglin/piglin': 'public/entity/piglin.png',
  'entity/player/wide/steve': 'public/entity/player_steve.png',
};
for (const t of texList) {
  const gen = GEN.get(t);
  if (gen) { info.set(t, { img: gen, w: gen.width, h: gen.height }); continue; }
  let p = `${A}/textures/${t}.png`;
  if (!exists(p) && ENTITY_FALLBACK[t] && exists(ENTITY_FALLBACK[t])) p = ENTITY_FALLBACK[t];
  if (!exists(p)) continue;
  try {
    const img = PNG.sync.read(fs.readFileSync(p));
    info.set(t, { img, w: img.width, h: img.height });
  } catch { /* 跳过坏图 */ }
}
/* 资源里没解出来的贴图（实体皮肤等）：给一块空図，保证 uv 表里有名字，
 * 渲染是空的，但面表仍然合法——与旧行为一致。 */
const blank16 = new PNG({ width: 16, height: 16 });
blank16.data.fill(0);
for (const t of texList) if (!info.has(t)) info.set(t, { img: blank16, w: 16, h: 16 });

/* 货架式：宽高都按原图尺寸放（64x64 旗帜、64x32 的书、32x32 陶罐）。
 * 超过图集宽度的动画条仍只取首帧 16x16。 */
const placed = new Map();
let cursorY = 0, cursorX = 0, rowH = 0;
const order = [...info.keys()].sort((a, b) => {
  const A = info.get(a), B = info.get(b);
  return Math.min(B.h, 512) - Math.min(A.h, 512) || B.w - A.w;
});
for (const t of order) {
  const v = info.get(t);
  let w = v.w, h = v.h;
  /* 动画条只把首帧放进图集：整条 16×320 放进 tile 会让普通方块 UV 把 20 帧压进一格。
   * 完整条另存 public/world/anim/，运行时再逐帧画回这个 16×16 tile。 */
  if (ANIM_TEX.has(t) && exists(`${A}/textures/${t}.png.mcmeta`)) h = w;
  if (w > ATLAS_W || h > 4096) { w = 16; h = 16; }
  if (cursorX + w > ATLAS_W) { cursorX = 0; cursorY += rowH; rowH = 0; }
  placed.set(t, { x: cursorX, y: cursorY, w, h });
  cursorX += w;
  rowH = Math.max(rowH, h);
}
cursorY += rowH;

const atlas = new PNG({ width: ATLAS_W, height: Math.max(1, cursorY) });
atlas.data.fill(0);
for (const [t, spot] of placed) {
  const { img } = info.get(t);
  /* 熄灭营火的 campfire_log 是带镂空的合图；不填掉透明孔，实心木架会漏出天空白格。 */
  const fillSpot = /(^|\/)campfire_log$/.test(t) ? placed.get('block/oak_log') : null;
  const fillImg = fillSpot ? info.get('block/oak_log').img : null;
  for (let y = 0; y < Math.min(spot.h, img.height); y++) {
    for (let x = 0; x < Math.min(spot.w, img.width); x++) {
      const s = (y * img.width + x) * 4;
      const d = ((spot.y + y) * atlas.width + (spot.x + x)) * 4;
      if (fillImg && img.data[s + 3] < 128) {
        const fs = ((y % fillSpot.h) * fillImg.width + (x % fillSpot.w)) * 4;
        atlas.data[d] = fillImg.data[fs]; atlas.data[d + 1] = fillImg.data[fs + 1];
        atlas.data[d + 2] = fillImg.data[fs + 2]; atlas.data[d + 3] = 255;
        continue;
      }
      atlas.data[d] = img.data[s]; atlas.data[d + 1] = img.data[s + 1];
      atlas.data[d + 2] = img.data[s + 2]; atlas.data[d + 3] = img.data[s + 3];
    }
  }
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/atlas.png`, PNG.sync.write(atlas));

/* 贴图名 → [u0,v0,u1,v1,宽,高]（半像素内缩防串色；宽高是贴图原始边长，
 * 网格归一化时要用它，不能再假设 16） */
const atlasUV = {};
for (const [t, spot] of placed) {
  /* NEAREST + 整数像素对齐，不需要半像素内缩；内缩会把 2px 宽的火把木棍压成 1.875px，
   * 边缘不断采到透明背景，表现就是木头表面一层白网格。 */
  const ix = 0, iy = 0;
  atlasUV[t] = [
    spot.x / atlas.width + ix, spot.y / atlas.height + iy,
    (spot.x + spot.w) / atlas.width - ix, (spot.y + spot.h) / atlas.height - iy,
    spot.w, spot.h,
  ];
}

/* L4 帧动画资产：把原版垂直动画条复制到 public/world/anim/，并记录它占据的图集 tile。
 * 运行时不改 UV，只把当前帧画回 tile，所以静态网格完全不用重建。 */
const anim = {};
fs.mkdirSync(`${OUT}/anim`, { recursive: true });
for (const t of ANIM_TEX) {
  const spot = placed.get(t);
  if (!spot) continue;
  const png = `${A}/textures/${t}.png`;
  const metaP = `${png}.mcmeta`;
  if (!exists(png) || !exists(metaP)) continue;
  const meta = readJ(metaP).animation || {};
  const count = Math.max(1, Math.floor(info.get(t).h / info.get(t).w));
  const raw = Array.isArray(meta.frames) ? meta.frames : null;
  const frames = raw ? raw.map((f) => (typeof f === 'object' ? f.index : f)).filter((i) => Number.isInteger(i) && i >= 0 && i < count) : null;
  const frametime = Math.max(1, meta.frametime || 1);
  const file = 'anim/' + t.replace(/[^a-z0-9]+/gi, '__') + '.png';
  fs.copyFileSync(png, `${OUT}/${file}`);
  anim[t] = { file, x: spot.x, y: spot.y, w: spot.w, h: spot.h, count, frames, frametime };
}
/* 花盆里的植物：原版是「陶盆模型 + 十字植被」两层，我们的面表只能表达一层，
 * 所以把十字摊成两片真实的面，和盆体合并成一个纯面表方块——读端不用改。
 * 两片对角线取 0.05–0.95，和 block/cross 的口径一致。 */
function crossQuads(tex) {
  const A = [[0.05, 1, 0.05], [0.95, 1, 0.95], [0.95, 0, 0.95], [0.05, 0, 0.05]];
  const B = [[0.95, 1, 0.05], [0.05, 1, 0.95], [0.05, 0, 0.95], [0.95, 0, 0.05]];
  return [A, B].map((corners) => ({ dir: 'north', corners, uv: [0, 0, 16, 16], tex, cull: null }));
}
if (blocks['minecraft:flower_pot']) {
  const potFaces = blocks['minecraft:flower_pot'].faces;
  let fixed = 0;
  for (const [name, b] of Object.entries(blocks)) {
    if (!/^minecraft:potted_/.test(name) || !b.cross) continue;
    blocks[name] = { faces: [...potFaces, ...crossQuads(b.tex)], synth: 1 };
    fixed++;
  }
  console.log('potted 合成', fixed);
}

/* ---- v2：几何模板 + 贴图引用（读端 decode.js 展开回 v1 形状） ---- */
function packV2(blocks) {
  const geoms = [], gid = new Map(), tex = [], tid = new Map();
  const geo = (f) => {
    const key = JSON.stringify([DIRNUM[f.dir], ...f.corners.flat(), ...f.uv, f.rot | 0]);
    if (!gid.has(key)) { gid.set(key, geoms.length); geoms.push([DIRNUM[f.dir], ...f.corners.flat(), ...f.uv, f.rot | 0]); }
    if (!tid.has(f.tex)) { tid.set(f.tex, tex.length); tex.push(f.tex); }
    const pair = [gid.get(key), tid.get(f.tex)];
    if (f.ti >= 0) pair.push(f.ti);
    return pair;
  };
  const out = {};
  for (const [name, b] of Object.entries(blocks)) {
    const o = {};
    if (b.faces) o.f = b.faces.map(geo);
    if (b.shapes) { o.s = {}; for (const [k, list] of Object.entries(b.shapes)) o.s[k] = list.map(geo); }
    if (b.parts) o.p = b.parts.map((pt) => ({ when: pt.when, faces: pt.faces.map(geo) }));
    if (b.cross) o.cross = 1;
    if (b.cross && b.ti >= 0) o.i = b.ti;
    if (b.synth) o.synth = 1;
    if (b.t) o.t = 1;
    /* 十字/合成方块没有面表，网格靠这一条默认贴图采样；不带就是整个图集的乱纹 */
    if (b.tex) {
      /* 十字方块从不经过 geo()，贴图名得自己登记，否则索引是 undefined */
      if (!tid.has(b.tex)) { tid.set(b.tex, tex.length); tex.push(b.tex); }
      o.x = tid.get(b.tex);
    }
    out[name] = o;
  }
  return { v: 2, dirs: Object.keys(DIRNUM), geoms, tex, blocks: out };
}
const DIRNUM = { up: 0, down: 1, west: 2, north: 3, east: 4, south: 5 };
const packed = { ...packV2(blocks), uv: atlasUV, anim, atlasW: atlas.width, atlasH: atlas.height };
fs.writeFileSync(`${OUT}/blocks.min.json`, JSON.stringify(packed));
console.log('blocks.min.json', (fs.statSync(`${OUT}/blocks.min.json`).size / 1024).toFixed(0) + 'KB',
  'geoms', packed.geoms.length, 'tex', packed.tex.length);

/* v1 只给离线分析用：默认不写进 public，避免 dist 多背 3.9MB */
if (process.env.BAKE_V1) fs.writeFileSync(`${OUT}/blocks.json`, JSON.stringify({ tile: TILE, cols: COLS, atlasW: atlas.width, atlasH: atlas.height, uv: atlasUV, blocks }));
console.log('atlas', atlas.width + 'x' + atlas.height, fs.existsSync(`${OUT}/blocks.json`) ? 'blocks.json ' + (fs.statSync(`${OUT}/blocks.json`).size / 1024).toFixed(0) + 'KB' : '(v1 未写)');
