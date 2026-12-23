/* ModelDoc 大纲树编辑（组 / 立方体）：纯函数、不可变。
 *
 * 大纲表示沿用 doc.js：根与 group.children 都是混合数组——字符串 = 立方体 uuid，对象 = 子组。
 * 组的 visibility / locked / export 沿树继承到后代；这里提供：
 *   - outlinerRows()：扁平化树（含 depth / parentUuid / 有效标志），UI 渲染与文档统计用；
 *   - addGroup / groupCubes / patchGroup：新建、把选中立方体编组、改组属性；
 *   - moveNode / moveNodeRelative：拖放改父子与同层排序（防把组拖进自己子树）；
 *   - removeNode / removeNodes：删除组时连带子树里的 elements；
 *   - copyNodes / pasteNodes / duplicateNodes：自包含剪贴板（重映射 uuid、唯一化名字）。
 * 口径参考 Blockbench v5.2.4 `js/outliner/outliner.js` 与 `outliner_node.ts` 的新建/移动/删除语义。
 */
//    GitHub@StarsailsClover

import {
  normalizeCube, normalizeGroup, createGroup, newUuid, outlinerCubes,
} from './doc.js';

const cloneNode = (v) => (Array.isArray(v) ? v.map(cloneNode) : (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cloneNode(x)])) : v));

/* 沿树找到节点位置：{ kind:'cube'|'group', parentUuid, index } 或 null */
export function findParentInfo(doc, uuid) {
  let found = null;
  const visit = (list, parentUuid) => {
    if (found) return;
    const arr = list || [];
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (typeof item === 'string') {
        if (item === uuid) { found = { kind: 'cube', parentUuid, index: i }; return; }
      } else if (item && Array.isArray(item.children)) {
        if (item.uuid === uuid) { found = { kind: 'group', parentUuid, index: i }; return; }
        visit(item.children, item.uuid);
        if (found) return;
      }
    }
  };
  visit(doc.outliner || [], null);
  return found;
}

export function findGroup(doc, uuid) {
  let found = null;
  const visit = (list) => {
    for (const item of list || []) {
      if (found) return;
      if (item && typeof item === 'object' && Array.isArray(item.children)) {
        if (item.uuid === uuid) { found = item; return; }
        visit(item.children);
      }
    }
  };
  visit(doc.outliner || []);
  return found;
}

export function listGroups(doc) {
  const out = [];
  const visit = (list) => {
    for (const item of list || []) {
      if (item && typeof item === 'object' && Array.isArray(item.children)) {
        out.push(item);
        visit(item.children);
      }
    }
  };
  visit(doc.outliner || []);
  return out;
}

/* 扁平化大纲（按显示顺序，跳过悬空 cube 引用）：
 * { type, uuid, name, depth, parentUuid, cube?/group?, hidden, locked, noExport, isOpen } */
export function outlinerRows(doc) {
  const byUuid = new Map((doc.elements || []).map((el) => [el.uuid, el]));
  const rows = [];
  const visit = (list, parentUuid, depth, pHidden, pLocked, pNoExport) => {
    for (const item of list || []) {
      if (typeof item === 'string') {
        const cube = byUuid.get(item);
        if (!cube) continue;
        const hidden = pHidden || cube.visibility === false;
        const locked = pLocked || cube.locked === true;
        const noExport = pNoExport || cube.export === false;
        rows.push({ type: 'cube', uuid: cube.uuid, name: cube.name, depth, parentUuid, cube, hidden, locked, noExport: noExport });
      } else if (item && Array.isArray(item.children)) {
        const hidden = pHidden || item.visibility === false;
        const locked = pLocked || item.locked === true;
        const noExport = pNoExport || item.export === false;
        rows.push({
          type: 'group', uuid: item.uuid, name: item.name, depth, parentUuid, group: item,
          hidden, locked, noExport, isOpen: item.isOpen !== false,
        });
        visit(item.children, item.uuid, depth + 1, hidden, locked, noExport);
      }
    }
  };
  visit(doc.outliner || [], null, 0, false, false, false);
  return rows;
}

/* 某个节点的有效标志（含祖先组继承）；未知 uuid 返回 null */
export function nodeFlags(doc, uuid) {
  const row = outlinerRows(doc).find((r) => r.uuid === uuid);
  return row ? { hidden: row.hidden, locked: row.locked, noExport: row.noExport } : null;
}

export function isNodeLocked(doc, uuid) {
  return !!nodeFlags(doc, uuid)?.locked;
}

/* ── 名字唯一化 ── */
function uniqueNumberName(base, used) {
  let name = base;
  if (used.has(name)) {
    for (let i = 2; i < 10000; i++) {
      if (!used.has(`${base}${i}`)) { name = `${base}${i}`; break; }
    }
  }
  used.add(name);
  return name;
}
function uniqueCopyName(base, used) {
  let n = `${base}_copy`;
  if (used.has(n)) {
    for (let i = 2; i < 10000; i++) {
      if (!used.has(`${base}_copy${i}`)) { n = `${base}_copy${i}`; break; }
    }
  }
  used.add(n);
  return n;
}

/* ── 大纲树原生操作（只改 outliner，不动 elements） ── */
function removeFromList(list, uuid) {
  let removed = null;
  let changed = false;
  const out = [];
  for (const item of list || []) {
    if (removed) { out.push(item); continue; }
    if (typeof item === 'string') {
      if (item === uuid) { removed = item; changed = true; } else out.push(item);
    } else if (item && Array.isArray(item.children)) {
      if (item.uuid === uuid) { removed = item; changed = true; }
      else {
        const sub = removeFromList(item.children, uuid);
        if (sub.removed) {
          removed = sub.removed; changed = true;
          out.push({ ...item, children: sub.list });
        } else out.push(item);
      }
    } else out.push(item);
  }
  return { list: out, removed, changed };
}

function insertIntoList(list, parentUuid, item, index = null) {
  if (!parentUuid) {
    const arr = [...(list || [])];
    const idx = index === null || index === undefined
      ? arr.length : Math.max(0, Math.min(arr.length, Math.trunc(index)));
    arr.splice(idx, 0, item);
    return { list: arr, ok: true };
  }
  let ok = false;
  const walk = (arr) => {
    const out = [];
    for (const cur of arr || []) {
      if (ok) { out.push(cur); continue; }
      if (cur && typeof cur === 'object' && Array.isArray(cur.children)) {
        if (cur.uuid === parentUuid) {
          const children = [...cur.children];
          const idx = index === null || index === undefined
            ? children.length : Math.max(0, Math.min(children.length, Math.trunc(index)));
          children.splice(idx, 0, item);
          out.push({ ...cur, children });
          ok = true;
        } else {
          const sub = insertIntoList(cur.children, parentUuid, item, index);
          if (sub.ok) { out.push({ ...cur, children: sub.list }); ok = true; } else out.push(cur);
        }
      } else out.push(cur);
    }
    return out;
  };
  const next = walk(list);
  return { list: next, ok };
}

function groupContainsUuid(group, uuid) {
  if (!group) return false;
  if (group.uuid === uuid) return true;
  for (const c of group.children || []) {
    if (c && typeof c === 'object' && groupContainsUuid(c, uuid)) return true;
  }
  return false;
}

function collectGroupCubes(group) {
  const out = [];
  const visit = (children) => {
    for (const c of children || []) {
      if (typeof c === 'string') out.push(c);
      else if (c && Array.isArray(c.children)) visit(c.children);
    }
  };
  visit(group?.children);
  return out;
}

/* ── 新建 / 编组 ── */
export function addGroup(doc, init = {}, opts = {}) {
  const used = new Set(listGroups(doc).map((g) => g.name));
  const base = init.name || 'group';
  const name = init.name ? uniqueNumberName(base, used) : (() => {
    /* 默认 group、group2…；不使用 group_copy 口径 */
    if (!used.has('group')) { used.add('group'); return 'group'; }
    return uniqueNumberName('group', used);
  })();
  const group = createGroup({ ...init, name, isOpen: init.isOpen !== false });
  if (opts.parentUuid && !findGroup(doc, opts.parentUuid)) return { doc, uuid: null, changed: false };
  const ins = insertIntoList(doc.outliner || [], opts.parentUuid || null, group, opts.index ?? null);
  if (!ins.ok) return { doc, uuid: null, changed: false };
  return { doc: { ...doc, outliner: ins.list }, uuid: group.uuid, changed: true };
}

export function patchGroup(doc, uuid, patch = {}) {
  if (!findGroup(doc, uuid)) return doc;
  let changed = false;
  const walk = (list) => (list || []).map((item) => {
    if (typeof item === 'string') return item;
    if (item && Array.isArray(item.children)) {
      if (item.uuid === uuid) {
        changed = true;
        return normalizeGroup({ ...item, ...patch, children: patch.children || item.children });
      }
      return { ...item, children: walk(item.children) };
    }
    return item;
  });
  const outliner = walk(doc.outliner || []);
  return changed ? { ...doc, outliner } : doc;
}

export function patchNode(doc, uuid, patch = {}) {
  if ((doc.elements || []).some((el) => el.uuid === uuid)) {
    let changed = false;
    const elements = doc.elements.map((el) => {
      if (el.uuid !== uuid) return el;
      changed = true;
      return normalizeCube({ ...el, ...patch });
    });
    return changed ? { ...doc, elements } : doc;
  }
  return patchGroup(doc, uuid, patch);
}

/* 把若干立方体收进一个新组：保持它们在树里的选择顺序；同父时插在第一个被选立方体的位置，
 * 不同父时作为根组追加。返回 { doc, uuid }。 */
export function groupCubes(doc, uuids, { name = 'group' } = {}) {
  const wanted = new Set(uuids || []);
  const cubes = outlinerCubes(doc).filter((c) => wanted.has(c.uuid)).map((c) => c.uuid);
  if (!cubes.length) return { doc, uuid: null, changed: false };
  const infos = cubes.map((u) => findParentInfo(doc, u)).filter(Boolean);
  const sameParent = infos.length === cubes.length && infos.every((i) => i.parentUuid === infos[0].parentUuid);
  const parentUuid = sameParent ? infos[0].parentUuid : null;
  let rawList = doc.outliner || [];
  if (sameParent) {
    /* 找到该父组原本的 children 与锚点（最小选择下标） */
    if (parentUuid) rawList = findGroup(doc, parentUuid)?.children || [];
    const orig = rawList;
    const anchor = Math.min(...infos.map((i) => i.index));
    /* 移除选择后，数一下原本在 anchor 前面的非选中项还剩下几个 */
    let idx = 0;
    for (let i = 0; i < anchor; i++) {
      const it = orig[i];
      const id = typeof it === 'string' ? it : it?.uuid;
      if (!wanted.has(id)) idx++;
    }
    let base = { ...doc, outliner: doc.outliner || [] };
    for (const u of cubes) base = { ...base, outliner: removeFromList(base.outliner, u).list };
    const g = addGroup(base, { name, children: cubes }, { parentUuid, index: idx });
    if (!g.uuid) return { doc, uuid: null, changed: false };
    return { doc: g.doc, uuid: g.uuid, changed: true };
  }
  let base = { ...doc, outliner: doc.outliner || [] };
  for (const u of cubes) base = { ...base, outliner: removeFromList(base.outliner, u).list };
  const g = addGroup(base, { name, children: cubes }, { parentUuid: null, index: null });
  if (!g.uuid) return { doc, uuid: null, changed: false };
  return { doc: g.doc, uuid: g.uuid, changed: true };
}

/* ── 移动 / 拖放 ── */
export function moveNode(doc, uuid, parentUuid = null, index = null) {
  const info = findParentInfo(doc, uuid);
  if (!info) return doc;
  if (parentUuid) {
    const target = findGroup(doc, parentUuid);
    if (!target) return doc;
    if (info.kind === 'group') {
      const moving = findGroup(doc, uuid);
      if (moving && groupContainsUuid(moving, parentUuid)) return doc; // 不能拖进自己或后代
    }
  }
  const removed = removeFromList(doc.outliner || [], uuid);
  if (!removed.changed) return doc;
  const base = { ...doc, outliner: removed.list };
  const ins = insertIntoList(base.outliner, parentUuid, removed.removed, index);
  if (!ins.ok) return doc;
  return { ...base, outliner: ins.list };
}

/* 相对另一个节点放置：position = 'inside'（target 为组）| 'before' | 'after' */
export function moveNodeRelative(doc, uuid, targetUuid, position = 'after') {
  if (uuid === targetUuid) return doc;
  if (position === 'inside') {
    const target = findGroup(doc, targetUuid);
    if (!target) return doc;
    return moveNode(doc, uuid, targetUuid, null);
  }
  const removed = removeFromList(doc.outliner || [], uuid);
  if (!removed.changed) return doc;
  const base = { ...doc, outliner: removed.list };
  const tinfo = findParentInfo(base, targetUuid);
  if (!tinfo) return doc;
  const idx = tinfo.index + (position === 'after' ? 1 : 0);
  const ins = insertIntoList(base.outliner, tinfo.parentUuid, removed.removed, idx);
  if (!ins.ok) return doc;
  return { ...base, outliner: ins.list };
}

/* 批量移动到组/根：按顺序追加（保持顺序），非法/防成环节点由 moveNode 自行跳过 */
export function moveNodes(doc, uuids, parentUuid = null, index = null) {
  let next = doc;
  for (const u of uuids || []) {
    if (!u) continue;
    next = moveNode(next, u, parentUuid, index);
  }
  return next;
}

/* 批量相对排序：inside / before / after；after 用上一个成功落位的节点做锚点以保持原顺序 */
export function moveNodesRelative(doc, uuids, targetUuid, position = 'after') {
  let next = doc;
  let anchor = targetUuid;
  for (const u of uuids || []) {
    if (!u || u === targetUuid) continue;
    const before = next;
    if (position === 'inside') next = moveNodeRelative(next, u, targetUuid, 'inside');
    else if (position === 'after') {
      next = moveNodeRelative(next, u, anchor, 'after');
      if (next !== before) anchor = u;
    } else next = moveNodeRelative(next, u, targetUuid, 'before');
  }
  return next;
}

/* ── 删除 ── */
export function removeNode(doc, uuid) {
  if (!findParentInfo(doc, uuid)) return doc;
  const removed = removeFromList(doc.outliner || [], uuid);
  if (!removed.changed) return doc;
  const dropCubes = typeof removed.removed === 'string' ? [removed.removed] : collectGroupCubes(removed.removed);
  const drop = new Set(dropCubes);
  const elements = (doc.elements || []).filter((el) => !drop.has(el.uuid));
  return { ...doc, outliner: removed.list, elements };
}

export function removeNodes(doc, uuids) {
  let next = doc;
  for (const u of uuids || []) next = removeNode(next, u);
  return next;
}

/* 框选/套索按组选择：把命中的立方体映射到其所属组。
 * 默认取顶层组（顶层 ancestors[0]，避免同时选中父组与子组）；opts.topLevel=false 取最近直属组。
 * 根级无组立方体忽略；结果按 outliner 组行顺序去重。 */
export function groupUuidsForCubes(doc, cubeUuids, opts = {}) {
  const want = new Set(cubeUuids || []);
  if (!want.size) return [];
  const picked = new Set();
  const visit = (list, ancestors) => {
    for (const item of list || []) {
      if (typeof item === 'string') {
        if (want.has(item) && ancestors.length) {
          picked.add(opts.topLevel === false ? ancestors[ancestors.length - 1] : ancestors[0]);
        }
      } else if (item && Array.isArray(item.children)) {
        ancestors.push(item.uuid);
        visit(item.children, ancestors);
        ancestors.pop();
      }
    }
  };
  visit(doc?.outliner || [], []);
  const out = [];
  for (const row of outlinerRows(doc)) {
    if (row.type === 'group' && picked.has(row.uuid)) out.push(row.uuid);
  }
  return out;
}

/* ── 剪贴板 ── */
function captureGroup(g, outCubes) {
  const children = [];
  for (const c of g.children || []) {
    if (typeof c === 'string') { children.push(c); outCubes.add(c); }
    else if (c && Array.isArray(c.children)) children.push(captureGroup(c, outCubes));
  }
  return { ...cloneNode(g), children };
}

/* 自包含：nodes 保留原 uuid 引用（组 children 指向旧 uuid）；cubes 带完整立方体副本。
 * 选中的组整棵带走；已包含在选中组里的单独立方体不重复。 */
export function copyNodes(doc, uuids) {
  const selected = new Set(uuids || []);
  const byUuid = new Map((doc.elements || []).map((el) => [el.uuid, el]));
  const nodes = [];
  const cubeRefs = new Set();
  const visit = (list) => {
    for (const item of list || []) {
      if (typeof item === 'string') {
        if (selected.has(item) && !cubeRefs.has(item) && byUuid.has(item)) {
          nodes.push(item);
          cubeRefs.add(item);
        }
      } else if (item && Array.isArray(item.children)) {
        if (selected.has(item.uuid)) {
          const copied = captureGroup(item, cubeRefs);
          nodes.push(copied);
        } else {
          visit(item.children);
        }
      }
    }
  };
  visit(doc.outliner || []);
  const cubes = [];
  for (const u of cubeRefs) {
    const c = byUuid.get(u);
    if (c) cubes.push(cloneNode(c));
  }
  return { kind: 'mccs:clipboard@1', nodes, cubes, sourceName: doc.name || '' };
}

/* 粘贴：所有节点 uuid 重新生成、名字唯一化（_copy / _copy2）；可选插到组里 / 某节点后 / 根末尾。
 * 返回 { doc, uuids, cubeUuids, groupUuids, changed }。 */
export function pasteNodes(doc, clip, opts = {}) {
  if (!clip || clip.kind !== 'mccs:clipboard@1' || !Array.isArray(clip.nodes) || !clip.nodes.length) {
    return { doc, uuids: [], cubeUuids: [], groupUuids: [], changed: false };
  }
  const cubeNames = new Set((doc.elements || []).map((e) => e.name));
  const groupNames = new Set(listGroups(doc).map((g) => g.name));
  const srcCubes = new Map((clip.cubes || []).map((c) => [c.uuid, c]));
  const cubeMap = new Map();
  const newCubes = [];
  for (const old of srcCubes.keys()) {
    const c = srcCubes.get(old);
    const nid = newUuid();
    cubeMap.set(old, nid);
    const name = uniqueCopyName(c.name || 'cube', cubeNames);
    newCubes.push(normalizeCube({ ...cloneNode(c), uuid: nid, name }));
  }
  const groupUuids = [];
  const cloneGroup = (g) => {
    const children = (g.children || []).map((c) => {
      if (typeof c === 'string') return cubeMap.get(c) || c;
      if (c && Array.isArray(c.children)) return cloneGroup(c);
      return c;
    });
    const name = uniqueCopyName(g.name || 'group', groupNames);
    const ng = normalizeGroup({ ...cloneNode(g), uuid: newUuid(), name, children });
    groupUuids.push(ng.uuid);
    return ng;
  };
  const cloneIds = [];
  const clones = clip.nodes.map((n) => {
    if (typeof n === 'string') {
      const id = cubeMap.get(n) || n;
      cloneIds.push(id);
      return id;
    }
    const ng = cloneGroup(n);
    cloneIds.push(ng.uuid);
    return ng;
  });
  let parentUuid = opts.parentUuid || null;
  let index = opts.index ?? null;
  if (opts.afterUuid) {
    const tinfo = findParentInfo(doc, opts.afterUuid);
    if (tinfo) { parentUuid = tinfo.parentUuid; index = tinfo.index + 1; }
  }
  if (parentUuid && !findGroup(doc, parentUuid)) { parentUuid = null; index = null; }
  let outliner = doc.outliner || [];
  let at = index;
  let inserted = 0;
  for (const item of clones) {
    const ins = insertIntoList(outliner, parentUuid, item, at);
    if (!ins.ok) break;
    outliner = ins.list;
    inserted++;
    if (at !== null && at !== undefined) at = Math.trunc(at) + 1;
  }
  // 过滤掉引用不到新 cube 的异常字符串（防御坏剪贴板）
  const validCubes = new Set([...(doc.elements || []).map((e) => e.uuid), ...newCubes.map((c) => c.uuid)]);
  const clean = (list) => (list || []).flatMap((item) => {
    if (typeof item === 'string') return validCubes.has(item) ? [item] : [];
    if (item && Array.isArray(item.children)) return [{ ...item, children: clean(item.children) }];
    return [];
  });
  return {
    doc: { ...doc, elements: [...(doc.elements || []), ...newCubes], outliner: clean(outliner) },
    uuids: cloneIds.slice(0, inserted),
    cubeUuids: newCubes.map((c) => c.uuid),
    groupUuids,
    changed: inserted > 0,
  };
}

export function duplicateNodes(doc, uuids) {
  const clip = copyNodes(doc, uuids);
  if (!clip.nodes.length) return { doc, uuids: [], cubeUuids: [], groupUuids: [], changed: false };
  /* 插在最后一个被选顶层节点后面 */
  let lastUuid = null;
  const selected = new Set(uuids || []);
  const visit = (list) => {
    for (const item of list || []) {
      if (typeof item === 'string') { if (selected.has(item) && findParentInfo(doc, item)) lastUuid = item; }
      else if (item && Array.isArray(item.children)) {
        if (selected.has(item.uuid)) lastUuid = item.uuid;
        else visit(item.children);
      }
    }
  };
  visit(doc.outliner || []);
  const tinfo = lastUuid ? findParentInfo(doc, lastUuid) : null;
  return pasteNodes(doc, clip, tinfo ? { afterUuid: lastUuid } : {});
}
