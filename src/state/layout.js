/* 区域树：Blender 的「编辑器可拆可合」在这里是一棵二叉树
 *   area(kind, 固定像素?)      叶子 = 一个编辑器
 *   split('h'|'v', a, b)       内部节点：h 左右分，v 上下分
 *   带 px 的孩子固定尺寸，另一个吃剩余空间（Blender 的「分割比例」）
 * 记住一条：固定尺寸挂在孩子身上，不挂在父亲身上，读起来跟版式一致。
 */
let uid = 0;
export const nid = () => `a${++uid}`;

export const area = (kind, px) => ({ type: 'area', id: nid(), kind, ...(px ? { px } : {}) });
export const split = (dir, a, b) => ({ type: 'split', id: nid(), dir, a, b });
/* 把一个节点钉成固定尺寸（嵌套的 split 也能钉） */
export const size = (node, px) => ({ ...node, px });

export function mapTree(node, fn) {
  const n = fn(node);
  if (n !== node) return n;            // 整棵换掉了就别再往下走
  if (n.type === 'split') return { ...n, a: mapTree(n.a, fn), b: mapTree(n.b, fn) };
  return n;
}

/* 拖动分割条：delta 是「往 a 那边推」的像素（正数 = a 变大） */
export function resizeSplit(root, id, delta) {
  return mapTree(root, (n) => {
    if (n.type !== 'split' || n.id !== id) return n;
    if (n.a.px) return { ...n, a: { ...n.a, px: Math.max(90, n.a.px + delta) } };
    if (n.b.px) return { ...n, b: { ...n.b, px: Math.max(90, n.b.px - delta) } };
    return n;
  });
}

export function setKind(root, id, kind) {
  return mapTree(root, (n) => (n.type === 'area' && n.id === id ? { ...n, kind } : n));
}

/* 把一个区域换成「它 + 新区域」的切分
 * 原本钉住尺寸的，两半各分一半；原本自适应的，新区域先占 320px，剩下的还给它。
 */
export function splitArea(root, id, dir, kind) {
  return mapTree(root, (n) => {
    if (n.type !== 'area' || n.id !== id) return n;
    const keep = { ...n };
    delete keep.px;
    const half = n.px ? Math.max(140, Math.round(n.px / 2)) : 320;
    const node = split(dir, n.px ? size(keep, half) : keep, area(kind, half));
    return n.px ? size(node, n.px) : node;
  });
}

/* 合并：把它所在的切分换成它的兄弟（尺寸若被钉过，兄弟接手） */
export function joinArea(root, id) {
  if (root.type === 'area') return root;
  if (root.a.id === id) return root.b;
  if (root.b.id === id) return root.a;
  return { ...root, a: joinArea(root.a, id), b: joinArea(root.b, id) };
}

export function countKind(root, kind) {
  if (root.type === 'area') return root.kind === kind ? 1 : 0;
  return countKind(root.a, kind) + countKind(root.b, kind);
}

export function countAreas(root) {
  return root.type === 'area' ? 1 : countAreas(root.a) + countAreas(root.b);
}

export function findArea(root, id) {
  if (root.type === 'area') return root.id === id ? root : null;
  return findArea(root.a, id) || findArea(root.b, id);
}

/* 三种工作区：版式不同，编辑器内容也不同
 * 布局 = 视口 + 右列（大纲 / 属性）+ 底部通栏时间线，和 Blender 默认屏一致
 */
const rightColumn = () => split('v', area('outliner', 214), area('properties'));

export function workspaceTree(name) {
  if (name === '动画') {
    return split('v',
      split('h', area('view3d'), size(rightColumn(), 330)),
      size(split('h', size(area('timeline'), 600), area('graph')), 312));
  }
  if (name === '渲染') {
    return split('h', area('view3d'), size(area('properties'), 372));
  }
  /* 结构：整块给结构编辑器，样本轨和生成器都在它体内 */
  if (name === '结构') {
    return area('struct');
  }
  /* 模型：整块给 ModelStudio（ModelDoc 建模台，B2） */
  if (name === '模型') {
    return area('model');
  }
  /* 物品：整块给 ItemStudio，设置都在它自己的侧栏里；要属性自己拆一个出来 */
  if (name === '物品') {
    return area('item');
  }
  /* 实体：整块给 EntityStudio，模型/片段/时间/骨骼都在它自己的侧栏里 */
  if (name === '实体') {
    return area('entity');
  }
  /* 世界：旧 WorldApp 的完整面板先作为独立工作区宿主，功能线逐步搬进来 */
  if (name === '世界') {
    return area('world');
  }
  /* 界面：HUDStudio 先整块占一个工作区，资产索引和预览都在体内 */
  if (name === '界面') {
    return area('hud');
  }
  return split('v',
    split('h', area('view3d'), size(rightColumn(), 336)),
    size(area('timeline'), 196));
}
