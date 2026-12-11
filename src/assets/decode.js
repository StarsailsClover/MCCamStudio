/* blocks.json 的两种形态：v1（面表直接内联）和 v2（几何模板 + 贴图引用）
 * v2 只是把重复的角点抽出来共享，展开后与 v1 完全同构，下游不用改。
 */
//    GitHub@StarsailsClover
const DIRS = ['up', 'down', 'west', 'north', 'east', 'south'];

/* pair = [几何, 贴图] 或 [几何, 贴图, tintindex]；-1 表示这层不吃色 */
function faceOf(geoms, tex, pair) {
  const g = geoms[pair[0]];
  return { dir: DIRS[g[0]], corners: [g.slice(1, 4), g.slice(4, 7), g.slice(7, 10), g.slice(10, 13)], uv: g.slice(13, 17), tex: tex[pair[1]], cull: null, ti: pair.length > 2 ? pair[2] : -1, rot: g[17] | 0 };
}

export function decodeBlocks(defs) {
  if (!defs || defs.v !== 2) return defs;
  const { geoms, tex } = defs;
  const blocks = {};
  for (const [name, b] of Object.entries(defs.blocks)) {
    const o = {};
    if (b.f) o.faces = b.f.map((p) => faceOf(geoms, tex, p));
    if (b.s) {
      o.shapes = {};
      for (const [k, list] of Object.entries(b.s)) o.shapes[k] = list.map((p) => faceOf(geoms, tex, p));
    }
    if (b.p) o.parts = b.p.map((pt) => ({ when: pt.when, faces: pt.faces.map((p) => faceOf(geoms, tex, p)) }));
    if (b.cross) o.cross = true;
    if (b.i != null) o.crossTint = b.i;
    if (b.synth) o.synth = 1;
    if (b.t) o.t = 1;
    /* v2 把「整块的默认贴图」存成贴图索引；漏了它，十字植被会拿不到 uv → 整张图集糊上去 */
    if (b.x != null) o.tex = tex[b.x];
    blocks[name] = o;
  }
  return { ...defs, blocks };
}

/* 优先取压缩版，没有就退回原文件 */
export async function fetchBlocks(url) {
  const r = await fetch(url);
  if (r.ok) return decodeBlocks(await r.json());
  const raw = url.replace(/blocks\.min\.json$/, 'blocks.json');
  return decodeBlocks(await (await fetch(raw)).json());
}
