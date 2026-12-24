/* ModelStudio B8 纯逻辑回归：blockstate variants / weighted、parent 链提示、26.4 range_dispatch 物品覆盖 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { emptyModelDoc, patchDoc, addTexture, insertCube } from '../src/model/edit.js';
import { normalizeModel } from '../src/model/doc.js';
import { parseBBModel, toBBModel } from '../src/model/bbmodel.js';
import { toJavaBlockModel } from '../src/model/javaModel.js';
import {
  BLOCKSTATE_ROTATIONS, PARENT_PRESETS, ITEM_MODEL_PROPERTIES, normalizeBlockstateConfig, normalizeItemDefinition,
  defaultBlockstateConfig, defaultItemDefinition, isDefaultItemDefinition, normalizeParentRef, resolveParentRef,
  resolveModelRef, blockstatePreset, exportBlockstate, exportItemDefinition, blockstateWarnings, itemDefinitionWarnings,
  packConfigWarnings, blockstateSummary, itemDefinitionSummary,
} from '../src/model/packConfig.js';
import { buildModelPack, exportBBModelText } from '../src/model/exportPack.js';

let count = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); count++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); count++; };

function makePng(w = 8, h = 8) {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) { png.data[i * 4] = 40; png.data[i * 4 + 1] = 160; png.data[i * 4 + 2] = 90; png.data[i * 4 + 3] = 255; }
  return PNG.sync.write(png);
}
const PNG_URL = 'data:image/png;base64,' + makePng().toString('base64');

function readZip(bytes) {
  const buf = Buffer.from(bytes);
  const map = new Map();
  for (let i = 0; i < buf.length - 4; i++) {
    if (buf.readUInt32LE(i) !== 0x02014b50) continue;
    const n = buf.readUInt16LE(i + 28), ex = buf.readUInt16LE(i + 30), cm = buf.readUInt16LE(i + 32);
    const name = buf.subarray(i + 46, i + 46 + n).toString('utf8');
    const lho = buf.readUInt32LE(i + 42);
    const ln = buf.readUInt16LE(lho + 26), lex = buf.readUInt16LE(lho + 28);
    const size = buf.readUInt32LE(i + 20);
    map.set(name, buf.subarray(lho + 30 + ln + lex, lho + 30 + ln + lex + size));
    i += 45 + n + ex + cm;
  }
  return map;
}
const entry = (over = {}) => ({ model: 'self', weight: 1, x: 0, y: 0, uvlock: false, ...over });

/* ── 1. 模型引用解析 ── */
{
  const ctx = { ns: 'sails', kind: 'block', name: 'lamp' };
  eq(resolveModelRef('', ctx), 'sails:block/lamp', '空引用 → 当前模型');
  eq(resolveModelRef('self', ctx), 'sails:block/lamp', 'self → 当前模型');
  eq(resolveModelRef('@self', ctx), 'sails:block/lamp', '@self → 当前模型');
  eq(resolveModelRef('self.json', ctx), 'sails:block/lamp', '去掉 .json');
  eq(resolveModelRef('minecraft:block/stone', ctx), 'minecraft:block/stone', '完整命名空间原样');
  eq(resolveModelRef('other:block/foo', ctx), 'other:block/foo', '其他命名空间原样');
  eq(resolveModelRef('block/lamp_off', ctx), 'sails:block/lamp_off', 'block/ 归本包 ns');
  eq(resolveModelRef('item/lamp', ctx), 'sails:item/lamp', 'item/ 归本包 ns');
  eq(resolveModelRef('lamp_alt', ctx), 'sails:block/lamp_alt', '短名归本包同 kind');
  eq(resolveModelRef('lamp', { ns: 'sails', kind: 'item', name: 'x' }), 'sails:item/lamp', 'item kind 短名');
}

/* ── 2. 配置归一化 ── */
{
  eq(defaultBlockstateConfig(), { variants: [] }, '默认无显式 blockstate');
  eq(normalizeBlockstateConfig(null), { variants: [] }, 'null → 空配置');
  const norm = normalizeBlockstateConfig({
    variants: [
      { key: '  facing=north  ', entries: [{ model: ' self ', weight: '2', x: '90', y: '180', uvlock: 1 }, null] },
      { key: 12, entries: [{ weight: 0 }] },
      'bad',
    ],
  });
  eq(norm, {
    variants: [
      { key: 'facing=north', entries: [{ model: 'self', weight: 2, x: 90, y: 180, uvlock: true }] },
      { key: '', entries: [{ model: 'self', weight: 0, x: 0, y: 0, uvlock: false }] },
    ],
  }, 'key trim / 模型缺省 self / 非法项过滤 / 数值转换');
  ok(norm.variants[0].entries[0] !== undefined, '归一化输出条目');

  const di = defaultItemDefinition();
  eq(di, {
    type: 'model', property: 'minecraft:damage', scale: 1, normalize: true, index: 0, target: 'spawn',
    wobble: true, natural_only: true, remaining: false, period: 1, fallback: 'self', entries: [],
  }, '默认 item_definition');
  ok(isDefaultItemDefinition(di), '默认 item_definition 标记为默认');
  ok(!isDefaultItemDefinition({ type: 'range_dispatch' }), 'range_dispatch 非默认');
  ok(!isDefaultItemDefinition({ type: 'model', entries: [{ threshold: 0.5, model: 'self' }] }), '保留 entries 时非默认');
  const ni = normalizeItemDefinition({
    type: 'range_dispatch', property: ' minecraft:count ', scale: '2.5', normalize: 0, index: '3.9',
    target: 'lodestone', wobble: false, natural_only: 0, remaining: 1, period: '4', fallback: ' item/count_4 ',
    entries: [{ threshold: '0.25', model: 'count_1' }, { threshold: 0.5 }, null],
  });
  eq(ni, {
    type: 'range_dispatch', property: 'minecraft:count', scale: 2.5, normalize: false, index: 3, target: 'lodestone',
    wobble: false, natural_only: false, remaining: true, period: 4, fallback: 'item/count_4',
    entries: [{ threshold: 0.25, model: 'count_1' }, { threshold: 0.5, model: 'self' }],
  }, 'item_definition 数值/布尔/字符串归一化');
  eq(normalizeItemDefinition({ type: 'weird' }).type, 'model', '未知 item type 回退 model');
  ok(BLOCKSTATE_ROTATIONS.length === 4 && PARENT_PRESETS.some((p) => p.id === 'minecraft:block/cross'), 'presets 存在');
  ok(ITEM_MODEL_PROPERTIES.some((p) => p.id === 'minecraft:damage' && p.extras.includes('normalize')), 'property 元数据');
}

/* ── 3. parent ── */
{
  eq(normalizeParentRef('  minecraft:block/cube_all  '), 'minecraft:block/cube_all', 'parent trim');
  eq(normalizeParentRef(123), '', '非字符串 parent 置空');
  eq(resolveParentRef('block/block'), 'minecraft:block/block', '无命名空间 parent 按 minecraft');
  eq(resolveParentRef('mccs:block/base'), 'mccs:block/base', '显式命名空间原样');
  eq(resolveParentRef(''), '', '空 parent');
  const doc = normalizeModel({ name: 'x', parent: '  block/cube_all ' });
  eq(doc.parent, 'block/cube_all', 'normalizeModel 清 parent 空白');
  eq(toJavaBlockModel(doc).parent, 'block/cube_all', 'Java 导出保留 parent');
}

/* ── 4. blockstate 预设 / 兼容旧逻辑 / 显式 weighted 导出 ── */
{
  eq(exportBlockstate('lamp', 'sails', 'none'), { variants: { '': { model: 'sails:block/lamp' } } }, '旧 none 导出不变');
  eq(exportBlockstate('lamp', 'sails', 'facing4'), {
    variants: {
      'facing=north': { model: 'sails:block/lamp', y: 0 },
      'facing=east': { model: 'sails:block/lamp', y: 90 },
      'facing=south': { model: 'sails:block/lamp', y: 180 },
      'facing=west': { model: 'sails:block/lamp', y: 270 },
    },
  }, '旧 facing4 导出不变（含 y:0）');
  eq(exportBlockstate('lamp', 'sails', 'facing4', defaultBlockstateConfig()), {
    variants: {
      'facing=north': { model: 'sails:block/lamp', y: 0 },
      'facing=east': { model: 'sails:block/lamp', y: 90 },
      'facing=south': { model: 'sails:block/lamp', y: 180 },
      'facing=west': { model: 'sails:block/lamp', y: 270 },
    },
  }, '空配置回退旧 facing4');
  eq(exportBlockstate('lamp', 'sails', 'none', blockstatePreset('default')), {
    variants: { '': { model: 'sails:block/lamp' } },
  }, '默认预设：空键单模型（x/y 0 省略）');
  eq(exportBlockstate('lamp', 'sails', 'none', blockstatePreset('facing4')), {
    variants: {
      'facing=north': { model: 'sails:block/lamp' },
      'facing=east': { model: 'sails:block/lamp', y: 90 },
      'facing=south': { model: 'sails:block/lamp', y: 180 },
      'facing=west': { model: 'sails:block/lamp', y: 270 },
    },
  }, '四向预设：north 的 y=0 省略');
  eq(exportBlockstate('lamp', 'sails', 'none', blockstatePreset('random')), {
    variants: { '': [
      { model: 'sails:block/lamp' },
      { model: 'sails:block/lamp', y: 90 },
      { model: 'sails:block/lamp', y: 180 },
      { model: 'sails:block/lamp', y: 270 },
    ] },
  }, '随机朝向预设：4 项数组等权');
  eq(exportBlockstate('lamp', 'sails', blockstatePreset('default')), {
    variants: { '': { model: 'sails:block/lamp' } },
  }, '第三参直接传 config 也支持');

  const cfg = {
    variants: [
      { key: 'snowy=false', entries: [
        entry({ weight: 2, y: 90 }),
        entry({ model: 'block/leaf_alt', x: 180, y: 270, uvlock: true }),
        entry({ model: 'minecraft:block/oak_leaves', weight: 3 }),
      ] },
      { key: 'snowy=true', entries: [entry()] },
      { key: 'weighted_single', entries: [entry({ weight: 4, y: 180 })] },
    ],
  };
  eq(exportBlockstate('leaf', 'sails', 'facing4', cfg), {
    variants: {
      'snowy=false': [
        { model: 'sails:block/leaf', weight: 2, y: 90 },
        { model: 'sails:block/leaf_alt', x: 180, y: 270, uvlock: true },
        { model: 'minecraft:block/oak_leaves', weight: 3 },
      ],
      'snowy=true': { model: 'sails:block/leaf' },
      weighted_single: { model: 'sails:block/leaf', weight: 4, y: 180 },
    },
  }, '显式 weighted 配置覆盖旧 facing4；单模型可带 weight/x/y/uvlock');
  eq(blockstateSummary(cfg), '3 个变体 · 5 个模型项 · 权重合计 11', 'summary 统计变体/模型项/权重合计');
  ok(blockstateSummary(defaultBlockstateConfig()).includes('未启用'), '空配置 summary');

  /* 非法配置：告警 + 导出清洗 */
  const badCfg = {
    variants: [
      { key: 'facing=north', entries: [
        entry({ weight: 0, y: 45 }),
        entry({ weight: 1.5 }),
      ] },
      { key: 'facing=north', entries: [entry({ y: 90 })] },
      { key: 'bad key', entries: [] },
      { key: '', entries: [entry({ x: 360 })] },
    ],
  };
  eq(exportBlockstate('leaf', 'sails', 'none', badCfg), {
    variants: {
      'facing=north': { model: 'sails:block/leaf', y: 90 }, // 后者覆盖前者
      '': { model: 'sails:block/leaf' },                    // 非法 rotation 按 0
    },
  }, '非法权重/角度被清洗，空变体跳过，重复键后者覆盖');
  const bw = blockstateWarnings(badCfg);
  ok(bw.some((w) => w.includes('权重 0')), '告警 weight 0');
  ok(bw.some((w) => w.includes('权重 1.5')), '告警非整数权重');
  ok(bw.some((w) => w.includes('X 旋转 360')), '告警非法 X 旋转');
  ok(bw.some((w) => w.includes('Y 旋转 45')), '告警非法 Y 旋转');
  ok(bw.some((w) => w.includes('重复')), '告警重复键');
  ok(bw.some((w) => w.includes('没有模型项')), '告警空模型项');
  ok(bw.some((w) => w.includes('空白字符')), '告警带空格键');
  eq(blockstateWarnings(blockstatePreset('random')), [], '合法配置无告警');
}

/* ── 5. 物品模型：range_dispatch 与 property 专属字段 ── */
{
  eq(exportItemDefinition('lamp', 'mccs', 'block'), { model: { type: 'minecraft:model', model: 'mccs:block/lamp' } }, '旧单模型导出不变');
  eq(exportItemDefinition('lamp', 'mccs', 'block', defaultItemDefinition()), {
    model: { type: 'minecraft:model', model: 'mccs:block/lamp' },
  }, '默认配置仍导出单模型');

  const bow = exportItemDefinition('bow', 'mccs', 'item', {
    type: 'range_dispatch', property: 'minecraft:damage', normalize: false, scale: 0.01,
    fallback: 'self',
    entries: [
      { threshold: 0.9, model: 'item/bow_pulling_2' },
      { threshold: 0.65, model: 'minecraft:item/bow_pulling_1' },
      { threshold: 0.1, model: 'bow_pull_0' },
    ],
  });
  eq(bow, {
    model: {
      type: 'minecraft:range_dispatch', property: 'minecraft:damage', normalize: false, scale: 0.01,
      fallback: { type: 'minecraft:model', model: 'mccs:item/bow' },
      entries: [
        { threshold: 0.1, model: { type: 'minecraft:model', model: 'mccs:item/bow_pull_0' } },
        { threshold: 0.65, model: { type: 'minecraft:model', model: 'minecraft:item/bow_pulling_1' } },
        { threshold: 0.9, model: { type: 'minecraft:model', model: 'mccs:item/bow_pulling_2' } },
      ],
    },
  }, '耐久 range_dispatch：排序/引用解析/fallback/嵌套 model 对象');
  ok(itemDefinitionSummary({ type: 'range_dispatch', property: 'minecraft:damage', entries: [{ threshold: 0.5, model: 'self' }] }).includes('range_dispatch'), 'item summary');
  eq(itemDefinitionSummary(defaultItemDefinition()), '单模型 · minecraft:model', '默认 item summary');

  const countDef = exportItemDefinition('stack', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:count', normalize: false }).model;
  eq(countDef.normalize, false, 'count normalize:false 写出');
  ok(!('scale' in countDef), '默认 scale 1 省略');
  eq(countDef.entries, [], '无覆盖项输出空数组');
  eq(countDef.fallback, { type: 'minecraft:model', model: 'mccs:item/stack' }, 'item kind 默认 fallback self');
  const countDefault = exportItemDefinition('stack', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:count' }).model;
  ok(!('normalize' in countDefault), 'count normalize 默认 true 省略');

  const cd = exportItemDefinition('cmd', 'mccs', 'block', { type: 'range_dispatch', property: 'minecraft:custom_model_data', index: 2 }).model;
  eq([cd.property, cd.index], ['minecraft:custom_model_data', 2], 'custom_model_data index 写出');
  const cd0 = exportItemDefinition('cmd', 'mccs', 'block', { type: 'range_dispatch', property: 'minecraft:custom_model_data', index: 0 }).model;
  ok(!('index' in cd0), 'index 默认 0 省略');
  ok(!('normalize' in cd0) && !('target' in cd0), '非 damage/count/compass 不写无关字段');

  const comp = exportItemDefinition('compass', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:compass', target: 'lodestone' }).model;
  eq(comp.target, 'lodestone', 'compass target lodestone');
  const compDefault = exportItemDefinition('compass', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:compass' }).model;
  eq(compDefault.target, 'spawn', 'compass 默认也显式写 spawn');

  const time = exportItemDefinition('clock', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:time', wobble: false, natural_only: false }).model;
  eq([time.wobble, time.natural_only], [false, false], 'time wobble/natural_only false');
  const timeDefault = exportItemDefinition('clock', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:time' }).model;
  ok(!('wobble' in timeDefault) && !('natural_only' in timeDefault), 'time 默认 true 省略');

  const dur = exportItemDefinition('horn', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:use_duration', remaining: true }).model;
  eq(dur.remaining, true, 'use_duration remaining true');
  ok(!('remaining' in exportItemDefinition('horn', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:use_duration' }).model), 'remaining 默认 false 省略');

  const cyc = exportItemDefinition('cyc', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:use_cycle', period: 4 }).model;
  eq(cyc.period, 4, 'use_cycle period 写出');
  const cycDefault = exportItemDefinition('cyc', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:use_cycle' }).model;
  ok(!('period' in cycDefault), 'period 默认 1 省略');

  const plain = exportItemDefinition('x', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:cooldown', normalize: false, index: 5, target: 'lodestone', wobble: false, remaining: true, period: 4 }).model;
  eq(Object.keys(plain).sort(), ['entries', 'fallback', 'property', 'type'], '无专属字段的 property 不输出任何专属字段');

  /* 非法阈值/未知属性/重复阈值告警 */
  const warnings = itemDefinitionWarnings({
    type: 'range_dispatch', property: 'minecraft:foo',
    entries: [{ threshold: 0.5, model: 'self' }, { threshold: 0.5, model: 'self' }, { threshold: -0.2, model: 'self' }],
  });
  ok(warnings.some((w) => w.includes('不在 26.4 常见属性列表')), '告警未知 property');
  ok(warnings.some((w) => w.includes('阈值 0.5 重复')), '告警重复 threshold');
  eq(itemDefinitionWarnings(defaultItemDefinition()), [], '单模型无 item 告警');
  eq(itemDefinitionWarnings({ type: 'range_dispatch', property: 'minecraft:use_cycle', period: 0 })[0].includes('period'), true, '告警 period <= 0');
  const filtered = exportItemDefinition('x', 'mccs', 'item', { type: 'range_dispatch', property: 'minecraft:custom_model_data', index: -2, entries: [{ threshold: 0.5, model: 'self' }] }).model;
  ok(!('index' in filtered), '负 index 不导出');
  eq(filtered.entries.length, 1, '合法 entry 保留');
}

/* ── 6. packConfigWarnings：同包引用 / parent / 自引用 ── */
{
  const doc = patchDoc(emptyModelDoc({ name: 'leaf' }), {
    parent: 'minecraft:block/cube_all',
    blockstate: { variants: [
      { key: '', entries: [entry(), entry({ model: 'mccs:block/leaf_alt' }), entry({ model: 'minecraft:block/stone' })] },
    ] },
    item_definition: { type: 'range_dispatch', property: 'minecraft:damage', fallback: 'self', entries: [
      { threshold: 0.5, model: 'minecraft:item/bow' }, { threshold: 1, model: 'mccs:item/leaf_alt' },
    ] },
  });
  const w = packConfigWarnings(doc, { ns: 'mccs', name: 'leaf', kind: 'block' });
  ok(w.some((x) => x.includes('方块状态') && x.includes('mccs:block/leaf_alt')), '告警 blockstate 同包未导出模型');
  ok(w.some((x) => x.includes('物品覆盖') && x.includes('mccs:item/leaf_alt')), '告警 item 同包未导出模型');
  ok(!w.some((x) => x.includes('minecraft:block/stone') || x.includes('minecraft:item/bow')), '原版引用不告警');
  ok(!w.some((x) => x.includes('父模型')), '原版 parent 不告警');

  const selfDoc = patchDoc(emptyModelDoc({ name: 'leaf' }), { parent: 'mccs:block/leaf' });
  ok(packConfigWarnings(selfDoc, { ns: 'mccs', name: 'leaf', kind: 'block' }).some((x) => x.includes('自身')), 'parent 自引用告警');
  const localParent = patchDoc(emptyModelDoc({ name: 'leaf' }), { parent: 'mccs:block/base' });
  ok(packConfigWarnings(localParent, { ns: 'mccs', name: 'leaf', kind: 'block' }).some((x) => x.includes('不在本包内')), '同包 parent 未附带告警');
  const blockShortParent = patchDoc(emptyModelDoc({ name: 'leaf' }), { parent: 'block/base' });
  ok(!packConfigWarnings(blockShortParent, { ns: 'mccs', name: 'leaf', kind: 'block' }).some((x) => x.includes('父模型')), '短 parent（minecraft 默认）不告警');
  ok(packConfigWarnings(patchDoc(emptyModelDoc({ name: 'leaf' }), { parent: 'minecraft:block/leaf' }), { ns: 'minecraft', name: 'leaf', kind: 'block' }).some((x) => x.includes('自身')), 'minecraft 命名空间下自引用同样告警');
}

/* ── 7. bbmodel 持久化扩展 mccs ── */
{
  const plain = emptyModelDoc({ name: 'plain' });
  const plainBb = toBBModel(plain);
  ok(!('mccs' in plainBb), '默认工程不写 mccs 扩展（旧文件保持一致）');
  ok(toBBModel(parseBBModel(JSON.parse(JSON.stringify(plainBb)))) && !('mccs' in toBBModel(parseBBModel(JSON.parse(JSON.stringify(plainBb))))), '默认工程往返仍无 mccs');

  const doc = patchDoc(emptyModelDoc({ name: 'leaf' }), {
    parent: 'minecraft:block/cube_all',
    blockstate: blockstatePreset('random'),
    item_definition: { type: 'range_dispatch', property: 'minecraft:damage', normalize: false, entries: [{ threshold: 0.5, model: 'minecraft:item/bow' }] },
  });
  const bb = toBBModel(doc);
  ok(bb.mccs && bb.mccs.blockstate && bb.mccs.blockstate.variants[0].entries.length === 4, 'bbmodel 写出 mccs.blockstate');
  eq(bb.mccs.item_definition.property, 'minecraft:damage', 'bbmodel 写出 mccs.item_definition');
  const back = parseBBModel(JSON.parse(JSON.stringify(bb)));
  assert.deepEqual(back, doc, 'bbmodel 带 mccs 配置往返逐字段一致');
  eq(toJavaBlockModel(back).parent, 'minecraft:block/cube_all', '往返后 parent 仍可导出');
  const text = JSON.parse(exportBBModelText(doc));
  ok(text.mccs && text.mccs.blockstate, 'exportBBModelText 包含配置');
  /* 直接顶格旧字段兼容读取 */
  const alt = parseBBModel({ meta: { format_version: '5.0', model_format: 'java_block' }, elements: [], outliner: [], blockstate: blockstatePreset('default'), item_definition: { type: 'range_dispatch' } });
  eq(alt.blockstate.variants.length, 1, '读顶层 blockstate');
  eq(alt.item_definition.type, 'range_dispatch', '读顶层 item_definition');
  count += 5;
}

/* ── 8. buildModelPack：显式 variants + range_dispatch + 告警 + 旧行为 ── */
{
  let doc = emptyModelDoc({ name: 'leaf' });
  doc = addTexture(doc, { name: 'leaf.png', source: PNG_URL, width: 8, height: 8 }).doc;
  doc = insertCube(doc).doc;
  doc = patchDoc(doc, {
    parent: 'mccs:block/base',
    blockstate: {
      variants: [
        { key: 'snowy=false', entries: [
          entry({ weight: 2, y: 90 }), entry({ model: 'minecraft:block/oak_leaves', weight: 1, y: 270, uvlock: true }),
        ] },
        { key: 'snowy=true', entries: [entry({ model: 'mccs:block/leaf_snow' })] },
      ],
    },
    item_definition: { type: 'range_dispatch', property: 'minecraft:damage', normalize: false, fallback: 'self', entries: [
      { threshold: 1, model: 'minecraft:item/leaf_broken' },
      { threshold: 0.5, model: 'mccs:block/leaf_alt' },
    ] },
  });
  const pack = buildModelPack(doc, { namespace: 'mccs', kind: 'block', rotations: 'facing4' });
  const zip = readZip(pack.zip);
  const bs = JSON.parse(zip.get('assets/mccs/blockstates/leaf.json').toString('utf8'));
  eq(bs, {
    variants: {
      'snowy=false': [
        { model: 'mccs:block/leaf', weight: 2, y: 90 },
        { model: 'minecraft:block/oak_leaves', y: 270, uvlock: true },
      ],
      'snowy=true': { model: 'mccs:block/leaf_snow' },
    },
  }, 'zip blockstate 使用显式 variants（优先于 opts.rotations=facing4）');
  const item = JSON.parse(zip.get('assets/mccs/items/leaf.json').toString('utf8'));
  eq(item.model.type, 'minecraft:range_dispatch', 'zip items 写出 range_dispatch');
  eq(item.model.normalize, false, 'zip item normalize:false');
  eq(item.model.entries.map((e) => e.threshold), [0.5, 1], 'zip item entries 按阈值排序');
  eq(item.model.entries[0].model, { type: 'minecraft:model', model: 'mccs:block/leaf_alt' }, 'block kind：block/ 引用');
  eq(item.model.entries[1].model, { type: 'minecraft:model', model: 'minecraft:item/leaf_broken' }, '原版 item 模型引用');
  eq(item.model.fallback, { type: 'minecraft:model', model: 'mccs:block/leaf' }, 'block kind fallback self = block/leaf');
  eq(JSON.parse(zip.get('assets/mccs/models/block/leaf.json').toString('utf8')).parent, 'mccs:block/base', '模型 JSON 写出 parent');
  ok(pack.warnings.some((w) => w.includes('mccs:block/leaf_snow')), '同包变体模型未附带告警');
  ok(pack.warnings.some((w) => w.includes('mccs:block/leaf_alt')), '同包 item 覆盖模型未附带告警');
  ok(pack.warnings.some((w) => w.includes('父模型') && w.includes('mccs:block/base')), '同包 parent 未附带告警');
  const readme = zip.get('README.txt').toString('utf8');
  ok(readme.includes('显式 variants 2 个 / 模型项 3 个'), 'README 记录显式 variants 摘要');
  ok(readme.includes('range_dispatch minecraft:damage，2 个阈值项'), 'README 记录 item range_dispatch');
  ok(readme.includes('注意：') && readme.includes('mccs:block/leaf_snow'), 'README 列出告警');

  /* 未配置显式 variants 时仍走 opts.rotations（旧行为不变），且无新告警 */
  let plain = emptyModelDoc({ name: 'plain' });
  plain = addTexture(plain, { name: 'p.png', source: PNG_URL }); plain = plain.doc;
  plain = insertCube(plain); plain = plain.doc;
  const legacy = buildModelPack(plain, { namespace: 'mccs', rotations: 'facing4' });
  const lzip = readZip(legacy.zip);
  eq(JSON.parse(lzip.get('assets/mccs/blockstates/plain.json').toString('utf8')).variants['facing=east'], { model: 'mccs:block/plain', y: 90 }, '空配置仍按 legacy facing4');
  eq(legacy.warnings, [], '空配置 + 默认 item 无新告警');
  const litem = JSON.parse(lzip.get('assets/mccs/items/plain.json').toString('utf8'));
  eq(litem, { model: { type: 'minecraft:model', model: 'mccs:block/plain' } }, '默认 items JSON 不变');

  /* 非法配置进资源包：清洗 + 告警 */
  const bad = patchDoc(plain, { blockstate: { variants: [
    { key: 'a', entries: [entry({ weight: 0, y: 45 })] },
  ] } });
  const bpack = buildModelPack(bad, { namespace: 'mccs' });
  const bbs = JSON.parse(readZip(bpack.zip).get('assets/mccs/blockstates/plain.json').toString('utf8'));
  eq(bbs, { variants: { a: { model: 'mccs:block/plain' } } }, '非法配置写入前清洗');
  ok(bpack.warnings.some((w) => w.includes('权重 0')) && bpack.warnings.some((w) => w.includes('Y 旋转 45')), 'pack 汇总配置告警');

  /* MCSE patch-lines 同包配置也覆盖 */
  const mcse = buildModelPack(doc, { mcse: true, kind: 'block' });
  const mp = readZip(mcse.zip).get('patch-lines.txt').toString('utf8');
  ok(mp.includes('resource-copy\tresources/assets/sails/blockstates/leaf.json\tassets/sails/blockstates/leaf.json'), 'MCSE blockstate patch 行');
  ok(mp.includes('assets/sails/items/leaf.json'), 'MCSE items patch 行');
  eq(mcse.namespace, 'sails', 'MCSE namespace');
}

console.log(`model-b8-test: ${count} assertions OK`);