/* 资源包定义配置（B8）：方块状态 variants / weighted、父模型 parent、物品 26.4 范围覆盖
 *
 * 只做纯数据归一化、校验与 JSON 生成，不依赖 DOM，供 ModelDoc / exportPack / ModelStudio 共用。
 * 口径（Minecraft Java 26.4，已对照 wiki 的 Model 数据与 Items model definition）：
 *   - blockstates：variants 的每个键可以指向单个模型对象，或数组（按 weight 随机，weight 默认 1）；
 *     model 必填，x/y 为 90° 倍数（默认 0），uvlock 默认 false。
 *   - item definitions（assets/<ns>/items/<id>.json）：{"model":{...}}。
 *     range_dispatch 是旧 item overrides 的 26.4 替代：property + scale? + fallback + entries[{threshold, model}]，
 *     另含 property 专属字段（damage/count.normalize、custom_model_data.index、compass.target、time.wobble/natural_only、
 *     use_duration.remaining、use_cycle.period）。
 *   - parent 写在模型 JSON 顶层；没有命名空间时按 ResourceLocation 规则归到 minecraft。
 */
//    GitHub@StarsailsClover

export const BLOCKSTATE_ROTATIONS = Object.freeze([0, 90, 180, 270]);

/* 常见原版父模型（UI datalist + 说明） */
export const PARENT_PRESETS = Object.freeze([
  { id: 'minecraft:block/block', label: '基础空方块（仅 display/粒子）' },
  { id: 'minecraft:block/cube_all', label: '六面同贴图' },
  { id: 'minecraft:block/cube', label: 'cube（particle 自动找 #down/#up）' },
  { id: 'minecraft:block/cube_column', label: '竖纹四侧 + 上下' },
  { id: 'minecraft:block/cube_column_horizontal', label: '横纹四侧 + 两端' },
  { id: 'minecraft:block/cube_bottom_top', label: '上下不同 + 四侧同图' },
  { id: 'minecraft:block/cross', label: '十字交叉（花草树苗）' },
  { id: 'minecraft:block/crop', label: '作物（crop 贴图）' },
  { id: 'minecraft:block/orientable', label: '正面 + 侧面 + 顶面' },
  { id: 'minecraft:block/orientable_with_bottom', label: '正面 + 侧/顶/底' },
  { id: 'minecraft:block/orientable_with_top', label: '正面 + 侧面 + 顶面' },
  { id: 'minecraft:block/thin_block', label: '薄片（铁轨/红石线）' },
  { id: 'minecraft:block/template_fence_post', label: '栅栏柱' },
  { id: 'minecraft:block/template_trapdoor_bottom', label: '活板门底部' },
  { id: 'minecraft:item/generated', label: '普通平面物品' },
  { id: 'minecraft:item/handheld', label: '手持物品' },
]);

/* 26.4 range_dispatch 的 property 与各自额外字段（内联在 range_dispatch 根） */
export const ITEM_MODEL_PROPERTIES = Object.freeze([
  { id: 'minecraft:damage', label: 'damage · 耐久损伤', extras: ['normalize'] },
  { id: 'minecraft:count', label: 'count · 堆叠数量', extras: ['normalize'] },
  { id: 'minecraft:cooldown', label: 'cooldown · 冷却', extras: [] },
  { id: 'minecraft:time', label: 'time · 世界时间', extras: ['wobble', 'natural_only'] },
  { id: 'minecraft:compass', label: 'compass · 指南针', extras: ['target'] },
  { id: 'minecraft:crossbow/pull', label: 'crossbow/pull · 弩蓄力', extras: [] },
  { id: 'minecraft:use_duration', label: 'use_duration · 使用时长', extras: ['remaining'] },
  { id: 'minecraft:use_cycle', label: 'use_cycle · 使用周期', extras: ['period'] },
  { id: 'minecraft:bundle/fullness', label: 'bundle/fullness · 收纳袋填充', extras: [] },
  { id: 'minecraft:custom_model_data', label: 'custom_model_data · 自定义数据', extras: ['index'] },
]);
const PROPERTY_IDS = new Set(ITEM_MODEL_PROPERTIES.map((p) => p.id));

const numOr = (v, d) => {
  if (v === '' || v === null || v === undefined) return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const strOr = (v, d) => (typeof v === 'string' && v.trim() ? v.trim() : d);

/* ─────────────────────────── 归一化 ─────────────────────────── */

export function defaultBlockstateConfig() {
  return { variants: [] };
}

export function normalizeBlockstateConfig(raw) {
  const m = raw && typeof raw === 'object' ? raw : {};
  const variants = (Array.isArray(m.variants) ? m.variants : [])
    .filter((v) => v && typeof v === 'object')
    .map((v) => ({
      key: typeof v.key === 'string' ? v.key.trim() : '',
      entries: (Array.isArray(v.entries) ? v.entries : [])
        .filter((e) => e && typeof e === 'object')
        .map((e) => ({
          model: strOr(e.model, 'self'),
          weight: numOr(e.weight, 1),
          x: numOr(e.x, 0),
          y: numOr(e.y, 0),
          uvlock: !!e.uvlock,
        })),
    }));
  return { variants };
}

export function defaultItemDefinition() {
  return normalizeItemDefinition({});
}

export function normalizeItemDefinition(raw) {
  const m = raw && typeof raw === 'object' ? raw : {};
  return {
    type: m.type === 'range_dispatch' ? 'range_dispatch' : 'model',
    property: strOr(m.property, 'minecraft:damage'),
    scale: numOr(m.scale, 1),
    normalize: m.normalize === undefined || m.normalize === null ? true : !!m.normalize,
    index: Math.trunc(numOr(m.index, 0)),
    target: m.target === 'lodestone' ? 'lodestone' : 'spawn',
    wobble: m.wobble === undefined || m.wobble === null ? true : !!m.wobble,
    natural_only: m.natural_only === undefined || m.natural_only === null ? true : !!m.natural_only,
    remaining: !!m.remaining,
    period: numOr(m.period, 1),
    fallback: strOr(m.fallback, 'self'),
    entries: (Array.isArray(m.entries) ? m.entries : [])
      .filter((e) => e && typeof e === 'object')
      .map((e) => ({
        threshold: numOr(e.threshold, 0),
        model: strOr(e.model, 'self'),
      })),
  };
}

/* 需要写进 .bbmodel 的自定义配置（默认单模型且无方块状态配置时省略，保持旧文件不变） */
export function isDefaultItemDefinition(raw) {
  const cfg = normalizeItemDefinition(raw);
  return cfg.type === 'model' && cfg.entries.length === 0;
}

export function normalizeParentRef(raw) {
  return typeof raw === 'string' ? raw.trim() : '';
}

/* 与 Minecraft ResourceLocation 一致：没写命名空间按 minecraft 解析 */
export function resolveParentRef(raw) {
  const s = normalizeParentRef(raw);
  if (!s) return '';
  return s.includes(':') ? s : `minecraft:${s}`;
}

/* ─────────────────────────── 模型引用 ─────────────────────────── */

/* 把 UI 里的模型引用解析成 资源位置：
 *   '' / 'self' / '@self' → 当前导出的 <ns>:<kind>/<name>
 *   带命名空间（a:b）原样；带 /（block/x、item/y）归本包 ns；短名归 <ns>:<kind>/<短名>。 */
export function resolveModelRef(ref, { ns, kind = 'block', name }) {
  const self = `${ns}:${kind}/${name}`;
  let s = typeof ref === 'string' ? ref.trim() : '';
  s = s.replace(/\.json$/i, '');
  if (!s || s === 'self' || s === '@self') return self;
  if (s.includes(':')) return s;
  if (s.startsWith('block/') || s.startsWith('item/')) return `${ns}:${s}`;
  return `${ns}:${kind}/${s}`;
}

/* ─────────────────────────── 预设 ─────────────────────────── */

export function blockstatePreset(kind) {
  if (kind === 'default') {
    return { variants: [{ key: '', entries: [{ model: 'self', weight: 1, x: 0, y: 0, uvlock: false }] }] };
  }
  if (kind === 'facing4') {
    return {
      variants: ['north', 'east', 'south', 'west'].map((dir, i) => ({
        key: `facing=${dir}`,
        entries: [{ model: 'self', weight: 1, x: 0, y: i * 90, uvlock: false }],
      })),
    };
  }
  if (kind === 'random') {
    return {
      variants: [{
        key: '',
        entries: [0, 90, 180, 270].map((y) => ({ model: 'self', weight: 1, x: 0, y, uvlock: false })),
      }],
    };
  }
  return { variants: [] };
}

/* ─────────────────────────── 导出：blockstates ─────────────────────────── */

const validWeight = (w) => Number.isFinite(w) && w >= 1 && Math.floor(w) === w;
const validRot = (r) => BLOCKSTATE_ROTATIONS.includes(r);

function bsEntry(entry, ns, name) {
  const out = { model: resolveModelRef(entry.model, { ns, kind: 'block', name }) };
  const weight = validWeight(entry.weight) ? entry.weight : 1;
  if (weight !== 1) out.weight = weight;
  const x = validRot(entry.x) ? entry.x : 0;
  const y = validRot(entry.y) ? entry.y : 0;
  if (x) out.x = x;
  if (y) out.y = y;
  if (entry.uvlock) out.uvlock = true;
  return out;
}

/* rotations: 旧 'none' | 'facing4'；config.variants 非空时优先按显式配置输出。
 * 显式配置：单模型项写对象，多项写数组（weight 默认 1 省略，x/y 默认 0 省略，uvlock 默认 false 省略）。 */
export function exportBlockstate(name, ns, rotations = 'none', config = null) {
  if (rotations && typeof rotations === 'object') {
    config = rotations;
    rotations = 'none';
  }
  const cfg = normalizeBlockstateConfig(config);
  if (cfg.variants.length) {
    const variants = {};
    for (const v of cfg.variants) {
      const list = v.entries.map((e) => bsEntry(e, ns, name));
      if (!list.length) continue;
      variants[v.key] = list.length === 1 ? list[0] : list;
    }
    if (Object.keys(variants).length) return { variants };
  }
  if (rotations === 'facing4') {
    const variants = {};
    ['north', 'east', 'south', 'west'].forEach((dir, i) => {
      variants[`facing=${dir}`] = { model: `${ns}:block/${name}`, y: i * 90 };
    });
    return { variants };
  }
  return { variants: { '': { model: `${ns}:block/${name}` } } };
}

/* ─────────────────────────── 导出：items/<id>.json ─────────────────────────── */

function itemModelObj(ref, ns, kind, name) {
  return { type: 'minecraft:model', model: resolveModelRef(ref, { ns, kind, name }) };
}

/* 26.4 item definition：单模型或 range_dispatch（旧 item overrides 的替代）。 */
export function exportItemDefinition(name, ns, kind = 'block', config = null) {
  const cfg = normalizeItemDefinition(config);
  if (cfg.type !== 'range_dispatch') {
    return { model: { type: 'minecraft:model', model: resolveModelRef('self', { ns, kind, name }) } };
  }
  const def = {
    type: 'minecraft:range_dispatch',
    property: cfg.property,
  };
  /* property 专属字段（只写非默认或必需项） */
  if (cfg.property === 'minecraft:damage' || cfg.property === 'minecraft:count') {
    if (cfg.normalize === false) def.normalize = false;
  } else if (cfg.property === 'minecraft:custom_model_data') {
    if (Number.isInteger(cfg.index) && cfg.index > 0) def.index = cfg.index;
  } else if (cfg.property === 'minecraft:compass') {
    def.target = cfg.target === 'lodestone' ? 'lodestone' : 'spawn';
  } else if (cfg.property === 'minecraft:time') {
    if (cfg.wobble === false) def.wobble = false;
    if (cfg.natural_only === false) def.natural_only = false;
  } else if (cfg.property === 'minecraft:use_duration') {
    if (cfg.remaining === true) def.remaining = true;
  } else if (cfg.property === 'minecraft:use_cycle') {
    if (Number.isFinite(cfg.period) && cfg.period > 0 && cfg.period !== 1) def.period = cfg.period;
  }
  if (Number.isFinite(cfg.scale) && cfg.scale !== 1) def.scale = cfg.scale;
  def.fallback = itemModelObj(cfg.fallback, ns, kind, name);
  def.entries = cfg.entries
    .filter((e) => Number.isFinite(e.threshold))
    .map((e, i) => ({ i, threshold: e.threshold, model: itemModelObj(e.model, ns, kind, name) }))
    .sort((a, b) => a.threshold - b.threshold || a.i - b.i)
    .map(({ threshold, model }) => ({ threshold, model }));
  return { model: def };
}

/* ─────────────────────────── 校验 / 提示 ─────────────────────────── */

export function blockstateWarnings(raw) {
  const cfg = normalizeBlockstateConfig(raw);
  const out = [];
  const seen = new Map();
  cfg.variants.forEach((v, vi) => {
    const label = v.key === '' ? '（空键）' : `「${v.key}」`;
    if (/\s/.test(v.key)) out.push(`变体键${label}含空白字符；方块状态键不能含空格`);
    if (seen.has(v.key)) out.push(`变体键${label}重复（第 ${seen.get(v.key) + 1} 项与第 ${vi + 1} 项），导出时后者覆盖前者`);
    else seen.set(v.key, vi);
    if (!v.entries.length) out.push(`变体${label}没有模型项，导出时已跳过`);
    v.entries.forEach((e, ei) => {
      const where = `变体${label}第 ${ei + 1} 项`;
      if (!validWeight(e.weight)) out.push(`${where}权重 ${e.weight} 必须为正整数，导出按 1 处理`);
      for (const axis of ['x', 'y']) {
        if (!validRot(e[axis])) out.push(`${where} ${axis.toUpperCase()} 旋转 ${e[axis]} 需为 0/90/180/270，导出按 0 处理`);
      }
    });
  });
  return out;
}

export function itemDefinitionWarnings(raw) {
  const cfg = normalizeItemDefinition(raw);
  if (cfg.type !== 'range_dispatch') return [];
  const out = [];
  if (!PROPERTY_IDS.has(cfg.property)) {
    out.push(`范围覆盖 property「${cfg.property}」不在 26.4 常见属性列表，请确认拼写`);
  }
  if (cfg.property === 'minecraft:custom_model_data' && (!Number.isInteger(cfg.index) || cfg.index < 0)) {
    out.push('custom_model_data 的 index 需为非负整数，导出按 0 处理');
  }
  if (cfg.property === 'minecraft:use_cycle' && (!Number.isFinite(cfg.period) || cfg.period <= 0)) {
    out.push('use_cycle 的 period 需为正数，导出按 1 处理');
  }
  const thresholds = new Map();
  cfg.entries.forEach((e, i) => {
    if (!Number.isFinite(e.threshold)) {
      out.push(`物品覆盖项 #${i + 1} 阈值无效，导出时已跳过`);
      return;
    }
    if (thresholds.has(e.threshold)) {
      out.push(`物品覆盖项 #${i + 1} 的阈值 ${e.threshold} 重复；游戏排序后只会命中其中一项`);
    } else thresholds.set(e.threshold, i);
  });
  return out;
}

/* 资源包整体校验：显式配置语法 + 同包未附带引用（父模型/变体/物品覆盖）+ 自引用循环 */
export function packConfigWarnings(doc, { ns, name, kind = 'block' }) {
  const out = [];
  const self = `${ns}:${kind}/${name}`;
  const bs = normalizeBlockstateConfig(doc?.blockstate);
  const it = normalizeItemDefinition(doc?.item_definition);

  if (kind === 'block' && bs.variants.length) {
    out.push(...blockstateWarnings(bs));
    const missing = new Map();
    const selfBlock = `${ns}:block/${name}`;
    for (const v of bs.variants) {
      for (const e of v.entries) {
        const ref = resolveModelRef(e.model, { ns, kind: 'block', name });
        if (ref.startsWith(`${ns}:`) && ref !== selfBlock && !missing.has(ref)) {
          missing.set(ref, `变体「${v.key}」`);
        }
      }
    }
    for (const [ref, where] of missing) {
      out.push(`方块状态${where}引用了同包未导出的模型 ${ref}；请确保另一份导出提供该模型，或改用原版/其他命名空间模型`);
    }
  }

  if (it.type === 'range_dispatch') {
    out.push(...itemDefinitionWarnings(it));
    const missing = new Map();
    const refs = [['fallback', it.fallback], ...it.entries.map((e, i) => [`覆盖项 #${i + 1}`, e.model])];
    for (const [where, rawRef] of refs) {
      const ref = resolveModelRef(rawRef, { ns, kind, name });
      if (ref.startsWith(`${ns}:`) && ref !== self && !missing.has(ref)) missing.set(ref, where);
    }
    for (const [ref, where] of missing) {
      out.push(`物品覆盖${where}引用了同包未导出的模型 ${ref}；请确保另一份导出提供该模型，或改用原版/其他命名空间模型`);
    }
  }

  const parent = normalizeParentRef(doc?.parent);
  if (parent) {
    const resolved = resolveParentRef(parent);
    if (resolved === self) out.push(`父模型 parent「${parent}」指向模型自身，会形成循环`);
    else if (resolved.startsWith(`${ns}:`)) out.push(`父模型 parent「${parent}」不在本包内；请确保另一份导出提供它，或改用原版父模型`);
  }
  return [...new Set(out)];
}

/* ─────────────────────────── UI 摘要 ─────────────────────────── */

export function blockstateSummary(raw) {
  const cfg = normalizeBlockstateConfig(raw);
  if (!cfg.variants.length) return '未启用 · 导出回退旧 none / facing4（默认 none）';
  const entries = cfg.variants.reduce((n, v) => n + v.entries.length, 0);
  const weighted = cfg.variants.some((v) => v.entries.length > 1);
  if (!weighted) return `${cfg.variants.length} 个变体 · ${entries} 个模型项（单模型）`;
  const weights = cfg.variants.flatMap((v) => v.entries).map((e) => (validWeight(e.weight) ? e.weight : 1));
  return `${cfg.variants.length} 个变体 · ${entries} 个模型项 · 权重合计 ${weights.reduce((a, b) => a + b, 0)}`;
}

export function itemDefinitionSummary(raw) {
  const cfg = normalizeItemDefinition(raw);
  if (cfg.type !== 'range_dispatch') return '单模型 · minecraft:model';
  const valid = cfg.entries.filter((e) => Number.isFinite(e.threshold));
  const prop = cfg.property.replace(/^minecraft:/, '');
  return `range_dispatch · ${prop} · ${valid.length} 个阈值项`;
}