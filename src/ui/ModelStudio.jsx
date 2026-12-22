/* ModelStudio：ModelDoc 模型工作区（B2）
 *
 * 版式沿用结构工作区：区域头（工程名 / 统计 / 导入导出）+ 左轨（立方体 + 贴图）+ 画布 + 右贴编辑面板。
 * 画布：中键/右键/点空白拖拽旋转，Shift+中键平移，滚轮缩放，左键点选立方体；移动工具下左键拖拽平移 XZ（Shift 改 Y）。
 * 数据全在 ModelDoc（src/model/doc.js）：渲染走 mesh.js + render.js，拾取走 pick.js，编辑走 edit.js，导出走 exportPack.js。
 * 工作文档缓存在模块级 SESSION 里，切工作区再回来不丢。
 */
//    GitHub@StarsailsClover

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { IconButton, NumberField, Toggle } from './widgets.jsx';
import {
  Download, Upload, Focus, Undo2, Redo2, Plus, Trash2, Copy, Pencil, Image as ImageIcon, Search, Ruler,
  MousePointer2, Move3d, RotateCw, X, RefreshCw, FlipHorizontal2,
} from './icons.jsx';
import { loadAssets } from '../assets/blocks.js';
import {
  FACE_NAMES, normalizeModel, createModel, outlinerCubes,
} from '../model/doc.js';
import { parseBBModel } from '../model/bbmodel.js';
import { fromJavaBlockModel } from '../model/javaModel.js';
import {
  emptyModelDoc, findCube, findTexture, patchDoc, insertCube, removeCube, duplicateCube, patchCube, patchFace,
  setCubeBoxUV, setModelBoxUV, addTexture, patchTexture, removeTexture, bindFaceTexture, bindCubeTexture,
  rotateFaceUVRect, modelStats,
} from '../model/edit.js';
import { buildModelMesh, cubeOutline, modelBounds } from '../model/mesh.js';
import { rayCubes } from '../model/pick.js';
import { ModelRenderer, modelCamera, cameraRay } from '../model/render.js';
import { buildModelPack, exportBBModelText, dataUrlToBytes, isPngBytes } from '../model/exportPack.js';
import { safeName } from '../item/pack.js';

const FACE_LABEL = { north: '北', east: '东', south: '南', west: '西', up: '上', down: '下' };
const FACE_ROT = [0, 90, 180, 270];
const CULL_OPTIONS = ['', 'north', 'east', 'south', 'west', 'up', 'down'];
const PALETTE = ['#ffffff', '#c6c6c6', '#8b8b8b', '#373737', '#000000', '#b02e26', '#f9801d', '#fed83d',
  '#80c71f', '#5e7c16', '#3ab3da', '#169c9c', '#3c44aa', '#8932b8', '#f38baa', '#835432'];
const DEFAULT_CAM = { yaw: 0.62, pitch: 0.32, dist: 48, target: [8, 8, 8], ortho: false, span: 26 };
const MAX_UNDO = 60;

/* 跨挂载的工作会话 */
const SESSION = { doc: null, sel: null, face: 'north', cam: { ...DEFAULT_CAM }, tool: 'select', activeTex: null };

/* 贴图解码缓存：key = uuid + source 指纹；加载完成后通知已挂载的 ModelStudio 重绘 */
const IMG_CACHE = new Map();
const TEX_LISTENERS = new Set();
function ensureTextureImage(tex) {
  if (!tex || !tex.source || !tex.source.startsWith('data:')) return null;
  const key = `${tex.uuid}|${tex.source.length}|${tex.source.slice(-40)}`;
  let entry = IMG_CACHE.get(key);
  if (!entry) {
    const img = new Image();
    entry = { img, ready: false, error: false };
    IMG_CACHE.set(key, entry);
    img.onload = () => { entry.ready = true; TEX_LISTENERS.forEach((fn) => fn()); };
    img.onerror = () => { entry.error = true; TEX_LISTENERS.forEach((fn) => fn()); };
    img.src = tex.source;
  }
  return entry;
}
function imageMapFor(doc) {
  const map = new Map();
  for (const t of doc.textures || []) {
    const e = ensureTextureImage(t);
    if (e && e.ready) map.set(t.uuid, e.img);
  }
  return map;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round3 = (v) => Math.round(v * 1000) / 1000;
const fmt = (n) => Number(n).toLocaleString('en-US');

/* 初始工程：一块星陨石 + 顶部晶体，16×16 手绘风贴图（用 canvas 现画成 data URL） */
function starterTextureUrl() {
  const S = 16;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const px = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = (x * 37 + y * 91 + x * y * 13) % 17;
    px(x, y, n < 4 ? '#262a3d' : n < 9 ? '#2f3450' : '#3a4066');
  }
  /* 边框压暗 */
  for (let i = 0; i < S; i++) { px(i, 0, '#1d2033'); px(i, S - 1, '#151724'); px(0, i, '#1d2033'); px(S - 1, i, '#151724'); }
  /* 青色符文裂纹 */
  const rune = ['#4fd6e0', '#86f3f5', '#2b8ea6'];
  [[3, 4], [4, 4], [5, 5], [6, 5], [6, 6], [10, 3], [11, 3], [11, 4], [12, 5], [8, 9], [9, 9], [9, 10], [10, 11], [11, 11], [4, 11], [5, 11], [5, 12], [12, 12], [13, 12], [2, 8], [3, 8], [7, 7], [8, 13], [8, 14], [10, 7], [11, 8]];
  rune.forEach(([x, y], i) => px(x, y, rune[i % 3]));
  return c.toDataURL('image/png');
}

function makeStarterDoc() {
  let d = emptyModelDoc({ name: 'starfall_block', box_uv: false });
  const t = addTexture(d, { name: 'starfall_block.png', source: starterTextureUrl(), width: 16, height: 16 });
  d = t.doc;
  const a = insertCube(d, { name: 'base', from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(FACE_NAMES.map((f) => [f, { uv: [0, 0, 16, 16] }])) });
  d = bindCubeTexture(a.doc, a.uuid, t.uuid);
  const b = insertCube(d, { name: 'crystal', from: [6, 16, 6], to: [10, 22, 10], faces: Object.fromEntries(FACE_NAMES.map((f) => [f, { uv: [2, 2, 14, 14] }])) });
  d = bindCubeTexture(b.doc, b.uuid, t.uuid);
  return { doc: d, sel: a.uuid, tex: t.uuid };
}

function downloadBytes(bytes, filename, mime) {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function bytesToB64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}

/* 射线 × 水平面 y=y0 → 世界点（拖拽平移用） */
function hitPlaneY(ray, y0) {
  if (!ray || Math.abs(ray.d[1]) < 1e-5) return null;
  const t = (y0 - ray.o[1]) / ray.d[1];
  if (t <= 0) return null;
  return [ray.o[0] + ray.d[0] * t, y0, ray.o[2] + ray.d[2] * t];
}

export default function ModelStudio({ node, ctx }) {
  const canvasRef = useRef(null);
  const wheelRef = useRef(null);
  const rendRef = useRef(null);
  const docRef = useRef(null);
  const camRef = useRef({ ...(SESSION.cam || DEFAULT_CAM) });
  const selRef = useRef(null);
  const faceRef = useRef('north');
  const toolRef = useRef(SESSION.tool || 'select');
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const dragRef = useRef(null);
  const coalesceRef = useRef({ key: '', t: 0 });
  const flashTimer = useRef(0);
  const paintRef = useRef(null);
  const paintStrokeRef = useRef(null);
  const paintColorRef = useRef('#4fd6e0');
  const fileInputRef = useRef(null);
  const texInputRef = useRef(null);
  const assetsRef = useRef(null);

  const initial = useMemo(() => {
    if (!SESSION.doc) {
      if (typeof document !== 'undefined' && document.createElement) {
        const st = makeStarterDoc();
        SESSION.doc = st.doc; SESSION.sel = st.sel; SESSION.activeTex = st.tex;
      } else {
        SESSION.doc = emptyModelDoc({ name: 'model' });
      }
    }
    return SESSION.doc;
  }, []);

  const [doc, setDoc] = useState(initial);
  docRef.current = doc;
  const [sel, setSelState] = useState(SESSION.sel && findCube(initial, SESSION.sel) ? SESSION.sel : (initial.elements[0]?.uuid || null));
  selRef.current = sel;
  const [face, setFaceState] = useState(SESSION.face || 'north');
  faceRef.current = face;
  const [tool, setToolState] = useState(SESSION.tool || 'select');
  toolRef.current = tool;
  const [ortho, setOrtho] = useState(!!SESSION.cam?.ortho);
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const [status, setStatus] = useState('');
  const [texTick, setTexTick] = useState(0);
  const [activeTex, setActiveTexState] = useState(SESSION.activeTex || null);
  const [painter, setPainter] = useState(null);
  const [paintColor, setPaintColor] = useState('#4fd6e0');
  paintColorRef.current = paintColor;
  const [vanillaOpen, setVanillaOpen] = useState(false);
  const [vanillaQ, setVanillaQ] = useState('');
  const [vanillaNames, setVanillaNames] = useState([]);
  const [vanillaBusy, setVanillaBusy] = useState(false);

  const flash = useCallback((msg, ms = 2200) => {
    setStatus(msg);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setStatus(''), ms);
  }, []);

  const syncHist = useCallback(() => {
    setHist({ undo: undoRef.current.length, redo: redoRef.current.length });
  }, []);

  /* 统一的文档提交：snapshot=true 时入撤销栈；coalesce 相同的连续编辑合并成一步 */
  const applyDoc = useCallback((next, opts = {}) => {
    const { snapshot = true, coalesce = null } = opts;
    if (!next || next === docRef.current) return;
    if (snapshot) {
      const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const last = coalesceRef.current;
      const merge = coalesce && last.key === coalesce && now - last.t < 1500;
      if (!merge) {
        undoRef.current.push(docRef.current);
        if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
        redoRef.current = [];
      }
      coalesceRef.current = { key: coalesce || '', t: now };
      syncHist();
    }
    docRef.current = next;
    SESSION.doc = next;
    setDoc(next);
  }, [syncHist]);

  const breakCoalesce = useCallback(() => { coalesceRef.current = { key: '', t: 0 }; }, []);

  const undo = useCallback(() => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    redoRef.current.push(docRef.current);
    docRef.current = prev; SESSION.doc = prev;
    coalesceRef.current = { key: '', t: 0 };
    setDoc(prev); syncHist();
  }, [syncHist]);

  const redo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return;
    undoRef.current.push(docRef.current);
    docRef.current = next; SESSION.doc = next;
    coalesceRef.current = { key: '', t: 0 };
    setDoc(next); syncHist();
  }, [syncHist]);

  const setSel = useCallback((uuid) => {
    SESSION.sel = uuid;
    setSelState(uuid);
  }, []);
  const setFace = useCallback((f) => {
    SESSION.face = f;
    setFaceState(f);
  }, []);
  const setTool = useCallback((t) => {
    SESSION.tool = t;
    setToolState(t);
  }, []);
  const setActiveTex = useCallback((uuid) => {
    SESSION.activeTex = uuid;
    setActiveTexState(uuid);
  }, []);

  /* 贴图加载完 → 触发重绘 */
  useEffect(() => {
    const fn = () => setTexTick((t) => t + 1);
    TEX_LISTENERS.add(fn);
    return () => TEX_LISTENERS.delete(fn);
  }, []);

  const drawFrame = useCallback(() => {
    const r = rendRef.current, c = canvasRef.current;
    if (!r || !c) return;
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    const w = Math.max(1, Math.round(c.clientWidth * dpr));
    const h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.clientWidth === 0 || c.clientHeight === 0) return;
    r.draw({ width: w, height: h, cam: camRef.current });
  }, []);

  const rebuild = useCallback(() => {
    const r = rendRef.current;
    if (!r) return;
    const d = docRef.current;
    const mesh = buildModelMesh(d);
    r.setMesh(mesh, imageMapFor(d));
    r.setLines(selRef.current ? cubeOutline(d, selRef.current) : null);
    drawFrame();
  }, [drawFrame]);

  /* 第一次挂载：建渲染器、挂 ResizeObserver */
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return undefined;
    try {
      rendRef.current = new ModelRenderer(c);
    } catch (e) {
      flash('WebGL2 初始化失败：' + e.message, 5000);
      return undefined;
    }
    rebuild();
    const ro = new ResizeObserver(() => drawFrame());
    ro.observe(c);
    return () => {
      ro.disconnect();
      rendRef.current = null;
    };
  }, [drawFrame, rebuild, flash]);

  /* doc / 选中 / 贴图加载 → 重建网格与线框 */
  useEffect(() => {
    const r = rendRef.current;
    if (!r) return;
    const mesh = buildModelMesh(doc);
    r.setMesh(mesh, imageMapFor(doc));
    r.setLines(sel ? cubeOutline(doc, sel) : null);
    drawFrame();
  }, [doc, sel, texTick, drawFrame]);

  /* 选中失效兜底 */
  useEffect(() => {
    if (sel && !findCube(doc, sel)) setSel(doc.elements[0]?.uuid || null);
    if (!doc.textures.length && activeTex) setActiveTex(null);
    else if (activeTex && !findTexture(doc, activeTex)) setActiveTex(doc.textures[0]?.uuid || null);
  }, [doc, sel, activeTex, setSel, setActiveTex]);

  /* 全局快捷键（避开输入框；不抢 App 自己的 G/R 等单键） */
  useEffect(() => {
    const kd = (e) => {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if ((e.ctrlKey || e.metaKey) && k === 'z') { if (e.shiftKey) redo(); else undo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { redo(); return; }
      if ((k === 'Delete' || k === 'Backspace') && selRef.current) {
        e.preventDefault();
        applyDoc(removeCube(docRef.current, selRef.current), { snapshot: true });
        return;
      }
      if (k === 'Escape') { if (dragRef.current) { dragRef.current = null; } else setSel(null); }
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [undo, redo, applyDoc, setSel]);

  const stats = useMemo(() => modelStats(doc), [doc]);
  const cubeEntries = useMemo(() => outlinerCubes(doc), [doc]);
  const selCube = sel ? findCube(doc, sel) : null;
  const selFace = selCube ? selCube.faces[face] : null;
  const activeTexture = activeTex ? findTexture(doc, activeTex) : null;

  /* ── 相机 ── */
  const focusOn = useCallback((target, radius, keepAngle = true) => {
    const base = keepAngle ? camRef.current : DEFAULT_CAM;
    const r = Math.max(4, radius);
    camRef.current = {
      ...camRef.current,
      yaw: keepAngle ? camRef.current.yaw : base.yaw,
      pitch: keepAngle ? camRef.current.pitch : base.pitch,
      target: target.slice(),
      dist: clamp(r * 3.4, 12, 400),
      span: clamp(r * 2.9, 8, 200),
    };
    SESSION.cam = { ...camRef.current };
    drawFrame();
  }, [drawFrame]);

  const focusAll = useCallback(() => {
    const b = modelBounds(docRef.current);
    const c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const rad = Math.max(4, Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2);
    focusOn(c, rad);
  }, [focusOn]);

  /* ── 视口指针 ── */
  const ptrInfo = (e) => {
    const c = canvasRef.current;
    const rect = c.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    const info = modelCamera(camRef.current, rect.width / rect.height);
    return { nx, ny, rect, info, ray: cameraRay(info, nx, ny) };
  };

  const onPointerDown = (e) => {
    const c = canvasRef.current;
    if (!c) return;
    e.preventDefault();
    try { c.setPointerCapture(e.pointerId); } catch { /* 无指针捕获也能用 */ }
    const { info, ray } = ptrInfo(e);
    const hit = rayCubes(docRef.current, ray);
    const camStart = { ...camRef.current };

    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
      dragRef.current = { mode: e.shiftKey ? 'pan' : 'orbit', x: e.clientX, y: e.clientY, camStart, moved: false, clickHit: undefined };
      return;
    }
    if (e.button !== 0) return;

    if (hit) {
      setSel(hit.uuid);
      if (hit.face) setFace(hit.face);
    }
    if (toolRef.current === 'move' && hit) {
      const y0 = hit.point[1];
      dragRef.current = {
        mode: 'move', uuid: hit.uuid, x: e.clientX, y: e.clientY, moved: false,
        startDoc: docRef.current, y0, p0: hitPlaneY(ray, y0),
      };
    } else {
      /* 选择工具：点击选中 / 点空白取消；拖起来则旋转 */
      dragRef.current = { mode: 'orbit', x: e.clientX, y: e.clientY, camStart, moved: false, clickHit: hit || null };
    }
  };

  const onPointerMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (d.mode === 'orbit') {
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      camRef.current = {
        ...camRef.current,
        yaw: d.camStart.yaw - dx * 0.008,
        pitch: clamp(d.camStart.pitch + dy * 0.008, -1.45, 1.45),
      };
      SESSION.cam = { ...camRef.current };
      drawFrame();
      return;
    }
    if (d.mode === 'pan') {
      d.moved = true;
      const c = canvasRef.current;
      const rect = c.getBoundingClientRect();
      const info = modelCamera(d.camStart, rect.width / Math.max(1, rect.height));
      const eye = info.eye, tg = info.target;
      const f = [tg[0] - eye[0], tg[1] - eye[1], tg[2] - eye[2]];
      const fl = Math.hypot(...f) || 1;
      f[0] /= fl; f[1] /= fl; f[2] /= fl;
      const right = [f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0];   // f × up(0,1,0)
      const rl = Math.hypot(...right) || 1;
      right[0] /= rl; right[1] /= rl; right[2] /= rl;
      const upv = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]];
      const scale = (d.camStart.ortho ? d.camStart.span : 2 * Math.tan((d.camStart.fov || 0.68) / 2) * d.camStart.dist) / Math.max(1, rect.height);
      const t0 = d.camStart.target;
      camRef.current = {
        ...camRef.current,
        target: [
          t0[0] - right[0] * dx * scale + upv[0] * dy * scale,
          t0[1] - right[1] * dx * scale + upv[1] * dy * scale,
          t0[2] - right[2] * dx * scale + upv[2] * dy * scale,
        ],
      };
      SESSION.cam = { ...camRef.current };
      drawFrame();
      return;
    }
    if (d.mode === 'move') {
      if (!d.moved && Math.hypot(dx, dy) < 2) return;
      d.moved = true;
      const cube = findCube(d.startDoc, d.uuid);
      if (!cube) return;
      let delta;
      if (e.shiftKey) {
        const c = canvasRef.current;
        const rect = c.getBoundingClientRect();
        const wpp = (2 * Math.tan((camRef.current.fov || 0.68) / 2) * camRef.current.dist) / Math.max(1, rect.height);
        const dyWorld = -(e.clientY - d.y) * wpp;
        delta = [0, dyWorld, 0];
      } else {
        const { ray } = ptrInfo(e);
        const p = hitPlaneY(ray, d.y0);
        if (!p || !d.p0) return;
        delta = [p[0] - d.p0[0], 0, p[2] - d.p0[2]];
      }
      const shift3 = (a) => [round3(a[0] + delta[0]), round3(a[1] + delta[1]), round3(a[2] + delta[2])];
      const next = patchCube(d.startDoc, d.uuid, {
        from: shift3(cube.from), to: shift3(cube.to), origin: shift3(cube.origin),
      });
      coalesceRef.current = { key: '', t: 0 };
      applyDoc(next, { snapshot: false });
    }
  };

  const onPointerUp = (e) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (d.mode === 'orbit') {
      if (!d.moved && d.clickHit === null) setSel(null);
      return;
    }
    if (d.mode === 'move' && d.moved) {
      undoRef.current.push(d.startDoc);
      if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
      redoRef.current = [];
      syncHist();
    }
  };

  const onWheel = (e) => {
    e.preventDefault();
    const f = Math.exp(e.deltaY * 0.0012);
    const cam = camRef.current;
    if (cam.ortho) camRef.current = { ...cam, span: clamp(cam.span * f, 3, 300) };
    else camRef.current = { ...cam, dist: clamp(cam.dist * f, 3, 500) };
    SESSION.cam = { ...camRef.current };
    drawFrame();
  };
  wheelRef.current = onWheel;
  /* React 的 onWheel 走 passive 监听，preventDefault 会报错并让滚轮去滚页面；改挂原生非 passive 监听 */
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return undefined;
    const h = (e) => wheelRef.current && wheelRef.current(e);
    c.addEventListener('wheel', h, { passive: false });
    return () => c.removeEventListener('wheel', h);
  }, []);

  /* ── 编辑动作 ── */
  const addCube = () => {
    const ins = insertCube(docRef.current);
    applyDoc(ins.doc, { snapshot: true });
    setSel(ins.uuid);
    flash('已新建立方体');
  };

  const deleteCube = (uuid) => {
    const target = uuid || selRef.current;
    if (!target) return;
    const next = removeCube(docRef.current, target);
    applyDoc(next, { snapshot: true });
    if (selRef.current === target) setSel(next.elements[0]?.uuid || null);
  };

  const dupCube = (uuid) => {
    const target = uuid || selRef.current;
    if (!target) return;
    const r = duplicateCube(docRef.current, target);
    applyDoc(r.doc, { snapshot: true });
    if (r.uuid) setSel(r.uuid);
  };

  const patchSelCube = (patch, coalesce) => {
    if (!selRef.current) return;
    applyDoc(patchCube(docRef.current, selRef.current, patch), { snapshot: true, coalesce: coalesce || null });
  };
  const patchSelFace = (patch, coalesce) => {
    if (!selRef.current) return;
    applyDoc(patchFace(docRef.current, selRef.current, faceRef.current, patch), { snapshot: true, coalesce: coalesce || null });
  };
  const setFieldArr = (key, i, v) => {
    if (!selCube) return;
    const arr = selCube[key].slice();
    arr[i] = v;
    /* 尺寸拖动时保持 from<to 不必强制；允许负值（负尺寸面会翻转） */
    patchSelCube({ [key]: arr }, `${selCube.uuid}:${key}:${i}`);
  };
  const setUVField = (i, v) => {
    if (!selCube || !selFace) return;
    const uv = selFace.uv.slice();
    uv[i] = v;
    patchSelFace({ uv }, `${selCube.uuid}:${faceRef.current}:uv:${i}`);
  };

  const toggleCubeBoxUV = (on) => {
    if (!selRef.current) return;
    applyDoc(setCubeBoxUV(docRef.current, selRef.current, on), { snapshot: true });
  };
  const toggleModelBoxUV = (on) => {
    applyDoc(setModelBoxUV(docRef.current, on), { snapshot: true });
  };

  /* ── 贴图动作 ── */
  const addTextureFlow = (init, { openPainter = false } = {}) => {
    const r = addTexture(docRef.current, init);
    let next = r.doc;
    if (selRef.current && findCube(next, selRef.current)) next = bindCubeTexture(next, selRef.current, r.uuid);
    applyDoc(next, { snapshot: true });
    setActiveTex(r.uuid);
    if (openPainter) setPainter({ texUuid: r.uuid });
    flash(`已添加贴图 ${findTexture(next, r.uuid)?.name || ''}`);
    return r.uuid;
  };

  const newCanvasTexture = (size) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.fillStyle = '#8b93a1';
    g.fillRect(0, 0, size, size);
    const step = Math.max(4, size / 4);
    for (let y = 0; y < size; y += step) for (let x = 0; x < size; x += step) {
      if (((x / step) + (y / step)) % 2 === 0) continue;
      g.fillStyle = '#7a828f';
      g.fillRect(x, y, step, step);
    }
    g.fillStyle = '#5b626e';
    g.fillRect(0, 0, size, 1); g.fillRect(0, size - 1, size, 1); g.fillRect(0, 0, 1, size); g.fillRect(size - 1, 0, 1, size);
    addTextureFlow({ name: `canvas_${size}.png`, source: c.toDataURL('image/png'), width: size, height: size }, { openPainter: true });
  };

  const onUploadTexture = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      const dec = dataUrlToBytes(url);
      if (!dec || !isPngBytes(dec.bytes)) { flash('只支持 PNG 贴图'); return; }
      const img = new Image();
      img.onload = () => {
        const name = (file.name || 'texture.png').toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
        addTextureFlow({ name, source: url, width: img.naturalWidth || 16, height: img.naturalHeight || 16 });
      };
      img.onerror = () => flash('图片解码失败');
      img.src = url;
    };
    reader.readAsDataURL(file);
  };

  const deleteTexture = (uuid) => {
    const next = removeTexture(docRef.current, uuid);
    applyDoc(next, { snapshot: true });
    if (activeTex === uuid) setActiveTex(next.textures[0]?.uuid || null);
    if (painter && painter.texUuid === uuid) setPainter(null);
  };

  /* 原版贴图选择器 */
  const openVanilla = async () => {
    setVanillaOpen(true);
    if (assetsRef.current) return;
    setVanillaBusy(true);
    try {
      const assets = await loadAssets('world');
      assetsRef.current = assets;
      const names = Object.keys(assets.defs.blocks || {}).filter((n) => {
        const b = assets.defs.blocks[n];
        return (b.faces && b.faces.some((f) => f.tex)) || b.tex;
      }).sort();
      setVanillaNames(names);
    } catch (e) {
      flash('原版图集加载失败：' + e.message, 4000);
    } finally {
      setVanillaBusy(false);
    }
  };

  const pickVanilla = (name) => {
    const assets = assetsRef.current;
    if (!assets) return;
    const b = assets.defs.blocks[name];
    const f = (b.faces || []).find((x) => x.dir === 'north' && x.tex) || (b.faces || []).find((x) => x.tex);
    const texName = f?.tex || b.tex;
    const rect = texName ? assets.defs.uv[texName] : null;
    if (!rect) { flash('这个方块的贴图是动态/多帧图集，暂不支持'); return; }
    const atlas = assets.atlas;
    const W = atlas.naturalWidth || 512, H = atlas.naturalHeight || 1824;
    const tw = rect[4] || 16, th = rect[5] || 16;
    const cv = document.createElement('canvas');
    cv.width = tw; cv.height = th;
    const g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(atlas, Math.round(rect[0] * W), Math.round(rect[1] * H), Math.round((rect[2] - rect[0]) * W), Math.round((rect[3] - rect[1]) * H), 0, 0, tw, th);
    const base = name.replace(/^[a-z0-9_.-]+:/i, '').replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    addTextureFlow({ name: `${base}.png`, source: cv.toDataURL('image/png'), width: tw, height: th });
    setVanillaOpen(false);
  };

  const vanillaMatches = useMemo(() => {
    const q = vanillaQ.trim().toLowerCase();
    if (!q) return vanillaNames.slice(0, 48);
    return vanillaNames.filter((n) => n.replace(/^minecraft:/, '').includes(q)).slice(0, 48);
  }, [vanillaQ, vanillaNames]);

  /* ── 像素画笔 ── */
  const painterTex = painter ? findTexture(doc, painter.texUuid) : null;
  useEffect(() => {
    if (!painter || !painterTex) return;
    const cv = paintRef.current;
    if (!cv) return;
    const S = Math.max(1, Math.round(painterTex.width || 16));
    cv.width = S; cv.height = S;
    const g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, S, S);
    const e = ensureTextureImage(painterTex);
    if (e && e.ready) g.drawImage(e.img, 0, 0, S, S);
    else if (e && !e.ready) {
      /* 等图片加载完再画一次 */
      e.img.addEventListener('load', () => { const gg = cv.getContext('2d'); gg.imageSmoothingEnabled = false; gg.clearRect(0, 0, S, S); gg.drawImage(e.img, 0, 0, S, S); }, { once: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [painter?.texUuid, painterTex?.uuid, painterTex?.source]);

  const paintAt = (e) => {
    const cv = paintRef.current, stroke = paintStrokeRef.current;
    if (!cv || !stroke) return;
    const rect = cv.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * cv.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * cv.height);
    if (x < 0 || y < 0 || x >= cv.width || y >= cv.height) return;
    const g = cv.getContext('2d');
    if (stroke.erase) g.clearRect(x, y, 1, 1);
    else { g.fillStyle = paintColorRef.current; g.fillRect(x, y, 1, 1); }
  };
  const paintDown = (e) => {
    e.preventDefault();
    if (!painterTex) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    paintStrokeRef.current = { erase: e.button === 2 || e.shiftKey, startDoc: docRef.current };
    paintAt(e);
  };
  const paintMove = (e) => { if (paintStrokeRef.current) paintAt(e); };
  const paintUp = () => {
    const stroke = paintStrokeRef.current;
    paintStrokeRef.current = null;
    if (!stroke || !painter || !paintRef.current) return;
    const url = paintRef.current.toDataURL('image/png');
    const next = patchTexture(stroke.startDoc, painter.texUuid, { source: url });
    applyDoc(next, { snapshot: true });
  };

  /* ── 导入导出 ── */
  const exportBb = () => {
    const d = docRef.current;
    const text = exportBBModelText(d);
    downloadBytes(new TextEncoder().encode(text), `${safeName(d.name)}.bbmodel`, 'application/json');
    flash('已导出 .bbmodel 工程');
  };
  const exportPack = (mcse) => {
    const d = docRef.current;
    const pack = buildModelPack(d, { mcse, kind: 'block', namespace: mcse ? 'sails' : 'mccs', rotations: 'none' });
    downloadBytes(pack.zip, `${pack.namespace}_${pack.name}.zip`, 'application/zip');
    flash(pack.warnings.length ? `已导出 · ${pack.warnings.length} 条提示：${pack.warnings[0]}` : `已导出 ${pack.files.length} 个文件`, pack.warnings.length ? 4500 : 2200);
  };

  const importText = (text) => {
    let next = null;
    try {
      const j = JSON.parse(text);
      if (j && j.meta) next = parseBBModel(j);
      else if (j && Array.isArray(j.elements)) next = normalizeModel(fromJavaBlockModel(j, { name: docRef.current.name }));
      else if (j && (j.format === 'mccs:model@1' || Array.isArray(j.textures))) next = normalizeModel(j);
    } catch (e) {
      flash('解析失败：' + e.message, 4000);
      return false;
    }
    if (!next) { flash('不认识的模型文件（支持 .bbmodel / Java 模型 JSON）'); return false; }
    coalesceRef.current = { key: '', t: 0 };
    undoRef.current.push(docRef.current); redoRef.current = []; syncHist();
    docRef.current = next; SESSION.doc = next; setDoc(next);
    setSel(next.elements[0]?.uuid || null);
    setPainter(null);
    flash(`已导入 ${next.name}：${next.elements.length} 个立方体 / ${next.textures.length} 张贴图`);
    return true;
  };

  const onImportFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => importText(String(reader.result || ''));
    reader.readAsText(file);
  };

  const newEmpty = () => {
    if (!window.confirm('新建空模型？当前未导出的改动会进撤销栈（Ctrl+Z 可找回）。')) return;
    const next = createModel({ name: 'new_model' });
    applyDoc(next, { snapshot: true });
    setSel(null); setPainter(null);
    flash('已新建空模型');
  };

  const resetDemo = () => {
    const st = makeStarterDoc();
    applyDoc(st.doc, { snapshot: true });
    setSel(st.sel); setActiveTex(st.tex);
  };

  /* 调试钩子（无头脚本用） */
  useEffect(() => {
    window.__modelHost = {
      ready: () => true,
      doc: () => docRef.current,
      stats: () => modelStats(docRef.current),
      sel: () => selRef.current,
      face: () => faceRef.current,
      tool: () => toolRef.current,
      camera: () => ({ ...camRef.current }),
      setCamera: (patch) => { camRef.current = { ...camRef.current, ...patch }; SESSION.cam = { ...camRef.current }; drawFrame(); },
      setTool, select: (uuid, f) => { setSel(uuid); if (f) setFace(f); },
      addCube, deleteCube, dupCube, undo, redo,
      newEmpty: () => { const next = createModel({ name: 'new_model' }); applyDoc(next, { snapshot: true }); setSel(null); },
      demo: resetDemo,
      setFieldArr, setUVField, patchSelFace,
      addTexture: (init) => addTextureFlow({ source: null, width: 16, height: 16, ...init }),
      newCanvasTexture,
      importText,
      exportBbText: () => exportBBModelText(docRef.current),
      pack: (opts = {}) => {
        const p = buildModelPack(docRef.current, { kind: 'block', ...opts });
        return { files: p.files, warnings: p.warnings, namespace: p.namespace, name: p.name, size: p.zip.length, b64: bytesToB64(p.zip), patchLines: p.patchLines };
      },
      mesh: () => { try { return buildModelMesh(docRef.current).quads; } catch { return []; } },
      canvasUrl: () => canvasRef.current?.toDataURL('image/png') || '',
      center: () => {
        const c = canvasRef.current; const r = c.getBoundingClientRect();
        const info = modelCamera(camRef.current, r.width / r.height);
        /* 目标点投影到画布的位置（CSS 像素，相对画布左上） */
        const m = info.vp;
        const p = info.target;
        const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
        const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
        const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15] || 1;
        return { x: (x / w * 0.5 + 0.5) * r.width, y: (1 - (y / w * 0.5 + 0.5)) * r.height };
      },
      project: (p) => {
        const c = canvasRef.current; const r = c.getBoundingClientRect();
        const info = modelCamera(camRef.current, r.width / r.height);
        const m = info.vp;
        const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
        const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
        const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15] || 1;
        return { x: (x / w * 0.5 + 0.5) * r.width, y: (1 - (y / w * 0.5 + 0.5)) * r.height };
      },
    };
    return () => { delete window.__modelHost; };
  }, [addCube, deleteCube, dupCube, undo, redo, applyDoc, setTool, setSel, setFace, focusAll]);

  /* ── 渲染 ── */
  const numProps = { digits: 2, step: 0.25, style: { width: 46 } };

  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            <span className="mono model-hdstat">{status || (stats ? `${stats.cubes} 立方体 · ${stats.textured}/${stats.faces} 面 · ${stats.textures} 贴图 · ${fmt(stats.triangles)} 三角形` : '')}</span>
            <input ref={fileInputRef} type="file" accept=".bbmodel,.json" style={{ display: 'none' }}
              onChange={(e) => { onImportFile(e.target.files?.[0]); e.target.value = ''; }} />
            <input ref={texInputRef} type="file" accept="image/png" style={{ display: 'none' }}
              onChange={(e) => { onUploadTexture(e.target.files?.[0]); e.target.value = ''; }} />
            <button className="btn ghost" title="导入 .bbmodel / Java 模型 JSON" onClick={() => fileInputRef.current?.click()}><Upload size={12} /> 导入</button>
            <button className="btn ghost" title="导出 .bbmodel 工程存档" onClick={exportBb}><Download size={12} /> .bbmodel</button>
            <button className="btn" title="导出 Java 模型 JSON + blockstates + items + 贴图 的 zip" onClick={() => exportPack(false)}><Download size={12} /> 资源包</button>
            <button className="btn" title="MCSE 预设：命名空间 sails + patch-lines.txt（resource-copy）" onClick={() => exportPack(true)}><Download size={12} /> MCSE</button>
          </>
        }
      >
        <span className="ttl">模型</span>
        <span className="divider" />
        <input
          className="model-name"
          value={doc.name}
          spellCheck={false}
          title="工程 / 资源名（导出文件名）"
          onChange={(e) => applyDoc(patchDoc(docRef.current, { name: e.target.value }), { snapshot: true, coalesce: 'model:name' })}
          onBlur={breakCoalesce}
        />
        <span className="divider" />
        <select className="sel" value={doc.resolution.width} title="模型分辨率（UV 单位）"
          onChange={(e) => applyDoc(patchDoc(docRef.current, { resolution: { width: +e.target.value, height: +e.target.value } }), { snapshot: true })}>
          <option value={16}>16×16</option>
          <option value={32}>32×32</option>
          <option value={64}>64×64</option>
        </select>
      </AreaHeader>

      <div className="area-body model-body">
        {/* 左轨：立方体 + 贴图 */}
        <div className="model-rail">
          <div className="model-railhd">立方体 <span>{cubeEntries.length}</span>
            <button className="model-add" title="新建立方体" onClick={addCube}><Plus size={12} /></button>
          </div>
          <div className="model-cubes">
            {cubeEntries.map((el) => (
              <div key={el.uuid} className={`model-cube ${el.uuid === sel ? 'on' : ''}`}>
                <button className="mc-pick" onClick={() => setSel(el.uuid)} title={`${el.name} · ${el.from.join(',')} → ${el.to.join(',')}`}>
                  <span className="mc-name">{el.name}</span>
                  <i className="mono">{Math.abs(el.to[0] - el.from[0])}×{Math.abs(el.to[1] - el.from[1])}×{Math.abs(el.to[2] - el.from[2])}</i>
                </button>
                <button className="mc-ico" title="复制" onClick={() => dupCube(el.uuid)}><Copy size={11} /></button>
                <button className="mc-ico" title="删除 (Delete)" onClick={() => deleteCube(el.uuid)}><Trash2 size={11} /></button>
              </div>
            ))}
            {!cubeEntries.length ? <div className="model-empty">还没有立方体<br /><button className="btn" onClick={addCube}><Plus size={11} /> 新建</button></div> : null}
          </div>

          <div className="model-railhd" style={{ marginTop: 8 }}>贴图 <span>{doc.textures.length}</span></div>
          <div className="model-textures">
            {doc.textures.map((t) => (
              <div key={t.uuid} className={`model-tex ${t.uuid === activeTex ? 'on' : ''}`}>
                <button className="mt-pick" onClick={() => setActiveTex(t.uuid)} onDoubleClick={() => setPainter({ texUuid: t.uuid })} title={`${t.name} · ${t.width}×${t.height}`}>
                  <span className="mt-thumb">{t.source ? <img src={t.source} alt="" /> : <ImageIcon size={13} />}</span>
                  <span className="mt-name">{t.name}</span>
                </button>
                <button className="mc-ico" title="像素画笔" onClick={() => setPainter({ texUuid: t.uuid })}><Pencil size={11} /></button>
                <button className="mc-ico" title="删除贴图" onClick={() => deleteTexture(t.uuid)}><Trash2 size={11} /></button>
              </div>
            ))}
          </div>
          <div className="model-texbtns">
            <button className="btn" onClick={() => newCanvasTexture(16)}><Plus size={11} /> 16×16</button>
            <button className="btn" onClick={() => newCanvasTexture(32)}><Plus size={11} /> 32×32</button>
          </div>
          <div className="model-texbtns">
            <button className="btn ghost" onClick={() => texInputRef.current?.click()}><Upload size={11} /> 上传 PNG</button>
            <button className="btn ghost" onClick={openVanilla}><ImageIcon size={11} /> 原版…</button>
          </div>
        </div>

        {/* 画布 */}
        <div className="model-stage">
          <canvas
            ref={canvasRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onContextMenu={(e) => e.preventDefault()}
            style={{ cursor: tool === 'move' && sel ? 'grab' : 'default' }}
          />
          <div className="struct-tools model-tools">
            <button className="model-fit" title="取景：把整个模型放进画面（Home）" onClick={focusAll}><Focus size={13} /></button>
            <span className="struct-sep" />
            <IconButton icon={Undo2} title="撤销 (Ctrl+Z)" size={13} disabled={!hist.undo} onClick={undo} />
            <IconButton icon={Redo2} title="重做 (Ctrl+Shift+Z / Ctrl+Y)" size={13} disabled={!hist.redo} onClick={redo} />
            <span className="struct-sep" />
            <IconButton icon={MousePointer2} title="选择工具：点击选中 / 拖拽旋转" size={13} on={tool === 'select'} onClick={() => setTool('select')} />
            <IconButton icon={Move3d} title="移动工具：左键拖选中立方体平移 XZ（Shift 上下）" size={13} on={tool === 'move'} onClick={() => setTool('move')} />
            <span className="struct-sep" />
            <IconButton icon={Ruler} title={ortho ? '正交投影（点击切透视）' : '透视投影（点击切正交）'} size={13} on={ortho}
              onClick={() => { const n = !ortho; setOrtho(n); camRef.current = { ...camRef.current, ortho: n }; SESSION.cam = { ...camRef.current }; drawFrame(); }} />
            <IconButton icon={FlipHorizontal2} title="选中立方体绕 Y 转 180°（翻到背面，from/to 交换）" size={13} disabled={!selCube}
              onClick={() => {
                if (!selCube) return;
                const c = selCube;
                patchSelCube({ from: [16 - c.to[0], c.from[1], 16 - c.to[2]], to: [16 - c.from[0], c.to[1], 16 - c.from[2]] });
              }} />
          </div>
          <div className="struct-hint model-hint">左键点选 · 拖拽旋转 · 中键/右键旋转 · Shift+拖拽平移 · 滚轮缩放 · 移动工具拖立方体（Shift=Y）</div>

          {/* 原版贴图选择器 */}
          {vanillaOpen ? (
            <div className="model-vanilla">
              <div className="mv-hd">原版贴图 <span>从 26.4 方块图集裁切</span>
                <button className="mc-ico" onClick={() => setVanillaOpen(false)}><X size={12} /></button>
              </div>
              <div className="struct-find">
                <Search size={11} />
                <input autoFocus placeholder={vanillaBusy ? '加载图集中…' : `搜索 ${vanillaNames.length} 个方块贴图…`} value={vanillaQ}
                  onChange={(e) => setVanillaQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                <span className="mono">{vanillaMatches.length}</span>
              </div>
              <div className="model-vlist">
                {vanillaMatches.map((n) => (
                  <button key={n} className="model-vitem" onClick={() => pickVanilla(n)} title={n}>{n.replace(/^minecraft:/, '')}</button>
                ))}
                {!vanillaBusy && !vanillaMatches.length ? <div className="model-empty">没有匹配的方块</div> : null}
              </div>
            </div>
          ) : null}

          {/* 像素画笔 */}
          {painter && painterTex ? (
            <div className="model-painter">
              <div className="mp-hd">
                <span>画笔 · {painterTex.name}</span>
                <span className="mono">{painterTex.width}×{painterTex.height}</span>
                <button className="mc-ico" onClick={() => setPainter(null)}><X size={12} /></button>
              </div>
              <div className="mp-canvaswrap">
                <canvas
                  ref={paintRef}
                  className="mp-canvas"
                  onPointerDown={paintDown}
                  onPointerMove={paintMove}
                  onPointerUp={paintUp}
                  onPointerCancel={paintUp}
                  onContextMenu={(e) => e.preventDefault()}
                  title="左键涂色 · 右键 / Shift+左键 擦除"
                />
                {painterTex.width <= 32 ? <div className="mp-grid" style={{ backgroundSize: `${100 / painterTex.width}% ${100 / painterTex.width}%` }} /> : null}
              </div>
              <div className="mp-tools">
                <input type="color" value={paintColor} onChange={(e) => setPaintColor(e.target.value)} title="自选颜色" />
                <div className="mp-swatches">
                  {PALETTE.map((c) => (
                    <button key={c} className={`mp-sw ${paintColor === c ? 'on' : ''}`} style={{ background: c }} title={c} onClick={() => setPaintColor(c)} />
                  ))}
                </div>
              </div>
              <div className="mp-hint">左键涂色 · 右键或 Shift+左键擦除 · 一笔一步撤销</div>
            </div>
          ) : null}

          {/* 右贴属性面板 */}
          <div className="struct-edit model-edit">
            <div className="struct-edhd">工程 <span>{doc.box_uv ? 'Box UV 默认' : '逐面 UV'}</span></div>
            <div className="row model-row">
              <Toggle value={!!doc.box_uv} onChange={toggleModelBoxUV} label="全部立方体用 Box UV" />
            </div>
            <div className="row model-row">
              <button className="btn ghost" onClick={newEmpty}><Plus size={11} /> 新建空模型</button>
              <button className="btn ghost" onClick={resetDemo}><RefreshCw size={11} /> 示例</button>
            </div>

            {selCube ? (
              <>
                <div className="struct-edhd">立方体 <span className="mono">{selCube.uuid.slice(0, 8)}</span></div>
                <input className="model-inp" value={selCube.name} spellCheck={false} title="立方体名字"
                  onChange={(e) => patchSelCube({ name: e.target.value }, `${selCube.uuid}:name`)} onBlur={breakCoalesce} />
                <div className="model-lbl">from <i>最小角</i></div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={selCube.from[i]} step={0.25} digits={2} style={{ width: 50 }} onChange={(v) => setFieldArr('from', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-lbl">to <i>最大角</i></div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={selCube.to[i]} step={0.25} digits={2} style={{ width: 50 }} onChange={(v) => setFieldArr('to', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-lbl">origin <i>旋转 / 缩放轴心</i></div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={selCube.origin[i]} step={0.25} digits={2} style={{ width: 50 }} onChange={(v) => setFieldArr('origin', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-lbl">rotation <i>ZYX 欧拉角（度）</i></div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={selCube.rotation[i]} step={1} digits={1} style={{ width: 50 }} onChange={(v) => setFieldArr('rotation', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-inline">
                  <span className="model-lbl" style={{ margin: 0 }}>inflate</span>
                  <NumberField value={selCube.inflate} step={0.25} digits={2} style={{ width: 54 }} onChange={(v) => patchSelCube({ inflate: v }, `${selCube.uuid}:inflate`)} onEnd={breakCoalesce} />
                  <span className="model-lbl" style={{ margin: 0 }}>mirror_uv</span>
                  <Toggle value={!!selCube.mirror_uv} onChange={(v) => patchSelCube({ mirror_uv: v })} label="" />
                </div>
                <div className="model-inline">
                  <Toggle value={!!selCube.box_uv} onChange={toggleCubeBoxUV} label="Box UV" />
                  <Toggle value={selCube.shade !== false} onChange={(v) => patchSelCube({ shade: v })} label="受光 shade" />
                </div>
                <div className="row model-row">
                  <button className="btn ghost" onClick={() => dupCube(selCube.uuid)}><Copy size={11} /> 复制</button>
                  <button className="btn ghost" onClick={() => deleteCube(selCube.uuid)}><Trash2 size={11} /> 删除</button>
                </div>

                {/* 面 */}
                <div className="struct-edhd">面 <span>逐面 UV / 贴图 / 朝向</span></div>
                <div className="model-faces">
                  {FACE_NAMES.map((dir) => (
                    <button key={dir} className={`model-face ${face === dir ? 'on' : ''} ${selCube.faces[dir].enabled === false ? 'off' : ''}`}
                      onClick={() => setFace(dir)} title={`${dir} · 贴图 ${findTexture(doc, selCube.faces[dir].texture)?.name || '无'}`}>
                      {FACE_LABEL[dir]}
                    </button>
                  ))}
                </div>
                {selFace ? (
                  <>
                    <div className="model-inline">
                      <span className="model-lbl" style={{ margin: 0 }}>贴图</span>
                      <select className="sel" style={{ flex: 1, minWidth: 0 }} value={selFace.texture || ''}
                        onChange={(e) => applyDoc(bindFaceTexture(docRef.current, selCube.uuid, face, e.target.value || null), { snapshot: true })}>
                        <option value="">（无）</option>
                        {doc.textures.map((t) => <option key={t.uuid} value={t.uuid}>{t.name}</option>)}
                      </select>
                    </div>
                    <div className="model-inline" style={{ flexWrap: 'wrap' }}>
                      <Toggle value={selFace.enabled !== false} onChange={(v) => patchSelFace({ enabled: v })} label="启用" />
                      <span className="model-lbl" style={{ margin: 0 }}>旋转</span>
                      <select className="sel" value={selFace.rotation} onChange={(e) => patchSelFace({ rotation: +e.target.value })} style={{ width: 62 }}>
                        {FACE_ROT.map((r) => <option key={r} value={r}>{r}°</option>)}
                      </select>
                      <button className="btn ghost" title="UV 矩形顺时针转 90°（宽高互换）" onClick={() => applyDoc(rotateFaceUVRect(docRef.current, selCube.uuid, face), { snapshot: true })}><RotateCw size={11} /></button>
                    </div>
                    <div className="model-lbl">UV <i>u0 v0 u1 v1（texel，撤销可合并）</i></div>
                    <div className="model-xyz">
                      {[0, 1, 2, 3].map((i) => <NumberField key={i} value={selFace.uv[i]} step={1} digits={2} style={{ width: 46 }} onChange={(v) => setUVField(i, v)} onEnd={breakCoalesce} />)}
                    </div>
                    <div className="row model-row">
                      <button className="btn ghost" title="这个面铺满整张贴图" disabled={!selFace.texture}
                        onClick={() => { const t = findTexture(docRef.current, selFace.texture); if (!t) return; patchSelFace({ uv: [0, 0, t.uv_width || 16, t.uv_height || 16] }); }}>
                        铺满贴图
                      </button>
                      <button className="btn ghost" title="选中立方体六个面都用这个面的贴图" disabled={!selFace.texture}
                        onClick={() => applyDoc(bindCubeTexture(docRef.current, selCube.uuid, selFace.texture), { snapshot: true })}>
                        六面同贴图
                      </button>
                    </div>
                    <div className="model-inline">
                      <span className="model-lbl" style={{ margin: 0 }}>cullface</span>
                      <select className="sel" value={selFace.cullface || ''} onChange={(e) => patchSelFace({ cullface: e.target.value || null })} style={{ flex: 1, minWidth: 0 }}>
                        {CULL_OPTIONS.map((c) => <option key={c} value={c}>{c || '（无）'}</option>)}
                      </select>
                    </div>
                  </>
                ) : null}
              </>
            ) : (
              <div className="model-empty" style={{ padding: '14px 4px' }}>在画布或左轨选一个立方体<br />点左轨 <b>+</b> 新建立方体</div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}