/* ModelDoc 编辑操作（纯函数，返回新 doc，不修改入参）
 * 口径：立方体 / 面 / 贴图字段全部走 doc.js 的 normalize*，保证编辑后的文档依旧合法可导出。
 */
//    GitHub@StarsailsClover

import {
  FACE_NAMES, createModel, createCube, createTexture, normalizeCube, normalizeFace, normalizeTexture, normalizeModel,
  newUuid, boxUV, outlinerCubes,
} from './doc.js';

export function emptyModelDoc(init = {}) {
  return createModel({ name: 'model', ...init });
}

export function findCube(doc, uuid) {
  return (doc.elements || []).find((el) => el.uuid === uuid) || null;
}

export function findTexture(doc, uuid) {
  return (doc.textures || []).find((t) => t.uuid === uuid) || null;
}

export function patchDoc(doc, patch = {}) {
  return normalizeModel({ ...doc, ...patch });
}

/* 默认新立方体：8³ 放在 [4,0,4]（16³ 方块空间的底部中央）
 * 面的 uv 初始是零矩形，首次绑贴图时 bindFaceTexture 会铺满整张贴图。 */
export function defaultCubeInit(doc, init = {}) {
  return {
    name: nextCubeName(doc),
    from: [4, 0, 4],
    to: [12, 8, 12],
    box_uv: !!doc?.box_uv,
    faces: Object.fromEntries(FACE_NAMES.map((f) => [f, { uv: [0, 0, 0, 0] }])),
    ...init,
  };
}

function nextCubeName(doc) {
  const names = new Set((doc.elements || []).map((el) => el.name));
  for (let i = 1; i < 10000; i++) {
    const n = `cube${i}`;
    if (!names.has(n)) return n;
  }
  return `cube_${newUuid().slice(0, 4)}`;
}

/* 往大纲里插：默认追加到根列表末尾；afterUuid 给出时插到它后面（同层） */
function insertOutline(list, uuid, afterUuid) {
  if (!afterUuid) return [...list, uuid];
  let done = false;
  const walk = (arr) => {
    const out = [];
    for (const item of arr) {
      if (typeof item === 'string' && item === afterUuid) {
        out.push(item, uuid);
        done = true;
      } else if (item && typeof item === 'object' && Array.isArray(item.children)) {
        out.push({ ...item, children: walk(item.children) });
      } else {
        out.push(item);
      }
    }
    return out;
  };
  const res = walk(list);
  return done ? res : [...res, uuid];
}

function removeFromOutline(list, uuid) {
  const out = [];
  for (const item of list) {
    if (typeof item === 'string') {
      if (item !== uuid) out.push(item);
    } else if (item && typeof item === 'object' && Array.isArray(item.children)) {
      out.push({ ...item, children: removeFromOutline(item.children, uuid) });
    } else {
      out.push(item);
    }
  }
  return out;
}

export function insertCube(doc, cube = null, opts = {}) {
  const base = defaultCubeInit(doc);
  const el = createCube(cube ? { ...base, ...cube, faces: cube.faces || base.faces } : base);
  const next = {
    ...doc,
    elements: [...(doc.elements || []), el],
    outliner: insertOutline(doc.outliner || [], el.uuid, opts.afterUuid || null),
  };
  return { doc: next, uuid: el.uuid };
}

export function removeCube(doc, uuid) {
  if (!findCube(doc, uuid)) return doc;
  return {
    ...doc,
    elements: (doc.elements || []).filter((el) => el.uuid !== uuid),
    outliner: removeFromOutline(doc.outliner || [], uuid),
  };
}

export function duplicateCube(doc, uuid) {
  const src = findCube(doc, uuid);
  if (!src) return { doc, uuid: null };
  const copy = createCube({ ...src, uuid: newUuid(), name: `${src.name}_copy` });
  const next = {
    ...doc,
    elements: [...doc.elements, copy],
    outliner: insertOutline(doc.outliner || [], copy.uuid, uuid),
  };
  return { doc: next, uuid: copy.uuid };
}

export function patchCube(doc, uuid, patch) {
  let changed = false;
  const elements = (doc.elements || []).map((el) => {
    if (el.uuid !== uuid) return el;
    changed = true;
    /* faces 单独用 patchFace；这里整体归一化不会丢现有面 */
    return normalizeCube({ ...el, ...patch });
  });
  return changed ? { ...doc, elements } : doc;
}

export function patchFace(doc, uuid, dir, patch) {
  if (!FACE_NAMES.includes(dir)) return doc;
  let changed = false;
  const elements = (doc.elements || []).map((el) => {
    if (el.uuid !== uuid) return el;
    changed = true;
    const faces = { ...el.faces, [dir]: normalizeFace({ ...el.faces[dir], ...patch }) };
    return { ...el, faces };
  });
  return changed ? { ...doc, elements } : doc;
}

/* box UV 开关：打开时按 boxUV 展开表写回逐面 uv（Blockbench applyBoxUV 的语义）；
 * 关闭时保留当前 uv（就是刚才展开表的值），各面再独立编辑。 */
export function setCubeBoxUV(doc, uuid, on) {
  let changed = false;
  const elements = (doc.elements || []).map((el) => {
    if (el.uuid !== uuid) return el;
    changed = true;
    const next = { ...el, box_uv: !!on };
    if (on) {
      const table = boxUV(next);
      next.faces = Object.fromEntries(FACE_NAMES.map((dir) => [dir, { ...el.faces[dir], uv: table[dir] }]));
    }
    return normalizeCube(next);
  });
  return changed ? { ...doc, elements } : doc;
}

/* 整体切 box UV：所有立方体一起开关（Blockbench 顶栏的 Box UV 按钮） */
export function setModelBoxUV(doc, on) {
  let next = { ...doc, box_uv: !!on };
  for (const el of doc.elements || []) next = setCubeBoxUV(next, el.uuid, on);
  return next;
}

export function nextTextureId(doc) {
  let max = -1;
  for (const t of doc.textures || []) {
    const n = parseInt(t.id, 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return String(max + 1);
}

export function addTexture(doc, init = {}) {
  const res = doc.resolution || { width: 16, height: 16 };
  const t = createTexture({ id: nextTextureId(doc), ...init }, res);
  /* 名字唯一化 */
  const names = new Set((doc.textures || []).map((x) => x.name));
  let name = t.name || 'texture';
  if (names.has(name)) {
    const ext = /\.png$/i.test(name) ? '.png' : '';
    const base = ext ? name.slice(0, -ext.length) : name;
    for (let i = 2; i < 1000; i++) {
      if (!names.has(`${base}_${i}${ext}`)) { name = `${base}_${i}${ext}`; break; }
    }
  }
  const tex = normalizeTexture({ ...t, name }, res);
  return { doc: { ...doc, textures: [...(doc.textures || []), tex] }, uuid: tex.uuid };
}

export function patchTexture(doc, uuid, patch) {
  let changed = false;
  const textures = (doc.textures || []).map((t) => {
    if (t.uuid !== uuid) return t;
    changed = true;
    return normalizeTexture({ ...t, ...patch }, doc.resolution);
  });
  return changed ? { ...doc, textures } : doc;
}

export function removeTexture(doc, uuid) {
  if (!findTexture(doc, uuid)) return doc;
  const textures = doc.textures.filter((t) => t.uuid !== uuid);
  const elements = doc.elements.map((el) => {
    let touched = false;
    const faces = {};
    for (const dir of FACE_NAMES) {
      const f = el.faces[dir];
      if (f.texture === uuid) { touched = true; faces[dir] = { ...f, texture: null }; } else faces[dir] = f;
    }
    return touched ? { ...el, faces } : el;
  });
  return { ...doc, textures, elements };
}

/* 给立方体某个面绑贴图：该面 uv 还是零矩形时顺手铺满整张贴图（uv_width × uv_height） */
export function bindFaceTexture(doc, cubeUuid, dir, texUuid) {
  const el = findCube(doc, cubeUuid);
  if (!el) return doc;
  const f = el.faces[dir];
  const tex = texUuid ? findTexture(doc, texUuid) : null;
  const patch = { texture: texUuid || null };
  const uv = f.uv;
  const degenerate = uv[0] === uv[2] && uv[1] === uv[3];
  if (tex && degenerate) {
    const rw = tex.uv_width || doc.resolution?.width || 16;
    const rh = tex.uv_height || doc.resolution?.height || 16;
    patch.uv = [0, 0, rw, rh];
  }
  return patchFace(doc, cubeUuid, dir, patch);
}

export function bindCubeTexture(doc, cubeUuid, texUuid) {
  let next = doc;
  const el = findCube(doc, cubeUuid);
  if (!el) return doc;
  for (const dir of FACE_NAMES) next = bindFaceTexture(next, cubeUuid, dir, texUuid);
  return next;
}

/* UV 矩形按 90° 顺时针旋转（宽高互换，中心不变）：给逐面 UV 编辑器的「转 UV」按钮用 */
export function rotateFaceUVRect(doc, cubeUuid, dir) {
  const el = findCube(doc, cubeUuid);
  if (!el) return doc;
  const [u0, v0, u1, v1] = el.faces[dir].uv;
  const cx = (u0 + u1) / 2, cy = (v0 + v1) / 2;
  const hw = Math.abs(u1 - u0) / 2, hh = Math.abs(v1 - v0) / 2;
  return patchFace(doc, cubeUuid, dir, { uv: [cx - hh, cy - hw, cx + hh, cy + hw].map((v) => +v.toFixed(3)) });
}

/* 模型统计：立方体数 / 面数 / 已挂贴图面数 / 三角形数（给标题栏与调试钩子） */
export function modelStats(doc) {
  const cubes = outlinerCubes(doc).length;
  let faces = 0, textured = 0;
  for (const el of doc.elements || []) {
    for (const dir of FACE_NAMES) {
      const f = el.faces[dir];
      if (f.enabled === false) continue;
      faces++;
      if (f.texture) textured++;
    }
  }
  return { cubes, textures: (doc.textures || []).length, faces, textured, triangles: faces * 2 };
}