/* HUD 资源包导出：把当前 GUI 资产按原版 source 路径写回 zip。
 *
 * 只搬 26.4 client.jar 里抽出的 PNG，不重绘；有 .mcmeta 的资产
 * （九宫格 scaling / 动画）原样带上，方便直接覆盖测试。
 */
//    GitHub@StarsailsClover
import { zipStore } from '../item/pack.js';

const enc = new TextEncoder();

function cleanMeta(meta) {
  if (!meta) return null;
  const out = {};
  if (meta.gui) out.gui = meta.gui;
  if (meta.animation) out.animation = meta.animation;
  return Object.keys(out).length ? out : null;
}

/** 只保留 zip 需要的字段；path 是 public 下的读取路径，source 是 jar 内路径。 */
function uniqueAssets(assets) {
  const seen = new Set();
  return (assets || []).filter((a) => {
    if (!a?.path || !a?.source || seen.has(a.source)) return false;
    seen.add(a.source);
    return true;
  });
}

/**
 * @param {Array} assets HUDStudio 的资产对象（path/source/meta）
 * @param {{name?:string, packFormat?:number, description?:string, fetchImpl?:Function}} opts
 */
export async function buildHudPack(assets, opts = {}) {
  const list = uniqueAssets(assets);
  if (!list.length) throw new Error('buildHudPack: 没有可导出的 HUD 资产');
  const name = String(opts.name || 'mccs-hud').replace(/[^a-z0-9_.-]/gi, '-').toLowerCase();
  const packFormat = Number(opts.packFormat) || 104;
  const fetchImpl = opts.fetchImpl || fetch;
  const entries = [];

  for (const a of list) {
    const res = await fetchImpl(`./${a.path}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`读取 ${a.path} 失败（HTTP ${res.status}）`);
    const data = new Uint8Array(await res.arrayBuffer());
    entries.push({ path: a.source, data });
    const meta = cleanMeta(a.meta);
    if (meta) entries.push({ path: `${a.source}.mcmeta`, data: enc.encode(JSON.stringify(meta, null, 2)) });
  }

  entries.unshift({
    path: 'pack.mcmeta',
    data: enc.encode(JSON.stringify({
      pack: {
        pack_format: packFormat,
        description: opts.description || `MCCS HUDStudio · ${list.length} 个 GUI 资产 · MC 26.4`,
      },
    }, null, 2)),
  });

  const lines = [
    `MCCS HUDStudio 导出的 GUI 资源包（${list.length} 个资产）`,
    '',
    '安装：把本 zip 放进 .minecraft/resourcepacks/，在「资源包」里启用。',
    '这些文件来自 26.4 client.jar，只做原样覆盖；九宫格/动画的 .mcmeta 已一并带上。',
    '',
    ...list.map((a) => `- ${a.id} -> ${a.source}`),
    '',
    '由 MCCamStudio / HudStudio 生成 · GitHub@StarsailsClover',
  ];
  entries.push({ path: 'README.txt', data: enc.encode(lines.join('\n')) });

  const zip = zipStore(entries);
  return { zip, count: list.length, bytes: zip.length, name, assets: list };
}

/** 浏览器下载小工具；单独放着，方便 UI 和测试复用。 */
export function downloadBytes(bytes, filename, type = 'application/zip') {
  const blob = new Blob([bytes], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
