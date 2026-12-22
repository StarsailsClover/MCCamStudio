/* 结构编辑器：原版结构 NBT 的预览 + 编辑台（B1）
 *
 * 数据是真的：public/struct/*.nbt 从原版结构文件里拿的，走和世界同一套 blocks.json / atlas。
 * 版式按 MCCS 的区域规范来：一条 26px 区域头（样本 / 生成器 / 统计），下面左边样本轨、右边画布。
 * 画布上：拖拽旋转、滚轮缩放；左键在方块面上放笔刷方块、右键删除、Alt 点击吸管、Shift 拖拽框选长方体；
 * 右上编辑面板：1303 方块调色板（搜索）、尺寸调整、选区填充 / 擦除；左上工具条：撤销 / 重做 / 旋转 90° / 镜像 X·Z / 导出 .nbt。
 * 文档层在 struct/structDoc.js（带类型的方块实体与实体一起往返），射线拾取在 struct/pick.js。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { IconButton, NumberField } from './widgets.jsx';
import { Download, FlipHorizontal2, FlipVertical2, Focus, Palette, Redo2, RotateCw, Search, TreePine, Undo2 } from './icons.jsx';
import { loadAssets } from '../assets/blocks.js';
import { parseStructure } from '../struct/nbtStruct.js';
import { buildStructMesh } from '../struct/mesh.js';
import { StructRenderer, boxLines, boxLinesAt } from '../struct/render.js';
import { growTree, SPECIES } from '../struct/tree.js';
import { rayFromView, pickVoxel } from '../struct/pick.js';
import {
  STRUCT_FORMAT, MAX_SIZE, TARGET_DATA_VERSION, adoptStructure, cloneStructure, getBlock, getBlockEntry,
  setBlock, setBox, eraseBox, rotateY, mirror, resize, gzipStructure,
} from '../struct/structDoc.js';

const fmt = (n) => n.toLocaleString('en-US');
const GROUP_ORDER = ['建筑', '遗迹', '构件', '其他'];
/* 资源包只带结构本身，分组是编辑器语义；老样本文件也写 group，缺了就按 id 兜底 */
const GROUP_OF = {
  plains_house: '建筑', campsite: '遗迹', desert_well: '遗迹',
  end_tower: '遗迹', watchtower: '建筑', accessory: '构件',
};
/* 缩略图跨挂载缓存：切走再切回来不该重渲六张图 */
const THUMB_CACHE = new Map();
const PAL_LIMIT = 140;
const sameProps = (a, b) => {
  if (!a || !b) return !a && !b;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => a[k] === b[k]);
};
const insideDoc = (doc, x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < doc.size[0] && y < doc.size[1] && z < doc.size[2];

/* 一个结构 → 一张离屏图。缩略图条和批量出图共用同一条路径，免得两处画得不一样 */
function renderStructTo(canvas, st, palette, atlas, { bg = [0, 0, 0, 0], lines = false } = {}) {
  const r = new StructRenderer(canvas);
  r.setTexture(atlas);
  const m = buildStructMesh(st, palette);
  r.setMesh(m.data);
  if (lines) r.setLines(boxLines(st.size));
  const [sx, sy, sz] = st.size;
  r.draw({
    yaw: 0.72, pitch: 0.42, dist: Math.max(sx, sy, sz) * 1.9 + 4,
    target: [sx / 2, sy / 2, sz / 2], bg,
  });
  return m;
}

export default function Struct({ node, ctx }) {
  const canvasRef = useRef(null);
  const rendRef = useRef(null);
  const paletteRef = useRef(null);
  const camsRef = useRef(new Map());
  const statsRef = useRef(null);
  const camRef = useRef({ yaw: 0.72, pitch: 0.42, dist: 40, target: [8, 8, 8] });
  const assetsRef = useRef(null);
  const thumbsRef = useRef(Object.fromEntries(THUMB_CACHE));
  const sheetRef = useRef(null);
  /* 编辑态（全部走 ref，指针回调不用重建） */
  const docRef = useRef(null);
  const curRef = useRef('');
  const pickedRef = useRef({ name: 'minecraft:stone', props: null });
  const selRef = useRef(null);
  const hoverRef = useRef(null);
  const hoverKeyRef = useRef('');
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const flashTimer = useRef(0);
  const uiRef = useRef({});

  const [samples, setSamples] = useState([]);
  const [thumbs, setThumbs] = useState(() => Object.fromEntries(THUMB_CACHE));
  const [find, setFind] = useState('');
  const [cur, setCur] = useState('');
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState('加载中…');
  const [species, setSpecies] = useState('oak');
  const [seed, setSeed] = useState(20261211);
  const [picked, setPicked] = useState({ name: 'minecraft:stone', props: null });
  const [sel, setSel] = useState(null);
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const [panelOpen, setPanelOpen] = useState(true);
  const [blockNames, setBlockNames] = useState([]);
  const [palFind, setPalFind] = useState('');
  const [sizeDraft, setSizeDraft] = useState([0, 0, 0]);

  const frame = useCallback(() => {
    const r = rendRef.current;
    if (!r) return;
    r.draw({ ...camRef.current, bg: [0.078, 0.086, 0.102, 1] });
  }, []);

  const flash = useCallback((msg, ms = 1900) => {
    setStatus(msg);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setStatus(''), ms);
  }, []);

  /* 画布线框层：悬停落点格 + 选区盒（都按格坐标画） */
  const updateMarks = useCallback(() => {
    const r = rendRef.current;
    if (!r) return;
    const doc = docRef.current;
    const parts = [];
    const hov = hoverRef.current;
    if (doc && hov?.cell) parts.push(boxLinesAt(hov.cell, hov.cell, 0.004));
    const s = selRef.current;
    if (doc && s?.a && s?.b) parts.push(boxLinesAt(s.a, s.b, 0.009));
    if (!parts.length) { r.setMark(null); frame(); return; }
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Float32Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    r.setMark(out);
    frame();
  }, [frame]);

  const resetHover = useCallback(() => {
    hoverRef.current = null;
    hoverKeyRef.current = '';
  }, []);

  const refit = useCallback((doc) => {
    const [sx, sy, sz] = doc.size;
    camRef.current.target = [sx / 2, sy / 2, sz / 2];
    camRef.current.dist = Math.max(sx, sy, sz) * 1.9 + 4;
  }, []);

  /* 一份结构 → 网格 → 统计。NBT 读出来的、树生成器长出来的都走这里（会重置编辑历史与机位） */
  const paint = useCallback((rawSt, id, extra = {}) => {
    const r = rendRef.current;
    if (!r || !paletteRef.current) return null;
    const st = rawSt.format === STRUCT_FORMAT ? rawSt : adoptStructure(rawSt);
    docRef.current = st;
    curRef.current = id;
    undoRef.current = [];
    redoRef.current = [];
    setHist({ undo: 0, redo: 0 });
    selRef.current = null;
    setSel(null);
    resetHover();
    const t0 = performance.now();
    const m = buildStructMesh(st, paletteRef.current);
    const t1 = performance.now();
    r.setMesh(m.data);
    r.setLines(boxLines(st.size));
    const [sx, sy, sz] = st.size;
    const keep = camsRef.current.get(id);
    camRef.current = keep || {
      yaw: 0.72, pitch: 0.42, dist: Math.max(sx, sy, sz) * 1.9 + 4, target: [sx / 2, sy / 2, sz / 2],
    };
    camsRef.current.set(id, camRef.current);
    setSizeDraft(st.size.slice());
    updateMarks();
    const s = {
      id, size: st.size.slice(), blocks: m.cells, quads: m.quads, missing: m.missing,
      parseMs: extra.parseMs ?? 0, meshMs: +(t1 - t0).toFixed(1), meta: st.meta || null,
    };
    setStats(s);
    statsRef.current = s;
    setStatus('');
    return s;
  }, [updateMarks, resetHover]);

  /* 编辑后的局部刷新：不动机位、不清历史 */
  const repaint = useCallback((doc) => {
    const r = rendRef.current;
    if (!r || !paletteRef.current) return null;
    const t0 = performance.now();
    const m = buildStructMesh(doc, paletteRef.current);
    const t1 = performance.now();
    r.setMesh(m.data);
    r.setLines(boxLines(doc.size));
    setSizeDraft(doc.size.slice());
    const prev = statsRef.current;
    const s = {
      id: curRef.current, size: doc.size.slice(), blocks: m.cells, quads: m.quads, missing: m.missing,
      parseMs: prev?.parseMs ?? 0, meshMs: +(t1 - t0).toFixed(1), meta: doc.meta || null,
    };
    setStats(s);
    statsRef.current = s;
    updateMarks();
    return s;
  }, [updateMarks]);

  const load = useCallback(async (id) => {
    if (!rendRef.current) return null;
    setCur(id);
    curRef.current = id;
    setStatus('读取 ' + id + ' …');
    const t0 = performance.now();
    const buf = await fetch(`struct/${id}.nbt`).then((x) => x.arrayBuffer());
    const st = await parseStructure(buf);
    return paint(st, id, { parseMs: +(performance.now() - t0).toFixed(1) });
  }, [paint]);

  const grow = useCallback((sp, sd) => {
    if (!rendRef.current) return null;
    const st = growTree({ species: sp, seed: Number(sd) || 1, height: 0 });
    const id = `gen:${sp}`;
    setCur(id);
    curRef.current = id;
    return paint(st, id);
  }, [paint]);

  /* 批量出图：每个样本 384px 渲一遍，拼成 3 列的一张图（一次下载，不用打包） */
  const buildSheet = useCallback(async (cell = 384) => {
    const assets = assetsRef.current;
    if (!assets || !samples.length) return null;
    const cols = 3;
    const rows = Math.ceil(samples.length / cols);
    const pad = 26;
    const sheet = document.createElement('canvas');
    sheet.width = cols * cell;
    sheet.height = rows * (cell + pad);
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = '#191b1f';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    for (let i = 0; i < samples.length; i++) {
      const sm = samples[i];
      setStatus(`出图 ${i + 1}/${samples.length} · ${sm.id}`);
      const buf = await fetch(`struct/${sm.id}.nbt`).then((x) => x.arrayBuffer());
      const st = await parseStructure(buf);
      const c = document.createElement('canvas');
      c.width = cell; c.height = cell;
      renderStructTo(c, st, assets.palette, assets.atlas, { bg: [0.09, 0.1, 0.115, 1] });
      const x = (i % cols) * cell;
      const y = Math.floor(i / cols) * (cell + pad);
      ctx.drawImage(c, x, y);
      ctx.fillStyle = '#8a949f';
      ctx.font = '13px ui-monospace, monospace';
      ctx.fillText(`${sm.id} · ${sm.size.join('×')}`, x + 12, y + cell + 18);
      c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      await new Promise((r) => setTimeout(r, 0));
    }
    setStatus('');
    return sheet.toDataURL('image/png');
  }, [samples]);

  sheetRef.current = buildSheet;

  const exportSheet = useCallback(async () => {
    const url = await buildSheet();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mccs-struct-sheet.png';
    a.click();
  }, [buildSheet]);

  /* ── 编辑操作（全部闭包只读 ref，供 canvas 回调 / 工具条 / window.__struct 共用） ── */

  const pushHistory = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    undoRef.current.push(cloneStructure(doc));
    if (undoRef.current.length > 80) undoRef.current.shift();
    redoRef.current = [];
    setHist({ undo: undoRef.current.length, redo: 0 });
  }, []);

  const applyDoc = useCallback((next, { fit = false, msg = '' } = {}) => {
    if (!next || !docRef.current) return false;
    pushHistory();
    docRef.current = next;
    resetHover();
    if (fit) refit(next);
    repaint(next);
    if (msg) flash(msg);
    return true;
  }, [pushHistory, repaint, resetHover, refit, flash]);

  const undo = useCallback(() => {
    const prev = undoRef.current.pop();
    if (!prev || !docRef.current) return false;
    redoRef.current.push(cloneStructure(docRef.current));
    const oldSize = docRef.current.size;
    docRef.current = prev;
    selRef.current = null;
    setSel(null);
    resetHover();
    if (prev.size[0] !== oldSize[0] || prev.size[1] !== oldSize[1] || prev.size[2] !== oldSize[2]) refit(prev);
    repaint(prev);
    setHist({ undo: undoRef.current.length, redo: redoRef.current.length });
    flash('已撤销', 900);
    return true;
  }, [repaint, resetHover, refit, flash]);

  const redo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next || !docRef.current) return false;
    undoRef.current.push(cloneStructure(docRef.current));
    const oldSize = docRef.current.size;
    docRef.current = next;
    selRef.current = null;
    setSel(null);
    resetHover();
    if (next.size[0] !== oldSize[0] || next.size[1] !== oldSize[1] || next.size[2] !== oldSize[2]) refit(next);
    repaint(next);
    setHist({ undo: undoRef.current.length, redo: redoRef.current.length });
    flash('已重做', 900);
    return true;
  }, [repaint, resetHover, refit, flash]);

  const rotate90 = useCallback((steps = 1) => {
    const doc = docRef.current;
    if (!doc) return false;
    selRef.current = null;
    setSel(null);
    return applyDoc(rotateY(doc, steps), { fit: true, msg: `旋转 ${((steps % 4) + 4) % 4 * 90 || 360}°` });
  }, [applyDoc]);

  const mirrorDoc = useCallback((axis) => {
    const doc = docRef.current;
    if (!doc) return false;
    selRef.current = null;
    setSel(null);
    return applyDoc(mirror(doc, axis), { msg: axis === 'x' ? '镜像：翻 X 轴' : '镜像：翻 Z 轴' });
  }, [applyDoc]);

  const resizeDoc = useCallback((s) => {
    const doc = docRef.current;
    if (!doc) return false;
    try {
      const next = resize(doc, s);
      selRef.current = null;
      setSel(null);
      applyDoc(next, { fit: true, msg: `尺寸 ${next.size.join('×')}` });
      return true;
    } catch (e) {
      flash('尺寸无效：' + e.message, 2600);
      return false;
    }
  }, [applyDoc, flash]);

  const chooseBlock = useCallback((name, props = null) => {
    const p = { name, props: props ? { ...props } : null };
    pickedRef.current = p;
    setPicked(p);
  }, []);

  const exportNbt = useCallback(async () => {
    const doc = docRef.current;
    if (!doc) return null;
    try {
      const gz = await gzipStructure(doc, { dataVersion: TARGET_DATA_VERSION });
      const blob = new Blob([gz], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const base = (curRef.current || 'structure').replace(/^gen:/, 'gen_');
      a.href = url;
      a.download = `${base}.nbt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      flash(`已导出 ${base}.nbt（${fmt(doc.size[0] * doc.size[1] * doc.size[2])} 格 · DataVersion ${TARGET_DATA_VERSION}）`, 2600);
      return gz;
    } catch (e) {
      flash('导出失败：' + e.message, 3000);
      return null;
    }
  }, [flash]);

  /* 屏幕坐标 → 体素射线（和渲染共用同一份 VP） */
  const pickAt = useCallback((clientX, clientY) => {
    const canvas = canvasRef.current, r = rendRef.current, doc = docRef.current;
    if (!canvas || !r || !doc) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
    const vp = r.vp || r.view({ ...camRef.current });
    const ray = rayFromView(vp, nx, ny);
    if (!ray) return null;
    return pickVoxel(doc, ray.origin, ray.dir);
  }, []);

  const hoverCellFor = useCallback((doc, hit) => {
    if (!doc || !hit) return null;
    const adj = hit.adjacent;
    if (adj && insideDoc(doc, adj[0], adj[1], adj[2])) return adj;
    return [hit.x, hit.y, hit.z];
  }, []);

  const placeAt = useCallback((hit) => {
    const doc = docRef.current;
    if (!doc || !hit) return false;
    const adj = hit.adjacent;
    if (!adj || !insideDoc(doc, adj[0], adj[1], adj[2])) {
      flash('落点超出结构范围（先在右侧调尺寸）', 2200);
      return false;
    }
    const p = pickedRef.current;
    const curVal = getBlock(doc, adj[0], adj[1], adj[2]);
    if (curVal) {
      const e = doc.palette[curVal - 1];
      if (e && e.name === p.name && sameProps(e.props, p.props)) return false;
    }
    const next = cloneStructure(doc);
    if (!setBlock(next, adj[0], adj[1], adj[2], { name: p.name, props: p.props })) return false;
    return applyDoc(next);
  }, [applyDoc, flash]);

  const eraseAt = useCallback((hit) => {
    const doc = docRef.current;
    if (!doc || !hit) return false;
    if (!getBlock(doc, hit.x, hit.y, hit.z)) return false;
    const next = cloneStructure(doc);
    if (!setBlock(next, hit.x, hit.y, hit.z, 0)) return false;
    return applyDoc(next);
  }, [applyDoc]);

  const eyedrop = useCallback((hit) => {
    const doc = docRef.current;
    if (!doc || !hit) return false;
    const e = getBlockEntry(doc, hit.x, hit.y, hit.z);
    if (!e) return false;
    chooseBlock(e.name, e.props);
    flash('吸取：' + e.name.replace('minecraft:', '') + (e.props ? ' ' + Object.entries(e.props).map(([k, v]) => `${k}=${v}`).join(',') : ''), 1600);
    return true;
  }, [chooseBlock, flash]);

  const clearSelection = useCallback(() => {
    if (!selRef.current) return;
    selRef.current = null;
    setSel(null);
    updateMarks();
  }, [updateMarks]);

  const fillSelection = useCallback(() => {
    const doc = docRef.current, s = selRef.current;
    if (!doc || !s) return false;
    const next = cloneStructure(doc);
    const p = pickedRef.current;
    const n = setBox(next, s.a, s.b, { name: p.name, props: p.props });
    if (!n) { flash('选区已经是这个方块', 1400); return false; }
    selRef.current = null;
    setSel(null);
    return applyDoc(next, { msg: `填充 ${n} 格` });
  }, [applyDoc, flash]);

  const eraseSelection = useCallback(() => {
    const doc = docRef.current, s = selRef.current;
    if (!doc || !s) return false;
    const next = cloneStructure(doc);
    const n = eraseBox(next, s.a, s.b);
    if (!n) { flash('选区本来就是空的', 1400); return false; }
    selRef.current = null;
    setSel(null);
    return applyDoc(next, { msg: `擦除 ${n} 格` });
  }, [applyDoc, flash]);

  /* 调试 / 脚本钩子用：直接按格操作 */
  const debugSetBlock = useCallback((x, y, z, name, props = null) => {
    const doc = docRef.current;
    if (!doc) return false;
    const next = cloneStructure(doc);
    if (!setBlock(next, x, y, z, { name, props })) return false;
    return applyDoc(next);
  }, [applyDoc]);

  const debugErase = useCallback((x, y, z) => {
    const doc = docRef.current;
    if (!doc) return false;
    const next = cloneStructure(doc);
    if (!setBlock(next, x, y, z, 0)) return false;
    return applyDoc(next);
  }, [applyDoc]);

  const debugSelectBox = useCallback((a, b) => {
    selRef.current = { a: a.slice(), b: b.slice() };
    setSel(selRef.current);
    updateMarks();
  }, [updateMarks]);

  const debugProject = useCallback((p) => {
    const r = rendRef.current, canvas = canvasRef.current;
    if (!r || !canvas) return null;
    const vp = r.vp || r.view({ ...camRef.current });
    const cx = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
    const cy = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
    const cw = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15] || 1;
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + ((cx / cw) * 0.5 + 0.5) * rect.width, y: rect.top + (1 - ((cy / cw) * 0.5 + 0.5)) * rect.height };
  }, []);

  /* 缩略图：等首个样本出来后在后台排隊，一个样本一个离屏 context，用完就丢 */
  useEffect(() => {
    if (!samples.length || !assetsRef.current) return;
    let dead = false;
    (async () => {
      const { atlas, palette } = assetsRef.current;
      for (const sm of samples) {
        if (dead) return;
        if (THUMB_CACHE.has(sm.id)) continue;
        try {
          const buf = await fetch(`struct/${sm.id}.nbt`).then((x) => x.arrayBuffer());
          const st = await parseStructure(buf);
          const c = document.createElement('canvas');
          c.width = 76; c.height = 76;
          renderStructTo(c, st, palette, atlas, { bg: [0, 0, 0, 0] });
          THUMB_CACHE.set(sm.id, c.toDataURL('image/png'));
          thumbsRef.current = Object.fromEntries(THUMB_CACHE);
          setThumbs(thumbsRef.current);
          c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
        } catch (e) {
          console.warn('[struct] thumb', sm.id, e);
        }
        await new Promise((r) => setTimeout(r, 30));
      }
    })();
    return () => { dead = true; };
  }, [samples]);

  /* 指针 / 键盘 / 初始化：整段只在挂载时跑一次，动态部分经 uiRef 取最新闭包 */
  uiRef.current = {
    pickAt, hoverCellFor, placeAt, eraseAt, eyedrop, updateMarks, resetHover,
    undo, redo, rotate90, mirrorDoc, resizeDoc, fillSelection, eraseSelection, clearSelection,
    chooseBlock, exportNbt, debugSetBlock, debugErase, debugSelectBox, projectPoint: debugProject,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const r = new StructRenderer(canvas);
    rendRef.current = r;

    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const box = canvas.parentElement.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(box.width * dpr));
      canvas.height = Math.max(1, Math.round(box.height * dpr));
      frame();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas.parentElement);

    let drag = null;
    const down = (e) => {
      if (!docRef.current) return;
      canvas.setPointerCapture(e.pointerId);
      if (e.button === 0 && e.shiftKey) {
        /* Shift + 拖拽：框选长方体 */
        const hit = uiRef.current.pickAt(e.clientX, e.clientY);
        drag = { mode: 'sel', a: hit ? [hit.x, hit.y, hit.z] : null, b: hit ? [hit.x, hit.y, hit.z] : null };
        selRef.current = hit ? { a: drag.a.slice(), b: drag.b.slice() } : null;
        uiRef.current.updateMarks();
        e.preventDefault();
        return;
      }
      drag = { mode: 'orbit', x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, button: e.button, moved: false };
      if (e.button === 2) e.preventDefault();
    };
    const move = (e) => {
      if (!drag) {
        /* 悬停：只画落点格线框；格子没变就不重绘 */
        const doc = docRef.current;
        const hit = uiRef.current.pickAt(e.clientX, e.clientY);
        const cell = hit ? uiRef.current.hoverCellFor(doc, hit) : null;
        const key = cell ? cell.join(',') : '';
        if (key !== hoverKeyRef.current) {
          hoverKeyRef.current = key;
          hoverRef.current = cell ? { cell } : null;
          uiRef.current.updateMarks();
        }
        return;
      }
      if (drag.mode === 'sel') {
        if (!drag.a) return;
        const hit = uiRef.current.pickAt(e.clientX, e.clientY);
        if (!hit) return;
        if (hit.x === drag.b[0] && hit.y === drag.b[1] && hit.z === drag.b[2]) return;
        drag.b = [hit.x, hit.y, hit.z];
        selRef.current = { a: drag.a, b: drag.b };
        uiRef.current.updateMarks();
        return;
      }
      if (!drag.moved) {
        if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
        drag.moved = true;
      }
      if (drag.button !== 0 && drag.button !== 1) return;
      const c = camRef.current;
      c.yaw -= (e.clientX - drag.x) * 0.008;
      c.pitch = Math.max(-1.45, Math.min(1.45, c.pitch + (e.clientY - drag.y) * 0.006));
      drag.x = e.clientX;
      drag.y = e.clientY;
      frame();
    };
    const up = (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (d.mode === 'sel') {
        if (d.a && d.b) {
          const s = { a: d.a.slice(), b: d.b.slice() };
          selRef.current = s;
          setSel(s);
        } else {
          selRef.current = null;
          setSel(null);
        }
        uiRef.current.updateMarks();
        return;
      }
      if (d.moved) return;
      const hit = uiRef.current.pickAt(e.clientX, e.clientY);
      if (!hit) {
        if (d.button === 0 && selRef.current) uiRef.current.clearSelection();
        return;
      }
      if (e.altKey || d.button === 1) { uiRef.current.eyedrop(hit); return; }
      if (d.button === 0) uiRef.current.placeAt(hit);
      else if (d.button === 2) uiRef.current.eraseAt(hit);
    };
    const leave = () => {
      if (drag) return;
      if (hoverRef.current) { hoverKeyRef.current = ''; hoverRef.current = null; uiRef.current.updateMarks(); }
    };
    const wheel = (e) => {
      e.preventDefault();
      const c = camRef.current;
      c.dist = Math.max(3, Math.min(400, c.dist * (1 + Math.sign(e.deltaY) * 0.12)));
      frame();
    };
    const menu = (e) => e.preventDefault();
    const key = (e) => {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (!docRef.current) return;
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) uiRef.current.redo(); else uiRef.current.undo(); }
      else if (mod && k === 'y') { e.preventDefault(); uiRef.current.redo(); }
      else if (e.key === 'Escape') { uiRef.current.clearSelection(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selRef.current) { e.preventDefault(); uiRef.current.eraseSelection(); }
      else if (!mod && !e.altKey && k === 'r') { e.preventDefault(); uiRef.current.rotate90(1); }
    };

    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', leave);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('contextmenu', menu);
    window.addEventListener('keydown', key);

    /* 调试钩子：截图脚本 / 回归脚本用 */
    window.__struct = {
      ready: false, load, grow, frame,
      setCam(o) { Object.assign(camRef.current, o); frame(); },
      sheet: (cell) => sheetRef.current?.(cell),
      thumbs: () => thumbsRef.current,
      stats: () => statsRef.current,
      cur: () => curRef.current,
      doc: () => docRef.current,
      marks: () => ({ hover: hoverRef.current, sel: selRef.current }),
      project: (p) => uiRef.current.projectPoint(p),
      edit: {
        undo: () => uiRef.current.undo(),
        redo: () => uiRef.current.redo(),
        rotate: (n = 1) => uiRef.current.rotate90(n),
        mirror: (axis) => uiRef.current.mirrorDoc(axis),
        resize: (s) => uiRef.current.resizeDoc(s),
        setBlock: (x, y, z, name, props = null) => uiRef.current.debugSetBlock(x, y, z, name, props),
        erase: (x, y, z) => uiRef.current.debugErase(x, y, z),
        selectBox: (a, b) => uiRef.current.debugSelectBox(a, b),
        clearSelection: () => uiRef.current.clearSelection(),
        fillSelection: () => uiRef.current.fillSelection(),
        eraseSelection: () => uiRef.current.eraseSelection(),
        setPicked: (name, props = null) => uiRef.current.chooseBlock(name, props),
        picked: () => pickedRef.current,
        exportBytes: async () => {
          if (!docRef.current) return null;
          const gz = await gzipStructure(docRef.current, { dataVersion: TARGET_DATA_VERSION });
          return Array.from(gz);
        },
      },
    };
    (async () => {
      const { atlas, palette, defs } = await loadAssets('world');
      paletteRef.current = palette;
      assetsRef.current = { atlas, palette };
      r.setTexture(atlas);
      setBlockNames(Object.keys(defs.blocks).filter((n) => !/(^|:)(air|void_air|cave_air)$/.test(n)).sort());
      const man = await fetch('struct/structures.json').then((x) => x.json());
      setSamples(man.samples);
      setStatus('');
      const first = man.samples[0]?.id;
      setCur(first);
      curRef.current = first;
      await load(first);
      window.__struct.ready = true;
    })().catch((e) => {
      console.error(e);
      setStatus('失败：' + e.message);
    });

    return () => {
      ro.disconnect();
      clearTimeout(flashTimer.current);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('contextmenu', menu);
      window.removeEventListener('keydown', key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const k = find.trim().toLowerCase();
    return k ? samples.filter((x) => x.id.includes(k)) : samples;
  }, [samples, find]);

  const GROUPS = useMemo(() => {
    const map = new Map(GROUP_ORDER.map((n) => [n, []]));
    for (const x of filtered) (map.get(x.group || GROUP_OF[x.id]) || map.get('其他')).push(x);
    return GROUP_ORDER.map((name) => ({ name, items: map.get(name) })).filter((g) => g.items.length);
  }, [filtered]);

  const palMatches = useMemo(() => {
    const k = palFind.trim().toLowerCase().replace(/^minecraft:/, '');
    if (!k) return blockNames;
    return blockNames.filter((n) => n.replace(/^minecraft:/, '').includes(k));
  }, [blockNames, palFind]);

  const selInfo = useMemo(() => {
    if (!sel) return null;
    const lo = [0, 0, 0], hi = [0, 0, 0];
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(sel.a[i], sel.b[i]); hi[i] = Math.max(sel.a[i], sel.b[i]); }
    return {
      lo, hi,
      count: (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1),
      text: `${lo.join(',')} → ${hi.join(',')}`,
    };
  }, [sel]);

  const size = stats ? stats.size.join(' × ') : '';
  const pickedName = picked.name.replace(/^minecraft:/, '');
  const pickedProps = picked.props ? Object.entries(picked.props).map(([k, v]) => `${k}=${v}`).join(', ') : '';
  const pickedLabel = pickedName + (pickedProps ? `  [${pickedProps}]` : '');
  const hasDoc = stats != null;

  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            <IconButton icon={Download} title="批量出图：每个样本一张 384px，拼成一张 PNG" onClick={exportSheet} size={14} />
            <span className="mono" style={{ color: 'var(--tx-3)' }}>{status || (stats ? `${stats.blocks} 方块 · ${fmt(stats.quads)} 面 · ${stats.parseMs}+${stats.meshMs} ms` : '')}</span>
            {stats?.missing?.length ? (
              <span className="struct-warn" title={stats.missing.map((m) => `${m.name} ×${m.count}`).join('\n')}>
                {stats.missing.length} 类无材质
              </span>
            ) : null}
          </>
        }
      >
        <span className="ttl">结构</span>
        <span className="divider" />
        <span className="mono" style={{ color: 'var(--tx-3)' }}>{size}</span>
        <span className="divider" />
        <span style={{ color: 'var(--tx-3)', fontSize: 11 }}>生成</span>
        <select className="sel" value={species} onChange={(e) => setSpecies(e.target.value)}>
          {Object.entries(SPECIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <NumberField value={seed} onChange={setSeed} digits={0} step={1} style={{ width: 78 }} />
        <IconButton icon={TreePine} title="按当前种类与种子长一棵" size={14} onClick={() => grow(species, seed)} />
      </AreaHeader>

      <div className="area-body struct-body">
        <div className="struct-rail">
          <div className="struct-find">
            <Search size={11} />
            <input
              placeholder="过滤样本…"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
            />
            <span className="mono">{filtered.length}</span>
          </div>
          {GROUPS.map((g) => (
            <React.Fragment key={g.name}>
              <div className="struct-group">{g.name}<span>{g.items.length}</span></div>
              {g.items.map((s) => (
                <button
                  key={s.id}
                  className={`struct-item ${s.id === cur ? 'on' : ''}`}
                  onClick={() => load(s.id)}
                  title={`${s.id} · ${s.size.join('×')}`}
                >
                  <span className="si-thumb">
                    {thumbs[s.id] ? <img src={thumbs[s.id]} alt="" /> : <span className="si-ph" />}
                  </span>
                  <span className="si-txt">
                    <span>{s.id}</span>
                    <i className="mono">{s.size.join('×')}</i>
                  </span>
                </button>
              ))}
            </React.Fragment>
          ))}
          {cur.startsWith('gen:') ? (
            <button className="struct-item on">
              <span className="si-thumb"><span className="si-ph" /></span>
              <span className="si-txt"><span>{cur.slice(4)}</span><i className="mono">生成</i></span>
            </button>
          ) : null}

          <div className="struct-railhd" style={{ marginTop: 8 }}>生成器</div>
          <div className="struct-gen">
            <select className="sel" value={species} onChange={(e) => setSpecies(e.target.value)}>
              {Object.entries(SPECIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            <NumberField value={seed} onChange={setSeed} digits={0} step={1} style={{ width: '100%' }} />
            <button className="btn" onClick={() => grow(species, seed)}>
              <TreePine size={13} /> 长一棵
            </button>
          </div>
        </div>

        <div className="struct-stage">
          <canvas ref={canvasRef} />
          <div className="struct-tools">
            <button className="struct-fit" title="回到默认机位" onClick={() => { camRef.current = { ...camRef.current, yaw: 0.72, pitch: 0.42 }; frame(); }}>
              <Focus size={13} />
            </button>
            <span className="struct-sep" />
            <IconButton icon={Undo2} title="撤销 (Ctrl+Z)" size={13} disabled={!hist.undo} onClick={undo} />
            <IconButton icon={Redo2} title="重做 (Ctrl+Shift+Z / Ctrl+Y)" size={13} disabled={!hist.redo} onClick={redo} />
            <span className="struct-sep" />
            <IconButton icon={RotateCw} title="顺时针旋转 90°（R）" size={13} onClick={() => rotate90(1)} />
            <IconButton icon={FlipHorizontal2} title="镜像：翻 X 轴（东↔西）" size={13} onClick={() => mirrorDoc('x')} />
            <IconButton icon={FlipVertical2} title="镜像：翻 Z 轴（北↔南）" size={13} onClick={() => mirrorDoc('z')} />
            <span className="struct-sep" />
            <IconButton icon={Download} title="导出 .nbt（gzip 结构 NBT · DataVersion 5141）" size={13} onClick={exportNbt} />
            <IconButton icon={Palette} title={panelOpen ? '收起编辑面板' : '展开编辑面板'} size={13} on={panelOpen} onClick={() => setPanelOpen((v) => !v)} />
          </div>
          <div className="struct-hint">左键放置 · 右键删除 · Shift 拖拽框选 · Alt 吸取 · 拖拽旋转 · 滚轮缩放 · Ctrl+Z 撤销</div>

          {panelOpen ? (
            <div className="struct-edit">
              <div className="struct-edhd">笔刷方块 <span>左键放到面上</span></div>
              <div className="struct-picked" title={pickedLabel}>{pickedLabel}</div>
              <div className="struct-find">
                <Search size={11} />
                <input
                  placeholder={`搜索 ${blockNames.length} 个方块…`}
                  value={palFind}
                  onChange={(e) => setPalFind(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                />
                <span className="mono">{palMatches.length}</span>
              </div>
              <div className="struct-blks">
                {palMatches.slice(0, PAL_LIMIT).map((n) => (
                  <button
                    key={n}
                    className={`struct-blk ${picked.name === n && !picked.props ? 'on' : ''}`}
                    onClick={() => chooseBlock(n)}
                    title={n}
                  >
                    {n.replace(/^minecraft:/, '')}
                  </button>
                ))}
                {palMatches.length > PAL_LIMIT ? <div className="struct-more">… 还有 {palMatches.length - PAL_LIMIT} 项，输入关键词缩小范围</div> : null}
                {!palMatches.length ? <div className="struct-more">没有匹配的方块</div> : null}
              </div>

              <div className="struct-edhd">尺寸 <span>锚点 (0,0,0)</span></div>
              <div className="struct-size">
                {[0, 1, 2].map((i) => (
                  <NumberField
                    key={i}
                    value={sizeDraft[i]}
                    onChange={(v) => setSizeDraft((d) => d.map((x, k) => (k === i ? Math.max(1, Math.min(MAX_SIZE, Math.round(v))) : x)))}
                    digits={0}
                    step={0.25}
                    min={1}
                    max={MAX_SIZE}
                    style={{ width: 40 }}
                  />
                ))}
                <button
                  className="btn"
                  disabled={!hasDoc || sizeDraft.join() === (stats?.size || []).join()}
                  onClick={() => resizeDoc(sizeDraft.map((n) => Math.round(n)))}
                  title="以 (0,0,0) 为锚点改尺寸，超出的方块丢弃"
                >
                  应用
                </button>
              </div>

              {selInfo ? (
                <>
                  <div className="struct-edhd">选区 <span>{selInfo.count} 格</span></div>
                  <div className="struct-selrow mono">{selInfo.text}</div>
                  <div className="struct-selbtns">
                    <button className="btn on" onClick={fillSelection} title="用当前笔刷方块填满选区（覆盖已有方块）">填充</button>
                    <button className="btn ghost" onClick={eraseSelection} title="清空选区 (Delete)">擦除</button>
                    <button className="btn ghost" onClick={clearSelection} title="取消选区 (Esc)">取消</button>
                  </div>
                </>
              ) : (
                <div className="struct-more">Shift + 拖拽框选长方体，松开后可填充 / 擦除</div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}