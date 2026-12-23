/* ModelDoc ⇄ Minecraft Java 方块/物品模型 JSON（资源包 assets/<ns>/models 下的 .json）
 *
 * 对照 Blockbench v5.2.4 `js/formats/java/java_block.ts`：
 *   - compile：
 *       * `from/to` 先把 `inflate` 烘焙进去（from-inflate / to+inflate），JSON 里不再有 inflate；
 *       * `shade:false` 只在 26.3 之前的格式写；26.3+ 用 `shade_direction_override`（Cube 属性同名）；
 *       * `light_emission` 非 0 才写；
 *       * 坐标限 [-16, 32]（Java 模型的硬约束）；
 *       * 旋转：>= 1.21.11 不再限单轴/±45°，多轴或 |angle|>45 写 `rotation:{x,y,z,origin}`
 *         （Blockbench 的 Format.rotation_limit = !compare(version, '>=', '1.21.11')）；
 *         否则写 `rotation:{angle,axis,origin}`；`rescale` 写 `rotation.rescale`；
 *       * 面：`uv` 按 `n * 16 / resolution` 换算，`rotation`/`cullface`/`tintindex`（tint>=0）
 *         只在非默认时写；`texture` 是 `#<贴图 id>`，没挂贴图的面整面省略；
 *       * 没有任何带贴图的面 → 写 `color`（编辑器标记色）；没有面的立方体整个不导出；
 *       * 根字段：`format_version`、`credit`、`parent`、`ambientocclusion:false`、
 *         `texture_size`（非 16×16 时）、`textures`（只列用到的 + particle）、`elements`、
 *         `display`、`gui_light:'front'`；
 *   - parse：同一套规则反过来（uv × resolution / 16、`#id` → 贴图、旋转/缩放）。
 *
 * 26.4 是当前默认目标版本（`java_block_version`）。
 */
//    GitHub@StarsailsClover

import {
  FACE_NAMES,
  normalizeCube,
  normalizeModel,
  normalizeTexture,
  outlinerCubes,
} from './doc.js';
import { exportDisplay } from './display.js';

/* 数字点分版本比较：'26.4' vs '1.21.11' → 1；'26.3' vs '26.4' → -1 */
export function compareVersion(a, b) {
  const pa = String(a ?? '').split(/[.\-+_ ]/).map((s) => parseInt(s, 10)).filter((n) => Number.isFinite(n));
  const pb = String(b ?? '').split(/[.\-+_ ]/).map((s) => parseInt(s, 10)).filter((n) => Number.isFinite(n));
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/* 某个 java_block 版本的格式开关（Blockbench 里对应的 getter） */
export function javaCapabilities(formatVersion) {
  const version = String(formatVersion || '26.4');
  return {
    version,
    /* >= 26.3：shade:false 换成 shade_direction_override */
    shadeDirectionOverride: compareVersion(version, '26.3') >= 0,
    /* < 1.21.11：只允许单轴且 |angle| <= 45° 的旋转 */
    rotationLimit: compareVersion(version, '1.21.11') < 0,
  };
}

export const JAVA_COORD_LIMITS = Object.freeze([-16, 32]);

const round6 = (n) => Math.round(n * 1e6) / 1e6;

function texId(doc, index) {
  return doc.textures[index].id || String(index);
}

/* doc → Java 方块模型 JSON 对象。
 * options: { formatVersion?, cubeName=true, pivots=false }
 */
export function toJavaBlockModel(doc, options = {}) {
  const model = normalizeModel(doc);
  const version = String(options.formatVersion || model.java_block_version || '26.4');
  const cap = javaCapabilities(version);
  const rw = model.resolution.width;
  const rh = model.resolution.height;

  const textureRef = (uuid) => {
    const idx = model.textures.findIndex((t) => t.uuid === uuid);
    if (idx < 0) return null;
    return { key: texId(model, idx), link: `#${texId(model, idx)}` };
  };
  const usedTextures = new Set();

  const elements = [];
  for (const el of outlinerCubes(model, { exportOnly: true })) {
    if (!el.export) continue;
    const e = {};
    if (options.cubeName !== false && el.name && el.name !== 'cube') e.name = el.name;
    e.from = [el.from[0] - el.inflate, el.from[1] - el.inflate, el.from[2] - el.inflate];
    e.to = [el.to[0] + el.inflate, el.to[1] + el.inflate, el.to[2] + el.inflate];
    if (!cap.shadeDirectionOverride && el.shade === false) e.shade = false;
    if (cap.shadeDirectionOverride && el.shade_direction_override) {
      e.shade_direction_override = el.shade_direction_override;
    }
    if (el.light_emission) e.light_emission = el.light_emission;

    /* 旋转 / rescale */
    const rot = el.rotation;
    const nonZero = rot.map((v) => v !== 0);
    const hasRotation = nonZero.some(Boolean);
    if (hasRotation || el.rescale || (options.pivots && el.origin.some((v) => v !== 0))) {
      const r = {};
      const multi = !cap.rotationLimit && (nonZero.filter(Boolean).length > 1 || rot.some((v) => Math.abs(v) > 45));
      if (multi) {
        r.x = rot[0];
        r.y = rot[1];
        r.z = rot[2];
      } else {
        const axisIdx = nonZero.indexOf(true);
        if (axisIdx >= 0) {
          r.angle = rot[axisIdx];
          r.axis = ['x', 'y', 'z'][axisIdx];
        } else {
          r.angle = 0;
          r.axis = 'y';
        }
      }
      r.origin = el.origin.slice();
      if (el.rescale) r.rescale = true;
      e.rotation = r;
    }

    /* 面 */
    const faces = {};
    let hasTexture = false;
    for (const dir of FACE_NAMES) {
      const f = el.faces[dir];
      if (f.texture === null) continue;
      const t = {};
      if (f.enabled !== false) {
        t.uv = [round6(f.uv[0] * 16 / rw), round6(f.uv[1] * 16 / rh), round6(f.uv[2] * 16 / rw), round6(f.uv[3] * 16 / rh)];
      }
      if (f.rotation) t.rotation = f.rotation;
      const ref = textureRef(f.texture);
      if (ref) {
        t.texture = ref.link;
        usedTextures.add(ref.key);
        hasTexture = true;
      } else {
        t.texture = '#missing';
      }
      if (f.cullface) t.cullface = f.cullface;
      if (f.tint >= 0) t.tintindex = f.tint;
      faces[dir] = t;
    }
    if (!Object.keys(faces).length) continue;
    e.faces = faces;
    if (!hasTexture) e.color = el.color;
    elements.push(e);
  }

  const blockmodel = { format_version: version };
  if (model.credit) blockmodel.credit = model.credit;
  if (model.parent) blockmodel.parent = model.parent;
  if (model.ambientocclusion === false) blockmodel.ambientocclusion = false;
  if (rw !== 16 || rh !== 16) blockmodel.texture_size = [rw, rh];

  /* 贴图：只列出被引用的；没有立方体但有 parent（纯纹理/纯 display 模型）时全列 */
  const isTexturesOnly = elements.length === 0 && !!model.parent;
  const textures = {};
  let texCount = 0;
  model.textures.forEach((t, i) => {
    const key = t.particle ? 'particle' : texId(model, i);
    if (!t.particle && !isTexturesOnly && !usedTextures.has(key)) return;
    const link = t.path || t.name;
    if (!link) return;
    textures[key] = link;
    texCount++;
  });
  if (texCount) blockmodel.textures = textures;
  if (elements.length) blockmodel.elements = elements;
  if (options.frontGuiLight) blockmodel.gui_light = 'front';
  const display = exportDisplay(model.display);
  if (Object.keys(display).length) blockmodel.display = display;
  return blockmodel;
}

/* Java 模型 JSON → doc。缺的 `#id` 贴图会建一个只带 id/path 的占位贴图，不丢引用。 */
export function fromJavaBlockModel(input, options = {}) {
  const json = typeof input === 'string' ? JSON.parse(input) : input;
  if (!json || typeof json !== 'object') throw new Error('java model: 不是对象');
  const rw = Array.isArray(json.texture_size) && json.texture_size.length >= 2
    ? Math.max(1, parseInt(json.texture_size[0], 10) || 16)
    : 16;
  const rh = Array.isArray(json.texture_size) && json.texture_size.length >= 2
    ? Math.max(1, parseInt(json.texture_size[1], 10) || 16)
    : 16;
  const resolution = { width: rw, height: rh };

  const textures = [];
  const uuidById = new Map();
  if (json.textures && typeof json.textures === 'object') {
    for (const key of Object.keys(json.textures)) {
      const raw = json.textures[key];
      const path = typeof raw === 'object' && raw ? raw.sprite : raw;
      const t = normalizeTexture({ id: key, name: path, path, width: rw, height: rh, particle: key === 'particle' }, resolution);
      textures.push(t);
      uuidById.set(key, t.uuid);
    }
  }
  const ensureTexture = (id) => {
    if (!uuidById.has(id)) {
      const t = normalizeTexture({ id, name: `#${id}`, path: '', width: rw, height: rh }, resolution);
      textures.push(t);
      uuidById.set(id, t.uuid);
    }
    return uuidById.get(id);
  };

  const elements = (Array.isArray(json.elements) ? json.elements : [])
    .filter((raw) => raw && typeof raw === 'object')
    .map((raw) => {
      const el = { ...raw, type: 'cube' };
      /* 26.3 之前的 shade:false 在 26.3+ 的语义里就是 shade_direction_override:up
       * （Blockbench java_block parse 对 java_cube_shade_direction_override 格式的处理） */
      if (raw.shade === false && !raw.shade_direction_override) el.shade_direction_override = 'up';
      const rot = raw.rotation;
      if (rot && typeof rot === 'object') {
        if (rot.axis) {
          const idx = ['x', 'y', 'z'].indexOf(rot.axis);
          el.rotation = idx >= 0 ? [0, 1, 2].map((i) => (i === idx ? Number(rot.angle) || 0 : 0)) : [0, 0, 0];
        } else {
          el.rotation = [Number(rot.x) || 0, Number(rot.y) || 0, Number(rot.z) || 0];
        }
        if (Array.isArray(rot.origin)) el.origin = rot.origin.slice(0, 3);
        el.rescale = rot.rescale === true;
      }
      if (raw.shade_direction_override) el.shade = true;
      el.faces = {};
      const rawFaces = raw.faces && typeof raw.faces === 'object' ? raw.faces : {};
      for (const dir of FACE_NAMES) {
        const f = rawFaces[dir];
        if (!f || typeof f !== 'object') continue;
        let texture = null;
        if (typeof f.texture === 'string' && f.texture && f.texture !== '#missing') {
          texture = ensureTexture(f.texture.replace(/^#/, ''));
        }
        const uv = Array.isArray(f.uv) && f.uv.length >= 4
          ? [f.uv[0] * rw / 16, f.uv[1] * rh / 16, f.uv[2] * rw / 16, f.uv[3] * rh / 16]
          : (f.uv === undefined ? null : [0, 0, 0, 0]);
        el.faces[dir] = {
          uv: uv || undefined,
          texture,
          rotation: f.rotation || 0,
          tint: typeof f.tintindex === 'number' ? f.tintindex : -1,
          cullface: f.cullface || null,
        };
      }
      return normalizeCube(el);
    });

  return normalizeModel({
    name: options.name || 'model',
    model_format: 'java_block',
    resolution,
    box_uv: false,
    parent: typeof json.parent === 'string' ? json.parent : '',
    credit: typeof json.credit === 'string' ? json.credit : '',
    ambientocclusion: json.ambientocclusion !== false,
    java_block_version: typeof json.format_version === 'string' ? json.format_version : '26.4',
    display: json.display && typeof json.display === 'object' ? json.display : {},
    textures,
    elements,
    outliner: elements.map((el) => el.uuid),
    animations: [],
  });
}