/* MCCamStudio · 编辑器外壳
 * 版式、交互、快捷键都照 Blender 的路子来：区域可拆可合、F3 搜索、G/R 模态变换、
 * 数字字段拖着调值。视口里跑的还是原来那套 WebGPU / WebGL2 场景。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEngine, W, H } from './app/useEngine.js';
import { camPose } from './lib/camPath.js';
import { previewAt, ACTION_OPTIONS, actionDuration } from './lib/preview.js';
import { createHistory, record, endGesture, undo, redo, canUndo, canRedo } from './lib/history.js';
import { initialAnim, poseFor, copyAction, dropTrack, pickAction, appendAction, keyAt, setBone, setValueAt, setTangentAt, insertAt, deleteAt, pickKey, pickKeys, deleteKeys, setValueMany, copyAnimKeys, pasteAnimKeys, pickChannel, setSeamGap, moveAnimKey, moveAnimKeys, nearestKey, selectedKey, boneValue } from './state/anim.js';
import { initialShot, evalShot, setKey, removeKey, moveKey, editKey, moveKeys, setHandle, hasKey, FPS, shotSeconds } from './state/shot.js';
import { workspaceTree, setKind, splitArea, joinArea, findArea, resizeSplit, countKind } from './state/layout.js';
import { encodeCanvas } from './lib/encode.js';
import TopBar from './ui/TopBar.jsx';
import StatusBar from './ui/StatusBar.jsx';
import { AreaTree } from './ui/AreaTree.jsx';
import Viewport from './ui/Viewport.jsx';
import ItemStudio from './ui/ItemStudio.jsx';
import Graph from './ui/Graph.jsx';
import Outliner from './ui/Outliner.jsx';
import Properties from './ui/Properties.jsx';
import Timeline from './ui/Timeline.jsx';
import Struct from './ui/Struct.jsx';
import ModelStudio from './ui/ModelStudio.jsx';
import Entity from './ui/Entity.jsx';
import WorldHost from './ui/WorldHost.jsx';
import HudStudio from './ui/HudStudio.jsx';
import SearchMenu from './ui/SearchMenu.jsx';
import ContextMenu from './ui/ContextMenu.jsx';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fovFromLens = (mm) => 2 * Math.atan(13.5 / mm);
/* 模型深链（?model=... / ?sample=...）首屏直接落在「模型」工作区，由 ModelStudio 挂载后加载 */
const INITIAL_WORKSPACE = (() => {
  try {
    const sp = new URLSearchParams(location.search);
    return sp.get('model') || sp.get('sample') ? '模型' : '布局';
  } catch { return '布局'; }
})();

/* 镜头求值：轨道参数 → 注视点 / 眼位
 * pan 是屏幕平面的世界位移（右 / 上两个方向），所以必须先有 az/el 才能落成世界坐标——
 * 这也是当初 pan[2] 取到 undefined 把整台相机算成 NaN 的坑，这里一次算清楚。
 */

export default function App() {
  const [shot, setShot] = useState(initialShot);
  /* 动画：可编辑轨道（null = 只放内置动作）；sel 是当前在编辑第几帧 */
  const [animState, setAnimState] = useState(initialAnim);
  const animRef = useRef(animState); animRef.current = animState;
  /* 动画撤销栈：存整份 anim 快照（action/track/sel/ch 一起回退）。
   * 同一手势里的连续写入用同一个 key 合并：数值框靠 endGesture 断组，
   * 曲线拖动靠每次按下自增的 gid（见 Curve.jsx），不依赖 pointerup。 */
  const animHist = useRef(createHistory());
  /* 动画帧剪贴板：只活在这一次会话里，不写系统剪贴板（JSON 结构没法直接粘到别处） */
  const animClip = useRef(null);

  const applyAnim = useCallback((fn, key = null) => {
    setAnimState((prev) => {
      const next = fn(prev);
      if (next === prev) return prev;
      record(animHist.current, prev, key);
      animRef.current = next;
      return next;
    });
  }, []);
  const animEndGesture = useCallback(() => endGesture(animHist.current), []);
  const animCopyKeys = useCallback(() => {
    const clip = copyAnimKeys(animRef.current);
    if (!clip) return 0;
    animClip.current = clip;
    return clip.items.length;
  }, []);
  const animPasteKeys = useCallback((at) => {
    if (!animClip.current) return 0;
    const next = pasteAnimKeys(animRef.current, animClip.current, at ?? frameRef.current / FPS);
    if (next === animRef.current) return 0;
    applyAnim(() => next);
    return next.multi.length;
  }, [applyAnim]);
  const animUndo = useCallback(() => {
    const r = undo(animHist.current, animRef.current);
    if (!r) return false;
    animRef.current = r.track;
    setAnimState(r.track);
    return true;
  }, []);
  const animRedo = useCallback(() => {
    const r = redo(animHist.current, animRef.current);
    if (!r) return false;
    animRef.current = r.track;
    setAnimState(r.track);
    return true;
  }, []);
  const animCanUndo = canUndo(animHist.current);
  const animCanRedo = canRedo(animHist.current);
  const animDeleteSelected = useCallback(() => {
    applyAnim((a) => {
      if (!a.track) return a;
      const ids = a.multi?.length ? a.multi : [a.sel];
      return ids.length > 1 ? deleteKeys(a, ids) : deleteAt(a, a.sel);
    });
  }, [applyAnim]);
  const [frame, setFrameState] = useState(0);
  const [playing, setPlaying] = useState(false);
  /* 接缝预演：非空时播放只在 [from,to] 帧之间循环，不动 shot.range */
  const [seamLoop, setSeamLoop] = useState(null);
  const [ui, setUi] = useState({
    workspace: INITIAL_WORKSPACE,
    tree: workspaceTree(INITIAL_WORKSPACE),
    maxId: null,
    propsTab: 'render',
    mode: '物体模式',
    tool: 'select',
    orient: '全局',
    snap: false,
    lens: 28,
    loop: true,
    autoKey: false,
    selection: 'character',
    hidden: {},
    overlay: { stats: true, axes: true, third: false, safe: false, center: false, frame: true, path: true, pathCone: true, clouds: new URLSearchParams(location.search).get('clouds') !== 'off' },
    /* ItemStudio：当前物品、图标尺寸、背景、预览/图标机位 */
    item: { name: 'grass_block', size: 128, bg: 'checker', mode: 'preview', pixelated: true, editor: null },
    itemPanel: true,
    /* 动作预览：外壳里直接放内置动作，时间跟着帧走（拖时间轴是确定的） */
    animAction: 'idle',
    /* 曲线编辑器：当前通道 + 各通道显隐 */
    graphCh: 'az',
    graphShown: { az: true, el: true, dist: true, yaw: true },
    graphList: true,
    sidebar: false,
    toolbar: true,
    olFilter: { eye: true, obj: false, cam: false },
  });
  const [live, setLive] = useState({ az: 0.55, el: 0.32, dist: 11.5, yaw: 0.45 });
  const [searchOpen, setSearchOpen] = useState(false);
  const [menu, setMenu] = useState(null);
  const [modal, setModal] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [lastExport, setLastExport] = useState(null);

  const shotRef = useRef(shot); shotRef.current = shot;
  const uiRef = useRef(ui); uiRef.current = ui;
  const frameRef = useRef(0);
  const playingRef = useRef(false);
  const seamRef = useRef(null);
  const [camPreview, setCamPreview] = useState(false);
  const offs = useRef({ az: 0, el: 0, zoom: 1, pan: [0, 0], yawAdd: 0, absAz: null, absEl: null, absDist: null, absYaw: null });
  const modalRef = useRef(null);
  const lastUiFrame = useRef(0);
  const lastUiTick = useRef(0);
  const frozen = useRef(null);       // 调试：固定时间，用于跨后端出同一帧

  /* ── 引擎 ── */
  const poseRef = useRef(null);
  const tickRef = useRef(null);
  const engine = useEngine({ poseRef, tickRef });

  /* 过渡走完就把它从状态里摘掉：权重到 1 后旧动作已经看不见，
   * 留着只会让每次求值多算一遍旧动作。这里不写历史（自动清理不是编辑）。 */
  const pruneTransition = useCallback((t) => {
    const tr = animRef.current.transition;
    if (!tr || t < tr.start + tr.duration) return;
    const next = { ...animRef.current, transition: null };
    animRef.current = next;
    setAnimState(next);
  }, []);

  const setFrame = useCallback((f) => {
    const [a, b] = shotRef.current.range;
    frameRef.current = clamp(f, a, b);
    pruneTransition(frameRef.current / FPS);
    setFrameState(frameRef.current);
  }, [pruneTransition]);

  const setPlayingSafe = useCallback((v) => { playingRef.current = v; setPlaying(v); }, []);
  const playSeam = useCallback((from, to) => {
    const r = { from: Math.min(from, to), to: Math.max(from, to) };
    seamRef.current = r;
    setSeamLoop(r);
    setFrame(r.from);
    playingRef.current = true;
    setPlaying(true);
  }, []);
  /* 退出预演顺手暂停：否则会接着播整场，用户会以为「停不下来」 */
  const stopSeam = useCallback(() => { seamRef.current = null; setSeamLoop(null); setPlayingSafe(false); }, []);

  const syncLive = useCallback(() => {
    const s = evalShot(shotRef.current, frameRef.current);
    const o = offs.current;
    setLive({
      az: o.absAz ?? s.az + o.az,
      el: o.absEl ?? clamp(s.el + o.el, -0.3, 1.4),
      dist: o.absDist ?? s.dist * o.zoom,
      yaw: o.absYaw ?? s.yaw + o.yawAdd,
    });
  }, []);

  /* 每帧：先推进时间，再把姿态算出来喂给引擎 */
  poseRef.current = (now) => {
    const s = evalShot(shotRef.current, frameRef.current);
    const o = offs.current;
    const pos = engine.charRef.current.pos;
    const cam = camPose(s, o, pos);
    const t = frozen.current ?? now / 1000;
    const amp = engine.headRef.current;
    const hidden = uiRef.current.hidden.character;
    /* 动作预览：有动作时时间锁在帧上（拖时间轴 → 姿态确定），
     * 待机时才用真实时钟，呼吸不会因为暂停而停住 */
    const act = uiRef.current.animAction || 'idle';
    const a = animRef.current;
    /* 有轨道、或选了内置动作：时间锁在帧上；纯待机才用真实时钟 */
    const animT = (a.track || a.transition || act !== 'idle') ? frameRef.current / FPS : t;
    const anim = poseFor(a, animT);
    /* 待机时保留「头部动作」滑杆那条正弦摆动：以前它是 poseFromHead 合成的，
     * 现在 pose 一定存在（走 pose 分支），得手动叠上去，否则滑杆会变成死的。
     * 正在往待机过渡时也不能叠：过渡按帧计时，真实时钟会把权重直接推到 1。 */
    if (!a.track && !a.transition && act === 'idle' && anim.pose.head) {
      const hp = Math.sin(t * 0.9) * amp;
      const hy = Math.sin(t * 0.5) * amp * 0.6;
      anim.pose.head.rx += hp;
      anim.pose.head.ry += hy;
    }
    return {
      pose: anim.pose,
      face: anim.face,
      eye: cam.eye,
      target: cam.look,
      fov: fovFromLens(uiRef.current.lens),
      charPos: hidden ? [pos[0], -10000, pos[2]] : pos,
      charYaw: o.absYaw ?? s.yaw + o.yawAdd,
      headPitch: Math.sin(t * 0.9) * amp,
      headYaw: Math.sin(t * 0.5) * amp * 0.6,
      t,
    };
  };

  tickRef.current = (dt) => {
    if (!playingRef.current) return;
    const seam = seamRef.current;
    const [a, b] = seam ? [seam.from, seam.to] : shotRef.current.range;
    let f = frameRef.current + (dt / 1000) * FPS;
    if (f > b) {
      /* 接缝预演永远循环：它本来就是拿来反复看那 0.35 秒的 */
      if (seam || uiRef.current.loop) f = a + ((f - a) % Math.max(1, b - a));
      else { f = b; playingRef.current = false; setPlaying(false); }
    }
    if (seam && (f < a - 0.5 || f > b + 0.5)) {
      seamRef.current = null; setSeamLoop(null);
    }
    frameRef.current = f;
    pruneTransition(f / FPS);
    const now = performance.now();
    if (Math.round(f) !== Math.round(lastUiFrame.current) && now - lastUiTick.current > 55) {
      lastUiTick.current = now;
      lastUiFrame.current = f;
      setFrameState(Math.round(f));
    }
  };

  /* ── 视口操作 ── */
  const view = useMemo(() => ({
    orbit(dx, dy) {
      const o = offs.current;
      if (o.absAz != null || o.absDist != null) { o.absAz = null; o.absEl = null; setCamPreview(false); }
      o.absAz = null; o.absEl = null;
      o.az -= dx * 0.006;
      o.el = clamp(o.el + dy * 0.005, -0.6, 1.1);
      syncLive();
    },
    pan(dx, dy) {
      const o = offs.current;
      const s = evalShot(shotRef.current, frameRef.current);
      const k = Math.max(1.2, o.absDist ?? s.dist * o.zoom) * 0.0016;
      /* 只存屏幕平面的位移，落到世界坐标是求姿态时的事 */
      o.pan = [o.pan[0] - dx * k, o.pan[1] + dy * k];
      syncLive();
    },
    zoom(k) {
      const o = offs.current;
      if (o.absDist != null) setCamPreview(false);
      o.absDist = null;
      o.zoom = clamp(o.zoom * k, 0.18, 5);
      syncLive();
    },
    setDist(v) {
      const [a, b] = shotRef.current.range;
      setShot((s) => setKey(s, 'dist', frameRef.current, clamp(v, 1.5, 60)));
      offs.current.absDist = null;
      offs.current.zoom = 1;
      setTimeout(syncLive, 0);
    },
  }), [syncLive]);

  const patchUi = useCallback((p) => setUi((u) => ({ ...u, ...p })), []);

  const setKeyAt = useCallback((ch, v) => {
    setShot((s) => setKey(s, ch, frameRef.current, v));
    const o = offs.current;
    if (ch === 'az') { o.absAz = null; o.az = 0; }
    if (ch === 'el') { o.absEl = null; o.el = 0; }
    if (ch === 'dist') { o.absDist = null; o.zoom = 1; }
    if (ch === 'yaw') { o.absYaw = null; o.yawAdd = 0; }
    setTimeout(syncLive, 0);
  }, [syncLive]);

  const keyAll = useCallback(() => {
    setShot((s) => {
      let n = s;
      const cur = evalShot(s, frameRef.current);
      for (const ch of ['az', 'el', 'dist', 'yaw']) n = setKey(n, ch, frameRef.current, cur[ch]);
      return n;
    });
    engine.setStatus(`已在第 ${Math.round(frameRef.current)} 帧插入关键帧`);
  }, [engine]);

  const unkeyAll = useCallback(() => {
    setShot((s) => {
      let n = s;
      for (const ch of ['az', 'el', 'dist', 'yaw']) n = removeKey(n, ch, frameRef.current);
      return n;
    });
  }, []);

  const setWorkspace = useCallback((w) => {
    setUi((u) => ({ ...u, workspace: w, tree: workspaceTree(w), maxId: null, propsTab: w === '渲染' ? 'output' : u.propsTab }));
  }, []);

  /* ── 渲染导出 ── */
  const poseAt = useCallback((f) => {
    const s = evalShot(shotRef.current, f);
    const cam = camPose(s, offs.current, engine.charRef.current.pos);
    /* 导出必须和视口用同一条姿态路径：视口里在挥手、成片里站着不动，
     * 那种「所见非所得」比没有动作更糟。时间同样锁在帧上，逐帧可复现。 */
    const anim = poseFor(animRef.current, f / FPS);
    return {
      pose: anim.pose,
      face: anim.face,
      eye: cam.eye,
      target: cam.look,
      fov: fovFromLens(uiRef.current.lens),
      charPos: engine.charRef.current.pos,
      charYaw: offs.current.absYaw ?? s.yaw + offs.current.yawAdd,
      t: f / FPS,
    };
  }, [engine]);

  const renderMp4 = useCallback(async () => {
    const scene = engine.sceneRef.current;
    if (!scene || exporting) return null;
    setExporting(true); setProgress(0);
    const [a] = shotRef.current.range;
    const secs = shotSeconds(shotRef.current);
    const amp = engine.headRef.current;
    const canvas = scene.canvas;
    const keep = [canvas.width, canvas.height];
    /* 成片固定 1280×960：借一次画布尺寸，导完立刻还原，视口分辨率不受影响 */
    canvas.width = W; canvas.height = H;
    try {
      const { blob, ms } = await encodeCanvas(canvas, {
        seconds: secs, fps: FPS, bitrate: 9e6, blit: scene.backendName === 'webgpu',
        onProgress: setProgress,
        draw: (t) => {
          const p = poseAt(a + t * FPS);
          scene.render({
            ...p,
            headPitch: Math.sin(t * 0.9) * amp,
            headYaw: Math.sin(t * 0.5) * amp * 0.6,
            t,
          });
        },
      });
      return { blob, ms, secs };
    } catch (e) {
      engine.setStatus('导出失败：' + e.message);
      return null;
    } finally {
      canvas.width = keep[0]; canvas.height = keep[1];
      engine.sizeRef.current?.();
      setExporting(false); setProgress(0);
    }
  }, [engine, exporting, poseAt]);

  const exportMp4 = useCallback(async () => {
    const r = await renderMp4();
    if (!r) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(r.blob);
    link.download = 'mccam_world.mp4';
    link.click();
    setLastExport({ size: `${(r.blob.size / 1048576).toFixed(1)} MB`, sec: r.secs.toFixed(1) });
    engine.setStatus(`导出完成 · ${(r.blob.size / 1048576).toFixed(1)}MB · ${(r.ms / 1000).toFixed(1)}s`);
  }, [renderMp4, engine]);

  const exportPng = useCallback(() => {
    const scene = engine.sceneRef.current;
    if (!scene) return;
    const canvas = scene.canvas;
    const keep = [canvas.width, canvas.height];
    canvas.width = W; canvas.height = H;
    let src = canvas;
    try {
      scene.render(poseAt(frameRef.current));
      if (scene.backendName === 'webgpu') {
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        c.getContext('2d').drawImage(canvas, 0, 0);
        src = c;
      }
      const a = document.createElement('a');
      a.href = src.toDataURL('image/png');
      a.download = `mccs_frame_${Math.round(frameRef.current)}.png`;
      a.click();
    } finally {
      canvas.width = keep[0]; canvas.height = keep[1];
      engine.sizeRef.current?.();
    }
  }, [engine, poseAt]);

  /* ── 模态变换 ── */
  const beginModal = useCallback((kind) => {
    const base = { pos: [...engine.charRef.current.pos], yaw: evalShot(shotRef.current, frameRef.current).yaw };
    const m = { kind, start: null, base, hint: '' };
    m.hint = kind === 'grab'
      ? '移动：左右 = X，上下 = Z（屏幕平面）· 左键确认 · 右键 / Esc 取消'
      : '旋转：左右拖动改朝向 · 左键确认 · 右键 / Esc 取消';
    modalRef.current = m;
    setModal({ kind, hint: m.hint });
  }, [engine]);

  const endModal = useCallback((commit) => {
    const m = modalRef.current;
    modalRef.current = null;
    setModal(null);
    if (!m) return;
    if (!commit) {
      engine.setCharPos(m.base.pos);
      return;
    }
    if (m.kind === 'rotate') {
      const yaw = evalShot(shotRef.current, frameRef.current).yaw;
      setShot((s) => setKey(s, 'yaw', frameRef.current, clamp(yaw, -3.2, 3.2)));
      offs.current.absYaw = null;
      offs.current.yawAdd = 0;
    }
    setTimeout(syncLive, 0);
  }, [engine, syncLive]);

  useEffect(() => {
    if (!modal) return;
    const move = (e) => {
      const m = modalRef.current;
      if (!m) return;
      if (!m.start) m.start = { x: e.clientX, y: e.clientY };
      const dx = e.clientX - m.start.x;
      const dy = e.clientY - m.start.y;
      if (m.kind === 'grab') {
        const o = offs.current;
        const s = evalShot(shotRef.current, frameRef.current);
        const az = o.absAz ?? s.az + o.az;
        const k = 0.0016 * Math.max(2, s.dist);
        const wx = Math.cos(az) * dx - Math.sin(az) * dy;
        const wz = -Math.sin(az) * dx - Math.cos(az) * dy;
        engine.setCharPos([m.base.pos[0] + wx * k, m.base.pos[1], m.base.pos[2] + wz * k]);
      } else {
        const yaw = m.base.yaw + dx * 0.012;
        offs.current.absYaw = yaw;
        offs.current.yawAdd = 0;
        syncLive();
      }
    };
    const down = (e) => {
      if (e.button === 0) endModal(true);
      else if (e.button === 2) endModal(false);
    };
    const key = (e) => {
      if (e.key === 'Escape') endModal(false);
      if (e.key === 'Enter') endModal(true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [modal, endModal, engine, syncLive]);

  /* ── 操作表 ── */
  const ops = useMemo(() => [
    { id: 'file.reload', label: '重新载入世界', menu: '文件', key: 'Shift+R', run: () => engine.load() },
    { id: 'file.wider', label: '载入得更远（半径 +1）', menu: '文件', run: () => { engine.setRadius(Math.min(6, engine.radius + 1)); setTimeout(() => engine.load(), 30); } },
    { id: 'file.pack', label: '导出动画（MP4）', menu: '文件', key: 'Ctrl+F12', run: exportMp4 },
    { id: 'file.still', label: '导出当前帧（PNG）', menu: '文件', key: 'F12', run: exportPng },

    { id: 'edit.undo', label: '撤销动画编辑', menu: '编辑', key: 'Ctrl+Z', disabled: !animCanUndo, run: animUndo },
    { id: 'edit.redo', label: '重做动画编辑', menu: '编辑', key: 'Ctrl+Shift+Z', disabled: !animCanRedo, run: animRedo },
    { id: 'edit.prefs', label: '首选项（渲染后端）', menu: '编辑', run: () => patchUi({ propsTab: 'render' }) },
    { id: 'sel.all', label: '全选', menu: '选择', key: 'A', run: () => patchUi({ selection: 'character' }) },
    { id: 'sel.none', label: '取消选择', menu: '选择', key: 'Alt+A', run: () => patchUi({ selection: 'none' }) },
    { id: 'sel.char', label: '选中角色', menu: '选择', run: () => patchUi({ selection: 'character' }) },
    { id: 'sel.world', label: '选中世界', menu: '选择', run: () => patchUi({ selection: 'world' }) },

    { id: 'add.skin', label: '角色 · 换个皮肤…', menu: '添加', run: () => patchUi({ propsTab: 'object' }) },
    { id: 'add.cam', label: '相机 · 切到相机视角', menu: '添加', key: 'Numpad 0', run: () => { offs.current.absAz = null; offs.current.absEl = null; offs.current.zoom = 1; syncLive(); } },
    { id: 'add.key', label: '动画 · 在当前帧插帧', menu: '添加', key: 'I', run: keyAll },

    { id: 'view.frame', label: '框选全部', menu: '视图', key: 'Home', run: () => { offs.current = { ...offs.current, az: 0, el: 0, zoom: 1, pan: [0, 0], absAz: null, absEl: null, absDist: null }; syncLive(); } },
    { id: 'view.cam', label: '相机视图', menu: '视图', key: 'Numpad 0', run: () => { offs.current.absAz = null; offs.current.absEl = null; offs.current.zoom = 1; patchUi({}); syncLive(); } },
    { id: 'view.front', label: '前视图', menu: '视图', key: 'Numpad 1', run: () => { offs.current.absAz = 0; offs.current.absEl = 0.02; syncLive(); } },
    { id: 'view.right', label: '右视图', menu: '视图', key: 'Numpad 3', run: () => { offs.current.absAz = Math.PI / 2; offs.current.absEl = 0.02; syncLive(); } },
    { id: 'view.top', label: '顶视图', menu: '视图', key: 'Numpad 7', run: () => { offs.current.absAz = 0; offs.current.absEl = 1.2; syncLive(); } },
    { id: 'view.studio', label: '摄影棚（无世界）', menu: '视图', checked: new URLSearchParams(location.search).get('world') === 'off', run: () => { const u = new URL(location.href); if (u.searchParams.get('world') === 'off') u.searchParams.delete('world'); else u.searchParams.set('world', 'off'); location.href = u.toString(); } },
    { id: 'view.sidebar', label: '侧栏（N）', menu: '视图', key: 'N', run: () => patchUi({ sidebar: !ui.sidebar }) },
    { id: 'view.toolbar', label: '工具栏（T）', menu: '视图', key: 'T', run: () => patchUi({ toolbar: !ui.toolbar }) },
    { id: 'view.max', label: '最大化区域', menu: '视图', key: 'Ctrl+Space', run: () => setUi((u) => ({ ...u, maxId: u.maxId ? null : (findArea(u.tree, 'view3d')?.id || u.maxId) })) },

    /* 叠加层：全部走同一条 patchUi，菜单里显示勾选状态 */
    { id: 'view.o.clouds', label: '叠加层 · 云层', menu: '视图', checked: ui.overlay.clouds !== false, run: () => { const on = ui.overlay.clouds === false; patchUi({ overlay: { ...ui.overlay, clouds: on } }); engine.setClouds(on); } },
    { id: 'view.o.stats', label: '叠加层 · 统计信息', menu: '视图', cat: '叠加层', checked: !!ui.overlay.stats, run: () => patchUi({ overlay: { ...ui.overlay, stats: !ui.overlay.stats } }) },
    { id: 'view.o.axes', label: '叠加层 · 方位球', menu: '视图', checked: !!ui.overlay.axes, run: () => patchUi({ overlay: { ...ui.overlay, axes: !ui.overlay.axes } }) },
    { id: 'view.o.frame', label: '叠加层 · 相机遮幅', menu: '视图', checked: ui.overlay.frame !== false, run: () => patchUi({ overlay: { ...ui.overlay, frame: ui.overlay.frame === false } }) },
    { id: 'view.o.safe', label: '叠加层 · 安全框 90%', menu: '视图', checked: !!ui.overlay.safe, run: () => patchUi({ overlay: { ...ui.overlay, safe: !ui.overlay.safe } }) },
    { id: 'view.o.center', label: '叠加层 · 中心点', menu: '视图', checked: !!ui.overlay.center, run: () => patchUi({ overlay: { ...ui.overlay, center: !ui.overlay.center } }) },
    { id: 'view.o.third', label: '叠加层 · 三分线', menu: '视图', checked: !!ui.overlay.third, run: () => patchUi({ overlay: { ...ui.overlay, third: !ui.overlay.third } }) },
    { id: 'view.o.path', label: '叠加层 · 相机路径小地图', menu: '视图', checked: ui.overlay.path !== false, run: () => patchUi({ overlay: { ...ui.overlay, path: ui.overlay.path === false } }) },
    { id: 'view.o.cone', label: '叠加层 · 视野扇区', menu: '视图', checked: ui.overlay.pathCone !== false, run: () => patchUi({ overlay: { ...ui.overlay, pathCone: ui.overlay.pathCone === false } }) },

    { id: 'render.anim', label: '渲染动画', menu: '渲染', key: 'Ctrl+F12', run: exportMp4 },
    { id: 'render.still', label: '渲染当前帧', menu: '渲染', key: 'F12', run: exportPng },
    { id: 'render.backend', label: '切换后端（自动）', menu: '渲染', run: () => engine.setPrefer('auto') },
    { id: 'render.rebuild', label: '重建场景（重新分块）', menu: '渲染', run: () => engine.load() },

    { id: 'item.panel', label: '显示物品侧栏（N，仅在物品工作区）', menu: '物品', key: 'N', checked: !!ui.itemPanel, run: () => patchUi({ itemPanel: !ui.itemPanel }) },
    { id: 'item.pixel', label: '像素化采样（最近邻）', menu: '物品', checked: ui.item?.pixelated !== false, run: () => patchUi({ item: { ...ui.item, pixelated: ui.item?.pixelated === false } }) },
    { id: 'item.voxel', label: '物品体素引擎（方块 16³）', menu: '物品', checked: ui.item?.voxel !== false, run: () => patchUi({ item: { ...ui.item, voxel: ui.item?.voxel === false } }) },
    { id: 'item.edit.item', label: '物品编辑 · 完整 ItemStudio', menu: '物品', checked: ui.item?.editor === 'item', run: () => patchUi({ item: { ...ui.item, editor: 'item' } }) },
    { id: 'item.edit.cube', label: '方块编辑 · CubeStudio（状态 / 花纹）', menu: '物品', checked: ui.item?.editor === 'cube', run: () => patchUi({ item: { ...ui.item, editor: 'cube' } }) },
    { id: 'item.edit.close', label: '返回物品预览', menu: '物品', checked: !ui.item?.editor, run: () => patchUi({ item: { ...ui.item, editor: null } }) },

    { id: 'anim.play', label: '播放 / 暂停', menu: '动画', key: 'Space', run: () => setPlayingSafe(!playingRef.current) },
    { id: 'anim.key', label: '插入关键帧', menu: '动画', key: 'I', run: keyAll },
    { id: 'anim.unkey', label: '删除当前帧关键帧', menu: '动画', key: 'Alt+I', run: unkeyAll },
    { id: 'anim.start', label: '跳到起始帧', menu: '动画', key: 'Shift+←', run: () => setFrame(shotRef.current.range[0]) },
    { id: 'anim.end', label: '跳到结束帧', menu: '动画', key: 'Shift+→', run: () => setFrame(shotRef.current.range[1]) },
    { id: 'anim.loop', label: '循环播放', menu: '动画', cat: '播放', checked: !!ui.loop, run: () => patchUi({ loop: !ui.loop }) },
    { id: 'anim.autoclamp', label: '贝塞尔 · 自动切线', menu: '动画', cat: '曲线', checked: shot.autoClamp !== false, run: () => setShot((s) => ({ ...s, autoClamp: s.autoClamp === false })) },
    { id: 'anim.chall', label: '显示全部通道', menu: '动画', run: () => patchUi({ graphShown: { az: true, el: true, dist: true, yaw: true } }) },
    { id: 'anim.chlist', label: '通道列表', menu: '动画', checked: ui.graphList !== false, run: () => patchUi({ graphList: !(ui.graphList !== false) }) },

    { id: 'help.github', label: '打开仓库', menu: '帮助', run: () => window.open('https://github.com/StarsailsClover/MCCamStudio', '_blank') },
    { id: 'help.search', label: '搜索操作', menu: '帮助', key: 'F3', run: () => setSearchOpen(true) },
  ], [engine, exportMp4, exportPng, keyAll, unkeyAll, patchUi, setFrame, setPlayingSafe, syncLive,
    ui.sidebar, ui.toolbar, ui.overlay, ui.loop, ui.itemPanel, ui.item, shot.autoClamp, animCanUndo, animCanRedo, animUndo, animRedo]);

  const opsRef = useRef(ops);
  opsRef.current = ops;

  const runOp = useCallback((id) => {
    const op = ops.find((o) => o.id === id);
    if (op) op.run();
  }, [ops]);

  const openContext = useCallback((x, y, target) => {
    const items = target === 'view3d'
      ? [
        { id: 'view.frame', label: '框选全部', key: 'Home' },
        { id: 'view.cam', label: '相机视图', key: 'Numpad 0' },
        { sep: true },
        { id: 'anim.key', label: '在第 ' + Math.round(frameRef.current) + ' 帧插入关键帧', key: 'I' },
        { id: 'file.still', label: '导出当前帧', key: 'F12' },
        { sep: true },
        { id: 'file.pack', label: '渲染动画', key: 'Ctrl+F12' },
      ]
      : [{ id: 'help.search', label: '搜索操作', key: 'F3' }];
    setMenu({ x, y, items });
  }, []);

  /* 改帧就把「正在编辑第几帧」跟到最近的关键帧：不然拖到 40 帧还在改第 0 帧的值 */
  useEffect(() => {
    setAnimState((a) => (a.track ? { ...a, sel: Math.max(0, nearestKey(a.track, frame / FPS)) } : a));
  }, [frame]);

  /* ── 快捷键 ── */
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (modalRef.current && e.key !== 'Escape') return;
      /* 动画工作区：Delete 删除时间线多选；曲线画布自己已处理，不重复删 */
      if ((e.key === 'Delete' || e.key === 'Backspace') && uiRef.current.workspace === '动画' && !e.target?.closest?.('.curve')) {
        e.preventDefault(); animDeleteSelected(); return;
      }
      /* Shift+Z 的 e.key 是 'Z'：先归一，否则 Ctrl+Shift+Z 永远匹配不到 */
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'F3') { e.preventDefault(); setSearchOpen(true); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'c') {
        if (uiRef.current.workspace === '动画' && animCopyKeys()) e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'v') {
        if (uiRef.current.workspace === '动画' && animPasteKeys()) e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) animRedo(); else animUndo();
        return;
      }
      if (k === ' ') { e.preventDefault(); setPlayingSafe(!playingRef.current); return; }
      if (k === 'ArrowLeft') { setFrame(frameRef.current - (e.shiftKey ? 10 : 1)); return; }
      if (k === 'ArrowRight') { setFrame(frameRef.current + (e.shiftKey ? 10 : 1)); return; }
      if (k === 'g' || k === 'G') { e.preventDefault(); beginModal('grab'); return; }
      if (k === 'r' || k === 'R') { e.preventDefault(); beginModal('rotate'); return; }
      if (k === 'i' || k === 'I') {
        if (e.altKey) unkeyAll(); else keyAll();
        return;
      }
      /* N 跟着当前工作区走：物品区收的是物品侧栏，3D 区收的是视口侧栏 */
      if (k === 'n' || k === 'N') {
        if (uiRef.current.workspace === '物品') patchUi({ itemPanel: !uiRef.current.itemPanel });
        else patchUi({ sidebar: !uiRef.current.sidebar });
        return;
      }
      if (k === 't' || k === 'T') { patchUi({ toolbar: !uiRef.current.toolbar }); return; }
      if (k === 'Tab') { e.preventDefault(); patchUi({ mode: uiRef.current.mode === '物体模式' ? '姿态模式' : '物体模式' }); return; }
      if (k === 'Home') { runOp('view.frame'); return; }
      if (k === 'F12') { e.preventDefault(); if (e.ctrlKey || e.metaKey) exportMp4(); else exportPng(); return; }
      if (k === 'a' || k === 'A') { patchUi({ selection: e.altKey ? 'none' : 'character' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [beginModal, exportMp4, exportPng, keyAll, unkeyAll, patchUi, runOp, setFrame, setPlayingSafe, animUndo, animRedo, animDeleteSelected, animCopyKeys, animPasteKeys]);

  /* Ctrl+Space 最大化 */
  useEffect(() => {
    const h = (e) => {
      if (e.code === 'Space' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setUi((u) => ({ ...u, maxId: u.maxId ? null : findArea(u.tree, 'view3d')?.id }));
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  /* ── 调试钩子：无头取片脚本还在用 ── */
  useEffect(() => {
    window.__cam = (az, el, dist) => { offs.current.absAz = az; offs.current.absEl = el; offs.current.absDist = dist; syncLive(); };
    window.__char = (x, y, z, yaw) => { engine.setCharPos([x, y, z]); offs.current.absYaw = yaw; syncLive(); };
    window.__charState = () => ({ pos: engine.charRef.current.pos, yaw: offs.current.absYaw ?? evalShot(shotRef.current, frameRef.current).yaw, cam: { az: offs.current.absAz, el: offs.current.absEl, dist: offs.current.absDist } });
    window.__world = () => ({ stats: engine.stats, scene: engine.sceneRef.current });
    window.__fog = (a, b) => { if (engine.sceneRef.current) engine.sceneRef.current.fog = [a, b]; };
    window.__sec = (v) => setShot((s) => ({ ...s, range: [0, Math.round(v * FPS)] }));
    window.__frame = (f) => setFrame(f);
    window.__ws = (w) => setWorkspace(w);
    window.__shot = () => shotRef.current;
    window.__frameNow = () => frameRef.current;
    window.__setFrame = (f) => setFrame(f);
    window.__setShot = (s) => setShot(s);
    /* 当前这一帧真正喂给渲染器的姿态，端到端校验用（渲染循环与读数走同一条路径） */
    window.__pose = () => poseRef.current(performance.now());
    /* 导出/单帧走的那条姿态（和视口同源，端到端校验「所见即所得」） */
    window.__poseAt = (f) => poseAt(f);
    /* 动画轨道（外壳可编辑）：无头测试看「有几帧、在编辑第几帧、这一帧的骨头值」 */
    window.__anim = () => animRef.current;
    window.__animKeyCount = () => animRef.current.track?.keys.length ?? 0;
    /* 同一帧「按曲线算出来应该是什么姿态」，和 __pose() 一比就知道渲染有没有跑偏 */
    window.__scene = () => engine.sceneRef.current;
    /* 「真的画完了」：区块数等于统计里的区块数。切工作区会重建引擎，
       旧 stats 会短暂残留，只看 __world().stats 会误判就绪 */
    window.__ready = () => {
      const sc = engine.sceneRef.current;
      return !!(sc && sc.stats && sc.chunks.length === sc.stats.chunks);
    };
    window.__evalShot = (f) => evalShot(shotRef.current, f);
    window.__expectPose = (f) => camPose(evalShot(shotRef.current, f), { pan: [0, 0], az: 0, el: 0, zoom: 1, yawAdd: 0 }, engine.charRef.current.pos);
    /* 固定时间：头部摆动是 sin(t)，不冻住的话两次截图永远差一点点 */
    window.__freeze = (t) => { frozen.current = t; };
    /* 播放与帧时间：给 perf-check 用的最小钩子 */
    window.__play = (on) => setPlayingSafe(!!on);
    window.__playing = () => playingRef.current;
    window.__seam = () => seamRef.current;
    window.__animHist = () => ({ undo: animHist.current.stack.length, redo: animHist.current.redo.length, topT: animHist.current.stack.at(-1)?.track?.track?.keys?.[0]?.t ?? null, nowT: animRef.current.track?.keys?.[0]?.t ?? null, entries: animHist.current.stack.map((e) => ({ t: e.track?.track?.keys?.[0]?.t ?? null, key: e.key })) });
    window.__clip = () => animClip.current?.items?.length || 0;
    window.__perf = () => engine.perf;
    window.__ops = () => opsRef.current.map(({ id, label, menu, key, checked, disabled }) => ({ id, label, menu, key, checked: !!checked, disabled: !!disabled }));
    window.__op = (id) => { const o = opsRef.current.find((x) => x.id === id); if (o) o.run(); return !!o; };
    /* 出片比对时把 HUD 关掉：fps 数字两边必然不同，不该算进画面差异 */
    window.__hud = (on) => setUi((u) => ({ ...u, overlay: { ...u.overlay, stats: !!on, axes: !!on } }));
    window.__export = () => exportMp4();
    window.__exportB64 = async () => {
      const r = await renderMp4();
      if (!r) return null;
      const buf = new Uint8Array(await r.blob.arrayBuffer());
      let s = '';
      const CH = 0x8000;
      for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode(...buf.subarray(i, i + CH));
      return { b64: btoa(s), size: buf.length, ms: r.ms, backend: engine.sceneRef.current?.backendName };
    };
    window.__backend = () => ({ name: engine.sceneRef.current?.backendName, info: engine.backendInfo, caps: engine.caps, prefer: engine.prefer, fps: engine.fps });
    window.__probe = () => Promise.resolve(engine.caps);
  }, [engine, exportMp4, renderMp4, setFrame, syncLive, setWorkspace]);

  useEffect(() => { syncLive(); }, [shot, frame, syncLive]);

  /* ── 区域操作 ── */
  const areaCtx = {
    maxId: ui.maxId,
    onResize: (id, delta) => setUi((u) => ({ ...u, tree: resizeSplit(u.tree, id, delta) })),
    /* 新开的区域默认不是 3D 视口：一块画布只能挂一个视口，想加面板就加面板 */
    onSplit: (id, dir) => setUi((u) => {
      const node = findArea(u.tree, id);
      const kind = node?.kind === 'view3d' || node?.kind === 'timeline' ? 'properties' : 'view3d';
      return { ...u, tree: splitArea(u.tree, id, dir, kind) };
    }),
    onJoin: (id) => setUi((u) => ({ ...u, tree: joinArea(u.tree, id) })),
    onMax: (id) => setUi((u) => ({ ...u, maxId: u.maxId === id ? null : id })),
    setKind: (id, kind) => setUi((u) => {
      if (kind === 'view3d' && countKind(u.tree, 'view3d') > 0 && findArea(u.tree, id)?.kind !== 'view3d') {
        engine.setStatus('一块画布只能挂一个 3D 视口');
        return u;
      }
      return { ...u, tree: setKind(u.tree, id, kind) };
    }),
  };

  const ctx = {
    seamLoop, playSeam, stopSeam,
    engine, shot, setShot, frame, setFrame, playing, setPlaying: setPlayingSafe,
    ui, patchUi, live, view, ops, runOp, openContext,
    /* 视口点选要的是「此刻」的姿态，跟渲染循环同一份计算 */
    poseNow: () => poseRef.current(performance.now()),
    selection: ui.selection, setSelection: (id) => patchUi({ selection: id }),
    toggleHidden: (id) => patchUi({ hidden: { ...ui.hidden, [id]: !ui.hidden[id] } }),
    setKeyAt, keyAll, unkeyAll, moveKeyTo: (ch, from, to) => setShot((s) => moveKey(s, ch, from, to)),
    editKey: (ch, from, to, v) => setShot((s) => editKey(s, ch, from, to, v)),
    moveKeys: (moves) => setShot((s) => moveKeys(s, moves)),
    setKeyAtFrame: (ch, f, v) => setShot((s) => setKey(s, ch, f, v)),
    removeKeyAt: (ch, f) => setShot((s) => removeKey(s, ch, f)),
    setRange: (a, b) => setShot((s) => ({ ...s, range: [Math.round(a), Math.round(b)] })),
    setEase: (ch, mode) => setShot((s) => ({ ...s, easings: { ...(s.easings || {}), [ch]: mode } })),
    setHandle: (ch, f, side, df, dv) => setShot((s) => setHandle(s, ch, f, side, df, dv)),
    setAutoClamp: (on) => setShot((s) => ({ ...s, autoClamp: on })),
    /* 相机预览：只改视图偏移，不落键；小地图拖动时用 */
    previewCam: ({ az, dist }) => {
      const o = offs.current;
      if (az != null) o.absAz = az;
      if (dist != null) o.absDist = dist;
      setCamPreview(true);
      syncLive();
    },
    clearCamPreview: () => {
      const o = offs.current;
      o.absAz = null; o.absDist = null;
      setCamPreview(false);
      syncLive();
    },
    camPreview,
    setWorkspace, openSearch: () => setSearchOpen(true),
    modal, exporting, progress, lastExport, exportMp4,
    /* 动画轨道：外壳里能改，不只是放 */
    anim: animState,
    setAnim: setAnimState,
    /* 选动作要同时落到两处：ui.animAction 给下拉显示，anim.action 给姿态求值。
     * 只改前者的话 poseFor 还在按旧动作算，画面上什么都不会变（踩过）。 */
    /* 换动作时用当前面板的过渡秒数做交叉淡化；0 秒仍是原来的硬切。
     * 暂停时不淡化：过渡的权重按时间推进，钉在同一帧上永远停在起点，
     * 用户会以为「选了动作但画面没变」。播放中才做交叉淡化。 */
    animPick: (id, blend = 0.3) => {
      patchUi({ animAction: id });
      const b = playingRef.current ? blend : 0;
      applyAnim((a) => pickAction(a, id, b, frameRef.current / FPS));
    },
    /* 复制完把「正在编辑哪一帧」直接落到当前时间最近的那一帧，
     * 否则一复制就显示第 1 帧、拖滑杆改的是 t=0，画面纹丝不动 */
    animCopy: () => applyAnim((a) => {
      const next = copyAction(a, uiRef.current.animAction);
      return next.track ? { ...next, sel: Math.max(0, nearestKey(next.track, frameRef.current / FPS)) } : next;
    }),
    animDrop: () => applyAnim(dropTrack),
    animKey: () => applyAnim((a) => keyAt(a, frameRef.current / FPS)),
    animSetBone: (b, ax, v) => applyAnim((a) => setBone(a, b, ax, v), 'bone-field'),
    /* 曲线视图：按帧号写值 / 写切线（拖方块、拖手柄） */
    animSetValue: (b, ax, i, v, gid) => applyAnim((a) => setValueAt(a, i, b, ax, v), `curve-value:${gid ?? 0}`),
    animSetTangent: (b, ax, i, m, side, gid) => applyAnim((a) => setTangentAt(a, i, b, ax, m, side), `curve-tan:${gid ?? 0}`),
    animPickKey: (i, additive) => setAnimState((a) => pickKey(a, i, additive)),
    animPickKeys: (idxs, additive) => setAnimState((a) => pickKeys(a, idxs, additive)),
    animInsertKey: (b, ax, t, v) => applyAnim((a) => insertAt(a, b, ax, t, v)),
    animDeleteKey: (i) => applyAnim((a) => (Array.isArray(i) ? deleteKeys(a, i) : deleteAt(a, i))),
    /* 面部通道：写进当前选中帧，和骨骼滑杆同一个落点 */
    animSetValueMany: (b, ax, ids, dv, gid, lo, hi) => applyAnim((a) => setValueMany(a, ids, b, ax, dv, lo, hi), `curve-value:${gid ?? 0}`),
    animNudgeValues: (b, ax, ids, dv) => applyAnim((a) => setValueMany(a, ids, b, ax, dv), 'multi-field'),
    animSetFace: (ch, v) => applyAnim((a) => setValueAt(a, a.sel, 'face', ch, v), 'face-field'),
    /* 时间轴点通道行 → 曲线跟着切过去 */
    animPickChannel: (b, ax) => setAnimState((a) => pickChannel(a, b, ax)),
    /* 把当前下拉里的动作接在轨道末尾（过渡秒数由面板给） */
    animAppend: (id, blend, trim) => applyAnim((a) => appendAction(a, id, blend, trim)),
    animRetimeSeam: (t, gap) => applyAnim((a) => setSeamGap(a, t, gap), 'seam-drag'),
    animMoveKey: (i, t, gid = 0) => applyAnim((a) => moveAnimKey(a, i, t), `char-drag:${gid}`),
    animMoveKeys: (ids, dt, gid = 0) => applyAnim((a) => moveAnimKeys(a, ids, dt), `char-drag:${gid}`),
    animEndGesture, animUndo, animRedo, animCopyKeys, animPasteKeys,
    animCanUndo, animCanRedo,
    animBone: (b, ax) => boneValue(animRef.current, b, ax),
    ...areaCtx,
  };

  const editors = { view3d: Viewport, outliner: Outliner, properties: Properties, timeline: Timeline, item: ItemStudio, graph: Graph, struct: Struct, model: ModelStudio, entity: Entity, world: WorldHost, hud: HudStudio };

  return (
    <div className="app">
      <TopBar ctx={ctx} />
      <div className="workspace">
        <AreaTree root={ui.tree} ctx={ctx} editors={editors} />
      </div>
      <StatusBar ctx={ctx} />
      <SearchMenu open={searchOpen} onClose={() => setSearchOpen(false)} ops={ops} run={runOp} />
      <ContextMenu menu={menu} onClose={() => setMenu(null)} run={runOp} />
    </div>
  );
}
