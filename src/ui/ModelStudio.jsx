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
  MousePointer2, Move3d, Rotate3d, Scaling, Crosshair, RotateCw, X, RefreshCw, FlipHorizontal2, Monitor, Film, Play, Pause,
  FolderTree, ChevronRight, ChevronDown, Lock, Eye, EyeOff, Layers, Lasso, Eraser, PaintBucket, Pipette,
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
import {
  buildModelMesh, buildModelMeshCached, cubesOutline, meshBuildStats, modelBounds,
} from '../model/mesh.js';
import {
  outlinerRows, findParentInfo, findGroup, addGroup, patchGroup, patchNode, groupCubes,
  moveNode, moveNodeRelative, moveNodes, moveNodesRelative, removeNode, removeNodes, copyNodes, pasteNodes, duplicateNodes,
  groupUuidsForCubes,
} from '../model/hierarchy.js';
import {
  selectionPivotWorld, translateSelection, rotateSelection, rotateSelectionAroundAxis, scaleSelection, scaleSelectionAxes, moveSelectionPivot,
} from '../model/transformEdit.js';
import {
  GIZMO_AXES, RING_BASIS, SCALE_PLANES, projectRing, intersectRayPlane, ringAngleFromRay, ringAngleFromRayBasis,
  cameraRingBasis, ringPointsBasis, wrapAngle, centerScaleFactor, scaleFactorsForPlane,
} from '../model/gizmoMath.js';
import { rayCubes } from '../model/pick.js';
import { ModelRenderer, modelCamera, cameraRay, projectPoint } from '../model/render.js';
import {
  marqueeSelectCubes, lassoSelectCubes, combineSelection, snapPointNear,
} from '../model/screenSelect.js';
import { buildModelPack, exportBBModelText, dataUrlToBytes, isPngBytes } from '../model/exportPack.js';
import { safeName } from '../item/pack.js';
import { listSamples, sampleModel } from '../model/samples.js';
import { hasModelQuery, loadModelFromQuery } from '../model/deepLink.js';
import { mirrorModelCube } from '../model/mirror.js';
import {
  DISPLAY_SLOTS, DISPLAY_SLOT_LABELS, getDisplaySlot, patchDisplay, resetDisplayChannel,
} from '../model/display.js';
import { DISPLAY_PRESETS, getDisplayPreset, applyDisplayPreset } from '../model/displayPresets.js';
import {
  getDisplayScene, defaultDisplayRef, displaySceneRefs, displayCameraFromScene,
  isDisplayCameraLocked, buildDisplayReference, fitMeshToFrame, DISPLAY_REF_LABELS, optimalFirstpersonFov,
} from '../model/displayScene.js';
import {
  textureFrameInfo, frameSourceRect, parseTextureMcmeta, isAnimatedTexture, animationTimeline, frameStepAtTime, animTimeForRatio,
} from '../model/texAnim.js';
import {
  hexToRgba, rgbaToHex, paintLine, floodFill, pickPixel, normalizeUVRect, uvHandleIndices, moveUVRect, resizeUVRect, uvDeltaFromPixels,
} from '../model/textureTools.js';
import {
  normalizeBlockstateConfig, normalizeItemDefinition, blockstatePreset, blockstateWarnings, itemDefinitionWarnings,
  blockstateSummary, itemDefinitionSummary, resolveParentRef, PARENT_PRESETS, ITEM_MODEL_PROPERTIES,
} from '../model/packConfig.js';
import { TINT_PRESETS, tintHex, tintLabel } from '../model/tint.js';

const FACE_LABEL = { north: '北', east: '东', south: '南', west: '西', up: '上', down: '下' };
const FACE_ROT = [0, 90, 180, 270];
const CULL_OPTIONS = ['', 'north', 'east', 'south', 'west', 'up', 'down'];
const PALETTE = ['#ffffff', '#c6c6c6', '#8b8b8b', '#373737', '#000000', '#b02e26', '#f9801d', '#fed83d',
  '#80c71f', '#5e7c16', '#3ab3da', '#169c9c', '#3c44aa', '#8932b8', '#f38baa', '#835432'];
const DEFAULT_CAM = { yaw: 0.62, pitch: 0.32, dist: 48, target: [8, 8, 8], ortho: false, span: 26 };
const MAX_UNDO = 60;
const DRAG_HOVER_EXPAND_MS = 500;

/* 跨挂载的工作会话 */
const SESSION = {
  doc: null, sel: null, selList: null, selGroup: null, selGroups: null, face: 'north', cam: { ...DEFAULT_CAM }, marqueeTarget: 'cube',
  tool: 'select', axis: 'y', activeTex: null, displaySlot: '', mirrorUV: true, clip: null, marqueeMode: 'box',
  displayRefs: {}, editCam: null,
};
let deepLinkHandled = false;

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

/* 展示模式参考物贴图（玩家/盔甲架）：全局缓存，加载完成通知已挂载 ModelStudio 重建 */
const REF_IMG_CACHE = new Map();
function ensureRefImage(key, path) {
  if (!key || !path || typeof Image === 'undefined') return null;
  let entry = REF_IMG_CACHE.get(key);
  if (!entry) {
    const img = new Image();
    entry = { img, ready: false, error: false };
    REF_IMG_CACHE.set(key, entry);
    img.onload = () => { entry.ready = true; TEX_LISTENERS.forEach((fn) => fn()); };
    img.onerror = () => { entry.error = true; entry.ready = true; TEX_LISTENERS.forEach((fn) => fn()); };
    img.src = path;
  }
  return entry;
}
function refTextureList(ref) {
  if (!ref) return [];
  if (Array.isArray(ref.textures) && ref.textures.length) return ref.textures;
  return ref.imageKey && ref.texturePath ? [{ key: ref.imageKey, path: ref.texturePath }] : [];
}
function refImageMap(ref) {
  const list = refTextureList(ref);
  if (!list.length) return null;
  const map = new Map();
  for (const t of list) {
    const entry = REF_IMG_CACHE.get(t.key);
    if (entry && entry.ready && !entry.error) map.set(t.key, entry.img);
  }
  return map.size ? map : null;
}
function displayPreviewMesh(d, slot) {
  const sc = SESSION.displayRefs || {};
  const refId = (sc[slot] && displaySceneRefs(slot).includes(sc[slot])) ? sc[slot] : defaultDisplayRef(slot);
  const scene = getDisplayScene(slot, refId);
  let mesh = buildModelMeshCached(d, scene?.area ? { displaySlot: slot, displayArea: scene.area } : { displaySlot: slot });
  if (slot === 'gui' && getDisplaySlot(d, slot).fit_to_frame) mesh = fitMeshToFrame(mesh);
  return { mesh, scene, refId };
}
/* 当前时间点的贴图映射：静态贴图给 HTMLImageElement；帧动画贴图画到临时 canvas
 * （每帧新建 canvas 以触发 renderer 的 source 身份比较重新 upload；interpolate 时下一帧按 blend 叠上去）。 */
function frameCanvasFor(tex, img, timeSec, resolution) {
  const st = frameSourceRect(tex, timeSec, resolution);
  const cv = document.createElement('canvas');
  cv.width = st.frameWidth; cv.height = st.frameHeight;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  const cols = Math.max(1, Math.floor(st.width / st.frameWidth));
  const drawFrame = (idx, alpha) => {
    const col = cols > 1 ? idx % cols : 0;
    const row = cols > 1 ? Math.floor(idx / cols) : idx;
    g.globalAlpha = alpha;
    g.drawImage(img, col * st.frameWidth, row * st.frameHeight, st.frameWidth, st.frameHeight, 0, 0, st.frameWidth, st.frameHeight);
  };
  drawFrame(st.frame, 1);
  if (st.blend > 0 && st.nextFrame !== st.frame) drawFrame(st.nextFrame, Math.max(0, Math.min(1, st.blend)));
  g.globalAlpha = 1;
  return cv;
}
function imageMapFor(doc, timeSec = 0) {
  const map = new Map();
  for (const t of doc.textures || []) {
    const e = ensureTextureImage(t);
    if (!e || !e.ready) continue;
    if (isAnimatedTexture(t, doc.resolution)) map.set(t.uuid, frameCanvasFor(t, e.img, timeSec, doc.resolution));
    else map.set(t.uuid, e.img);
  }
  return map;
}
function hasAnimatedTextures(doc) {
  return (doc.textures || []).some((t) => isAnimatedTexture(t, doc.resolution));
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

/* 节点是否位于某个组子树里（多选/组变换用） */
function nodeInsideGroup(doc, uuid, groupUuid) {
  if (!groupUuid) return false;
  const rows = outlinerRows(doc);
  const parent = new Map(rows.map((r) => [r.uuid, r.parentUuid]));
  let p = parent.get(uuid);
  let guard = 0;
  while (p && guard++ < 256) {
    if (p === groupUuid) return true;
    p = parent.get(p);
  }
  return false;
}

/* 某个组子树里的全部立方体（组选中时画线框 / 变换边界用） */
function subtreeCubeUuids(doc, groupUuid) {
  if (!groupUuid) return [];
  const rows = outlinerRows(doc);
  const inside = new Set([groupUuid]);
  const out = [];
  for (const row of rows) {
    if (row.type === 'group') {
      if (inside.has(row.parentUuid) || row.uuid === groupUuid) inside.add(row.uuid);
    } else if (inside.has(row.parentUuid)) {
      out.push(row.uuid);
    }
  }
  return out;
}

const nodeIsLocked = (doc, uuid) => {
  const row = outlinerRows(doc).find((r) => r.uuid === uuid);
  return !!row?.locked;
};

/* 折叠状态过滤：outlinerRows 是完整前序，跳过折叠组后代 */
function visibleOutlinerRows(rows) {
  const out = [];
  const openAt = [];
  for (const row of rows) {
    openAt.length = row.depth;
    if (row.depth > 0 && !openAt[row.depth - 1]) continue;
    out.push(row);
    if (row.type === 'group') openAt[row.depth] = row.isOpen !== false;
  }
  return out;
}

const n3 = (v) => Array.isArray(v) ? v.map((x) => round3(x)) : round3(v);
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vnorm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/* 射线 × 水平面 y=y0 → 世界点（拖拽平移用） */
function hitPlaneY(ray, y0) {
  if (!ray || Math.abs(ray.d[1]) < 1e-5) return null;
  const t = (y0 - ray.o[1]) / ray.d[1];
  if (t <= 0) return null;
  return [ray.o[0] + ray.d[0] * t, y0, ray.o[2] + ray.d[2] * t];
}

/* B5-3：大纲行内重命名输入框（自动聚焦全选；Enter 提交 / Esc 取消 / 失焦提交） */
function InlineRename({ initial, onCommit, onCancel }) {
  const ref = useRef(null);
  const doneRef = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (el) { el.focus(); el.select(); }
  }, []);
  const finish = (commit, raw) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const v = String(raw ?? '').trim();
    if (commit && v && v !== initial) onCommit(v);
    else onCancel();
  };
  return (
    <input
      ref={ref}
      className="mt-rename"
      defaultValue={initial}
      maxLength={48}
      spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(true, e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(true, e.currentTarget.value); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      }}
    />
  );
}

/* B7 帧时间条缩略图：从竖/横排帧贴图中裁出指定物理帧（等待贴图加载完成后重画）。 */
function FrameThumb({ tex, frameIndex, info, tick }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !tex || !info) return undefined;
    const fw = Math.max(1, info.frameWidth), fh = Math.max(1, info.frameHeight);
    cv.width = fw; cv.height = fh;
    const draw = () => {
      const e = ensureTextureImage(tex);
      if (!e || !e.ready || !e.img) return;
      const g = cv.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, fw, fh);
      const cols = Math.max(1, Math.floor(info.width / fw));
      const col = cols > 1 ? frameIndex % cols : 0;
      const row = cols > 1 ? Math.floor(frameIndex / cols) : frameIndex;
      g.drawImage(e.img, col * fw, row * fh, fw, fh, 0, 0, fw, fh);
    };
    draw();
    const e = ensureTextureImage(tex);
    if (e && !e.ready) {
      e.img.addEventListener('load', draw, { once: true });
      return () => e.img.removeEventListener('load', draw);
    }
    return undefined;
  }, [tex?.uuid, tex?.source, frameIndex, info?.frameWidth, info?.frameHeight, info?.width, info?.height, tick]);
  return <canvas ref={ref} className="model-frame-thumb" />;
}

export default function ModelStudio({ node, ctx }) {
  const canvasRef = useRef(null);
  const wheelRef = useRef(null);
  const rendRef = useRef(null);
  const docRef = useRef(null);
  const camRef = useRef({ ...(SESSION.cam || DEFAULT_CAM) });
  const selRef = useRef(null);
  const selListRef = useRef([]);
  const selGroupRef = useRef(null);
  const selGroupsRef = useRef([]);
  const faceRef = useRef('north');
  const toolRef = useRef(SESSION.tool || 'select');
  const axisRef = useRef(SESSION.axis || 'y');
  const pivotRef = useRef(null);
  const gizmoRef = useRef(null);
  const gizmoGeomRef = useRef(null);
  const marqueeRef = useRef(null);
  const lassoRef = useRef(null);
  const lassoPathRef = useRef(null);
  const marqueeModeRef = useRef(SESSION.marqueeMode || 'box');
  const marqueeTargetRef = useRef(SESSION.marqueeTarget === 'group' ? 'group' : 'cube');
  const dragNodeRef = useRef(null);
  const dragListRef = useRef([]);
  const dragHoverOpenRef = useRef(null);
  const clipRef = useRef(SESSION.clip || null);
  const keyActionsRef = useRef({});
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const dragRef = useRef(null);
  const coalesceRef = useRef({ key: '', t: 0 });
  const flashTimer = useRef(0);
  const paintRef = useRef(null);
  const paintStrokeRef = useRef(null);
  const paintColorRef = useRef('#4fd6e0');
  const uvPanelRef = useRef(null);
  const uvDragRef = useRef(null);
  const animBarRef = useRef(null);
  const animDragRef = useRef(null);
  const fileInputRef = useRef(null);
  const texInputRef = useRef(null);
  const mcmetaInputRef = useRef(null);
  const assetsRef = useRef(null);
  const displaySlotRef = useRef(SESSION.displaySlot || '');
  const displayRefRef = useRef('');
  const guiCropRef = useRef(null);
  const activeTexRef = useRef(SESSION.activeTex || null);
  const animTimeRef = useRef(0);
  const animOffsetRef = useRef(0);
  const animBaseRef = useRef(0);
  const animPausedRef = useRef(false);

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
  const initialSel = SESSION.sel && findCube(initial, SESSION.sel) ? SESSION.sel : (initial.elements[0]?.uuid || null);
  const initialSelList = (SESSION.selList && SESSION.selList.length
    ? SESSION.selList.filter((u) => findCube(initial, u))
    : (initialSel ? [initialSel] : []));
  const [sel, setSelState] = useState(initialSel);
  selRef.current = sel;
  const [selList, setSelListState] = useState(initialSelList);
  selListRef.current = selList;
  const initialSelGroups = (() => {
    const raw = Array.isArray(SESSION.selGroups) && SESSION.selGroups.length
      ? SESSION.selGroups
      : (SESSION.selGroup ? [SESSION.selGroup] : []);
    const out = [];
    for (const u of raw) if (u && findGroup(initial, u) && !out.includes(u)) out.push(u);
    return out;
  })();
  const [selGroups, setSelGroupsState] = useState(initialSelGroups);
  selGroupsRef.current = selGroups;
  const [selGroup, setSelGroupState] = useState(
    SESSION.selGroup && initialSelGroups.includes(SESSION.selGroup) ? SESSION.selGroup : (initialSelGroups[initialSelGroups.length - 1] || null)
  );
  selGroupRef.current = selGroup;
  const [face, setFaceState] = useState(SESSION.face || 'north');
  faceRef.current = face;
  const [tool, setToolState] = useState(SESSION.tool || 'select');
  toolRef.current = tool;
  const [marqueeMode, setMarqueeModeState] = useState(SESSION.marqueeMode || 'box');
  marqueeModeRef.current = marqueeMode;
  const [marqueeTarget, setMarqueeTargetState] = useState(SESSION.marqueeTarget === 'group' ? 'group' : 'cube');
  marqueeTargetRef.current = marqueeTarget;
  const [axis, setAxisState] = useState(SESSION.axis || 'y');
  axisRef.current = axis;
  const [dragOver, setDragOver] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [ctxMenu, setCtxMenu] = useState(null);
  const [hasClip, setHasClip] = useState(!!SESSION.clip);
  const [ortho, setOrtho] = useState(!!SESSION.cam?.ortho);
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const [status, setStatus] = useState('');
  const [texTick, setTexTick] = useState(0);
  const [activeTex, setActiveTexState] = useState(SESSION.activeTex || null);
  activeTexRef.current = activeTex;
  const [displaySlot, setDisplaySlotState] = useState(SESSION.displaySlot || '');
  displaySlotRef.current = displaySlot;
  const initialDisplayRef = (() => {
    const sl = SESSION.displaySlot || '';
    if (!sl) return '';
    if (!SESSION.displayRefs) SESSION.displayRefs = {};
    const ref = SESSION.displayRefs[sl] && displaySceneRefs(sl).includes(SESSION.displayRefs[sl])
      ? SESSION.displayRefs[sl] : defaultDisplayRef(sl);
    SESSION.displayRefs[sl] = ref;
    return ref;
  })();
  const [displayRef, setDisplayRefState] = useState(initialDisplayRef);
  displayRefRef.current = displayRef;
  const [presetSel, setPresetSel] = useState('item');
  const [mirrorUV, setMirrorUVState] = useState(!!SESSION.mirrorUV);
  const [animPaused, setAnimPausedState] = useState(false);
  animPausedRef.current = animPaused;
  const [painter, setPainter] = useState(null);
  const [paintColor, setPaintColor] = useState('#4fd6e0');
  const [paintTool, setPaintTool] = useState('pencil');
  const paintToolRef = useRef(paintTool);
  paintToolRef.current = paintTool;
  const painterInfoRef = useRef(null);
  painterInfoRef.current = painter;
  paintColorRef.current = paintColor;
  const [animView, setAnimView] = useState({ stepIndex: 0, frame: 0, ratio: 0, localTicks: 0, stepTicks: 1 });
  const animViewRef = useRef(animView);
  animViewRef.current = animView;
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

  /* 统一选择状态：主选立方体 + 多选列表 + 组选（互斥），同步 SESSION 与 refs */
  const applySelection = useCallback((primary, list = [], groupUuid = null, groupUuids = null) => {
    const d = docRef.current;
    let clean = [];
    const seen = new Set();
    for (const u of list || []) {
      if (u && !seen.has(u) && findCube(d, u)) { seen.add(u); clean.push(u); }
    }
    const rawGroups = Array.isArray(groupUuids) ? groupUuids : (groupUuid ? [groupUuid] : []);
    const cleanGroups = [];
    const gseen = new Set();
    for (const u of rawGroups) {
      if (u && !gseen.has(u) && findGroup(d, u)) { gseen.add(u); cleanGroups.push(u); }
    }
    const cleanGroup = cleanGroups.includes(groupUuid) ? groupUuid : (cleanGroups[cleanGroups.length - 1] || null);
    const cleanPrimary = primary && clean.includes(primary) ? primary : (clean[clean.length - 1] || null);
    const p = cleanPrimary;
    SESSION.sel = p; SESSION.selList = clean; SESSION.selGroup = cleanGroup; SESSION.selGroups = cleanGroups;
    selRef.current = p; selListRef.current = clean; selGroupRef.current = cleanGroup; selGroupsRef.current = cleanGroups;
    setSelState(p); setSelListState(clean); setSelGroupState(cleanGroup); setSelGroupsState(cleanGroups);
  }, []);

  const setSel = useCallback((uuid) => {
    applySelection(uuid, uuid ? [uuid] : [], null, null);
  }, [applySelection]);

  const setSelGroup = useCallback((groupUuid) => {
    applySelection(null, [], groupUuid || null, groupUuid ? [groupUuid] : []);
  }, [applySelection]);

  const orderedSelectedGroups = useCallback((d = docRef.current, primary = selGroupRef.current, groups = selGroupsRef.current) => {
    const arr = [];
    const seen = new Set();
    for (const u of groups || []) {
      if (u && !seen.has(u) && findGroup(d, u)) { seen.add(u); arr.push(u); }
    }
    if (!arr.length) return [];
    const p = primary && arr.includes(primary) ? primary : arr[arr.length - 1];
    return [p, ...arr.filter((u) => u !== p)];
  }, []);

  const toggleGroupSelection = useCallback((uuid, additive = true) => {
    const d = docRef.current;
    if (!findGroup(d, uuid)) return;
    if (!additive) { setSelGroup(uuid); return; }
    const cur = orderedSelectedGroups(d);
    const cubes = selListRef.current.slice();
    const cubePrimary = selRef.current && cubes.includes(selRef.current) ? selRef.current : (cubes[cubes.length - 1] || null);
    if (cur.includes(uuid)) {
      const rest = cur.filter((u) => u !== uuid);
      if (!rest.length) applySelection(cubePrimary, cubes, null, null);
      else applySelection(cubePrimary, cubes, rest[rest.length - 1], rest);
    } else {
      applySelection(cubePrimary, cubes, uuid, [...cur, uuid]);
    }
  }, [applySelection, orderedSelectedGroups, setSelGroup]);

  const selectCubes = useCallback((uuids, primary) => {
    const list = (uuids || []).filter(Boolean);
    applySelection(primary || list[list.length - 1] || null, list, null);
  }, [applySelection]);

  const toggleCubeSelection = useCallback((uuid, additive = true) => {
    if (!findCube(docRef.current, uuid)) return;
    if (!additive) { applySelection(uuid, [uuid], null, null); return; }
    const cur = selListRef.current.slice();
    const groups = orderedSelectedGroups();
    const gp = groups.includes(selGroupRef.current) ? selGroupRef.current : (groups[groups.length - 1] || null);
    const at = cur.indexOf(uuid);
    if (at >= 0) {
      cur.splice(at, 1);
      applySelection(cur[cur.length - 1] || null, cur, gp, groups);
    } else {
      cur.push(uuid);
      applySelection(uuid, cur, gp, groups);
    }
  }, [applySelection, orderedSelectedGroups]);

  const setFace = useCallback((f) => {
    SESSION.face = f;
    setFaceState(f);
  }, []);
  const setTool = useCallback((t) => {
    SESSION.tool = t;
    toolRef.current = t;
    setToolState(t);
  }, []);
  const setMarqueeMode = useCallback((m) => {
    const v = m === 'lasso' ? 'lasso' : 'box';
    SESSION.marqueeMode = v;
    marqueeModeRef.current = v;
    setMarqueeModeState(v);
  }, []);
  const setMarqueeTarget = useCallback((t) => {
    const v = t === 'group' ? 'group' : 'cube';
    SESSION.marqueeTarget = v;
    marqueeTargetRef.current = v;
    setMarqueeTargetState(v);
  }, []);
  const setAxis = useCallback((a) => {
    const ax = ['x', 'y', 'z'].includes(a) ? a : 'y';
    SESSION.axis = ax;
    axisRef.current = ax;
    setAxisState(ax);
  }, []);
  const setActiveTex = useCallback((uuid) => {
    SESSION.activeTex = uuid;
    activeTexRef.current = uuid;
    setActiveTexState(uuid);
  }, []);
  const setDisplaySlot = useCallback((slot) => {
    const s = slot || '';
    const prev = displaySlotRef.current || '';
    if (!SESSION.displayRefs) SESSION.displayRefs = {};
    if (s) {
      /* 首次进入展示模式时记住编辑相机；切槽位时保持最初编辑相机不变 */
      if (!prev && !SESSION.editCam) SESSION.editCam = { ...camRef.current, target: (camRef.current.target || [8, 8, 8]).slice() };
      const ref = SESSION.displayRefs[s] && displaySceneRefs(s).includes(SESSION.displayRefs[s])
        ? SESSION.displayRefs[s] : defaultDisplayRef(s);
      SESSION.displayRefs[s] = ref;
      displayRefRef.current = ref;
      setDisplayRefState(ref);
      /* 对齐 Blockbench load* 的逐槽相机（GUI/第一人称锁定；切槽覆盖旧场景相机） */
      const scam = displayCameraFromScene(s);
      if (scam) {
        if (scam.firstpersonFov && canvasRef.current) {
          const rc = canvasRef.current.getBoundingClientRect();
          if (rc.width > 1 && rc.height > 1) scam.fov = optimalFirstpersonFov(rc.width / rc.height);
        }
        camRef.current = { ...camRef.current, ...scam, target: scam.target.slice() };
        SESSION.cam = { ...camRef.current, target: camRef.current.target.slice() };
      }
    } else if (prev) {
      if (SESSION.editCam) {
        camRef.current = { ...SESSION.editCam, target: (SESSION.editCam.target || [8, 8, 8]).slice() };
        SESSION.cam = { ...camRef.current, target: camRef.current.target.slice() };
      }
      SESSION.editCam = null;
      displayRefRef.current = '';
      setDisplayRefState('');
    }
    SESSION.displaySlot = s;
    displaySlotRef.current = s;
    setDisplaySlotState(s);
  }, []);
  const setDisplayRef = useCallback((id) => {
    const slot = displaySlotRef.current;
    if (!slot || !displaySceneRefs(slot).includes(id)) return;
    if (!SESSION.displayRefs) SESSION.displayRefs = {};
    SESSION.displayRefs[slot] = id;
    displayRefRef.current = id;
    setDisplayRefState(id);
  }, []);
  const setMirrorUV = useCallback((v) => {
    SESSION.mirrorUV = !!v;
    setMirrorUVState(!!v);
  }, []);

  /* 贴图加载完 → 触发重绘 */
  useEffect(() => {
    const fn = () => setTexTick((t) => t + 1);
    TEX_LISTENERS.add(fn);
    return () => TEX_LISTENERS.delete(fn);
  }, []);

  /* 当前选择对应的枢轴世界坐标（多选以主选立方体 / 组 origin 为准） */
  const currentPivotWorld = useCallback((d = docRef.current, list = selListRef.current, group = selGroupRef.current) => {
    const groups = orderedSelectedGroups(d, group);
    if (groups.length) return selectionPivotWorld(d, { groupUuids: groups });
    if (!list || !list.length) return null;
    const primary = selRef.current || list[0];
    const ordered = [primary, ...list.filter((u) => u !== primary)];
    return selectionPivotWorld(d, { cubeUuids: ordered });
  }, [orderedSelectedGroups]);

  /* 枢轴金点手柄：用 ref 直接改 left/top，不随相机拖拽触发 React 重渲染 */
  const updatePivotHandle = useCallback(() => {
    const el = pivotRef.current, c = canvasRef.current;
    if (!el || !c) return;
    const d = docRef.current;
    const list = selListRef.current;
    const group = selGroupRef.current;
    if (displaySlotRef.current || (!group && (!list || !list.length))) { el.style.display = 'none'; return; }
    const pivot = currentPivotWorld(d, list, group);
    if (!pivot) { el.style.display = 'none'; return; }
    const rect = c.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) { el.style.display = 'none'; return; }
    const info = modelCamera(camRef.current, rect.width / rect.height);
    const m = info.vp;
    const x = m[0] * pivot[0] + m[4] * pivot[1] + m[8] * pivot[2] + m[12];
    const y = m[1] * pivot[0] + m[5] * pivot[1] + m[9] * pivot[2] + m[13];
    const w = m[3] * pivot[0] + m[7] * pivot[1] + m[11] * pivot[2] + m[15] || 1;
    if (w <= 0) { el.style.display = 'none'; return; }
    const px = (x / w * 0.5 + 0.5) * rect.width;
    const py = (1 - (y / w * 0.5 + 0.5)) * rect.height;
    el.style.display = 'block';
    el.style.left = `${px.toFixed(1)}px`;
    el.style.top = `${py.toFixed(1)}px`;
  }, [currentPivotWorld]);

  /* 变换手柄 SVG：每帧反射枢轴、线性轴 / 旋转半弧 / 缩放平面 / 中心手柄 */
  const updateGizmoHandle = useCallback(() => {
    const svg = gizmoRef.current, c = canvasRef.current;
    if (!svg || !c) return;
    const toolNow = toolRef.current;
    const list = selListRef.current;
    const group = selGroupRef.current;
    const show = !displaySlotRef.current && ['move', 'rotate', 'scale'].includes(toolNow)
      && !(toolNow === 'scale' && group) && (!!group || !!(list && list.length));
    const hide = () => { svg.style.display = 'none'; gizmoGeomRef.current = null; };
    if (!show) { hide(); return; }
    const rect = c.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) { hide(); return; }
    const pivot = currentPivotWorld(docRef.current, list, group);
    if (!pivot) { hide(); return; }
    const info = modelCamera(camRef.current, rect.width / rect.height);
    const ps = projectPoint(info, pivot, rect.width, rect.height);
    if (!Number.isFinite(ps[0]) || !Number.isFinite(ps[1]) || (ps[2] || 0) <= 0) { hide(); return; }
    const px = ps[0], py = ps[1];
    const wpp = (camRef.current.ortho ? camRef.current.span
      : 2 * Math.tan((camRef.current.fov || 0.68) / 2) * camRef.current.dist) / Math.max(1, rect.height);
    const baseLen = 60 * wpp;
    svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
    svg.style.display = 'block';
    const geom = { px, py, pivot: pivot.slice(), worldBaseLen: baseLen, axes: {}, rings: {}, planes: {}, center: { px, py, size: 13 } };

    /* 线性轴（移动 / 缩放显示；旋转隐藏） */
    const linear = toolNow !== 'rotate';
    for (const ax of ['x', 'y', 'z']) {
      const g = svg.querySelector(`[data-axis="${ax}"]`);
      if (g) g.style.display = linear ? '' : 'none';
      if (!linear) continue;
      const vec = GIZMO_AXES[ax];
      const axisPoint = (len) => [pivot[0] + vec[0] * len, pivot[1] + vec[1] * len, pivot[2] + vec[2] * len];
      let worldLen = baseLen;
      let ep = projectPoint(info, axisPoint(worldLen), rect.width, rect.height);
      let dx = ep[0] - px, dy = ep[1] - py, len = Math.hypot(dx, dy);
      if (!Number.isFinite(len) || len < 18) {
        const k = Math.min(8, 18 / Math.max(0.5, Number.isFinite(len) ? len : 0.5));
        worldLen = baseLen * k;
        ep = projectPoint(info, axisPoint(worldLen), rect.width, rect.height);
        dx = ep[0] - px; dy = ep[1] - py; len = Math.hypot(dx, dy);
      }
      if (!Number.isFinite(len) || len < 0.5) continue;
      const ux = dx / len, uy = dy / len;
      const ex = ep[0], ey = ep[1];
      const negG = g?.querySelector('.gizmo-neg');
      if (negG) negG.style.display = toolNow === 'scale' ? 'inline' : 'none';
      const exN = px - ux * len, eyN = py - uy * len;
      if (g) {
        for (const el of [g.querySelector(':scope > .gizmo-line'), g.querySelector(':scope > .gizmo-hit')]) {
          if (!el) continue;
          el.setAttribute('x1', px.toFixed(1)); el.setAttribute('y1', py.toFixed(1));
          el.setAttribute('x2', ex.toFixed(1)); el.setAttribute('y2', ey.toFixed(1));
        }
        const head = g.querySelector(':scope > .gizmo-head');
        if (head) {
          const bx = ex - ux * 9, by = ey - uy * 9;
          const nx = -uy, ny = ux;
          head.setAttribute('points',
            `${ex.toFixed(1)},${ey.toFixed(1)} ${(bx + nx * 4.5).toFixed(1)},${(by + ny * 4.5).toFixed(1)} ${(bx - nx * 4.5).toFixed(1)},${(by - ny * 4.5).toFixed(1)}`);
        }
        const label = g.querySelector(':scope > .gizmo-label');
        if (label) {
          label.setAttribute('x', (ex + ux * 11).toFixed(1));
          label.setAttribute('y', (ey + uy * 11 + 3).toFixed(1));
        }
        if (negG) {
          for (const el of [negG.querySelector('.gizmo-line'), negG.querySelector('.gizmo-hit')]) {
            if (!el) continue;
            el.setAttribute('x1', px.toFixed(1)); el.setAttribute('y1', py.toFixed(1));
            el.setAttribute('x2', exN.toFixed(1)); el.setAttribute('y2', eyN.toFixed(1));
          }
          const nh = negG.querySelector('.gizmo-head');
          if (nh) {
            const bx = exN + ux * 9, by = eyN + uy * 9;
            const nx = -uy, ny = ux;
            nh.setAttribute('points',
              `${exN.toFixed(1)},${eyN.toFixed(1)} ${(bx + nx * 4.5).toFixed(1)},${(by + ny * 4.5).toFixed(1)} ${(bx - nx * 4.5).toFixed(1)},${(by - ny * 4.5).toFixed(1)}`);
          }
          const nl = negG.querySelector('.gizmo-label');
          if (nl) {
            nl.setAttribute('x', (exN - ux * 13).toFixed(1));
            nl.setAttribute('y', (eyN - uy * 13 + 3).toFixed(1));
          }
        }
      }
      geom.axes[ax] = {
        axis: ax, axisVec: vec, pivot: pivot.slice(), dir: [ux, uy], len,
        worldLen, worldPerPx: worldLen / Math.max(1, len), end: [ex, ey],
        neg: { end: [exN, eyN], dir: [-ux, -uy] },
      };
    }

    /* 旋转半圆弧（Blockbench CircleGeometry arc=0.5，朝相机一侧） */
    const rotating = toolNow === 'rotate';
    const ringRadius = baseLen * 0.98;
    for (const ax of ['x', 'y', 'z']) {
      const g = svg.querySelector(`[data-ring="${ax}"]`);
      if (g) g.style.display = rotating ? '' : 'none';
      if (!rotating) continue;
      const pr = projectRing(pivot, ax, ringRadius, info, rect.width, rect.height, { eye: info.eye, segments: 32 });
      if (!pr.front || pr.points.length < 2) { if (g) g.style.display = 'none'; continue; }
      const ptsStr = pr.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
      const line = g?.querySelector('.gizmo-ring-line');
      const hit = g?.querySelector('.gizmo-ring-hit');
      if (line) line.setAttribute('points', ptsStr);
      if (hit) hit.setAttribute('points', ptsStr);
      geom.rings[ax] = {
        axis: ax, axisVec: GIZMO_AXES[ax], pivot: pivot.slice(), basis: RING_BASIS[ax],
        radius: ringRadius, points: pr.points, mid: pr.points[Math.floor(pr.points.length / 2)],
      };
    }

    /* 旋转外圈 E：相机朝向平面整圆（Blockbench TransformGizmoRotate E 外圈自由旋转） */
    const eGroup = svg.querySelector('[data-ring="e"]');
    if (eGroup) eGroup.style.display = rotating ? '' : 'none';
    if (rotating) {
      const cb = cameraRingBasis(info.eye, info.target);
      const er = baseLen * 1.24;
      const ew = ringPointsBasis(pivot, cb.basis, er, { segments: 64 });
      const epts = [];
      let efront = true;
      for (const p of ew) {
        const q = projectPoint(info, p, rect.width, rect.height);
        if (!Number.isFinite(q[0]) || !Number.isFinite(q[1]) || !(q[2] > 0)) { efront = false; break; }
        epts.push([q[0], q[1]]);
      }
      if (efront && epts.length >= 2) {
        const epStr = epts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
        const eline = eGroup?.querySelector('.gizmo-ering-line');
        const ehit = eGroup?.querySelector('.gizmo-ering-hit');
        if (eline) eline.setAttribute('points', epStr);
        if (ehit) ehit.setAttribute('points', epStr);
        geom.rings.e = {
          axis: 'e', axisVec: cb.normal, pivot: pivot.slice(), basis: cb.basis,
          radius: er, points: epts, mid: epts[Math.floor(epts.length / 2)],
        };
      } else if (eGroup) eGroup.style.display = 'none';
    }

    /* 缩放平面手柄 XY / XZ / YZ（缩放工具显示） */
    const scaling = toolNow === 'scale';
    for (const key of Object.keys(SCALE_PLANES)) {
      const g = svg.querySelector(`[data-plane="${key}"]`);
      if (g) g.style.display = scaling ? '' : 'none';
      if (!scaling) continue;
      const spec = SCALE_PLANES[key];
      const va = GIZMO_AXES[spec.axes[0]], vb = GIZMO_AXES[spec.axes[1]];
      const off = baseLen * 0.46, half = baseLen * 0.125;
      const cw = [pivot[0] + (va[0] + vb[0]) * off, pivot[1] + (va[1] + vb[1]) * off, pivot[2] + (va[2] + vb[2]) * off];
      const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([sa, sb]) => [
        cw[0] + (va[0] * sa + vb[0] * sb) * half,
        cw[1] + (va[1] * sa + vb[1] * sb) * half,
        cw[2] + (va[2] * sa + vb[2] * sb) * half,
      ]);
      const pts = [];
      let front = true;
      for (const p of corners) {
        const q = projectPoint(info, p, rect.width, rect.height);
        if (!Number.isFinite(q[0]) || !Number.isFinite(q[1]) || !(q[2] > 0)) { front = false; break; }
        pts.push([q[0], q[1]]);
      }
      if (!front) { if (g) g.style.display = 'none'; continue; }
      const poly = g?.querySelector('.gizmo-plane-fill');
      if (poly) poly.setAttribute('points', pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
      const cs = projectPoint(info, cw, rect.width, rect.height);
      let dir = [pts[0][0] - cs[0], pts[0][1] - cs[1]];
      const dl = Math.hypot(dir[0], dir[1]);
      dir = dl > 1e-3 ? [dir[0] / dl, dir[1] / dl] : [1, 0];
      geom.planes[key] = {
        plane: key, axes: spec.axes, normal: GIZMO_AXES[spec.normal], center: cw,
        screen: [cs[0], cs[1]], points: pts, sumDir: dir,
      };
    }

    /* 中心手柄：移动=相机平面自由移，缩放=三轴等比（旋转隐藏） */
    const centerG = svg.querySelector('.gizmo-center');
    if (centerG) {
      centerG.style.display = rotating ? 'none' : '';
      const size = toolNow === 'scale' ? 13 : 12;
      const box = centerG.querySelector('.gizmo-center-box');
      if (box) {
        box.setAttribute('x', (px - size / 2).toFixed(1));
        box.setAttribute('y', (py - size / 2).toFixed(1));
        box.setAttribute('width', String(size));
        box.setAttribute('height', String(size));
      }
      const hit = centerG.querySelector('.gizmo-center-hit');
      if (hit) {
        hit.setAttribute('x', (px - 10).toFixed(1));
        hit.setAttribute('y', (py - 10).toFixed(1));
        hit.setAttribute('width', '20');
        hit.setAttribute('height', '20');
      }
    }
    gizmoGeomRef.current = geom;
  }, [currentPivotWorld]);

  const drawFrame = useCallback(() => {
    const r = rendRef.current, c = canvasRef.current;
    if (!r || !c) return;
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    const w = Math.max(1, Math.round(c.clientWidth * dpr));
    const h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.clientWidth === 0 || c.clientHeight === 0) return;
    const slot = displaySlotRef.current;
    let scene = null;
    if (slot) {
      const refId = displayRefRef.current || defaultDisplayRef(slot);
      scene = getDisplayScene(slot, refId);
    }
    /* 第一人称：Blockbench getOptimalFocalLength(aspect) 随画布宽高比换算垂直 FOV（默认焦距 45） */
    if (slot && slot.startsWith('firstperson')) {
      const fov = optimalFirstpersonFov(c.clientWidth / Math.max(1, c.clientHeight));
      if (Math.abs((camRef.current.fov ?? 0) - fov) > 1e-4) {
        camRef.current = { ...camRef.current, fov };
        SESSION.cam = { ...camRef.current, target: camRef.current.target?.slice?.() || camRef.current.target };
      }
    }
    const dispNow = slot ? getDisplaySlot(docRef.current, slot) : null;
    const flipWinding = !!dispNow && (dispNow.scale[0] * dispNow.scale[1] * dispNow.scale[2] < 0);
    const info = r.draw({ width: w, height: h, cam: camRef.current, clip: scene?.clip || null, flipWinding });
    /* GUI 16×16 裁切框 overlay：按实际投影定位（正交固定，窗口缩放也跟着走） */
    const cropEl = guiCropRef.current;
    if (cropEl) {
      if (scene && scene.clip) {
        const [x0, y0, x1, y1] = scene.clip;
        const p0 = projectPoint(info, [x0, y0, 0], c.clientWidth, c.clientHeight);
        const p1 = projectPoint(info, [x1, y1, 0], c.clientWidth, c.clientHeight);
        const left = Math.min(p0[0], p1[0]);
        const top = Math.min(p0[1], p1[1]);
        cropEl.style.display = 'block';
        cropEl.style.left = `${left.toFixed(1)}px`;
        cropEl.style.top = `${top.toFixed(1)}px`;
        cropEl.style.width = `${Math.abs(p1[0] - p0[0]).toFixed(1)}px`;
        cropEl.style.height = `${Math.abs(p1[1] - p0[1]).toFixed(1)}px`;
      } else {
        cropEl.style.display = 'none';
      }
    }
    updatePivotHandle();
    updateGizmoHandle();
  }, [updatePivotHandle, updateGizmoHandle]);

  const rebuild = useCallback(() => {
    const r = rendRef.current;
    if (!r) return;
    const d = docRef.current;
    const slot = displaySlotRef.current;
    const list = selListRef.current;
    const group = selGroupRef.current;
    const mesh = slot
      ? displayPreviewMesh(d, slot).mesh
      : buildModelMeshCached(d, {});
    r.setMesh(mesh, imageMapFor(d, animTimeRef.current));
    if (slot) {
      const preview = displayPreviewMesh(d, slot);
      const ref = preview.scene ? buildDisplayReference(preview.scene.refId, slot) : null;
      for (const t of refTextureList(ref)) ensureRefImage(t.key, t.path);
      r.setReference(ref?.mesh || null, refImageMap(ref));
    } else {
      r.setReference(null, null);
    }
    /* display 模式只读预览：不画选中线框（Blockbench 展示模式同样无编辑手柄） */
    let outlineIds = [];
    if (!slot) {
      const groups = orderedSelectedGroups(d, group);
      const ids = new Set();
      for (const g of groups) for (const u of subtreeCubeUuids(d, g)) ids.add(u);
      for (const u of list || []) ids.add(u);
      outlineIds = Array.from(ids);
    }
    r.setLines(slot || !outlineIds.length ? null : cubesOutline(d, outlineIds));
    drawFrame();
  }, [drawFrame, orderedSelectedGroups]);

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

  /* doc / 选中 / 贴图加载 / 展示槽位 → 重建网格与线框 */
  useEffect(() => {
    rebuild();
  }, [doc, sel, selList, selGroup, selGroups, texTick, displaySlot, displayRef, rebuild]);

  /* 工具 / 轴切换 → 刷新枢轴与三轴手柄显示 */
  useEffect(() => {
    drawFrame();
  }, [tool, axis, drawFrame]);

  /* 贴图帧动画：存在多帧贴图且未暂停时 ~30fps 推进时间并重建（只重绘贴图层，不触发 React setState） */
  const hasAnim = useMemo(() => hasAnimatedTextures(doc), [doc]);
  useEffect(() => {
    if (!hasAnim || animPaused) return undefined;
    animBaseRef.current = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let raf = 0;
    let last = 0;
    const loop = (ts) => {
      const now = ts || (typeof performance !== 'undefined' ? performance.now() : Date.now());
      animTimeRef.current = animOffsetRef.current + (now - animBaseRef.current) / 1000;
      if (now - last >= 28) { last = now; rebuild(); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [hasAnim, animPaused, rebuild]);


  /* 选中失效兜底：删除/撤销后把悬空的 cube / 组 uuid 摘掉 */
  useEffect(() => {
    const curList = selListRef.current || [];
    const curGroups = selGroupsRef.current || [];
    const valid = curList.filter((u) => findCube(doc, u));
    const validGroups = curGroups.filter((u) => findGroup(doc, u));
    const primaryGone = selGroupRef.current && !validGroups.includes(selGroupRef.current);
    if (valid.length !== curList.length || validGroups.length !== curGroups.length || primaryGone) {
      if (validGroups.length || valid.length) {
        const gp = validGroups.length
          ? (validGroups.includes(selGroupRef.current) ? selGroupRef.current : validGroups[validGroups.length - 1])
          : null;
        const cp = valid.length
          ? (valid.includes(selRef.current) ? selRef.current : valid[valid.length - 1])
          : null;
        applySelection(cp, valid, gp, validGroups);
      } else if (selRef.current || selGroupRef.current || curList.length || curGroups.length) {
        applySelection(null, [], null, null);
      }
    }
    if (!doc.textures.length && activeTex) setActiveTex(null);
    else if (activeTex && !findTexture(doc, activeTex)) setActiveTex(doc.textures[0]?.uuid || null);
  }, [doc, activeTex, applySelection, setActiveTex]);

  const stats = useMemo(() => modelStats(doc), [doc]);
  const cubeEntries = useMemo(() => outlinerCubes(doc), [doc]);
  const allRows = useMemo(() => outlinerRows(doc), [doc]);
  const treeRows = useMemo(() => visibleOutlinerRows(allRows), [allRows]);
  const groupCount = useMemo(() => allRows.filter((r) => r.type === 'group').length, [allRows]);
  const selGroupRow = selGroup ? (allRows.find((r) => r.uuid === selGroup) || null) : null;
  const selGroupRows = useMemo(() => selGroups.map((u) => allRows.find((r) => r.uuid === u)).filter(Boolean), [selGroups, allRows]);
  const selCube = sel ? findCube(doc, sel) : null;
  const selFace = selCube ? selCube.faces[face] : null;
  const activeTexture = activeTex ? findTexture(doc, activeTex) : null;
  const activeTexInfo = activeTexture ? textureFrameInfo(activeTexture, doc.resolution) : null;
  const selFaceTex = selFace?.texture ? findTexture(doc, selFace.texture) : null;
  const selUvW = Number(selFaceTex?.uv_width) || Number(doc.resolution?.width) || 16;
  const selUvH = Number(selFaceTex?.uv_height) || Number(doc.resolution?.height) || 16;
  const selUvNorm = selFace ? normalizeUVRect(selFace.uv) : null;
  const selUvBox = selUvNorm ? {
    left: `${clamp(selUvNorm.minU, 0, selUvW) / selUvW * 100}%`,
    top: `${clamp(selUvNorm.minV, 0, selUvH) / selUvH * 100}%`,
    width: `${Math.max(0, clamp(selUvNorm.maxU, 0, selUvW) - clamp(selUvNorm.minU, 0, selUvW)) / selUvW * 100}%`,
    height: `${Math.max(0, clamp(selUvNorm.maxV, 0, selUvH) - clamp(selUvNorm.minV, 0, selUvH)) / selUvH * 100}%`,
  } : null;
  const activeTimeline = activeTexture && activeTexInfo && activeTexInfo.frameCount > 1 ? animationTimeline(activeTexture, doc.resolution) : null;
  const dispSlot = displaySlot ? getDisplaySlot(doc, displaySlot) : null;
  const dispScene = displaySlot ? getDisplayScene(displaySlot, displayRef) : null;
  const guiOverlay = dispScene?.overlay || null;

  /* B7 帧时间条：只在当前贴图已加载且为多帧时更新时间轴指针；播放中 50ms 采样，暂停时随 seek 更新。 */
  const activeTexKey = `${activeTexture?.uuid || ''}|${activeTexture?.source?.length || 0}|${activeTexInfo?.frameCount || 0}|${activeTexture?.frame_time || 1}|${activeTexture?.frame_order_type || ''}|${activeTexture?.frame_order || ''}|${activeTexture?.frame_interpolate ? 1 : 0}|${doc.resolution?.width || 16}:${doc.resolution?.height || 16}`;
  useEffect(() => {
    if (!activeTexture || !activeTexInfo || activeTexInfo.frameCount <= 1) return undefined;
    const upd = () => {
      const st = frameStepAtTime(activeTexture, animTimeRef.current, doc.resolution);
      setAnimView((prev) => (
        prev.stepIndex === st.stepIndex && prev.frame === st.frame && prev.localTicks === st.localTicks
        && Math.abs(prev.ratio - st.ratio) < 0.002 && prev.stepTicks === st.stepTicks
          ? prev
          : { stepIndex: st.stepIndex, frame: st.frame, ratio: st.ratio, localTicks: st.localTicks, stepTicks: st.stepTicks }
      ));
    };
    upd();
    if (animPaused) return undefined;
    const id = setInterval(upd, 50);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTexKey, animPaused]);

  const seekAnimRatio = useCallback((ratio) => {
    const u = activeTexRef.current;
    const d = docRef.current;
    const tex = u ? findTexture(d, u) : null;
    if (!tex) return null;
    const info = textureFrameInfo(tex, d.resolution);
    if (info.frameCount <= 1) return null;
    const t = animTimeForRatio(tex, ratio, d.resolution);
    animPausedRef.current = true;
    setAnimPausedState(true);
    animOffsetRef.current = t;
    animTimeRef.current = t;
    animBaseRef.current = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const st = frameStepAtTime(tex, t, d.resolution);
    setAnimView({ stepIndex: st.stepIndex, frame: st.frame, ratio: st.ratio, localTicks: st.localTicks, stepTicks: st.stepTicks });
    rebuild();
    return { time: t, stepIndex: st.stepIndex, frame: st.frame, ratio: st.ratio };
  }, [rebuild]);

  const seekAnimFromEvent = (e) => {
    const el = animBarRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    seekAnimRatio(clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 0.9999));
  };
  const animBarDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const el = animBarRef.current;
    if (!el || !activeTexture || !activeTexInfo || activeTexInfo.frameCount <= 1) return;
    try { el.setPointerCapture(e.pointerId); } catch { /* noop */ }
    animDragRef.current = { pointerId: e.pointerId };
    seekAnimFromEvent(e);
  };
  const animBarMove = (e) => { if (animDragRef.current) seekAnimFromEvent(e); };
  const animBarUp = (e) => {
    if (!animDragRef.current) return;
    animDragRef.current = null;
    try { animBarRef.current?.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  };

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
    const slot = displaySlotRef.current;
    if (slot) {
      /* 展示模式：回到 Blockbench 该槽位场景相机（GUI/第一人称仍锁定） */
      const scam = displayCameraFromScene(slot);
      if (scam) {
        camRef.current = { ...camRef.current, ...scam, target: scam.target.slice() };
        SESSION.cam = { ...camRef.current, target: camRef.current.target.slice() };
        drawFrame();
      }
      return;
    }
    const b = modelBounds(docRef.current, {});
    const c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
    const rad = Math.max(4, Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2);
    focusOn(c, rad);
  }, [focusOn, drawFrame]);

  /* ── 视口指针 ── */
  const ptrInfo = (e) => {
    const c = canvasRef.current;
    const rect = c.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    const info = modelCamera(camRef.current, rect.width / rect.height);
    return { nx, ny, rect, info, ray: cameraRay(info, nx, ny) };
  };

  const pushUndoDoc = useCallback((prev) => {
    if (!prev) return;
    undoRef.current.push(prev);
    if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
    redoRef.current = [];
    coalesceRef.current = { key: '', t: 0 };
    syncHist();
  }, [syncHist]);

  const finishDrag = useCallback((d) => {
    if (!d) return;
    if (d.mode === 'orbit') {
      if (!d.moved && d.clickHit === null) setSel(null);
      return;
    }
    if ((d.mode === 'move' || d.mode === 'rotate' || d.mode === 'scale' || d.mode === 'pivot') && d.moved) {
      if (docRef.current !== d.startDoc) pushUndoDoc(d.startDoc);
    }
  }, [pushUndoDoc, setSel]);

  /* 枢轴拖拽：在过枢轴、垂直于相机视线的平面里求交点，世界 delta 交给 moveSelectionPivot */
  const beginPivotDrag = (e, selSpec, startDoc) => {
    const c = canvasRef.current;
    if (!c) return null;
    const rect = c.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const pivot = selectionPivotWorld(startDoc, selSpec);
    if (!pivot) return null;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    const info = modelCamera(camRef.current, rect.width / rect.height);
    const ray = cameraRay(info, nx, ny);
    const normal = vnorm(vsub(info.eye, info.target));
    const denom = vdot(normal, ray.d);
    if (Math.abs(denom) < 1e-6) return null;
    const t = vdot(normal, vsub(pivot, ray.o)) / denom;
    if (!Number.isFinite(t) || t <= 0) return null;
    return {
      mode: 'pivot', startDoc, startSel: selSpec, pivot0: pivot, normal,
      p0: [ray.o[0] + ray.d[0] * t, ray.o[1] + ray.d[1] * t, ray.o[2] + ray.d[2] * t],
      x: e.clientX, y: e.clientY, moved: false,
    };
  };

  const movePivotDrag = (d, e) => {
    if (!d || d.mode !== 'pivot') return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 2) return;
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    const info = modelCamera(camRef.current, rect.width / rect.height);
    const ray = cameraRay(info, nx, ny);
    const denom = vdot(d.normal, ray.d);
    if (Math.abs(denom) < 1e-6) return;
    const t = vdot(d.normal, vsub(d.pivot0, ray.o)) / denom;
    if (!Number.isFinite(t)) return;
    const p = [ray.o[0] + ray.d[0] * t, ray.o[1] + ray.d[1] * t, ray.o[2] + ray.d[2] * t];
    let delta = [round3(p[0] - d.p0[0]), round3(p[1] - d.p0[1]), round3(p[2] - d.p0[2])];
    /* B5-2：靠近可见立方体角点时吸附到角点；按住 Alt 临时关闭吸附 */
    if (!e.altKey) {
      const snap = snapPointNear(docRef.current, info, rect.width, rect.height, p, 10);
      if (snap) delta = [round3(snap.point[0] - d.pivot0[0]), round3(snap.point[1] - d.pivot0[1]), round3(snap.point[2] - d.pivot0[2])];
    }
    const next = moveSelectionPivot(d.startDoc, d.startSel, delta);
    d.moved = true;
    coalesceRef.current = { key: '', t: 0 };
    applyDoc(next, { snapshot: false });
  };

  const onPivotDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (displaySlotRef.current) return;
    const spec = currentSelSpec();
    if (!spec.groupUuids.length && !spec.cubeUuids.length) return;
    const drag = beginPivotDrag(e, spec, docRef.current);
    if (!drag) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 无指针捕获也能用 */ }
    dragRef.current = drag;
  };
  const onPivotMove = (e) => {
    const d = dragRef.current;
    if (!d || d.mode !== 'pivot') return;
    e.preventDefault();
    movePivotDrag(d, e);
  };
  const onPivotUp = (e) => {
    const d = dragRef.current;
    if (!d || d.mode !== 'pivot') return;
    e.preventDefault();
    dragRef.current = null;
    finishDrag(d);
  };

  /* ── B5-2/B5-4：手柄拖拽 ── */
  const pointerRayFor = (e) => {
    const c = canvasRef.current;
    if (!c) return null;
    const rect = c.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    const info = modelCamera(camRef.current, rect.width / rect.height);
    return { info, rect, ray: cameraRay(info, nx, ny) };
  };
  const currentSelSpec = () => {
    const groups = orderedSelectedGroups();
    const list = selListRef.current.slice();
    let cubes = [];
    if (list.length) {
      const primary = selRef.current && list.includes(selRef.current) ? selRef.current : list[0];
      cubes = [primary, ...list.filter((u) => u !== primary)];
    }
    return { groupUuids: groups, cubeUuids: cubes };
  };
  const captureGizmoPointer = (e) => {
    try { gizmoRef.current?.setPointerCapture(e.pointerId); } catch { /* 无指针捕获也能用 */ }
  };

  /* 线性三轴：移动 / 缩放沿点击的轴 */
  const onGizmoDown = (e, ax, sign = 1) => {
    if (e.button !== 0 || displaySlotRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const g = gizmoGeomRef.current?.axes?.[ax];
    if (!g) return;
    const spec = currentSelSpec();
    if (!spec.groupUuids.length && !spec.cubeUuids.length) return;
    setAxis(ax);
    captureGizmoPointer(e);
    const dir = sign < 0 ? [-g.dir[0], -g.dir[1]] : g.dir;
    dragRef.current = {
      mode: toolRef.current, viaAxis: true, sign, axis: ax, axisVec: g.axisVec, screenDir: dir,
      worldPerPx: g.worldPerPx, startDoc: docRef.current, startSel: spec,
      x: e.clientX, y: e.clientY, moved: false,
    };
  };

  /* 旋转半圆弧：射线与旋转平面求交，累计绕轴角度（右手系） */
  const onRingDown = (e, ax) => {
    if (e.button !== 0 || displaySlotRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const g = gizmoGeomRef.current?.rings?.[ax];
    if (!g) return;
    const spec = currentSelSpec();
    if (!spec.groupUuids.length && !spec.cubeUuids.length) return;
    const pr = pointerRayFor(e);
    if (!pr) return;
    const angle = ringAngleFromRayBasis(pr.ray, g.pivot, g.basis, g.axisVec);
    if (angle === null) return;
    if (ax !== 'e') setAxis(ax);
    captureGizmoPointer(e);
    dragRef.current = {
      mode: 'rotate', viaRing: true, axis: ax, axisVec: g.axisVec, pivot: g.pivot,
      basis: g.basis, normal: g.axisVec,
      startDoc: docRef.current, startSel: spec, startAngle: angle, prevAngle: angle, totalAngle: 0,
      x: e.clientX, y: e.clientY, moved: false,
    };
  };

  /* 缩放平面手柄 XY / XZ / YZ：射线与该平面求交，世界位移沿两轴换算缩放因子 */
  const onPlaneDown = (e, key) => {
    if (e.button !== 0 || displaySlotRef.current || toolRef.current !== 'scale') return;
    e.preventDefault();
    e.stopPropagation();
    const ge = gizmoGeomRef.current;
    const g = ge?.planes?.[key];
    if (!g) return;
    const spec = currentSelSpec();
    if (!spec.groupUuids.length && !spec.cubeUuids.length) return;
    const pr = pointerRayFor(e);
    if (!pr) return;
    const hit = intersectRayPlane(pr.ray, g.center, g.normal);
    if (!hit) return;
    captureGizmoPointer(e);
    dragRef.current = {
      mode: 'scale', viaPlane: true, plane: key, planeNormal: g.normal, axes: g.axes,
      worldBaseLen: ge.worldBaseLen, startDoc: docRef.current, startSel: spec, hit0: hit,
      x: e.clientX, y: e.clientY, moved: false,
    };
  };

  /* 中心手柄：移动=相机朝向平面自由平移；缩放=三轴等比 */
  const onCenterDown = (e) => {
    if (e.button !== 0 || displaySlotRef.current) return;
    const mode = toolRef.current;
    if (mode !== 'move' && mode !== 'scale') return;
    e.preventDefault();
    e.stopPropagation();
    const g = gizmoGeomRef.current;
    if (!g?.pivot) return;
    const spec = currentSelSpec();
    if (!spec.groupUuids.length && !spec.cubeUuids.length) return;
    const base = { startDoc: docRef.current, startSel: spec, x: e.clientX, y: e.clientY, moved: false, viaCenter: true };
    if (mode === 'move') {
      const pr = pointerRayFor(e);
      if (!pr) return;
      const normal = vnorm(vsub(pr.info.eye, pr.info.target));
      const hit = intersectRayPlane(pr.ray, g.pivot, normal);
      if (!hit) return;
      dragRef.current = { ...base, mode: 'move', planeNormal: normal, pivot0: g.pivot.slice(), p0: hit };
    } else {
      dragRef.current = { ...base, mode: 'scale' };
    }
    captureGizmoPointer(e);
  };

  const onGizmoMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.viaAxis) {
      e.preventDefault();
      const along = (e.clientX - d.x) * d.screenDir[0] + (e.clientY - d.y) * d.screenDir[1];
      if (!d.moved && Math.abs(along) < 2) return;
      d.moved = true;
      let next = null;
      if (d.mode === 'move') {
        let dist = along * d.worldPerPx;
        if (e.shiftKey) dist = Math.round(dist);
        if (!Number.isFinite(dist) || Math.abs(dist) < 1e-5) return;
        const delta = [round3(d.axisVec[0] * dist), round3(d.axisVec[1] * dist), round3(d.axisVec[2] * dist)];
        next = translateSelection(d.startDoc, d.startSel, delta);
      } else if (d.mode === 'rotate') {
        let deg = along * 0.5;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        if (!Number.isFinite(deg) || Math.abs(deg) < 1e-5) return;
        next = rotateSelection(d.startDoc, d.startSel, d.axis, round3(deg));
      } else if (d.mode === 'scale') {
        let f = 1 + along / 120;
        if (e.shiftKey) f = Math.round(f * 10) / 10;
        f = Math.max(0.05, f);
        if (!Number.isFinite(f) || f === 1) return;
        next = scaleSelection(d.startDoc, d.startSel, d.axis, f);
      } else return;
      coalesceRef.current = { key: '', t: 0 };
      applyDoc(next, { snapshot: false });
      return;
    }
    if (d.viaRing) {
      e.preventDefault();
      const mdx = e.clientX - d.x, mdy = e.clientY - d.y;
      if (!d.moved && Math.hypot(mdx, mdy) < 2) return;
      const pr = pointerRayFor(e);
      if (!pr) return;
      const ang = ringAngleFromRayBasis(pr.ray, d.pivot, d.basis, d.normal);
      if (ang === null) return;
      d.totalAngle += wrapAngle(ang - d.prevAngle);
      d.prevAngle = ang;
      d.moved = true;
      let deg = d.totalAngle * 180 / Math.PI;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      if (!Number.isFinite(deg) || Math.abs(deg) < 1e-5) return;
      const next = d.axis === 'e'
        ? rotateSelectionAroundAxis(d.startDoc, d.startSel, d.normal, round3(deg))
        : rotateSelection(d.startDoc, d.startSel, d.axis, round3(deg));
      coalesceRef.current = { key: '', t: 0 };
      applyDoc(next, { snapshot: false });
      return;
    }
    if (d.viaPlane) {
      e.preventDefault();
      const mdx = e.clientX - d.x, mdy = e.clientY - d.y;
      if (!d.moved && Math.hypot(mdx, mdy) < 2) return;
      const pr = pointerRayFor(e);
      if (!pr) return;
      const hit = intersectRayPlane(pr.ray, d.hit0, d.planeNormal);
      if (!hit) return;
      const delta = [hit[0] - d.hit0[0], hit[1] - d.hit0[1], hit[2] - d.hit0[2]];
      const factors = scaleFactorsForPlane(delta, d.axes, d.worldBaseLen);
      if (e.shiftKey) for (const a of d.axes) {
        if (factors[a] !== undefined) factors[a] = Math.max(0.05, Math.round(factors[a] * 10) / 10);
      }
      if (d.axes.every((a) => Math.abs((factors[a] ?? 1) - 1) < 1e-5)) return;
      d.moved = true;
      const next = scaleSelectionAxes(d.startDoc, d.startSel, factors);
      coalesceRef.current = { key: '', t: 0 };
      applyDoc(next, { snapshot: false });
      return;
    }
    if (d.viaCenter) {
      e.preventDefault();
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 2) return;
      if (d.mode === 'scale') {
        d.moved = true;
        let f = centerScaleFactor(dx, dy);
        if (e.shiftKey) f = Math.round(f * 10) / 10;
        f = Math.max(0.05, f);
        if (!Number.isFinite(f) || f === 1) return;
        const next = scaleSelectionAxes(d.startDoc, d.startSel, [f, f, f]);
        coalesceRef.current = { key: '', t: 0 };
        applyDoc(next, { snapshot: false });
      } else if (d.mode === 'move') {
        const pr = pointerRayFor(e);
        if (!pr) return;
        const hit = intersectRayPlane(pr.ray, d.pivot0, d.planeNormal);
        if (!hit) return;
        let delta = [round3(hit[0] - d.p0[0]), round3(hit[1] - d.p0[1]), round3(hit[2] - d.p0[2])];
        if (e.shiftKey) delta = delta.map((v) => Math.round(v));
        if (!delta.some((v) => Math.abs(v) > 1e-5)) return;
        d.moved = true;
        const next = translateSelection(d.startDoc, d.startSel, delta);
        coalesceRef.current = { key: '', t: 0 };
        applyDoc(next, { snapshot: false });
      }
    }
  };

  const onGizmoUp = (e) => {
    const d = dragRef.current;
    if (!d || !(d.viaAxis || d.viaRing || d.viaPlane || d.viaCenter)) return;
    e.preventDefault();
    try { gizmoRef.current?.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    dragRef.current = null;
    finishDrag(d);
  };

  const hideMarquee = () => {
    const el = marqueeRef.current;
    if (el) { el.style.display = 'none'; el.style.width = '0px'; el.style.height = '0px'; delete el.dataset.selmode; delete el.dataset.target; }
    const svg = lassoRef.current, poly = lassoPathRef.current;
    if (poly) { poly.setAttribute('points', ''); delete poly.dataset.selmode; delete poly.dataset.target; }
    if (svg) svg.style.display = 'none';
  };

  const onPointerDown = (e) => {
    const c = canvasRef.current;
    if (!c) return;
    e.preventDefault();
    try { c.setPointerCapture(e.pointerId); } catch { /* 无指针捕获也能用 */ }
    const { ray } = ptrInfo(e);
    const inDisplay = !!displaySlotRef.current;
    const dispLocked = inDisplay && isDisplayCameraLocked(displaySlotRef.current);
    const hit = inDisplay ? null : rayCubes(docRef.current, ray);
    const camStart = { ...camRef.current };

    const altMarquee = e.button === 0 && e.altKey && (e.ctrlKey || e.metaKey)
      && toolRef.current === 'select' && !inDisplay && !hit;
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey && !altMarquee)) {
      if (dispLocked) return;
      dragRef.current = { mode: e.shiftKey ? 'pan' : 'orbit', x: e.clientX, y: e.clientY, camStart, moved: false, clickHit: undefined };
      return;
    }
    if (e.button !== 0) return;
    /* 展示模式：左键只做轨道旋转，不拾取、不移动；GUI 正交 / 第一人称相机按 Blockbench 锁定 */
    if (inDisplay) {
      if (dispLocked) return;
      dragRef.current = { mode: e.shiftKey ? 'pan' : 'orbit', x: e.clientX, y: e.clientY, camStart, moved: false, clickHit: undefined };
      return;
    }

    const tcur = toolRef.current;
    const modToggle = e.shiftKey || e.ctrlKey || e.metaKey;
    if (hit) {
      if (hit.face) setFace(hit.face);
      if (tcur === 'select') {
        if (modToggle) toggleCubeSelection(hit.uuid, true);
        else applySelection(hit.uuid, [hit.uuid], null);
        dragRef.current = { mode: 'orbit', x: e.clientX, y: e.clientY, camStart, moved: false, clickHit: hit };
        return;
      }
      /* 变换工具：点在已选组内 / 已选立方体上保持混合选择，否则切到被点立方体 */
      let activeCubes = selListRef.current.slice();
      let selectedGroups = orderedSelectedGroups();
      const inSelGroup = selectedGroups.some((g) => nodeInsideGroup(docRef.current, hit.uuid, g));
      if (!inSelGroup && !activeCubes.includes(hit.uuid)) {
        applySelection(hit.uuid, [hit.uuid], null, null);
        activeCubes = [hit.uuid];
        selectedGroups = [];
      }
      const selSpec = { groupUuids: selectedGroups, cubeUuids: activeCubes };
      if (tcur === 'move') {
        const y0 = hit.point[1];
        dragRef.current = {
          mode: 'move', startDoc: docRef.current, startSel: selSpec, x: e.clientX, y: e.clientY, moved: false,
          y0, p0: hitPlaneY(ray, y0),
        };
        return;
      }
      if (tcur === 'rotate') {
        dragRef.current = { mode: 'rotate', startDoc: docRef.current, startSel: selSpec, x: e.clientX, y: e.clientY, startX: e.clientX, moved: false };
        return;
      }
      if (tcur === 'scale') {
        dragRef.current = { mode: 'scale', startDoc: docRef.current, startSel: selSpec, x: e.clientX, y: e.clientY, startX: e.clientX, moved: false };
        return;
      }
      if (tcur === 'pivot') {
        const pd = beginPivotDrag(e, selSpec, docRef.current);
        if (pd) { dragRef.current = pd; return; }
      }
      dragRef.current = { mode: 'orbit', x: e.clientX, y: e.clientY, camStart, moved: false, clickHit: hit };
      return;
    }
    /* 空白：Ctrl/Cmd + 拖拽在 select 工具下框选/套索（+Shift 加选 / +Alt 减选）；其余左键旋转相机，单击取消选择 */
    if (tcur === 'select' && (e.ctrlKey || e.metaKey)) {
      const r = c.getBoundingClientRect();
      const target = marqueeTargetRef.current === 'group' ? 'group' : 'cube';
      const startCubes = selListRef.current.slice();
      const startGroups = orderedSelectedGroups();
      dragRef.current = {
        mode: 'marquee', kind: marqueeModeRef.current === 'lasso' ? 'lasso' : 'box',
        selMode: e.altKey ? 'subtract' : e.shiftKey ? 'add' : 'replace',
        target,
        startSel: target === 'group' ? startGroups : startCubes,
        startCubes, startGroups,
        startCubePrimary: selRef.current || null,
        startGroupPrimary: selGroupRef.current || null,
        x: e.clientX, y: e.clientY, canvasRect: r,
        points: [[e.clientX - r.left, e.clientY - r.top]], moved: false,
      };
      return;
    }
    dragRef.current = { mode: 'orbit', x: e.clientX, y: e.clientY, camStart, moved: false, clickHit: null };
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
    if (d.mode === 'marquee') {
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      const r = d.canvasRect;
      if (d.kind === 'lasso') {
        const px = e.clientX - r.left, py = e.clientY - r.top;
        const pts = d.points;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(px - last[0], py - last[1]) >= 2) pts.push([px, py]);
        const svg = lassoRef.current, poly = lassoPathRef.current;
        if (svg && poly) {
          svg.style.display = 'block';
          poly.setAttribute('points', pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
          poly.dataset.selmode = d.selMode;
          poly.dataset.target = d.target;
        }
        return;
      }
      const el = marqueeRef.current;
      if (el) {
        el.style.display = 'block';
        el.style.left = `${Math.min(d.x, e.clientX) - r.left}px`;
        el.style.top = `${Math.min(d.y, e.clientY) - r.top}px`;
        el.style.width = `${Math.abs(e.clientX - d.x)}px`;
        el.style.height = `${Math.abs(e.clientY - d.y)}px`;
        el.dataset.selmode = d.selMode;
        el.dataset.target = d.target;
      }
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
      const next = translateSelection(d.startDoc, d.startSel, delta.map(round3));
      coalesceRef.current = { key: '', t: 0 };
      applyDoc(next, { snapshot: false });
      return;
    }
    if (d.mode === 'rotate') {
      if (!d.moved && Math.abs(dx) < 2) return;
      d.moved = true;
      let deg = (e.clientX - d.startX) * 0.5;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      if (!Number.isFinite(deg) || deg === 0) return;
      const next = rotateSelection(d.startDoc, d.startSel, axisRef.current, round3(deg));
      coalesceRef.current = { key: '', t: 0 };
      applyDoc(next, { snapshot: false });
      return;
    }
    if (d.mode === 'scale') {
      if (!d.moved && Math.abs(dx) < 2) return;
      d.moved = true;
      let f = 1 + (e.clientX - d.startX) / 120;
      if (e.shiftKey) f = Math.round(f * 10) / 10;
      f = Math.max(0.05, f);
      if (f === 1) return;
      const next = scaleSelection(d.startDoc, d.startSel, axisRef.current, f);
      coalesceRef.current = { key: '', t: 0 };
      applyDoc(next, { snapshot: false });
      return;
    }
    if (d.mode === 'pivot') {
      movePivotDrag(d, e);
    }
  };

  const onPointerUp = (e) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (d.mode === 'marquee') {
      hideMarquee();
      if (!d.moved || !e) return;
      const r = d.canvasRect;
      const info = modelCamera(camRef.current, r.width / Math.max(1, r.height));
      let cubeHits = [];
      if (d.kind === 'lasso') {
        const pts = d.points.slice();
        const end = [e.clientX - r.left, e.clientY - r.top];
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(end[0] - last[0], end[1] - last[1]) >= 1) pts.push(end);
        cubeHits = lassoSelectCubes(docRef.current, info, r.width, r.height, pts);
      } else {
        cubeHits = marqueeSelectCubes(docRef.current, info, r.width, r.height, {
          x0: d.x - r.left, y0: d.y - r.top, x1: e.clientX - r.left, y1: e.clientY - r.top,
        });
      }
      const hits = d.target === 'group' ? groupUuidsForCubes(docRef.current, cubeHits) : cubeHits;
      const replace = d.selMode === 'replace';
      if (d.target === 'group') {
        const mergedGroups = combineSelection(d.startGroups, hits, d.selMode);
        let gp = mergedGroups[mergedGroups.length - 1] || null;
        if (d.selMode === 'add' && hits.length) gp = hits[hits.length - 1];
        else if (d.selMode === 'subtract' && d.startGroupPrimary && mergedGroups.includes(d.startGroupPrimary)) gp = d.startGroupPrimary;
        const cubes = replace ? [] : (d.startCubes || []);
        const cp = cubes.length ? (d.startCubePrimary && cubes.includes(d.startCubePrimary) ? d.startCubePrimary : cubes[cubes.length - 1]) : null;
        if (!mergedGroups.length && !cubes.length) { applySelection(null, [], null, null); return; }
        applySelection(cp, cubes, gp, mergedGroups);
        return;
      }
      const mergedCubes = combineSelection(d.startCubes, hits, d.selMode);
      let cp = mergedCubes[mergedCubes.length - 1] || null;
      if (d.selMode === 'add' && hits.length) cp = hits[hits.length - 1];
      else if (d.selMode === 'subtract' && d.startCubePrimary && mergedCubes.includes(d.startCubePrimary)) cp = d.startCubePrimary;
      const groups = replace ? [] : (d.startGroups || []);
      const gp = groups.length ? (d.startGroupPrimary && groups.includes(d.startGroupPrimary) ? d.startGroupPrimary : groups[groups.length - 1]) : null;
      if (!mergedCubes.length && !groups.length) { applySelection(null, [], null, null); return; }
      applySelection(cp, mergedCubes, gp, groups);
      return;
    }
    finishDrag(d);
  };

  const onWheel = (e) => {
    e.preventDefault();
    if (displaySlotRef.current && isDisplayCameraLocked(displaySlotRef.current)) return;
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
    if (nodeIsLocked(docRef.current, target)) { flash('节点已锁定，先解锁'); return; }
    const next = removeCube(docRef.current, target);
    applyDoc(next, { snapshot: true });
    if (selRef.current === target) setSel(next.elements[0]?.uuid || null);
  };

  const dupCube = (uuid) => {
    const target = uuid || selRef.current;
    if (!target) return;
    if (nodeIsLocked(docRef.current, target)) { flash('节点已锁定，先解锁'); return; }
    const r = duplicateCube(docRef.current, target);
    applyDoc(r.doc, { snapshot: true });
    if (r.uuid) setSel(r.uuid);
  };

  /* ── B5：组树 / 多选 / 剪贴板 / 变换动作 ── */
  const addGroupAction = (parentUuidArg) => {
    const parent = parentUuidArg !== undefined ? parentUuidArg : selGroupRef.current;
    const r = addGroup(docRef.current, {}, parent ? { parentUuid: parent } : {});
    if (!r.uuid) { flash('无法建立组'); return null; }
    applyDoc(r.doc, { snapshot: true });
    applySelection(null, [], r.uuid);
    flash(parent ? '已新建子组' : '已新建组');
    return r.uuid;
  };

  const groupSelectedCubes = () => {
    const all = selListRef.current.slice();
    const list = all.filter((u) => !nodeIsLocked(docRef.current, u));
    if (!list.length) { flash('先选中至少一个未锁定的立方体'); return null; }
    const r = groupCubes(docRef.current, list);
    if (!r.uuid) { flash('无法编组（选择无效）'); return null; }
    applyDoc(r.doc, { snapshot: true });
    applySelection(null, [], r.uuid);
    flash(`已编组 ${list.length} 个立方体`);
    return r.uuid;
  };

  const copySelection = (opts = {}) => {
    const d = docRef.current;
    let list;
    if (opts.groupUuids !== undefined) list = (opts.groupUuids || []).slice();
    else if (opts.groupUuid !== undefined) list = opts.groupUuid ? [opts.groupUuid] : [];
    else {
      const groups = orderedSelectedGroups(d);
      const cubes = selListRef.current.slice();
      list = groups.length && cubes.length ? [...groups, ...cubes] : (groups.length ? groups : cubes);
    }
    if (!list.length) { flash('先选中要复制的节点'); return false; }
    const clip = copyNodes(d, list);
    if (!clip.nodes.length) { flash('没有可复制的节点'); return false; }
    clipRef.current = clip;
    SESSION.clip = clip;
    setHasClip(true);
    flash(`已复制 ${clip.nodes.length} 个顶层节点`);
    return true;
  };

  const pasteSelection = (opts = {}) => {
    const clip = clipRef.current || SESSION.clip;
    if (!clip) { flash('剪贴板为空'); return null; }
    const o = { ...(opts || {}) };
    if (o.parentUuid === undefined && o.afterUuid === undefined) {
      const g = selGroupRef.current;
      if (g && findGroup(docRef.current, g)) o.parentUuid = g;
    }
    const r = pasteNodes(docRef.current, clip, o);
    if (!r.changed) { flash('粘贴失败'); return null; }
    applyDoc(r.doc, { snapshot: true });
    const first = r.uuids[0];
    if (first && findGroup(r.doc, first)) setSelGroup(first);
    else selectCubes(r.cubeUuids, r.cubeUuids[0]);
    flash(`已粘贴：${r.cubeUuids.length} 立方体${r.groupUuids.length ? ` / ${r.groupUuids.length} 组` : ''}`);
    return r;
  };

  const duplicateSelection = () => {
    const groups = orderedSelectedGroups();
    const cubes = selListRef.current.slice();
    const list = groups.length && cubes.length ? [...groups, ...cubes] : (groups.length ? groups : cubes);
    if (!list.length) { flash('先选中要复制的节点'); return null; }
    const r = duplicateNodes(docRef.current, list);
    if (!r.changed) { flash('没有可复制的节点'); return null; }
    applyDoc(r.doc, { snapshot: true });
    const first = r.uuids[0];
    if (first && findGroup(r.doc, first)) setSelGroup(first);
    else selectCubes(r.cubeUuids, r.cubeUuids[0]);
    flash(`已克隆 ${r.cubeUuids.length} 个立方体`);
    return r;
  };

  const deleteGroup = (uuid) => {
    const g = uuid || selGroupRef.current;
    if (!g) return false;
    if (nodeIsLocked(docRef.current, g)) { flash('组已锁定，先解锁'); return false; }
    const next = removeNode(docRef.current, g);
    if (next === docRef.current) return false;
    applyDoc(next, { snapshot: true });
    const first = next.elements[0]?.uuid || null;
    applySelection(first, first ? [first] : [], null);
    flash('已删除组');
    return true;
  };

  const deleteSelection = () => {
    if (displaySlotRef.current) return false;
    const groups = orderedSelectedGroups();
    const cubes = selListRef.current.slice();
    if (!groups.length && !cubes.length) return false;
    const glist = groups.filter((u) => !nodeIsLocked(docRef.current, u));
    const clist = cubes.filter((u) => !nodeIsLocked(docRef.current, u));
    if (!glist.length && !clist.length) {
      flash(groups.length ? '组已锁定，先解锁' : '节点已锁定，先解锁');
      return false;
    }
    let next = removeNodes(docRef.current, glist);
    next = removeNodes(next, clist);
    if (next === docRef.current) return false;
    applyDoc(next, { snapshot: true });
    const first = next.elements[0]?.uuid || null;
    applySelection(first, first ? [first] : [], null, null);
    if (glist.length && clist.length) flash(`已删除 ${glist.length} 个组 / ${clist.length} 个立方体`);
    else if (glist.length) flash(glist.length > 1 ? `已删除 ${glist.length} 个组` : '已删除组');
    else flash(`已删除 ${clist.length} 个立方体`);
    return true;
  };

  const moveNodeAction = (uuid, parentUuid = null, index = null) => {
    if (!uuid || nodeIsLocked(docRef.current, uuid)) return false;
    const next = moveNode(docRef.current, uuid, parentUuid, index);
    if (next === docRef.current) return false;
    applyDoc(next, { snapshot: true });
    return true;
  };
  const moveNodeRelativeAction = (uuid, targetUuid, position = 'after') => {
    if (!uuid || nodeIsLocked(docRef.current, uuid)) return false;
    const next = moveNodeRelative(docRef.current, uuid, targetUuid, position);
    if (next === docRef.current) return false;
    applyDoc(next, { snapshot: true });
    return true;
  };

  const patchGroupUndo = (uuid, patch, coalesce) => {
    const next = patchGroup(docRef.current, uuid, patch);
    if (next === docRef.current) return;
    applyDoc(next, { snapshot: true, coalesce: coalesce || null });
  };
  const setGroupFlag = (uuid, key, value) => {
    patchGroupUndo(uuid, { [key]: value });
  };
  const patchGroupArr = (uuid, key, i, v) => {
    const g = findGroup(docRef.current, uuid);
    if (!g) return;
    const arr = g[key].slice();
    arr[i] = v;
    patchGroupUndo(uuid, { [key]: arr }, `grp:${uuid}:${key}:${i}`);
  };
  const patchNodeUndo = (uuid, patch) => {
    const next = patchNode(docRef.current, uuid, patch);
    if (next === docRef.current) return;
    applyDoc(next, { snapshot: true });
  };
  const toggleGroupOpen = (uuid) => {
    const g = findGroup(docRef.current, uuid);
    if (!g) return;
    applyDoc(patchGroup(docRef.current, uuid, { isOpen: g.isOpen === false }), { snapshot: false });
  };

  /* ── B5-3：大纲行内改名 / 右键菜单 ── */
  const closeContextMenu = () => setCtxMenu(null);
  const openContextMenu = (e, kind, uuid = null) => {
    e.preventDefault();
    e.stopPropagation();
    const winW = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const winH = typeof window !== 'undefined' ? window.innerHeight : 900;
    setCtxMenu({
      x: Math.max(4, Math.min(e.clientX, winW - 176)),
      y: Math.max(4, Math.min(e.clientY, winH - 260)),
      kind, uuid,
    });
  };
  const beginRename = (kind, row) => {
    if (!row) return;
    if (row.locked) { flash(kind === 'group' ? '组已锁定，先解锁' : '节点已锁定，先解锁'); return; }
    setCtxMenu(null);
    setRenameTarget({ kind, uuid: row.uuid });
  };
  const commitRename = (kind, uuid, value) => {
    setRenameTarget(null);
    const v = String(value || '').trim();
    if (!v) return;
    if (nodeIsLocked(docRef.current, uuid)) { flash('节点已锁定，先解锁'); return; }
    if (kind === 'group') {
      const g = findGroup(docRef.current, uuid);
      if (!g || g.name === v) return;
      patchGroupUndo(uuid, { name: v });
      flash(`已重命名组为 ${v}`);
    } else {
      const c = findCube(docRef.current, uuid);
      if (!c || c.name === v) return;
      patchNodeUndo(uuid, { name: v });
      flash(`已重命名立方体为 ${v}`);
    }
  };
  const groupSelectedInMulti = (uuid) => (selGroupsRef.current || []).length > 1 && (selGroupsRef.current || []).includes(uuid);
  const contextCopyNode = (kind, uuid) => {
    setCtxMenu(null);
    if (kind === 'group') {
      if (groupSelectedInMulti(uuid)) copySelection();
      else { setSelGroup(uuid); copySelection({ groupUuid: uuid }); }
    } else { setSel(uuid); copySelection(); }
  };
  const contextDuplicateNode = (kind, uuid) => {
    setCtxMenu(null);
    if (kind === 'group') {
      if (groupSelectedInMulti(uuid)) duplicateSelection();
      else { setSelGroup(uuid); duplicateSelection(); }
    } else { setSel(uuid); duplicateSelection(); }
  };
  const contextDeleteNode = (kind, uuid) => {
    setCtxMenu(null);
    if (kind === 'group') {
      if (groupSelectedInMulti(uuid)) deleteSelection();
      else deleteGroup(uuid);
    } else deleteCube(uuid);
  };

  /* HTML5 拖放：组行中间 44% 成为子节点，上下边缘/立方体行按 before/after 排序；
   * B5-3：拖动多选中的任一立方体行会整批移动（一次快照撤销），顺序保持不变。 */
  const cancelDragHoverOpen = () => {
    const cur = dragHoverOpenRef.current;
    if (cur && cur.timer) clearTimeout(cur.timer);
    dragHoverOpenRef.current = null;
  };
  const scheduleDragHoverOpen = (uuid) => {
    const cur = dragHoverOpenRef.current;
    if (cur && cur.uuid === uuid) return;
    cancelDragHoverOpen();
    const timer = setTimeout(() => {
      dragHoverOpenRef.current = null;
      if (!dragListRef.current.length) return;
      const g = findGroup(docRef.current, uuid);
      if (!g || g.isOpen !== false || nodeIsLocked(docRef.current, uuid)) return;
      applyDoc(patchGroup(docRef.current, uuid, { isOpen: true }), { snapshot: false });
    }, DRAG_HOVER_EXPAND_MS);
    dragHoverOpenRef.current = { uuid, timer };
  };
  useEffect(() => () => {
    const cur = dragHoverOpenRef.current;
    if (cur && cur.timer) clearTimeout(cur.timer);
    dragHoverOpenRef.current = null;
  }, []);
  const dragListFromEvent = (e) => {
    if (dragListRef.current.length) return dragListRef.current.slice();
    let raw = dragNodeRef.current;
    if (!raw) { try { raw = e.dataTransfer?.getData('text/plain'); } catch { raw = ''; } }
    if (!raw) return [];
    return String(raw).split(',').map((x) => x.trim()).filter(Boolean);
  };
  const dragRowStart = (e, uuid) => {
    const d = docRef.current;
    let list = [uuid];
    const selected = selListRef.current || [];
    if (selected.length > 1 && selected.includes(uuid)) {
      const ordered = outlinerRows(d).filter((r) => r.type === 'cube' && selected.includes(r.uuid)).map((r) => r.uuid);
      if (ordered.length) list = ordered;
    }
    list = list.filter((u) => !nodeIsLocked(d, u));
    if (!list.length) {
      dragNodeRef.current = null;
      dragListRef.current = [];
      try { e.preventDefault(); } catch { /* noop */ }
      flash('节点已锁定，先解锁');
      return;
    }
    cancelDragHoverOpen();
    dragNodeRef.current = list[0];
    dragListRef.current = list;
    try {
      e.dataTransfer.setData('text/plain', list.join(','));
      e.dataTransfer.effectAllowed = 'move';
    } catch { /* 某些环境 dataTransfer 只读 */ }
  };
  const dragRowEnd = () => { cancelDragHoverOpen(); dragNodeRef.current = null; dragListRef.current = []; setDragOver(null); };
  const dragRowOver = (e, row) => {
    const list = dragListFromEvent(e);
    if (!list.length || list.includes(row.uuid)) return;
    if (nodeIsLocked(docRef.current, row.uuid)) return;
    if (list.some((u) => findGroup(docRef.current, u) && nodeInsideGroup(docRef.current, row.uuid, u))) return;
    e.preventDefault();
    e.stopPropagation();
    try { e.dataTransfer.dropEffect = 'move'; } catch { /* noop */ }
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientY - rect.top) / Math.max(1, rect.height);
    const pos = row.type === 'group' ? (rel < 0.28 ? 'before' : rel > 0.72 ? 'after' : 'inside') : (rel < 0.5 ? 'before' : 'after');
    setDragOver(`${row.uuid}:${pos}`);
    if (row.type === 'group' && pos === 'inside') scheduleDragHoverOpen(row.uuid);
    else cancelDragHoverOpen();
  };
  const dragRowDrop = (e, row) => {
    e.preventDefault();
    e.stopPropagation();
    const list = dragListFromEvent(e);
    cancelDragHoverOpen();
    dragNodeRef.current = null;
    dragListRef.current = [];
    setDragOver(null);
    if (!list.length || list.includes(row.uuid)) return;
    if (list.some((u) => findGroup(docRef.current, u) && nodeInsideGroup(docRef.current, row.uuid, u))) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientY - rect.top) / Math.max(1, rect.height);
    const lockedTarget = nodeIsLocked(docRef.current, row.uuid);
    if (lockedTarget) { flash('目标节点已锁定'); return; }
    const unlocked = list.filter((u) => !nodeIsLocked(docRef.current, u));
    if (!unlocked.length) { flash('节点已锁定，先解锁'); return; }
    if (row.type === 'group' && rel >= 0.28 && rel <= 0.72) {
      const next = moveNodes(docRef.current, unlocked, row.uuid, null);
      if (next !== docRef.current) {
        applyDoc(next, { snapshot: true });
        flash(unlocked.length > 1 ? `已移动 ${unlocked.length} 个节点到组 ${row.name}` : `已移动到组 ${row.name}`);
      }
    } else {
      const pos = rel < 0.5 ? 'before' : 'after';
      const next = moveNodesRelative(docRef.current, unlocked, row.uuid, pos);
      if (next !== docRef.current) {
        applyDoc(next, { snapshot: true });
        flash(unlocked.length > 1 ? `已调整 ${unlocked.length} 个节点顺序` : '已调整大纲顺序');
      }
    }
  };
  const moveToRootAction = (list) => {
    const unlocked = (list || []).filter((u) => !nodeIsLocked(docRef.current, u));
    if (!unlocked.length) return false;
    const next = moveNodes(docRef.current, unlocked, null, null);
    if (next === docRef.current) return false;
    applyDoc(next, { snapshot: true });
    flash(unlocked.length > 1 ? `已移动 ${unlocked.length} 个节点到根级` : '已移动到根级');
    return true;
  };

  const patchSelCube = (patch, coalesce) => {
    if (!selRef.current) return;
    if (nodeIsLocked(docRef.current, selRef.current)) { flash('节点已锁定，先解锁'); return; }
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

  /* ── B7：UV 面板拖拽（矩形整体平移 / 8 个边角手柄缩放；一次拖拽一步撤销） ── */
  const startUVDrag = (e, edges) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const d = docRef.current;
    const cubeUuid = selRef.current;
    const cube = cubeUuid ? findCube(d, cubeUuid) : null;
    const fkey = faceRef.current;
    const faceObj = cube?.faces?.[fkey];
    if (!cube || !faceObj) return;
    if (nodeIsLocked(d, cube.uuid)) { flash('节点已锁定，先解锁'); return; }
    if (cube.box_uv) { flash('Box UV 立方体请先关闭 Box UV 再用 UV 面板拖拽'); return; }
    const tex = faceObj.texture ? findTexture(d, faceObj.texture) : null;
    if (!tex || !tex.source) { flash('当前面没有可编辑贴图'); return; }
    const panel = uvPanelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    const uvW = Number(tex.uv_width) || Number(d.resolution?.width) || 16;
    const uvH = Number(tex.uv_height) || Number(d.resolution?.height) || 16;
    uvDragRef.current = {
      startDoc: d, cubeUuid: cube.uuid, face: fkey, orig: faceObj.uv.slice(),
      edges: edges || null, indices: edges ? uvHandleIndices(faceObj.uv, edges) : { uIndex: null, vIndex: null },
      clientX: e.clientX, clientY: e.clientY, rect, uvW, uvH, moved: false, pointerId: e.pointerId,
    };
    try { panel.setPointerCapture(e.pointerId); } catch { /* noop */ }
  };
  const uvPanelMove = (e) => {
    const drag = uvDragRef.current;
    if (!drag) return;
    const { du, dv } = uvDeltaFromPixels(e.clientX - drag.clientX, e.clientY - drag.clientY, drag.rect.width, drag.rect.height, drag.uvW, drag.uvH);
    const nextUv = drag.edges
      ? resizeUVRect(drag.orig, du, dv, { ...drag.indices, uvWidth: drag.uvW, uvHeight: drag.uvH, snap: 1 })
      : moveUVRect(drag.orig, du, dv, { uvWidth: drag.uvW, uvHeight: drag.uvH, snap: 1 });
    const same = nextUv.length === drag.orig.length && nextUv.every((v, i) => v === drag.orig[i]);
    if (same) return;
    if (!drag.moved) {
      drag.moved = true;
      undoRef.current.push(drag.startDoc);
      if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
      redoRef.current = [];
      breakCoalesce();
      syncHist();
    }
    const next = patchFace(drag.startDoc, drag.cubeUuid, drag.face, { uv: nextUv });
    applyDoc(next, { snapshot: false });
  };
  const endUVDrag = (e) => {
    const drag = uvDragRef.current;
    if (!drag) return;
    uvDragRef.current = null;
    try { uvPanelRef.current?.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    breakCoalesce();
    if (drag.moved) flash('UV 已调整（一次拖拽一步撤销）', 1400);
  };

  const toggleCubeBoxUV = (on) => {
    if (!selRef.current) return;
    applyDoc(setCubeBoxUV(docRef.current, selRef.current, on), { snapshot: true });
  };
  const toggleModelBoxUV = (on) => {
    applyDoc(setModelBoxUV(docRef.current, on), { snapshot: true });
  };

  /* ── B4：镜像建模 ── */
  const mirrorSel = (opts = {}) => {
    const uuid = opts.uuid || selRef.current;
    if (!uuid) { flash('先选一个立方体'); return null; }
    const useUV = opts.mirrorUV !== undefined ? !!opts.mirrorUV : mirrorUV;
    const r = mirrorModelCube(docRef.current, uuid, { center: 8, mirrorUV: useUV });
    if (!r.changed) {
      flash(r.centered ? '居中立方体已左右对称，无需镜像' : '这个立方体无法镜像（可能已锁定）');
      return r;
    }
    applyDoc(r.doc, { snapshot: true });
    if (r.uuid) setSel(r.uuid);
    flash(r.created ? `已创建镜像立方体 ${r.doc.elements.find((e) => e.uuid === r.uuid)?.name || ''}` : r.updated ? '已更新镜像立方体' : '已移除对称重复立方体');
    return r;
  };

  /* ── B4：display 展示变换 ── */
  const applyDisplayPatch = (slot, patch, coalesce) => {
    if (!slot) return;
    const display = patchDisplay(docRef.current.display || {}, slot, patch);
    applyDoc(patchDoc(docRef.current, { display }), { snapshot: true, coalesce: coalesce || null });
  };
  const setDisplayField = (slot, key, i, v) => {
    const cur = getDisplaySlot(docRef.current, slot);
    const arr = cur[key].slice();
    arr[i] = key === 'scale' ? Math.abs(v) : v;
    applyDisplayPatch(slot, { [key]: arr }, `display:${slot}:${key}:${i}`);
  };
  const resetDisplaySlot = (slot) => {
    applyDisplayPatch(slot, {
      rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1],
      mirror: [false, false, false], rotation_pivot: [0, 0, 0], scale_pivot: [0, 0, 0], fit_to_frame: false,
    });
    flash(`已重置展示槽位 ${slot}`);
  };
  const resetDisplayChannelAction = (channel) => {
    const slot = displaySlotRef.current;
    if (!slot) return;
    const display = resetDisplayChannel(docRef.current.display || {}, slot, channel);
    applyDoc(patchDoc(docRef.current, { display }), { snapshot: true });
    flash(`已重置 ${DISPLAY_SLOT_LABELS[slot] || slot} · ${channel}`);
  };
  const applyDisplayPresetAction = (id, all = false) => {
    const slot = displaySlotRef.current;
    if (!slot) return { ok: false, error: 'no_slot', applied: 0, slots: [] };
    const preset = getDisplayPreset(id);
    const r = applyDisplayPreset(docRef.current.display || {}, id, { slotId: slot, all: !!all });
    if (r.error) {
      const why = r.error === 'no_slot'
        ? `预设「${preset?.label || id}」没有定义 ${DISPLAY_SLOT_LABELS[slot] || slot} 槽位`
        : `未知展示预设：${id}`;
      flash(why, 2800);
      return { ok: false, error: r.error, applied: r.applied, slots: r.slots };
    }
    applyDoc(patchDoc(docRef.current, { display: r.display }), { snapshot: true });
    flash(`已应用预设「${preset?.label || id}」· ${r.applied} 个槽位`);
    return { ok: true, error: null, applied: r.applied, slots: r.slots };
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

  /* ── B4：贴图帧动画 / mcmeta ── */
  const patchActiveTex = (patch, coalesce) => {
    const u = activeTexRef.current;
    if (!u) return;
    applyDoc(patchTexture(docRef.current, u, patch), { snapshot: true, coalesce: coalesce || null });
  };
  const applyMcmetaText = (text) => {
    const u = activeTexRef.current;
    if (!u) { flash('先在左轨选一张贴图'); return false; }
    const fields = parseTextureMcmeta(text);
    if (!fields) { flash('不是有效的 .png.mcmeta（缺少 animation 对象）', 3500); return false; }
    const next = patchTexture(docRef.current, u, fields);
    applyDoc(next, { snapshot: true });
    const t = findTexture(next, u);
    const info = textureFrameInfo(t, next.resolution);
    flash(`已应用 mcmeta：${info.frameCount} 帧 · frametime ${t.frame_time} · ${t.frame_order_type}${t.frame_interpolate ? ' · 插值' : ''}`);
    return true;
  };
  const onMcmetaFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => applyMcmetaText(String(reader.result || ''));
    reader.readAsText(file);
  };
  const toggleAnimPlay = () => {
    if (animPaused) {
      animOffsetRef.current = animTimeRef.current;
      animBaseRef.current = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      animPausedRef.current = false;
      setAnimPausedState(false);
    } else {
      animPausedRef.current = true;
      setAnimPausedState(true);
    }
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

  /* ── 像素画笔（B7：铅笔 / 橡皮 / 油漆桶 / 吸管 + Bresenham 连续笔触） ── */
  const painterTex = painter ? findTexture(doc, painter.texUuid) : null;
  useEffect(() => {
    if (!painter || !painterTex) return;
    const cv = paintRef.current;
    if (!cv) return;
    const W = Math.max(1, Math.round(painterTex.width || 16));
    const H = Math.max(1, Math.round(painterTex.height || 16));
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, W, H);
    const e = ensureTextureImage(painterTex);
    drawTex();
    function drawTex() {
      const ee = ensureTextureImage(painterTex);
      if (ee && ee.ready && ee.img) {
        const gg = cv.getContext('2d');
        gg.imageSmoothingEnabled = false; gg.clearRect(0, 0, W, H); gg.drawImage(ee.img, 0, 0, W, H);
      }
    }
    if (e && !e.ready) e.img.addEventListener('load', drawTex, { once: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [painter?.texUuid, painterTex?.uuid, painterTex?.source]);

  const paintPoint = (e, clampToCanvas = false) => {
    const cv = paintRef.current;
    if (!cv) return null;
    const rect = cv.getBoundingClientRect();
    let x = Math.floor(((e.clientX - rect.left) / rect.width) * cv.width);
    let y = Math.floor(((e.clientY - rect.top) / rect.height) * cv.height);
    if (clampToCanvas) { x = clamp(x, 0, cv.width - 1); y = clamp(y, 0, cv.height - 1); }
    else if (x < 0 || y < 0 || x >= cv.width || y >= cv.height) return null;
    return { x, y, cv };
  };
  const paintDown = (e) => {
    e.preventDefault();
    if (!painterTex || !paintRef.current) return;
    if (e.button !== 0 && e.button !== 2) return;
    const pt = paintPoint(e, false);
    if (!pt) return;
    const { x, y, cv } = pt;
    const g = cv.getContext('2d');
    const secondary = e.button === 2 || e.shiftKey;
    if (paintTool === 'picker') {
      const d = g.getImageData(x, y, 1, 1).data;
      if (d[3] === 0) { flash('该像素透明，未改变颜色'); return; }
      const hex = rgbaToHex({ r: d[0], g: d[1], b: d[2], a: d[3] });
      setPaintColor(hex); paintColorRef.current = hex;
      flash(`吸管取色 ${hex}`, 1200);
      return;
    }
    if (paintTool === 'bucket') {
      const im = g.getImageData(0, 0, cv.width, cv.height);
      const n = floodFill(im, x, y, hexToRgba(paintColorRef.current), { erase: secondary });
      if (!n) return;
      g.putImageData(im, 0, 0);
      const url = cv.toDataURL('image/png');
      applyDoc(patchTexture(docRef.current, painter.texUuid, { source: url }), { snapshot: true });
      flash(secondary ? `橡皮油漆桶：清除 ${n} 像素` : `油漆桶：填充 ${n} 像素`, 1200);
      return;
    }
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    const erase = paintTool === 'eraser' || secondary;
    paintStrokeRef.current = { erase, startDoc: docRef.current, last: null };
    paintStrokeTo(x, y);
  };
  const paintStrokeTo = (x, y) => {
    const cv = paintRef.current, stroke = paintStrokeRef.current;
    if (!cv || !stroke) return;
    const g = cv.getContext('2d');
    const im = g.getImageData(0, 0, cv.width, cv.height);
    const from = stroke.last || [x, y];
    paintLine(im, from[0], from[1], x, y, hexToRgba(paintColorRef.current), { erase: stroke.erase });
    g.putImageData(im, 0, 0);
    stroke.last = [x, y];
  };
  const paintMove = (e) => {
    if (!paintStrokeRef.current) return;
    const pt = paintPoint(e, true);
    if (!pt) return;
    const last = paintStrokeRef.current.last;
    if (last && last[0] === pt.x && last[1] === pt.y) return;
    paintStrokeTo(pt.x, pt.y);
  };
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

  /* ── B8：资源包定义配置（父模型 / 方块状态 variants / 物品 range_dispatch 覆盖） ── */
  const patchParent = (value, coalesce = true) => {
    applyDoc(patchDoc(docRef.current, { parent: value }), { snapshot: true, coalesce: coalesce ? 'model:parent' : null });
  };
  const applyBlockstate = (cfg, coalesce = null) => {
    applyDoc(patchDoc(docRef.current, { blockstate: normalizeBlockstateConfig(cfg) }), { snapshot: true, coalesce });
  };
  const updateBlockstate = (fn, coalesce = null) => {
    applyBlockstate(fn(normalizeBlockstateConfig(docRef.current.blockstate)), coalesce);
  };
  const setBlockstatePreset = (kind) => {
    applyBlockstate(blockstatePreset(kind));
    breakCoalesce();
  };
  const addBsVariant = () => {
    updateBlockstate((cfg) => ({
      variants: [...cfg.variants, { key: '', entries: [{ model: 'self', weight: 1, x: 0, y: 0, uvlock: false }] }],
    }));
    breakCoalesce();
  };
  const delBsVariant = (vi) => {
    updateBlockstate((cfg) => ({ variants: cfg.variants.filter((_, i) => i !== vi) }));
    breakCoalesce();
  };
  const patchBsVariant = (vi, patch, coalesce) => {
    updateBlockstate((cfg) => ({
      variants: cfg.variants.map((v, i) => (i === vi ? { ...v, ...patch } : v)),
    }), coalesce);
  };
  const addBsEntry = (vi) => {
    updateBlockstate((cfg) => ({
      variants: cfg.variants.map((v, i) => (i === vi
        ? { ...v, entries: [...v.entries, { model: 'self', weight: 1, x: 0, y: 0, uvlock: false }] }
        : v)),
    }));
    breakCoalesce();
  };
  const delBsEntry = (vi, ei) => {
    updateBlockstate((cfg) => ({
      variants: cfg.variants.map((v, i) => (i === vi ? { ...v, entries: v.entries.filter((_, j) => j !== ei) } : v)),
    }));
    breakCoalesce();
  };
  const patchBsEntry = (vi, ei, patch, coalesce) => {
    updateBlockstate((cfg) => ({
      variants: cfg.variants.map((v, i) => (i === vi
        ? { ...v, entries: v.entries.map((e, j) => (j === ei ? { ...e, ...patch } : e)) }
        : v)),
    }), coalesce);
  };
  const patchItemDef = (patch, coalesce = null) => {
    const next = normalizeItemDefinition({ ...normalizeItemDefinition(docRef.current.item_definition), ...patch });
    applyDoc(patchDoc(docRef.current, { item_definition: next }), { snapshot: true, coalesce });
  };
  const setItemDefType = (type) => {
    const cur = normalizeItemDefinition(docRef.current.item_definition);
    const entries = type === 'range_dispatch' && !cur.entries.length
      ? [{ threshold: 0.5, model: 'self' }]
      : cur.entries;
    patchItemDef({ type: type === 'range_dispatch' ? 'range_dispatch' : 'model', entries });
    breakCoalesce();
  };
  const patchItemEntry = (ei, patch, coalesce = null) => {
    const cur = normalizeItemDefinition(docRef.current.item_definition);
    patchItemDef({ entries: cur.entries.map((e, i) => (i === ei ? { ...e, ...patch } : e)) }, coalesce);
  };
  const addItemEntry = () => {
    const cur = normalizeItemDefinition(docRef.current.item_definition);
    const last = cur.entries.reduce((m, e) => Math.max(m, Number.isFinite(e.threshold) ? e.threshold : 0), 0);
    const threshold = Math.round((last + 0.25) * 1000) / 1000;
    patchItemDef({ entries: [...cur.entries, { threshold, model: 'self' }] });
    breakCoalesce();
  };
  const delItemEntry = (ei) => {
    const cur = normalizeItemDefinition(docRef.current.item_definition);
    patchItemDef({ entries: cur.entries.filter((_, i) => i !== ei) });
    breakCoalesce();
  };
  const itemDef = normalizeItemDefinition(doc.item_definition);
  const itemExtras = (ITEM_MODEL_PROPERTIES.find((p) => p.id === itemDef.property) || { extras: [] }).extras;
  const bsWarnings = blockstateWarnings(doc.blockstate);
  const itemWarnings = itemDefinitionWarnings(itemDef);

  /* ── B4：样本加载 ── */
  const loadSampleModel = (id) => {
    const d = sampleModel(id);
    if (!d) { flash(`未知样本：${id}`); return false; }
    coalesceRef.current = { key: '', t: 0 };
    undoRef.current.push(docRef.current);
    if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
    redoRef.current = [];
    syncHist();
    docRef.current = d; SESSION.doc = d; setDoc(d);
    setSel(d.elements[0]?.uuid || null);
    setActiveTex(d.textures[0]?.uuid || null);
    setPainter(null);
    flash(`已加载样本 ${d.name}：${d.elements.length} 个立方体`);
    return true;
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
    applySelection(st.sel, [st.sel], null);
    setActiveTex(st.tex);
  };

  /* 全局快捷键（避开输入框；不抢 App 自己的 G/R 等单键）。
   * 监听只挂一次，处理函数经 ref 取最新闭包，避免选择/编辑引发的重渲染把 keydown 监听反复卸载造成丢键。 */
  keyActionsRef.current = {
    undo, redo, focusAll, applySelection, copySelection, pasteSelection,
    duplicateSelection, groupSelectedCubes, deleteSelection,
  };
  useEffect(() => {
    const kd = (e) => {
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const mod = e.ctrlKey || e.metaKey;
      const a = keyActionsRef.current;
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) a.redo?.(); else a.undo?.(); return; }
      if (mod && k === 'y') { e.preventDefault(); a.redo?.(); return; }
      if (mod && k === 'c') {
        if (selGroupRef.current || selListRef.current.length) { e.preventDefault(); a.copySelection?.(); }
        return;
      }
      if (mod && k === 'v') {
        if (!(clipRef.current || SESSION.clip)) return;
        e.preventDefault();
        a.pasteSelection?.();
        return;
      }
      if (mod && k === 'd') {
        if (selGroupRef.current || selListRef.current.length) { e.preventDefault(); a.duplicateSelection?.(); }
        return;
      }
      if (mod && k === 'g') {
        if (selListRef.current.length) { e.preventDefault(); a.groupSelectedCubes?.(); }
        return;
      }
      if ((k === 'Delete' || k === 'Backspace') && !displaySlotRef.current && (selGroupRef.current || selListRef.current.length)) {
        e.preventDefault();
        a.deleteSelection?.();
        return;
      }
      if (k === 'Home') { e.preventDefault(); a.focusAll?.(); return; }
      if (k === 'Escape') {
        if (dragRef.current) dragRef.current = null;
        else if (selGroupRef.current || selListRef.current.length) a.applySelection?.(null, [], null);
      }
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, []);

  /* 右键菜单打开时 Esc 优先关闭菜单（不触发清空选择） */
  useEffect(() => {
    if (!ctxMenu) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); setCtxMenu(null); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [ctxMenu]);

  /* ── B4：深链 `?model=door|/x.bbmodel|https://…` / `?sample=lamp` 首次挂载加载一次 ── */
  useEffect(() => {
    if (deepLinkHandled || typeof window === 'undefined') return;
    deepLinkHandled = true;
    if (!hasModelQuery(window.location.search)) return;
    loadModelFromQuery(window.location.search).then((res) => {
      if (!res) return;
      coalesceRef.current = { key: '', t: 0 };
      undoRef.current = []; redoRef.current = []; syncHist();
      docRef.current = res.doc; SESSION.doc = res.doc; setDoc(res.doc);
      setSel(res.doc.elements[0]?.uuid || null);
      setActiveTex(res.doc.textures[0]?.uuid || null);
      setPainter(null);
      if (SESSION.displaySlot && SESSION.editCam) {
        camRef.current = { ...SESSION.editCam, target: (SESSION.editCam.target || [8, 8, 8]).slice() };
        SESSION.cam = { ...camRef.current, target: camRef.current.target.slice() };
      }
      SESSION.editCam = null;
      setDisplaySlotState(''); displaySlotRef.current = ''; SESSION.displaySlot = '';
      displayRefRef.current = ''; setDisplayRefState('');
      flash(`深链加载：${res.source.label}`);
    }).catch((e) => flash('深链加载失败：' + e.message, 4500));
  }, [flash, setSel, setActiveTex, syncHist]);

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
      setTool, setAxis, axis: () => axisRef.current,
      marqueeMode: () => marqueeModeRef.current,
      setMarqueeMode,
      marqueeTarget: () => marqueeTargetRef.current,
      setMarqueeTarget,
      select: (uuid, f) => { if (uuid) applySelection(uuid, [uuid], null); else applySelection(null, [], null); if (f) setFace(f); },
      selectCubes: (uuids, primary) => selectCubes(uuids, primary),
      toggleCube: (uuid) => toggleCubeSelection(uuid, true),
      selectGroup: (g) => setSelGroup(g),
      selectGroups: (uuids, primary) => {
        const list = (uuids || []).filter((u) => findGroup(docRef.current, u));
        if (!list.length) { applySelection(null, [], null, null); return; }
        const p = primary && list.includes(primary) ? primary : list[list.length - 1];
        applySelection(null, [], p, list);
      },
      toggleGroup: (u) => toggleGroupSelection(u, true),
      selection: () => ({ sel: selRef.current, cubes: selListRef.current.slice(), group: selGroupRef.current, groups: selGroupsRef.current.slice() }),
      rows: () => outlinerRows(docRef.current),
      addGroup: (parentUuid) => addGroupAction(parentUuid),
      groupSelection: () => groupSelectedCubes(),
      moveNode: (uuid, parentUuid, index) => moveNodeAction(uuid, parentUuid, index),
      moveNodeRelative: (uuid, targetUuid, position) => moveNodeRelativeAction(uuid, targetUuid, position),
      patchGroup: (uuid, patch) => { patchGroupUndo(uuid, patch); return docRef.current; },
      toggleGroupOpen: (uuid) => { toggleGroupOpen(uuid); return docRef.current; },
      copy: () => copySelection(),
      paste: (opts) => { const r = pasteSelection(opts); return r ? { changed: r.changed, uuids: r.uuids, cubeUuids: r.cubeUuids, groupUuids: r.groupUuids } : null; },
      duplicateSelection: () => { const r = duplicateSelection(); return r ? { changed: r.changed, uuids: r.uuids, cubeUuids: r.cubeUuids, groupUuids: r.groupUuids } : null; },
      deleteSelection,
      deleteGroup,
      patchNode: (uuid, patch) => { patchNodeUndo(uuid, patch); return docRef.current; },
      pivotWorld: () => currentPivotWorld(),
      gizmoScreen: () => (gizmoGeomRef.current ? JSON.parse(JSON.stringify(gizmoGeomRef.current)) : null),
      pivotScreen: () => {
        const p = currentPivotWorld();
        const c = canvasRef.current;
        if (!p || !c) return null;
        const r = c.getBoundingClientRect();
        const info = modelCamera(camRef.current, r.width / Math.max(1, r.height));
        const m = info.vp;
        const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
        const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
        const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15] || 1;
        return { x: (x / w * 0.5 + 0.5) * r.width, y: (1 - (y / w * 0.5 + 0.5)) * r.height, world: p };
      },
      meshBuilds: () => meshBuildStats(),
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
      meshInfo: () => {
        const slot = displaySlotRef.current;
        if (slot) {
          const pv = displayPreviewMesh(docRef.current, slot);
          const m = pv.mesh;
          return {
            quads: m.quads, layers: m.layers.map((l) => ({ key: l.key, tint: l.tint, texKey: l.texKey })), bounds: m.bounds,
            displaySlot: m.displaySlot, scene: pv.scene ? { refId: pv.scene.refId, area: pv.scene.area, clip: pv.scene.clip, locked: pv.scene.locked } : null,
            fitted: !!m.fitted,
          };
        }
        const m = buildModelMesh(docRef.current, {});
        return { quads: m.quads, layers: m.layers.map((l) => ({ key: l.key, tint: l.tint, texKey: l.texKey })), bounds: m.bounds, displaySlot: m.displaySlot };
      },
      canvasUrl: () => canvasRef.current?.toDataURL('image/png') || '',
      /* B4 调试入口 */
      displaySlot: () => displaySlotRef.current || '',
      setDisplaySlot,
      display: () => (displaySlotRef.current ? getDisplaySlot(docRef.current, displaySlotRef.current) : null),
      setDisplay: (slot, patch) => { const display = patchDisplay(docRef.current.display || {}, slot, patch); const next = patchDoc(docRef.current, { display }); applyDoc(next, { snapshot: true }); return next.display; },
      /* B6 调试入口 */
      displayRef: () => displayRefRef.current || '',
      setDisplayRef,
      displayScene: () => {
        const slot = displaySlotRef.current;
        if (!slot) return null;
        const refId = displayRefRef.current || defaultDisplayRef(slot);
        const sc = getDisplayScene(slot, refId);
        return sc ? JSON.parse(JSON.stringify({
          slotId: sc.slotId, refId: sc.refId, refs: sc.refs, defaultRef: sc.defaultRef, locked: sc.locked,
          camera: sc.camera, area: sc.area, clip: sc.clip, overlay: sc.overlay, has3dRef: sc.has3dRef,
        })) : null;
      },
      applyPreset: (id, opts = {}) => applyDisplayPresetAction(id, !!opts.all),
      resetDisplayChannel: (slot, channel) => {
        const display = resetDisplayChannel(docRef.current.display || {}, slot || displaySlotRef.current, channel);
        const next = patchDoc(docRef.current, { display }); applyDoc(next, { snapshot: true }); return next.display;
      },
      setDisplayFit: (v) => {
        const slot = displaySlotRef.current; if (!slot) return null;
        const display = patchDisplay(docRef.current.display || {}, slot, { fit_to_frame: !!v });
        const next = patchDoc(docRef.current, { display }); applyDoc(next, { snapshot: true }); return next.display;
      },
      overlayRect: () => {
        const el = guiCropRef.current, c = canvasRef.current;
        if (!el || !c || el.style.display === 'none') return null;
        const er = el.getBoundingClientRect(), cr = c.getBoundingClientRect();
        return { left: er.left - cr.left, top: er.top - cr.top, width: er.width, height: er.height, slot: displaySlotRef.current || '' };
      },
      refLayers: () => (rendRef.current?.refLayers || []).map((l) => ({ key: l.key, count: l.count, hasTex: !!l.tex, tint: l.tint })),
      refReady: () => {
        const slot = displaySlotRef.current;
        if (!slot) return true;
        const refId = displayRefRef.current || defaultDisplayRef(slot);
        const ref = buildDisplayReference(refId, slot);
        const list = refTextureList(ref);
        return list.every((t) => {
          const e = REF_IMG_CACHE.get(t.key);
          return !!(e && e.ready && !e.error);
        });
      },
      refImageLoaded: () => {
        const slot = displaySlotRef.current;
        if (!slot) return false;
        const refId = displayRefRef.current || defaultDisplayRef(slot);
        const ref = buildDisplayReference(refId, slot);
        const list = refTextureList(ref);
        if (!list.length) return true;
        return list.every((t) => {
          const e = REF_IMG_CACHE.get(t.key);
          return !!(e && e.ready && !e.error);
        });
      },
      mirror: (opts) => { const r = mirrorSel(opts || {}); return r ? { changed: !!r.changed, uuid: r.uuid, created: !!r.created, updated: !!r.updated, removed: r.removed || null, centered: !!r.centered } : null; },
      samples: () => listSamples(),
      loadSample: (id) => loadSampleModel(id),
      importMcmeta: (text) => applyMcmetaText(text),
      texturesReady: () => (docRef.current.textures || []).every((t) => !t.source || !String(t.source).startsWith('data:') || !!ensureTextureImage(t)?.ready),
      paintState: () => ({ open: !!painterInfoRef.current, texUuid: painterInfoRef.current?.texUuid || null, tool: paintToolRef.current, color: paintColorRef.current }),
      uvState: () => {
        const cube = selRef.current ? findCube(docRef.current, selRef.current) : null;
        const face = cube ? cube.faces[faceRef.current] : null;
        const el = uvPanelRef.current, rectEl = el?.querySelector('.uv-rect');
        return {
          uv: face ? face.uv.slice() : null, face: faceRef.current,
          panel: el ? el.getBoundingClientRect().toJSON() : null,
          rect: rectEl ? rectEl.getBoundingClientRect().toJSON() : null,
          dragging: !!uvDragRef.current, boxUV: !!cube?.box_uv,
        };
      },
      seekAnim: (ratio) => seekAnimRatio(ratio),
      animView: () => ({ ...animViewRef.current, time: animTimeRef.current, paused: animPausedRef.current }),
      tickAnim: (t) => { animTimeRef.current = Number(t) || 0; animOffsetRef.current = animTimeRef.current; animPausedRef.current = true; setAnimPausedState(true); rebuild(); return animTimeRef.current; },
      resumeAnim: () => { animOffsetRef.current = animTimeRef.current; animBaseRef.current = (typeof performance !== 'undefined' ? performance.now() : Date.now()); animPausedRef.current = false; setAnimPausedState(false); },
      animTime: () => animTimeRef.current,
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
  }, [addCube, deleteCube, dupCube, undo, redo, applyDoc, setTool, setAxis, setMarqueeMode, setMarqueeTarget, setSel, setSelGroup, toggleGroupSelection, selectCubes, toggleCubeSelection, currentPivotWorld, addGroupAction, groupSelectedCubes, moveNodeAction, moveNodeRelativeAction, patchGroupUndo, patchNodeUndo, toggleGroupOpen, copySelection, pasteSelection, duplicateSelection, deleteSelection, deleteGroup, setFace, focusAll, seekAnimRatio]);

  /* ── 渲染 ── */
  const numProps = { digits: 2, step: 0.25, style: { width: 46 } };
  const resOptions = useMemo(() => {
    const cur = `${doc.resolution.width}x${doc.resolution.height}`;
    const list = [{ k: '16x16', w: 16, h: 16 }, { k: '32x32', w: 32, h: 32 }, { k: '64x64', w: 64, h: 64 }];
    if (!list.some((r) => r.k === cur)) list.push({ k: cur, w: doc.resolution.width, h: doc.resolution.height });
    return list;
  }, [doc.resolution.width, doc.resolution.height]);
  const sampleList = useMemo(() => listSamples(), []);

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
            <input ref={mcmetaInputRef} type="file" accept=".mcmeta,.json,application/json" style={{ display: 'none' }}
              onChange={(e) => { onMcmetaFile(e.target.files?.[0]); e.target.value = ''; }} />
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
        <select className="sel" value={`${doc.resolution.width}x${doc.resolution.height}`} title="模型分辨率（UV 单位）"
          onChange={(e) => { const [w, h] = e.target.value.split('x').map(Number); applyDoc(patchDoc(docRef.current, { resolution: { width: w, height: h } }), { snapshot: true }); }}>
          {resOptions.map((r) => <option key={r.k} value={r.k}>{r.w}×{r.h}</option>)}
        </select>
        <span className="divider" />
        <select className="sel model-samplesel" value="" title="加载内置样本模型（门 / 路灯 / 栅栏柱 / 盔甲架）"
          onChange={(e) => { const v = e.target.value; if (v) loadSampleModel(v); e.target.value = ''; }}>
          <option value="">样本…</option>
          {sampleList.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </AreaHeader>

      <div className="area-body model-body">
        {/* 左轨：大纲树（组 / 立方体）+ 贴图 */}
        <div className="model-rail">
          <div className="model-railhd">大纲 <span>{cubeEntries.length} 立方体{groupCount ? ` · ${groupCount} 组` : ''}</span>
            <button className="model-add" title="新建立方体" onClick={addCube}><Plus size={12} /></button>
            <button className="model-add model-addgroup" title="新建组（选中组时为子组）" onClick={() => addGroupAction()}><FolderTree size={12} /></button>
          </div>
          <div className="model-tree" onContextMenu={(e) => {
            if (e.target.closest('.model-group,.model-cube')) return;
            openContextMenu(e, 'root', null);
          }}>
            {treeRows.map((row) => row.type === 'group' ? (
              <div
                key={row.uuid}
                className={`model-group ${selGroups.includes(row.uuid) ? 'on' : ''} ${selGroup === row.uuid ? 'primary' : ''} ${row.hidden ? 'is-hidden' : ''} ${row.locked ? 'is-locked' : ''} ${dragOver === `${row.uuid}:inside` ? 'dragover-inside' : dragOver && dragOver.startsWith(`${row.uuid}:`) ? 'dragover-edge' : ''}`}
                style={{ marginLeft: row.depth * 12 }}
                draggable={!row.locked}
                onDragStart={(e) => dragRowStart(e, row.uuid)}
                onDragEnd={dragRowEnd}
                onDragOver={(e) => dragRowOver(e, row)}
                onDrop={(e) => dragRowDrop(e, row)}
                onContextMenu={(e) => openContextMenu(e, 'group', row.uuid)}
              >
                <button className="mg-caret" title={row.isOpen ? '折叠组' : '展开组'}
                  onClick={(e) => { e.stopPropagation(); toggleGroupOpen(row.uuid); }}>
                  {row.isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                </button>
                {renameTarget?.kind === 'group' && renameTarget.uuid === row.uuid ? (
                  <span className="mg-pick mg-renaming" title="行内重命名组（Enter 提交 / Esc 取消）">
                    <FolderTree size={11} className="mg-ico" />
                    <InlineRename initial={row.name}
                      onCommit={(v) => commitRename('group', row.uuid, v)}
                      onCancel={() => setRenameTarget(null)} />
                  </span>
                ) : (
                  <button className="mg-pick" title={`${row.name} · ${row.group.children.length} 个子节点（双击改名 / 右键菜单 / Shift·Ctrl 多选组 / 拖到行中间成为子组）`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (e.shiftKey || e.ctrlKey || e.metaKey) toggleGroupSelection(row.uuid, true);
                      else setSelGroup(row.uuid);
                    }}
                    onDoubleClick={(e) => { e.stopPropagation(); beginRename('group', row); }}>
                    <FolderTree size={11} className="mg-ico" />
                    <span className="mg-name">{row.name}</span>
                  </button>
                )}
                <button className={`mc-ico mg-eye ${row.hidden ? 'off' : ''}`}
                  title={row.hidden ? '显示组（visibility=true）' : '隐藏组（visibility=false）'}
                  onClick={(e) => { e.stopPropagation(); setGroupFlag(row.uuid, 'visibility', row.group.visibility === false); }}>
                  {row.hidden ? <EyeOff size={11} /> : <Eye size={11} />}
                </button>
                <button className={`mc-ico mg-lock ${row.locked ? 'on' : ''}`}
                  title={row.locked ? '解锁组' : '锁定组'}
                  onClick={(e) => { e.stopPropagation(); setGroupFlag(row.uuid, 'locked', !(row.group.locked === true)); }}>
                  <Lock size={11} />
                </button>
                <button className={`mc-ico mg-export ${row.noExport ? 'off' : ''}`}
                  title={row.noExport ? '不导出（export=false）' : '导出（export=true）'}
                  onClick={(e) => { e.stopPropagation(); setGroupFlag(row.uuid, 'export', row.group.export === false); }}>
                  <Download size={11} />
                </button>
              </div>
            ) : (
              <div
                key={row.uuid}
                className={`model-cube ${selList.includes(row.uuid) ? 'on' : ''} ${sel === row.uuid ? 'primary' : ''} ${row.hidden ? 'is-hidden' : ''} ${row.locked ? 'is-locked' : ''} ${dragOver === `${row.uuid}:before` ? 'dragover-before' : dragOver === `${row.uuid}:after` ? 'dragover-after' : ''}`}
                style={{ marginLeft: row.depth * 12 }}
                draggable={!row.locked}
                onDragStart={(e) => dragRowStart(e, row.uuid)}
                onDragEnd={dragRowEnd}
                onDragOver={(e) => dragRowOver(e, row)}
                onDrop={(e) => dragRowDrop(e, row)}
                onContextMenu={(e) => openContextMenu(e, 'cube', row.uuid)}
              >
                {renameTarget?.kind === 'cube' && renameTarget.uuid === row.uuid ? (
                  <span className="mc-pick mc-renaming" title="行内重命名立方体（Enter 提交 / Esc 取消）">
                    <InlineRename initial={row.name}
                      onCommit={(v) => commitRename('cube', row.uuid, v)}
                      onCancel={() => setRenameTarget(null)} />
                  </span>
                ) : (
                  <button className="mc-pick"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (e.shiftKey || e.ctrlKey || e.metaKey) toggleCubeSelection(row.uuid, true);
                      else setSel(row.uuid);
                    }}
                    onDoubleClick={(e) => { e.stopPropagation(); beginRename('cube', row); }}
                    title={`${row.name} · ${row.cube.from.join(',')} → ${row.cube.to.join(',')}（双击改名 / 右键菜单 / Shift/Ctrl 多选）`}>
                    <span className="mc-name">{row.name}</span>
                    <i className="mono">{Math.abs(row.cube.to[0] - row.cube.from[0])}×{Math.abs(row.cube.to[1] - row.cube.from[1])}×{Math.abs(row.cube.to[2] - row.cube.from[2])}</i>
                  </button>
                )}
                <button className={`mc-ico ${row.cube.visibility === false ? 'off' : ''}`}
                  title={row.cube.visibility === false ? '显示立方体' : '隐藏立方体'}
                  onClick={(e) => { e.stopPropagation(); patchNodeUndo(row.uuid, { visibility: row.cube.visibility === false }); }}>
                  {row.cube.visibility === false ? <EyeOff size={10} /> : <Eye size={10} />}
                </button>
                <button className={`mc-ico ${row.cube.locked ? 'on' : ''}`}
                  title={row.cube.locked ? '解锁立方体' : '锁定立方体'}
                  onClick={(e) => { e.stopPropagation(); patchNodeUndo(row.uuid, { locked: !(row.cube.locked === true) }); }}>
                  <Lock size={10} />
                </button>
                <button className="mc-ico" title="复制" onClick={(e) => { e.stopPropagation(); dupCube(row.uuid); }}><Copy size={11} /></button>
                <button className="mc-ico" title="删除 (Delete)" onClick={(e) => { e.stopPropagation(); deleteCube(row.uuid); }}><Trash2 size={11} /></button>
              </div>
            ))}
            {!treeRows.length ? (
              <div className="model-empty">还没有节点<br /><button className="btn" onClick={addCube}><Plus size={11} /> 新建立方体</button></div>
            ) : null}
            <div className={`model-rootdrop ${dragOver === 'root' ? 'over' : ''}`}
              onDragOver={(e) => {
                if (!dragListFromEvent(e).length) return;
                e.preventDefault(); e.stopPropagation();
                setDragOver('root');
              }}
              onDrop={(e) => {
                e.preventDefault(); e.stopPropagation();
                const list = dragListFromEvent(e);
                cancelDragHoverOpen(); dragNodeRef.current = null; dragListRef.current = []; setDragOver(null);
                if (list.length) moveToRootAction(list);
              }}>
              拖到此处移到根级
            </div>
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

          {/* B4：当前贴图的帧动画设置（.png.mcmeta） */}
          {activeTexture ? (
            <div className="model-texstyle">
              <div className="model-railhd" style={{ marginTop: 4 }}>
                <Film size={10} /> 贴图动画
                <span style={{ marginLeft: 'auto' }}>{activeTexInfo?.frameCount > 1 ? `${activeTexInfo.frameCount} 帧` : '静态'}</span>
              </div>
              <div className="model-tinfo mono">
                {activeTexture.width}×{activeTexture.height}
                {activeTexInfo?.frameCount > 1 ? ` · 单帧 ${activeTexInfo.frameWidth}×${activeTexInfo.frameHeight}` : ''}
              </div>
              {activeTexInfo?.frameCount > 1 ? (
                <>
                  <div className="model-inline">
                    <span className="model-lbl">frametime</span>
                    <NumberField value={activeTexture.frame_time} min={1} step={1} digits={0} style={{ width: 42 }}
                      onChange={(v) => patchActiveTex({ frame_time: Math.max(1, Math.round(v)) }, `tex:${activeTexture.uuid}:ft`)} onEnd={breakCoalesce} />
                    <Toggle value={!!activeTexture.frame_interpolate} onChange={(v) => patchActiveTex({ frame_interpolate: v })} label="插值" />
                  </div>
                  <div className="model-inline">
                    <span className="model-lbl">顺序</span>
                    <select className="sel model-ords" value={activeTexture.frame_order_type}
                      onChange={(e) => patchActiveTex({ frame_order_type: e.target.value })}>
                      <option value="loop">循环 loop</option>
                      <option value="backwards">倒放 backwards</option>
                      <option value="back_and_forth">往返 back_and_forth</option>
                      <option value="custom">自定义 custom</option>
                    </select>
                    <button className="mc-ico model-animplay" title={animPaused ? '继续播放帧动画' : '暂停帧动画预览'} onClick={toggleAnimPlay}>
                      {animPaused ? <Play size={11} /> : <Pause size={11} />}
                    </button>
                  </div>
                  {activeTexture.frame_order_type === 'custom' ? (
                    <input className="model-inp" value={activeTexture.frame_order} placeholder="0:2 2 3:3"
                      title="每项为帧下标，可用 index:time 覆盖该帧持续 tick 数"
                      onChange={(e) => patchActiveTex({ frame_order: e.target.value }, `tex:${activeTexture.uuid}:order`)} onBlur={breakCoalesce} />
                  ) : null}
                  {activeTimeline ? (
                    <div className="model-ftimeline">
                      <div className="model-ftlhd">
                        <span>帧时间条</span>
                        <span className="mono">第 {animView.stepIndex + 1}/{activeTimeline.steps.length} 步 · 帧 {animView.frame}</span>
                      </div>
                      <div
                        ref={animBarRef}
                        className="model-animbar"
                        data-frame={animView.frame}
                        data-step={animView.stepIndex}
                        onPointerDown={animBarDown}
                        onPointerMove={animBarMove}
                        onPointerUp={animBarUp}
                        onPointerCancel={animBarUp}
                        title="按住或拖动定位预览帧（自动暂停播放）"
                      >
                        <div className="model-animcells">
                          {activeTimeline.steps.map((st, i) => (
                            <div
                              key={i}
                              className={`model-animcell ${animView.stepIndex === i ? 'on' : ''}`}
                              data-step={i}
                              data-frame={st.frame}
                              style={{ flexGrow: Math.max(1, st.ticks) }}
                              title={`第 ${i + 1} 步 · 帧 ${st.frame} · ${st.ticks} tick`}
                            >
                              <FrameThumb tex={activeTexture} frameIndex={st.frame} info={activeTexInfo} tick={texTick} />
                              <span>{st.frame}</span>
                            </div>
                          ))}
                        </div>
                        <div className="model-animline" style={{ left: `${clamp(animView.ratio, 0, 1) * 100}%` }} />
                      </div>
                    </div>
                  ) : null}
                </>
              ) : (
                <div className="model-tinfo">静态贴图（竖条多帧图按比例自动识别，或用 .mcmeta 指定 width/height）</div>
              )}
              <div className="model-texbtns">
                <button className="btn ghost model-mcmeta-btn" title="导入 .png.mcmeta，把 frametime / interpolate / frames 应用到当前贴图"
                  onClick={() => mcmetaInputRef.current?.click()}><Upload size={11} /> 导入 mcmeta</button>
              </div>
            </div>
          ) : null}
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
            style={{ cursor: displaySlot ? (dispScene?.locked ? 'default' : 'grab') : (tool === 'move' && (sel || selGroup)) ? 'grab' : tool === 'select' ? 'default' : 'crosshair' }}
          />
          <div ref={guiCropRef} className="model-guicrop" style={{ display: 'none' }}>
            <span>GUI 16×16 · ±3.2001</span>
          </div>
          {displaySlot && guiOverlay === 'inventory_nine' ? (
            <div className="model-guiref model-guiref-nine" title="参考：物品栏九格（GUI 槽位；Blockbench inventory_nine 2D 参考）">
              {Array.from({ length: 9 }).map((_, i) => (
                <span key={i} className={`slot${i === 0 ? ' on' : ''}`} style={{ backgroundImage: 'url(/hud/gui/sprites/widget/slot_frame.png)' }} />
              ))}
            </div>
          ) : null}
          {displaySlot && guiOverlay === 'inventory_full' ? (
            <div className="model-guiref model-guiref-full" title="参考：完整物品栏（GUI 槽位；Blockbench inventory_full 2D 参考）">
              <img src="/hud/gui/container/inventory.png" alt="inventory reference" />
            </div>
          ) : null}
          {displaySlot && guiOverlay === 'hud' ? (
            <>
              <div className="model-guiref model-guiref-hud" title="参考：HUD 快捷栏（GUI 槽位）" style={{ backgroundImage: 'url(/hud/gui/sprites/hud/hotbar.png)' }} />
              <div className="model-guiref-cross" title="参考：HUD 准星" style={{ backgroundImage: 'url(/hud/gui/sprites/hud/crosshair.png)' }} />
            </>
          ) : null}
          {displaySlot && guiOverlay === 'crosshair' ? (
            <div className="model-guiref-cross" title="第一人称准星参考" style={{ backgroundImage: 'url(/hud/gui/sprites/hud/crosshair.png)' }} />
          ) : null}
          <div
            ref={pivotRef}
            className={`model-pivot tool-${tool}`}
            style={{ display: 'none' }}
            title="枢轴 origin：拖拽移动立方体 origin / 组枢轴（相机平面）；靠近角点自动吸附，Alt 关闭"
            onPointerDown={onPivotDown}
            onPointerMove={onPivotMove}
            onPointerUp={onPivotUp}
            onPointerCancel={onPivotUp}
            onContextMenu={(e) => e.preventDefault()}
          />
          <div ref={marqueeRef} className="model-marquee" style={{ display: 'none' }} />
          <svg ref={lassoRef} className="model-lasso" style={{ display: 'none' }}>
            <polygon ref={lassoPathRef} points="" />
          </svg>
          <svg
            ref={gizmoRef}
            className="model-gizmo"
            style={{ display: 'none' }}
            onPointerMove={onGizmoMove}
            onPointerUp={onGizmoUp}
            onPointerCancel={onGizmoUp}
            onContextMenu={(e) => e.preventDefault()}
          >
            {['x', 'y', 'z'].map((a) => (
              <g key={a} data-axis={a} className={`gizmo-axis gizmo-${a}`}>
                <title>{`拖动 ${a.toUpperCase()} 轴`}</title>
                <line className="gizmo-line" />
                <line className="gizmo-hit" onPointerDown={(e) => onGizmoDown(e, a)} />
                <polygon className="gizmo-head" onPointerDown={(e) => onGizmoDown(e, a)} />
                <text className="gizmo-label" onPointerDown={(e) => onGizmoDown(e, a)}>{a.toUpperCase()}</text>
                <g className="gizmo-neg">
                  <title>{`拖动 -${a.toUpperCase()} 轴：缩放（向外放大 / 向内缩小）`}</title>
                  <line className="gizmo-line" />
                  <line className="gizmo-hit" onPointerDown={(e) => onGizmoDown(e, a, -1)} />
                  <polygon className="gizmo-head" onPointerDown={(e) => onGizmoDown(e, a, -1)} />
                  <text className="gizmo-label" onPointerDown={(e) => onGizmoDown(e, a, -1)}>−{a.toUpperCase()}</text>
                </g>
              </g>
            ))}
            {['x', 'y', 'z'].map((a) => (
              <g key={`ring-${a}`} data-ring={a} className={`gizmo-ring gizmo-${a}`}>
                <title>{`拖动 ${a.toUpperCase()} 旋转弧：绕 ${a.toUpperCase()} 轴旋转`}</title>
                <polyline className="gizmo-ring-line" fill="none" />
                <polyline className="gizmo-ring-hit" fill="none" onPointerDown={(e) => onRingDown(e, a)} />
              </g>
            ))}
            <g data-ring="e" className="gizmo-ering">
              <title>拖动外圈：绕相机视线自由旋转（E 环）</title>
              <polyline className="gizmo-ering-line" fill="none" />
              <polyline className="gizmo-ering-hit" fill="none" onPointerDown={(e) => onRingDown(e, 'e')} />
            </g>
            {Object.keys(SCALE_PLANES).map((key) => (
              <g key={`plane-${key}`} data-plane={key} className={`gizmo-plane gizmo-plane-${key}`}>
                <title>{`拖动 ${key.toUpperCase()} 平面手柄：缩放 ${SCALE_PLANES[key].axes.map((a) => a.toUpperCase()).join('/')} 两轴`}</title>
                <polygon className="gizmo-plane-fill" onPointerDown={(e) => onPlaneDown(e, key)} />
              </g>
            ))}
            <g className={`gizmo-center gizmo-center-${tool}`} data-handle="center">
              <title>{tool === 'scale' ? '拖动中心方框：三轴等比缩放' : '拖动中心方框：在相机平面自由移动'}</title>
              <rect className="gizmo-center-hit" onPointerDown={onCenterDown} />
              <rect className="gizmo-center-box" rx="2" />
            </g>
          </svg>
          {displaySlot ? (
            <div className="model-dispbadge" title="展示模式为只读预览：画布不拾取/不移动；在右栏修改 display 参数">
              <Monitor size={11} /> {DISPLAY_SLOT_LABELS[displaySlot] || displaySlot}
              <span className="mono">{displaySlot}</span>
            </div>
          ) : null}
          <div className="struct-tools model-tools">
            <button className="model-fit" title="取景：把整个模型放进画面（Home）" onClick={focusAll}><Focus size={13} /></button>
            <span className="struct-sep" />
            <IconButton icon={Undo2} title="撤销 (Ctrl+Z)" size={13} disabled={!hist.undo} onClick={undo} />
            <IconButton icon={Redo2} title="重做 (Ctrl+Shift+Z / Ctrl+Y)" size={13} disabled={!hist.redo} onClick={redo} />
            <span className="struct-sep" />
            <IconButton icon={MousePointer2} title="选择工具：点击选中 / Shift·Ctrl 多选 / Ctrl+拖空白框选或套索（+Shift 加选 / +Alt 减选） / 拖空白旋转视角" size={13} on={tool === 'select'} onClick={() => setTool('select')} />
            <IconButton icon={Lasso} title="套索选择：选择工具下 Ctrl/Cmd+拖空白自由圈选（Shift 加选 / Alt 减选；再点切回矩形框选）" size={13} on={tool === 'select' && marqueeMode === 'lasso'} onClick={() => { setTool('select'); setMarqueeMode(marqueeMode === 'lasso' ? 'box' : 'lasso'); }} />
            <IconButton icon={FolderTree} title="框选/套索按组：开启后 Ctrl/Cmd+拖空白框选/套索命中组内任一可见立方体即选中其顶层组；再点切回按立方体" size={13} on={tool === 'select' && marqueeTarget === 'group'} onClick={() => { setTool('select'); setMarqueeTarget(marqueeTarget === 'group' ? 'cube' : 'group'); }} />
            <IconButton icon={Move3d} title="移动工具：拖 X/Y/Z 轴沿轴移动 · 拖中心方框在相机平面移动 · 或拖画布平移 XZ（Shift 上下）" size={13} on={tool === 'move'} onClick={() => setTool('move')} />
            <IconButton icon={Rotate3d} title="旋转工具：拖 X/Y/Z 半圆环绕轴旋转 · 拖外圈 E 绕相机视线自由旋转，或画布左右拖（Shift 15° 吸附）" size={13} on={tool === 'rotate'} onClick={() => setTool('rotate')} />
            <IconButton icon={Scaling} title="缩放工具：拖 X/Y/Z 轴（± 双向）或 XY/XZ/YZ 平面手柄缩放双轴 · 拖中心方框三轴等比（Shift 0.1 吸附）" size={13} on={tool === 'scale'} onClick={() => setTool('scale')} />
            <IconButton icon={Crosshair} title="枢轴工具：拖金点移动 origin；靠近立方体角点自动吸附，Alt 拖动关闭吸附" size={13} on={tool === 'pivot'} onClick={() => setTool('pivot')} />
            {tool !== 'select' && tool !== 'move' ? (
              <span className="model-axisgroup" title="旋转 / 缩放轴">
                {['x', 'y', 'z'].map((a) => (
                  <button key={a} className={`model-axisbtn ${axis === a ? 'on' : ''}`} title={`轴 ${a.toUpperCase()}`}
                    onClick={() => setAxis(a)}>{a.toUpperCase()}</button>
                ))}
              </span>
            ) : null}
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
          <div className="struct-hint model-hint">{displaySlot
            ? '展示模式（只读）：左键/右键拖拽旋转 · Shift+拖拽平移 · 滚轮缩放 · 右栏调 display 变换'
            : '左键点选 · Shift/Ctrl 多选 · Ctrl+拖空白框选/套索（+Shift 加选 · +Alt 减选） · 拖空白旋转 · 中/右键旋转 · Shift+拖拽平移 · 滚轮缩放 · M/R/S 手柄：移动轴/中心平面 · 旋转半圆环/外圈自由转 · 缩放 ± 轴/平面/中心等比 · 金点改 origin（角点吸附） · Ctrl+G 编组 · Ctrl+C/V 复制粘贴'}</div>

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

          {/* 像素画笔（B7：铅笔 / 橡皮 / 油漆桶 / 吸管） */}
          {painter && painterTex ? (
            <div className="model-painter">
              <div className="mp-hd">
                <span>贴图绘制 · {painterTex.name}</span>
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
                  title={paintTool === 'picker' ? '吸管：点击贴图取色' : paintTool === 'bucket' ? '油漆桶：左键填充连通同色区 · 右键/Shift+左键清除' : paintTool === 'eraser' ? '橡皮：左键擦除为透明' : '铅笔：左键涂色 · 右键/Shift+左键擦除'}
                />
                {painterTex.width <= 32 && painterTex.height <= 32 ? <div className="mp-grid" style={{ backgroundSize: `${100 / painterTex.width}% ${100 / painterTex.height}%` }} /> : null}
              </div>
              <div className="mp-toolsrow">
                <div className="mp-toolbar">
                  <button className={`mp-tool ${paintTool === 'pencil' ? 'on' : ''}`} data-tool="pencil" title="铅笔 · 左键涂色，右键/Shift+左键擦除" onClick={() => setPaintTool('pencil')}><Pencil size={11} /></button>
                  <button className={`mp-tool ${paintTool === 'eraser' ? 'on' : ''}`} data-tool="eraser" title="橡皮 · 左键擦除为透明" onClick={() => setPaintTool('eraser')}><Eraser size={11} /></button>
                  <button className={`mp-tool ${paintTool === 'bucket' ? 'on' : ''}`} data-tool="bucket" title="油漆桶 · 左键填充连通同色区，右键/Shift+左键清除" onClick={() => setPaintTool('bucket')}><PaintBucket size={11} /></button>
                  <button className={`mp-tool ${paintTool === 'picker' ? 'on' : ''}`} data-tool="picker" title="吸管 · 从贴图取任意色到当前颜色" onClick={() => setPaintTool('picker')}><Pipette size={11} /></button>
                </div>
                <input type="color" className="mp-color" value={paintColor} onChange={(e) => setPaintColor(e.target.value)} title="自选颜色（任意 hex）" />
                <span className="mp-hex mono">{paintColor.toUpperCase()}</span>
              </div>
              <div className="mp-swatches">
                {PALETTE.map((c) => (
                  <button key={c} className={`mp-sw ${paintColor === c ? 'on' : ''}`} style={{ background: c }} title={c} onClick={() => setPaintColor(c)} />
                ))}
              </div>
              <div className="mp-hint">
                {paintTool === 'pencil' ? '铅笔：左键涂色 · 右键/Shift+左键擦除 · 拖动连续补点 · 一笔一步撤销'
                  : paintTool === 'eraser' ? '橡皮：左键擦除为透明 · 拖动连续擦除 · 一笔一步撤销'
                  : paintTool === 'bucket' ? '油漆桶：左键填充 4 邻接同色区 · 右键/Shift+左键清除连通区'
                  : '吸管：点击任意像素取色（透明像素不改色）'}
              </div>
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

            {/* B8：父模型 parent（Java 模型链） */}
            <div className="model-lbl">父模型 parent <i>写入模型 JSON；同包父模型需另导出</i></div>
            <div className="model-inline">
              <input className="model-inp model-parentinp" list="model-parent-list" value={doc.parent} spellCheck={false}
                placeholder="minecraft:block/cube_all 或 mccs:block/base"
                title="Java 模型 parent；不写命名空间按 minecraft 解析；本包不会自动附带同包父模型"
                onChange={(e) => patchParent(e.target.value)} onBlur={breakCoalesce} />
              <button className="mc-ico model-parentclear" title="清空 parent（自带 elements 的独立模型）" disabled={!doc.parent}
                onClick={() => { patchParent('', false); breakCoalesce(); }}><X size={10} /></button>
            </div>
            <datalist id="model-parent-list">
              {PARENT_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </datalist>
            <div className="model-tinfo model-parenthint">{doc.parent ? `导出 parent → ${resolveParentRef(doc.parent)}` : '未设置 parent：模型自带 elements 独立渲染'}</div>

            {/* B8：方块状态 variants / weighted 随机模型 */}
            <div className="struct-edhd">方块状态 <span className="model-bs-summary">{blockstateSummary(doc.blockstate)}</span></div>
            <div className="row model-row model-bs-presets">
              <button className="btn ghost model-bs-preset-default" title="一个空键变体，引用当前模型" onClick={() => setBlockstatePreset('default')}>默认</button>
              <button className="btn ghost model-bs-preset-facing" title="facing=north/east/south/west 各旋转 0/90/180/270" onClick={() => setBlockstatePreset('facing4')}>四向</button>
              <button className="btn ghost model-bs-preset-random" title="空键 + 4 个 self 旋转模型，等权随机出现" onClick={() => setBlockstatePreset('random')}>随机朝向</button>
              <button className="btn ghost model-bs-clear" title="清空显式变体，导出回退旧 none/facing4" onClick={() => setBlockstatePreset('none')}>清空</button>
            </div>
            {bsWarnings.length ? <div className="model-tinfo model-warn model-bs-warn">{bsWarnings.join('；')}</div> : null}
            {doc.blockstate.variants.length === 0 ? (
              <div className="model-tinfo">未配置显式变体：导出单模型 blockstate；随机/多模型可用上方「四向」「随机朝向」，或点下方「+ 变体」。</div>
            ) : null}
            {doc.blockstate.variants.map((v, vi) => (
              <div className="model-bs-variant" data-v={vi} key={vi}>
                <div className="model-inline">
                  <input className="model-inp model-bs-key" value={v.key} spellCheck={false}
                    placeholder="变体键（空 = 无属性；如 facing=north）"
                    title="方块状态键：属性键=值，多属性用逗号连接；无属性方块用空字符串"
                    onChange={(e) => patchBsVariant(vi, { key: e.target.value }, `bs:key:${vi}`)} onBlur={breakCoalesce} />
                  <button className="mc-ico model-bs-delv" title="删除该变体" onClick={() => delBsVariant(vi)}><Trash2 size={10} /></button>
                </div>
                {v.entries.map((e, ei) => (
                  <div className="model-bs-entry" data-v={vi} data-e={ei} key={ei}>
                    <div className="model-inline">
                      <input className="model-inp model-bs-model" value={e.model} spellCheck={false}
                        placeholder="self / 短名 / ns:block/模型"
                        title="模型引用：self（当前模型）、短名（本包同 kind）、block/x、ns:block/x 或 minecraft:block/x"
                        onChange={(ev) => patchBsEntry(vi, ei, { model: ev.target.value }, `bs:model:${vi}:${ei}`)} onBlur={breakCoalesce} />
                      <span className="model-bs-weightwrap" title="权重：正整数，默认 1；同一变体多项按权重占比随机">
                        <NumberField value={e.weight} min={1} step={1} digits={0} style={{ width: 42 }}
                          onChange={(val) => patchBsEntry(vi, ei, { weight: Math.max(1, Math.round(val || 1)) }, `bs:weight:${vi}:${ei}`)} onEnd={breakCoalesce} />
                      </span>
                      <button className="mc-ico model-bs-dele" title="删除该模型项" onClick={() => delBsEntry(vi, ei)}><X size={10} /></button>
                    </div>
                    <div className="model-inline model-bs-opts">
                      <span className="model-lbl">X</span>
                      <select className="sel model-bs-x" value={e.x} title="绕 X 轴旋转（90° 增量）"
                        onChange={(ev) => patchBsEntry(vi, ei, { x: Number(ev.target.value) })}>
                        {[0, 90, 180, 270].map((r) => <option key={r} value={r}>{r}°</option>)}
                      </select>
                      <span className="model-lbl">Y</span>
                      <select className="sel model-bs-y" value={e.y} title="绕 Y 轴旋转（90° 增量）"
                        onChange={(ev) => patchBsEntry(vi, ei, { y: Number(ev.target.value) })}>
                        {[0, 90, 180, 270].map((r) => <option key={r} value={r}>{r}°</option>)}
                      </select>
                      <button className={`model-ax model-bs-uvlock ${e.uvlock ? 'on' : ''}`} title="uvlock：旋转模型但锁定贴图方向"
                        onClick={() => patchBsEntry(vi, ei, { uvlock: !e.uvlock })}>uv</button>
                    </div>
                  </div>
                ))}
                <button className="btn ghost model-bs-adde" title="给这个变体加一个随机模型项" onClick={() => addBsEntry(vi)}><Plus size={10} /> 模型项</button>
              </div>
            ))}
            <div className="row model-row">
              <button className="btn ghost model-bs-addv" title="新增方块状态变体（默认空键 + self）" onClick={addBsVariant}><Plus size={10} /> 变体</button>
            </div>

            {/* B8：26.4 物品定义（单模型 / range_dispatch 阈值覆盖） */}
            <div className="struct-edhd">物品模型 <span className="model-item-summary">{itemDefinitionSummary(itemDef)}</span></div>
            <div className="model-inline">
              <span className="model-lbl" style={{ margin: 0 }}>类型</span>
              <select className="sel model-itemtype" style={{ flex: 1, minWidth: 0 }} value={itemDef.type}
                title="assets/<ns>/items/<name>.json 的 model.type；26.4 用 range_dispatch 取代旧 item overrides"
                onChange={(e) => setItemDefType(e.target.value)}>
                <option value="model">直接模型 · minecraft:model</option>
                <option value="range_dispatch">阈值覆盖 · minecraft:range_dispatch</option>
              </select>
            </div>
            {itemDef.type === 'range_dispatch' ? (
              <>
                <div className="model-lbl">property <i>数值属性；旧 item overrides 的 26.4 替代</i></div>
                <select className="sel model-itemprop" value={itemDef.property} title="range_dispatch property"
                  onChange={(e) => { patchItemDef({ property: e.target.value }); breakCoalesce(); }}>
                  {ITEM_MODEL_PROPERTIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  {!ITEM_MODEL_PROPERTIES.some((p) => p.id === itemDef.property) ? <option value={itemDef.property}>{itemDef.property}</option> : null}
                </select>
                {itemExtras.includes('normalize') ? (
                  <div className="model-inline model-item-normrow">
                    <span className="model-item-normalize"><Toggle value={itemDef.normalize} onChange={(v) => { patchItemDef({ normalize: !!v }); breakCoalesce(); }} label="normalize（按最大耐久/堆叠上限归一到 0..1；默认 true）" /></span>
                  </div>
                ) : null}
                {itemExtras.includes('index') ? (
                  <div className="model-inline">
                    <span className="model-lbl" style={{ margin: 0 }}>index</span>
                    <span className="model-item-index"><NumberField value={itemDef.index} min={0} step={1} digits={0} style={{ width: 52 }}
                      onChange={(v) => patchItemDef({ index: Math.max(0, Math.round(v || 0)) }, 'item:index')} onEnd={breakCoalesce} /></span>
                    <span className="model-lbl"><i>custom_model_data floats 下标</i></span>
                  </div>
                ) : null}
                {itemExtras.includes('target') ? (
                  <div className="model-inline">
                    <span className="model-lbl" style={{ margin: 0 }}>target</span>
                    <select className="sel model-item-target" value={itemDef.target} title="compass target"
                      onChange={(e) => { patchItemDef({ target: e.target.value }); breakCoalesce(); }}>
                      <option value="spawn">spawn · 世界出生点</option>
                      <option value="lodestone">lodestone · 磁石</option>
                    </select>
                  </div>
                ) : null}
                {itemExtras.includes('wobble') ? (
                  <div className="model-inline model-item-normrow">
                    <span className="model-item-wobble"><Toggle value={itemDef.wobble} onChange={(v) => { patchItemDef({ wobble: !!v }); breakCoalesce(); }} label="wobble（默认 true；false 时指针不摆动）" /></span>
                  </div>
                ) : null}
                {itemExtras.includes('natural_only') ? (
                  <div className="model-inline model-item-normrow">
                    <span className="model-item-naturalonly"><Toggle value={itemDef.natural_only} onChange={(v) => { patchItemDef({ natural_only: !!v }); breakCoalesce(); }} label="natural_only（默认 true；仅自然维度）" /></span>
                  </div>
                ) : null}
                {itemExtras.includes('remaining') ? (
                  <div className="model-inline model-item-normrow">
                    <span className="model-item-remaining"><Toggle value={itemDef.remaining} onChange={(v) => { patchItemDef({ remaining: !!v }); breakCoalesce(); }} label="remaining（用剩余使用 tick 而非已用）" /></span>
                  </div>
                ) : null}
                {itemExtras.includes('period') ? (
                  <div className="model-inline">
                    <span className="model-lbl" style={{ margin: 0 }}>period</span>
                    <span className="model-item-period"><NumberField value={itemDef.period} min={0.01} step={1} digits={2} style={{ width: 52 }}
                      onChange={(v) => patchItemDef({ period: v }, 'item:period')} onEnd={breakCoalesce} /></span>
                  </div>
                ) : null}
                <div className="model-inline">
                  <span className="model-lbl" style={{ margin: 0 }}>scale</span>
                  <span className="model-item-scale"><NumberField value={itemDef.scale} step={0.1} digits={3} style={{ width: 56 }}
                    onChange={(v) => patchItemDef({ scale: v }, 'item:scale')} onEnd={breakCoalesce} /></span>
                  <span className="model-lbl"><i>属性值乘数，默认 1 省略</i></span>
                </div>
                <div className="model-lbl">fallback <i>没有阈值命中时渲染的模型</i></div>
                <input className="model-inp model-item-fallback" value={itemDef.fallback} spellCheck={false}
                  placeholder="self / 短名 / ns:item/模型 / minecraft:item/模型"
                  onChange={(e) => patchItemDef({ fallback: e.target.value }, 'item:fallback')} onBlur={breakCoalesce} />
                <div className="model-lbl">entries <i>threshold ≤ 属性值时命中；导出自动按阈值升序</i></div>
                {itemDef.entries.map((e, ei) => (
                  <div className="model-il-entry" data-e={ei} key={ei}>
                    <span className="model-lbl">≥</span>
                    <span className="model-item-threshold"><NumberField value={e.threshold} step={0.01} digits={3} style={{ width: 58 }}
                      onChange={(v) => patchItemEntry(ei, { threshold: v }, `item:th:${ei}`)} onEnd={breakCoalesce} /></span>
                    <input className="model-inp model-item-model" value={e.model} spellCheck={false} placeholder="模型引用"
                      title="阈值命中的模型引用：self / 短名 / item/x / ns:item/x"
                      onChange={(ev) => patchItemEntry(ei, { model: ev.target.value }, `item:model:${ei}`)} onBlur={breakCoalesce} />
                    <button className="mc-ico model-item-dele" title="删除该阈值项" onClick={() => delItemEntry(ei)}><X size={10} /></button>
                  </div>
                ))}
                {itemWarnings.length ? <div className="model-tinfo model-warn model-item-warn">{itemWarnings.join('；')}</div> : null}
                <div className="row model-row">
                  <button className="btn ghost model-item-addentry" title="新增阈值覆盖项（阈值递增 0.25）" onClick={addItemEntry}><Plus size={10} /> 覆盖项</button>
                </div>
                <div className="model-tinfo">{'导出为 26.4 item model definition：{"model":{"type":"minecraft:range_dispatch",…}}；原版/其他命名空间的模型只引用，不写入包。'}</div>
              </>
            ) : (
              <div className="model-tinfo">{'导出单模型 {"model":{"type":"minecraft:model","model":"<ns>:<kind>/<name>"}}；切到「阈值覆盖」可配置耐久/堆叠等模型切换。'}</div>
            )}

            {/* B4：display 展示槽位 */}
            <div className="struct-edhd">展示 <span>Java display 槽位</span></div>
            <div className="model-inline">
              <Monitor size={12} color={displaySlot ? '#8fc47a' : '#7c8794'} />
              <select className="sel model-dispsel" style={{ flex: 1, minWidth: 0 }} value={displaySlot}
                title="选择物品展示槽位；「编辑视图」不套用 display 变换"
                onChange={(e) => setDisplaySlot(e.target.value)}>
                <option value="">编辑视图（无）</option>
                {DISPLAY_SLOTS.map((s) => <option key={s} value={s}>{DISPLAY_SLOT_LABELS[s]} · {s}</option>)}
              </select>
            </div>
            {displaySlot && dispSlot ? (
              <>
                <div className="model-lbl">原版预设 <i>Blockbench v5.2.4 · 单槽 / 全部槽 extend</i></div>
                <div className="model-inline">
                  <select className="sel model-presetsel" style={{ flex: 1, minWidth: 0 }} value={presetSel}
                    title="Blockbench display_presets（item / block / handheld / rod / armor_stand）"
                    onChange={(e) => setPresetSel(e.target.value)}>
                    {DISPLAY_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                  <button className="btn ghost model-presetapply" title="把预设应用到当前展示槽位（缺槽时不动文档）" onClick={() => applyDisplayPresetAction(presetSel, false)}>当前槽</button>
                  <button className="btn ghost model-presetall" title="把预设应用到它覆盖的全部槽位（缺省槽位不动）" onClick={() => applyDisplayPresetAction(presetSel, true)}>全部槽</button>
                </div>
                <div className="model-inline">
                  <span className="model-lbl" style={{ margin: 0 }}>场景参考</span>
                  <select className="sel model-refsel" style={{ flex: 1, minWidth: 0 }} value={displayRef}
                    title="Blockbench display_references：切换逐槽参考物 / 场景位置（不改模型 display 数据）"
                    onChange={(e) => setDisplayRef(e.target.value)}>
                    {displaySceneRefs(displaySlot).map((r) => <option key={r} value={r}>{DISPLAY_REF_LABELS[r] || r} · {r}</option>)}
                  </select>
                </div>
                <div className="model-lbl">rotation <i>Euler XYZ（度；左手槽预览自动取反 Y/Z）</i></div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={dispSlot.rotation[i]} step={1} digits={1} style={{ width: 50 }}
                    onChange={(v) => setDisplayField(displaySlot, 'rotation', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-lbl">translation <i>1/16 方块</i></div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={dispSlot.translation[i]} step={0.25} digits={2} style={{ width: 50 }}
                    onChange={(v) => setDisplayField(displaySlot, 'translation', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-lbl">scale</div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={dispSlot.scale[i]} step={0.05} digits={3} style={{ width: 50 }}
                    onChange={(v) => setDisplayField(displaySlot, 'scale', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-inline">
                  <span className="model-lbl" style={{ margin: 0 }}>mirror</span>
                  {[0, 1, 2].map((i) => (
                    <button key={i} className={`model-ax ${dispSlot.mirror[i] ? 'on' : ''}`}
                      title={`镜像 ${'XYZ'[i]} 轴（导出为负 scale）`}
                      onClick={() => applyDisplayPatch(displaySlot, { mirror: dispSlot.mirror.map((v, j) => (j === i ? !v : v)) })}>
                      {'XYZ'[i]}
                    </button>
                  ))}
                  <button className="btn ghost model-dispreset" style={{ marginLeft: 'auto' }} title="重置当前槽位为默认值（导出时省略）" onClick={() => resetDisplaySlot(displaySlot)}>
                    <RefreshCw size={10} /> 重置
                  </button>
                </div>
                <div className="model-lbl">rotation_pivot <i>×16；绕枢轴旋转</i>
                  <button className="model-mini-reset model-pivotreset" data-channel="rotation_pivot" title="重置 rotation_pivot"
                    onClick={() => resetDisplayChannelAction('rotation_pivot')}>↺</button>
                </div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={dispSlot.rotation_pivot[i]} step={0.1} digits={2} style={{ width: 50 }}
                    onChange={(v) => setDisplayField(displaySlot, 'rotation_pivot', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-lbl">scale_pivot <i>×16；绕枢轴缩放偏移</i>
                  <button className="model-mini-reset model-pivotreset" data-channel="scale_pivot" title="重置 scale_pivot"
                    onClick={() => resetDisplayChannelAction('scale_pivot')}>↺</button>
                </div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={dispSlot.scale_pivot[i]} step={0.1} digits={2} style={{ width: 50 }}
                    onChange={(v) => setDisplayField(displaySlot, 'scale_pivot', i, v)} onEnd={breakCoalesce} />)}
                </div>
                {displaySlot === 'gui' ? (
                  <div className="model-inline">
                    <Toggle value={!!dispSlot.fit_to_frame} onChange={(v) => applyDisplayPatch(displaySlot, { fit_to_frame: !!v })} label="fit_to_frame（仅 GUI 预览；Java 不导出）" />
                  </div>
                ) : null}
              </>
            ) : null}

            {selGroups.length > 0 && selList.length > 0 ? (
              <>
                <div className="struct-edhd">多选 <span>{selGroups.length} 组 + {selList.length} 立方体</span></div>
                <div className="model-multilist">
                  {selGroupRows.map((r) => (
                    <div key={r.uuid} className="model-multirow"><span>{r.name}</span><i className="mono">组 · {r.group.children.length} 子 · {r.uuid.slice(0, 6)}</i></div>
                  ))}
                  {selList.map((u) => {
                    const el = findCube(doc, u);
                    return el ? <div key={u} className="model-multirow"><span>{el.name}</span><i className="mono">立方体 · {el.uuid.slice(0, 6)}</i></div> : null;
                  })}
                </div>
                <div className="model-tinfo">移动 / 旋转 / 枢轴工具对全部未锁定组与立方体同时生效（已在选中组内的立方体随组移动，不重复变换）；组没有 scale。</div>
                <div className="row model-row">
                  <button className="btn ghost" title="复制选中节点 (Ctrl+C)" onClick={() => copySelection()}><Copy size={11} /> 复制</button>
                  <button className="btn ghost" title="原位克隆选中节点 (Ctrl+D)" onClick={() => duplicateSelection()}><Layers size={11} /> 克隆</button>
                  <button className="btn ghost" title="粘贴剪贴板 (Ctrl+V)" onClick={() => pasteSelection()} disabled={!hasClip}><Copy size={11} /> 粘贴</button>
                </div>
                <div className="row model-row">
                  <button className="btn ghost" title="删除所有选中组与立方体 (Delete)" onClick={() => deleteSelection()}><Trash2 size={11} /> 删除</button>
                </div>
              </>
            ) : selGroups.length > 1 ? (
              <>
                <div className="struct-edhd">多选 <span>{selGroups.length} 个组</span></div>
                <div className="model-multilist">
                  {selGroupRows.map((r) => (
                    <div key={r.uuid} className="model-multirow"><span>{r.name}</span><i className="mono">{r.group.children.length} 子 · {r.uuid.slice(0, 6)}</i></div>
                  ))}
                </div>
                <div className="model-tinfo">移动 / 旋转 / 枢轴工具以主选组 origin 为枢轴，对全部未锁定组生效；组没有 scale（对齐 Blockbench 组伪变换模型）。</div>
                <div className="row model-row">
                  <button className="btn ghost" title="复制选中组 (Ctrl+C)" onClick={() => copySelection()}><Copy size={11} /> 复制</button>
                  <button className="btn ghost" title="原位克隆选中组 (Ctrl+D)" onClick={() => duplicateSelection()}><Layers size={11} /> 克隆</button>
                  <button className="btn ghost" title="粘贴剪贴板 (Ctrl+V)" onClick={() => pasteSelection()} disabled={!hasClip}><Copy size={11} /> 粘贴</button>
                </div>
                <div className="row model-row">
                  <button className="btn ghost" title="删除所有选中组 (Delete)" onClick={() => deleteSelection()}><Trash2 size={11} /> 删除</button>
                </div>
              </>
            ) : selGroupRow ? (
              <>
                <div className="struct-edhd">组 <span className="mono">{selGroupRow.uuid.slice(0, 8)}</span></div>
                <input className="model-inp model-gname" value={selGroupRow.name} spellCheck={false} title="组名字"
                  onChange={(e) => patchGroupUndo(selGroupRow.uuid, { name: e.target.value }, `grp:${selGroupRow.uuid}:name`)}
                  onBlur={breakCoalesce} />
                <div className="model-lbl">origin <i>组枢轴（父组空间）</i></div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={selGroupRow.group.origin[i]} step={0.25} digits={2} style={{ width: 50 }}
                    onChange={(v) => patchGroupArr(selGroupRow.uuid, 'origin', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-lbl">rotation <i>欧拉角（度）</i></div>
                <div className="model-xyz">
                  {[0, 1, 2].map((i) => <NumberField key={i} value={selGroupRow.group.rotation[i]} step={1} digits={1} style={{ width: 50 }}
                    onChange={(v) => patchGroupArr(selGroupRow.uuid, 'rotation', i, v)} onEnd={breakCoalesce} />)}
                </div>
                <div className="model-inline">
                  <Toggle value={!!selGroupRow.group.mirror_uv} onChange={(v) => patchGroupUndo(selGroupRow.uuid, { mirror_uv: v })} label="mirror_uv" />
                  <Toggle value={selGroupRow.group.visibility !== false} onChange={(v) => setGroupFlag(selGroupRow.uuid, 'visibility', v)} label="显示" />
                  <Toggle value={!!selGroupRow.group.locked} onChange={(v) => setGroupFlag(selGroupRow.uuid, 'locked', v)} label="锁定" />
                </div>
                <div className="model-inline">
                  <Toggle value={selGroupRow.group.export !== false} onChange={(v) => setGroupFlag(selGroupRow.uuid, 'export', v)} label="导出" />
                  <span className="model-lbl" style={{ margin: 0 }}><Layers size={10} /> {selGroupRow.group.children.length} 子节点</span>
                  <button className="btn ghost model-addsub" style={{ marginLeft: 'auto' }} title="在这个组里新建子组" onClick={() => addGroupAction(selGroupRow.uuid)}>
                    <Plus size={10} /> 子组
                  </button>
                </div>
                <div className="row model-row">
                  <button className="btn ghost" title="复制组及整棵子树 (Ctrl+C)" onClick={() => copySelection()}><Copy size={11} /> 复制</button>
                  <button className="btn ghost" title="原位克隆组 (Ctrl+D)" onClick={() => duplicateSelection()}><Layers size={11} /> 克隆</button>
                  <button className="btn ghost" title="删除组及子树 (Delete)" onClick={() => deleteGroup(selGroupRow.uuid)}><Trash2 size={11} /> 删除</button>
                </div>
                <div className="model-tinfo">移动 / 旋转工具以组 origin 为枢轴；组没有 scale（对齐 Blockbench 的组伪变换模型）。拖到其他组行中间改父子，点箭头折叠。</div>
              </>
            ) : selList.length > 1 ? (
              <>
                <div className="struct-edhd">多选 <span>{selList.length} 个立方体</span></div>
                <div className="model-multilist">
                  {selList.map((u) => {
                    const el = findCube(doc, u);
                    return el ? <div key={u} className="model-multirow"><span>{el.name}</span><i className="mono">{el.uuid.slice(0, 6)}</i></div> : null;
                  })}
                </div>
                <div className="model-tinfo">移动 / 旋转 / 缩放 / 枢轴工具对全部未锁定节点生效；旋转和缩放轴见左上工具条 X/Y/Z。</div>
                <div className="row model-row">
                  <button className="btn ghost model-groupbtn" title="把选中立方体收进新组 (Ctrl+G)" onClick={() => groupSelectedCubes()}><FolderTree size={11} /> 编组</button>
                  <button className="btn ghost" title="复制选中立方体 (Ctrl+C)" onClick={() => copySelection()}><Copy size={11} /> 复制</button>
                </div>
                <div className="row model-row">
                  <button className="btn ghost" title="原位克隆 (Ctrl+D)" onClick={() => duplicateSelection()}><Layers size={11} /> 克隆</button>
                  <button className="btn ghost" title="粘贴剪贴板 (Ctrl+V)" onClick={() => pasteSelection()} disabled={!hasClip}><Copy size={11} /> 粘贴</button>
                  <button className="btn ghost" title="删除选中 (Delete)" onClick={() => deleteSelection()}><Trash2 size={11} /> 删除</button>
                </div>
              </>
            ) : selCube ? (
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
                <div className="model-inline">
                  <Toggle value={selCube.visibility !== false} onChange={(v) => patchNodeUndo(selCube.uuid, { visibility: v })} label="显示" />
                  <Toggle value={!!selCube.locked} onChange={(v) => patchNodeUndo(selCube.uuid, { locked: v })} label="锁定" />
                  <Toggle value={selCube.export !== false} onChange={(v) => patchNodeUndo(selCube.uuid, { export: v })} label="导出" />
                </div>
                <div className="row model-row">
                  <button className="btn ghost" onClick={() => dupCube(selCube.uuid)}><Copy size={11} /> 复制</button>
                  <button className="btn ghost" onClick={() => deleteCube(selCube.uuid)}><Trash2 size={11} /> 删除</button>
                </div>
                <div className="model-inline">
                  <button className="btn ghost model-mirrorbtn" title="沿 X=8 对称面镜像选中立方体：已有镜像则更新（默认沿用对方 UV），没有则新建 counterpart"
                    onClick={() => mirrorSel()} disabled={!selCube}><FlipHorizontal2 size={11} /> 镜像 X</button>
                  <Toggle value={mirrorUV} onChange={setMirrorUV} label="UV 也镜像" />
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
                    {selFaceTex && selFaceTex.source ? (
                      <div className="model-uvblock">
                        <div className="model-lbl">UV 面板 <i>拖矩形移动 · 拖边/角缩放（texel 对齐）</i></div>
                        <div
                          ref={uvPanelRef}
                          className={`model-uvpanel ${selCube.box_uv ? 'disabled' : ''}`}
                          data-uvw={selUvW}
                          data-uvh={selUvH}
                          style={{
                            width: `${Math.round(196 * Math.min(1, selUvW / selUvH))}px`,
                            height: `${Math.round(196 * Math.min(1, selUvH / selUvW))}px`,
                          }}
                          onPointerMove={uvPanelMove}
                          onPointerUp={endUVDrag}
                          onPointerCancel={endUVDrag}
                        >
                          <img src={selFaceTex.source} alt="" draggable={false} />
                          {selUvW <= 64 && selUvH <= 64 ? (
                            <div className="uv-grid" style={{ backgroundSize: `${100 / selUvW}% ${100 / selUvH}%` }} />
                          ) : null}
                          {selUvBox ? (
                            <div className="uv-rect" data-uvrect="" style={selUvBox} onPointerDown={(e) => startUVDrag(e, null)} title="拖动 UV 矩形整体移动">
                              {[
                                ['nw', { u: 'min', v: 'min' }], ['n', { u: null, v: 'min' }], ['ne', { u: 'max', v: 'min' }],
                                ['e', { u: 'max', v: null }], ['se', { u: 'max', v: 'max' }], ['s', { u: null, v: 'max' }],
                                ['sw', { u: 'min', v: 'max' }], ['w', { u: 'min', v: null }],
                              ].map(([h, edges]) => (
                                <span key={h} className={`uv-handle uv-${h}`} data-uvhandle={h} onPointerDown={(e) => startUVDrag(e, edges)} />
                              ))}
                            </div>
                          ) : null}
                          {selCube.box_uv ? <div className="uv-panel-tip">Box UV：先关闭 Box UV 再拖拽</div> : null}
                        </div>
                        <div className="model-tinfo">{selFaceTex.name} · {selUvW}×{selUvH} · UV [{selFace.uv.join(', ')}]</div>
                      </div>
                    ) : (
                      <div className="model-tinfo" style={{ marginBottom: 4 }}>UV 面板：当前面未绑定贴图</div>
                    )}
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
                    {/* B4：tintindex 预览染色（索引导出，颜色仅编辑器色板） */}
                    <div className="model-inline">
                      <span className="model-lbl" style={{ margin: 0 }}>tint</span>
                      <NumberField value={selFace.tint} min={-1} step={1} digits={0} style={{ width: 40 }}
                        onChange={(v) => patchSelFace({ tint: Math.max(-1, Math.trunc(v)) }, `${selCube.uuid}:${face}:tint`)} onEnd={breakCoalesce} />
                      <span className="model-tswatch" style={{ background: selFace.tint >= 0 ? tintHex(selFace.tint) : 'transparent' }}
                        title={selFace.tint >= 0 ? `tintindex ${selFace.tint} · 预览 ${tintLabel(selFace.tint) || '自定义'}` : '无 tintindex（-1，导出省略）'} />
                      <select className="sel model-tintsel" style={{ flex: 1, minWidth: 0 }}
                        value={selFace.tint >= 0 && selFace.tint < TINT_PRESETS.length ? String(selFace.tint) : selFace.tint >= TINT_PRESETS.length ? 'custom' : '-1'}
                        onChange={(e) => { const v = e.target.value; if (v === 'custom') return; patchSelFace({ tint: +v }); }}>
                        <option value="-1">无</option>
                        {TINT_PRESETS.map((p, i) => <option key={p.id} value={String(i)}>{i} · {p.label}</option>)}
                        {selFace.tint >= TINT_PRESETS.length ? <option value="custom">{selFace.tint} · 自定义</option> : null}
                      </select>
                    </div>
                  </>
                ) : null}
              </>
            ) : (
              <div className="model-empty" style={{ padding: '14px 4px' }}>在画布或左轨选一个立方体 / 组<br />点左轨 <b>+</b> 新建立方体，或文件夹按钮新建组</div>
            )}
          </div>
        </div>
      </div>
      {ctxMenu ? (
        <>
          <div className="model-ctxbackdrop" onPointerDown={closeContextMenu}
            onContextMenu={(e) => { e.preventDefault(); closeContextMenu(); }} />
          <div className="model-ctxmenu" style={{ left: ctxMenu.x, top: ctxMenu.y }}
            onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
            {(() => {
              const kind = ctxMenu.kind, uuid = ctxMenu.uuid;
              const row = uuid ? allRows.find((r) => r.uuid === uuid) : null;
              const items = [];
              if (kind === 'root') {
                items.push({ label: '新建立方体', run: addCube });
                items.push({ label: '新建组', run: () => addGroupAction(null) });
                items.push({ divider: true });
                items.push({ label: '粘贴', disabled: !hasClip, title: '粘贴剪贴板 (Ctrl+V)', run: () => pasteSelection({ parentUuid: null }) });
              } else if (kind === 'group' && row) {
                items.push({ label: '重命名', title: '行内重命名', run: () => beginRename('group', row) });
                items.push({ label: '新建子组', run: () => addGroupAction(row.uuid) });
                items.push({ divider: true });
                items.push({ label: '复制', title: 'Ctrl+C', run: () => contextCopyNode('group', uuid) });
                items.push({ label: '克隆', title: 'Ctrl+D', run: () => contextDuplicateNode('group', uuid) });
                items.push({ label: row.isOpen ? '折叠' : '展开', run: () => toggleGroupOpen(uuid) });
                items.push({ divider: true });
                items.push({ label: '删除组', danger: true, title: 'Delete', run: () => contextDeleteNode('group', uuid) });
              } else if (kind === 'cube' && row) {
                items.push({ label: '重命名', title: '行内重命名', run: () => beginRename('cube', row) });
                items.push({ divider: true });
                items.push({ label: '复制', title: 'Ctrl+C', run: () => contextCopyNode('cube', uuid) });
                items.push({ label: '克隆', title: 'Ctrl+D', run: () => contextDuplicateNode('cube', uuid) });
                items.push({ label: '删除', danger: true, title: 'Delete', run: () => contextDeleteNode('cube', uuid) });
              }
              return items.map((it, i) => it.divider
                ? <div key={`d${i}`} className="model-ctxsep" />
                : (
                  <button key={it.label} className={`model-ctxitem ${it.danger ? 'danger' : ''}`}
                    disabled={!!it.disabled} title={it.title || ''}
                    onClick={() => { setCtxMenu(null); it.run(); }}>
                    {it.label}
                  </button>
                ));
            })()}
          </div>
        </>
      ) : null}
    </>
  );
}