/* ModelStudio B4 · Java 模型 display 变换（物品展示模式）
 *
 * 对照 Blockbench v5.2.4 `js/display_mode/display_mode.js`：
 *   - slots 顺序：thirdperson_righthand / thirdperson_lefthand / firstperson_righthand /
 *     firstperson_lefthand / ground / gui / head / embedded / fixed / on_shelf；
 *   - DisplaySlot 默认值 + extend：scale 取绝对值，负的轴转成 mirror 布尔；
 *   - export()：全默认的槽不输出；rotation/translation 零省略；scale 非 1 或有 mirror 时把 mirror 写回负号；
 *     rotation_pivot / scale_pivot 非 0 才输出；
 *   - updateDisplayBase：左手预览把 rotation.y/z、translation.x 取反；
 *     rotation_pivot/scale_pivot 以 16 倍换算（Blockbench 模型空间 0..16），
 *     位置修正为 position -= R*(rp*16) - rp*16；position += R*(sp*16) * (1-scale)；
 *     预览矩阵 = T(position) · R(欧拉 XYZ) · S(带 mirror 符号)。
 * 我们的 ModelDoc 顶点在 0..16，所以围绕中心 [8,8,8] 做同一变换（Blockbench display 场景
 * 把模型挪到原点、pivot 为 0；这里等价地先减中心再加回）。
 */
//    GitHub@StarsailsClover

export const DISPLAY_SLOTS = Object.freeze([
  'thirdperson_righthand', 'thirdperson_lefthand',
  'firstperson_righthand', 'firstperson_lefthand',
  'ground', 'gui', 'head', 'embedded', 'fixed', 'on_shelf',
]);

export const DISPLAY_SLOT_LABELS = Object.freeze({
  thirdperson_righthand: '第三人称右手',
  thirdperson_lefthand: '第三人称左手',
  firstperson_righthand: '第一人称右手',
  firstperson_lefthand: '第一人称左手',
  ground: '地面', gui: 'GUI', head: '头部', embedded: '嵌入', fixed: '展示框', on_shelf: '货架',
});

export const DISPLAY_DEFAULTS = Object.freeze({
  rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1],
  rotation_pivot: [0, 0, 0], scale_pivot: [0, 0, 0], mirror: [false, false, false],
});

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : (Number.isFinite(Number(v)) && v !== '' && v !== null && v !== undefined ? Number(v) : d));
const vec3 = (v, d) => [0, 1, 2].map((i) => num(v?.[i], d[i]));
const allEq = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
const clean = (v) => (Object.is(v, -0) ? 0 : v);

/* raw display 槽 → 规范槽对象（scale 取绝对值，负值转 mirror；缺字段补默认） */
export function normalizeDisplaySlot(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const rot = vec3(r.rotation, DISPLAY_DEFAULTS.rotation).map(clean);
  const tr = vec3(r.translation, DISPLAY_DEFAULTS.translation).map(clean);
  const rawScale = vec3(r.scale, DISPLAY_DEFAULTS.scale);
  const mirror = [0, 1, 2].map((i) => !!(r.mirror ? r.mirror[i] : false) || rawScale[i] < 0);
  const scale = rawScale.map((v) => Math.abs(v));
  return {
    rotation: rot,
    translation: tr,
    scale,
    mirror,
    rotation_pivot: vec3(r.rotation_pivot, DISPLAY_DEFAULTS.rotation_pivot).map(clean),
    scale_pivot: vec3(r.scale_pivot, DISPLAY_DEFAULTS.scale_pivot).map(clean),
  };
}

export function isDefaultDisplaySlot(slot) {
  const s = normalizeDisplaySlot(slot);
  return allEq(s.rotation, [0, 0, 0]) && allEq(s.translation, [0, 0, 0]) && allEq(s.scale, [1, 1, 1])
    && !s.mirror.some(Boolean) && allEq(s.rotation_pivot, [0, 0, 0]) && allEq(s.scale_pivot, [0, 0, 0]);
}

/* 槽对象 → Java/bbmodel 紧凑写法的对象；全默认返回 null（同 Blockbench DisplaySlot.export） */
export function exportDisplaySlot(raw) {
  const s = normalizeDisplaySlot(raw);
  const o = {};
  if (!allEq(s.rotation, [0, 0, 0])) o.rotation = s.rotation;
  if (!allEq(s.translation, [0, 0, 0])) o.translation = s.translation;
  if (!allEq(s.scale, [1, 1, 1]) || s.mirror.some(Boolean)) {
    o.scale = s.scale.map((v, i) => clean(s.mirror[i] ? -v : v));
  }
  if (!allEq(s.rotation_pivot, [0, 0, 0])) o.rotation_pivot = s.rotation_pivot;
  if (!allEq(s.scale_pivot, [0, 0, 0])) o.scale_pivot = s.scale_pivot;
  return Object.keys(o).length ? o : null;
}

/* doc.display / raw display → 只含非默认槽、按标准槽顺序的 display 对象 */
export function exportDisplay(display) {
  const src = display && typeof display === 'object' && !Array.isArray(display) ? display : {};
  const out = {};
  for (const slot of DISPLAY_SLOTS) {
    if (!src[slot]) continue;
    const e = exportDisplaySlot(src[slot]);
    if (e) out[slot] = e;
  }
  return out;
}

export function getDisplaySlot(docOrDisplay, slotId) {
  const src = docOrDisplay && docOrDisplay.display ? docOrDisplay.display : docOrDisplay;
  return normalizeDisplaySlot(src && typeof src === 'object' ? src[slotId] : null);
}

/* 不可变更新：合并 patch（rotation/translation/scale/mirror/...），空槽删除；返回新 doc 或 display 对象 */
export function patchDisplay(display, slotId, patch = {}) {
  const src = display && typeof display === 'object' ? display : {};
  const cur = normalizeDisplaySlot(src[slotId]);
  const next = { ...cur, ...patch };
  if (patch.rotation) next.rotation = vec3(patch.rotation, cur.rotation).map(clean);
  if (patch.translation) next.translation = vec3(patch.translation, cur.translation).map(clean);
  if (patch.scale) next.scale = vec3(patch.scale, cur.scale).map((v) => Math.abs(v));
  if (patch.mirror) next.mirror = [0, 1, 2].map((i) => !!patch.mirror[i]);
  if (patch.rotation_pivot) next.rotation_pivot = vec3(patch.rotation_pivot, cur.rotation_pivot).map(clean);
  if (patch.scale_pivot) next.scale_pivot = vec3(patch.scale_pivot, cur.scale_pivot).map(clean);
  const out = { ...src };
  const e = exportDisplaySlot(next);
  if (e) out[slotId] = e; else delete out[slotId];
  return out;
}

/* 三.js Euler 'XYZ' 的旋转矩阵（行主序 3x3），degree → rows */
export function rotationMatrixXYZ(deg) {
  const [rx, ry, rz] = deg.map((d) => num(d, 0) * Math.PI / 180);
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
  const ae = a * e, af = a * f, be = b * e, bf = b * f;
  return [
    [c * e, -c * f, d],
    [af + be * d, ae - bf * d, -b * c],
    [bf - ae * d, be + af * d, a * c],
  ];
}

const mulMV = (m, v) => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];

/* 预览仿射：返回 { rotation, scale, position, center, apply(p) }。
 * 复刻 Blockbench updateDisplayBase（左手取反、pivot 修正），坐标单位 1/16 方块（ModelDoc 单位）。 */
export function displayTransform(slotId, raw, center = [8, 8, 8]) {
  const s = normalizeDisplaySlot(raw);
  const sign = String(slotId || '').includes('lefthand') ? -1 : 1;
  const rotation = [s.rotation[0], s.rotation[1] * sign, s.rotation[2] * sign];
  const R = rotationMatrixXYZ(rotation);
  const scale = s.scale.map((v, i) => (s.mirror[i] ? -v : v));
  const position = [s.translation[0] * sign, s.translation[1], s.translation[2]];
  if (!allEq(s.rotation_pivot, [0, 0, 0])) {
    const pv = s.rotation_pivot.map((v) => v * 16);
    const rv = mulMV(R, pv);
    for (let i = 0; i < 3; i++) position[i] -= rv[i] - pv[i];
  }
  if (!allEq(s.scale_pivot, [0, 0, 0])) {
    const sv = s.scale_pivot.map((v) => v * 16);
    const rv = mulMV(R, sv);
    for (let i = 0; i < 3; i++) position[i] += rv[i] * (1 - s.scale[i]);
  }
  const apply = (p) => {
    const q = [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
    const scaled = [q[0] * scale[0], q[1] * scale[1], q[2] * scale[2]];
    const rot = mulMV(R, scaled);
    return [rot[0] + position[0] + center[0], rot[1] + position[1] + center[1], rot[2] + position[2] + center[2]];
  };
  return { slotId, rotation, scale, position, center, apply };
}

export function displayPoint(doc, slotId, p, center = [8, 8, 8]) {
  const raw = doc?.display?.[slotId];
  if (!raw) return p.slice();
  return displayTransform(slotId, raw, center).apply(p);
}
