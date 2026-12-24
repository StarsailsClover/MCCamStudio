/* ModelDoc → 资源包 / MCSE 补丁片段 / .bbmodel 存档导出
 *
 * 出口布局（26.4.1 已核实，见 docs/MODELSTUDIO.zh-CN.md 与附件第 5 节）：
 *   pack.mcmeta
 *   assets/<ns>/models/<block|item>/<name>.json     toJavaBlockModel(doc)
 *   assets/<ns>/items/<name>.json                   {"model":{"type":"minecraft:model","model":"<ns>:<kind>/<name>"}}
 *   assets/<ns>/blockstates/<name>.json             variants（kind='block' 时）
 *   assets/<ns>/textures/<block|item>/<tex>.png     doc.textures[].source（data URL）解码
 *   patch-lines.txt                                 MCSE 预设：resource-copy<TAB>resources/<jar path><TAB><jar path>
 * zip 复用 src/item/pack.js 的 zipStore（store 无压缩，原版读得动）。
 */
//    GitHub@StarsailsClover

import { zipStore, safeName } from '../item/pack.js';
import { toJavaBlockModel } from './javaModel.js';
import { toBBModel } from './bbmodel.js';
import { outlinerCubes } from './doc.js';
import { textureMcmeta } from './texAnim.js';
import {
  exportBlockstate, exportItemDefinition, normalizeBlockstateConfig, normalizeItemDefinition,
  packConfigWarnings,
} from './packConfig.js';

export { exportBlockstate, exportItemDefinition };

const enc = new TextEncoder();
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/* data URL → { bytes, mime }；不是 data URL 返回 null */
export function dataUrlToBytes(url) {
  if (typeof url !== 'string') return null;
  const m = /^data:([^;,]*)((?:;[^,]*)*),([\s\S]*)$/.exec(url);
  if (!m) return null;
  const mime = m[1] || 'text/plain';
  const isB64 = /;base64/i.test(m[2] || '');
  const body = m[3];
  if (isB64) {
    if (typeof Buffer !== 'undefined') return { bytes: new Uint8Array(Buffer.from(body, 'base64')), mime };
    const bin = atob(body);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return { bytes: out, mime };
  }
  const text = decodeURIComponent(body);
  return { bytes: enc.encode(text), mime };
}

export function isPngBytes(bytes) {
  if (!bytes || bytes.length < 8) return false;
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIG[i]) return false;
  return true;
}

/* 贴图文件名：取 name 去扩展名/命名空间，只留小写字母数字下划线，去重 */
export function textureFileNames(textures) {
  const used = new Set();
  const names = [];
  textures.forEach((t, i) => {
    let base = String(t.name || `texture_${i}`).replace(/\.png$/i, '').replace(/^[a-z0-9_.-]+:/i, '');
    base = base.replace(/[\\/]/g, '_').replace(/[^a-z0-9_.-]/gi, '_').replace(/^[._]+|[._]+$/g, '').toLowerCase();
    if (!base) base = `texture_${i}`;
    let name = base, n = 2;
    while (used.has(name)) name = `${base}_${n++}`;
    used.add(name);
    names.push(name);
  });
  return names;
}

export function exportModelJson(doc, opts = {}) {
  const ns = safeName(opts.namespace || 'mccs');
  const kind = opts.kind === 'item' ? 'item' : 'block';
  const texFiles = textureFileNames(doc.textures || []);
  const textures = (doc.textures || []).map((t, i) => ({ ...t, path: `${ns}:${kind}/${texFiles[i]}` }));
  const model = toJavaBlockModel({ ...doc, textures }, { formatVersion: opts.version || doc.java_block_version || '26.4' });
  return { model, texFiles };
}

/* B8 起 blockstate / item definition 的构建与校验移入 packConfig.js，这里重新导出保持旧调用路径。 */

/* 资源包整包（同步）：返回 { zip, entries, files, warnings, name, namespace, kind } */
export function buildModelPack(doc, opts = {}) {
  const mcse = !!opts.mcse;
  const ns = safeName(opts.namespace || (mcse ? 'sails' : 'mccs'));
  const kind = opts.kind === 'item' ? 'item' : 'block';
  const name = safeName(opts.name || doc.name || 'model');
  const version = opts.version || doc.java_block_version || '26.4';
  const packFormat = opts.packFormat || 104;
  const rotations = opts.rotations || 'none';
  const blockstateCfg = opts.blockstate !== undefined ? normalizeBlockstateConfig(opts.blockstate) : normalizeBlockstateConfig(doc.blockstate);
  const itemDefCfg = opts.item_definition !== undefined ? normalizeItemDefinition(opts.item_definition) : normalizeItemDefinition(doc.item_definition);
  const entries = [];
  const warnings = [];
  const files = [];
  const put = (path, data) => { entries.push({ path, data }); files.push(path); };
  const putJson = (path, obj) => put(path, enc.encode(JSON.stringify(obj, null, 2)));

  putJson('pack.mcmeta', {
    pack: { pack_format: packFormat, description: `MCCS ModelStudio · ${name} · MC ${version}` },
  });

  const { model, texFiles } = exportModelJson(doc, { namespace: ns, kind, version });
  putJson(`assets/${ns}/models/${kind}/${name}.json`, model);
  putJson(`assets/${ns}/items/${name}.json`, exportItemDefinition(name, ns, kind, itemDefCfg));
  const bsJson = kind === 'block' ? exportBlockstate(name, ns, rotations, blockstateCfg) : null;
  if (kind === 'block') putJson(`assets/${ns}/blockstates/${name}.json`, bsJson);
  const explicitVariants = kind === 'block' && blockstateCfg.variants.length > 0;
  warnings.push(...packConfigWarnings({ ...doc, blockstate: blockstateCfg, item_definition: itemDefCfg }, { ns, name, kind }));

  (doc.textures || []).forEach((t, i) => {
    const decoded = t.source ? dataUrlToBytes(t.source) : null;
    if (!decoded) {
      warnings.push(`贴图 #${i + 1} ${t.name} 没有内嵌 PNG（只写了占位路径 ${ns}:${kind}/${texFiles[i]}）`);
      return;
    }
    if (decoded.mime !== 'image/png' || !isPngBytes(decoded.bytes)) {
      warnings.push(`贴图 #${i + 1} ${t.name} 不是 PNG 数据（mime=${decoded.mime}），已跳过`);
      return;
    }
    put(`assets/${ns}/textures/${kind}/${texFiles[i]}.png`, decoded.bytes);
    const mc = textureMcmeta(t, doc.resolution);
    if (mc) putJson(`assets/${ns}/textures/${kind}/${texFiles[i]}.png.mcmeta`, mc);
  });

  if (!outlinerCubes(doc).length) warnings.push('模型里没有立方体（只导出 parent/贴图定义）');

  /* MCSE 预设：resource-copy 片段（不直接改 patches/client.patch） */
  let patchLines = '';
  if (mcse) {
    const lines = entries
      .filter((e) => e.path.startsWith('assets/'))
      .map((e) => `resource-copy\tresources/${e.path}\t${e.path}`);
    patchLines = lines.join('\n') + '\n';
    put('patch-lines.txt', enc.encode(patchLines));
  }

  const lines = [
    `MCCS ModelStudio 导出 · ${name}（${ns}:${kind}/${name}）`,
    '',
    mcse
      ? 'MCSE：把 assets/ 下文件放进 patchset 的 resources/ 对应位置，再把 patch-lines.txt 的行追加到 patches/client.patch。'
      : '安装：把本 zip 改名为 <name>.zip 放进 resourcepacks/ 启用（或解压进 patchset 的 resources/）。',
    '',
    `物品定义：assets/${ns}/items/${name}.json（26.4 的 item_model 格式${itemDefCfg.type === 'range_dispatch' ? `；range_dispatch ${itemDefCfg.property}，${itemDefCfg.entries.length} 个阈值项` : ''}）`,
    kind === 'block'
      ? `方块状态：assets/${ns}/blockstates/${name}.json（${explicitVariants ? `显式 variants ${Object.keys(bsJson.variants).length} 个 / 模型项 ${blockstateCfg.variants.reduce((n, v) => n + v.entries.length, 0)} 个` : `variants=${rotations}`}）`
      : `物品模型：assets/${ns}/models/item/${name}.json`,
    '贴图帧动画：帧数>1 的贴图在 PNG 旁写同名 .png.mcmeta（frametime/interpolate/frames，同 Java 资源包格式）',
    '',
    '把模型套到已有物品上：',
    `  /give @s <物品>[minecraft:item_model="${ns}:${kind}/${name}"]`,
    ...warnings.map((w) => `注意：${w}`),
    '',
    '由 MCCamStudio / ModelStudio 生成 · GitHub@StarsailsClover',
  ];
  put('README.txt', enc.encode(lines.join('\n')));

  return { zip: zipStore(entries), entries, files, warnings, name, namespace: ns, kind, patchLines };
}

/* .bbmodel 工程存档（贴图 source data URL 原样内嵌） */
export function exportBBModelText(doc) {
  return JSON.stringify(toBBModel(doc), null, 2);
}