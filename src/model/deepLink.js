/* ModelStudio B4 · 深链加载：`?model=<样本名|URL>` / `?sample=<样本名>`
 *
 * Blockbench v5.2.4 的 `js/web.ts` 用 `?m=<id>` 从 blckbn.ch API 拉模型，`?loadtype=&loaddata=` 导入本地数据；
 * 没有通用 `?model=`。这里的 `?model=` 是 MCCamStudio 自己的约定：
 *   - 值等于样本 id/name → 内置样本；
 *   - 否则当作 URL/相对路径 fetch 文本，自动识别 `.bbmodel`（有 meta）、Java JSON（有 elements 数组）、
 *     ModelDoc JSON（format==='mccs:model@1'）。
 * 返回 { doc, source:{type,id/url,label} }。 */
//    GitHub@StarsailsClover

import { parseBBModel } from './bbmodel.js';
import { fromJavaBlockModel } from './javaModel.js';
import { normalizeModel, MODEL_FORMAT } from './doc.js';
import { sampleModel, listSamples } from './samples.js';

/* 返回 { model, sample }（原样字符串，去掉首尾空白；无参数为空串） */
export function readModelQuery(search = '') {
  const sp = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  return {
    model: (sp.get('model') || '').trim(),
    sample: (sp.get('sample') || '').trim(),
  };
}

export function hasModelQuery(search = '') {
  const q = readModelQuery(search);
  return !!(q.model || q.sample);
}

/* 把任意文本解析成 ModelDoc；无法识别抛错 */
export function parseModelText(text, hint = '') {
  let json;
  try { json = JSON.parse(text); } catch (e) { throw new Error(`模型文本不是合法 JSON${hint ? `（${hint}）` : ''}`); }
  if (!json || typeof json !== 'object') throw new Error('模型 JSON 顶层不是对象');
  if (json.meta && typeof json.meta === 'object') return parseBBModel(json);
  if (json.format === MODEL_FORMAT) return normalizeModel(json);
  if (Array.isArray(json.elements)) return fromJavaBlockModel(json);
  throw new Error('无法识别模型格式（需 bbmodel / Java 模型 JSON / mccs:model@1）');
}

export async function loadModelFromQuery(search = '', { fetchImpl } = {}) {
  const q = readModelQuery(search);
  const token = q.sample || q.model;
  if (!token) return null;
  const direct = sampleModel(token);
  if (direct) {
    const s = listSamples().find((x) => x.id === token.toLowerCase() || x.name === token.toLowerCase());
    return { doc: direct, source: { type: 'sample', id: s?.id || token, label: s?.label || token } };
  }
  if (q.sample) throw new Error(`未知样本：${q.sample}`);
  const f = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!f) throw new Error('当前环境不支持 fetch，无法加载远端模型');
  const res = await f(token);
  if (!res || !res.ok) throw new Error(`加载失败：HTTP ${res?.status ?? '?'}`);
  const text = await res.text();
  const doc = parseModelText(text, token);
  return { doc, source: { type: 'url', url: token, label: token.split('/').pop() || token } };
}
