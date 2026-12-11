/* 引擎：canvas、后端选择、世界载入、渲染循环。
 * UI 只通过 poseRef 每帧喂一次相机/角色姿态，不碰后端细节。
 * 画布分辨率跟着区域大小走（视口铺满、不变形）；导出时才临时切到 1280×960。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { WorldScene } from '../world/scene.js';
import { probe, wantedBackend, rememberBackend } from '../world/backends/index.js';
import { decodeSkin } from '../lib/skin.js';

export const W = 1280, H = 960;              // 导出分辨率
export const DEFAULT_REGIONS = ['r.0.0', 'r.0.-1', 'r.-1.0'];

/* 摄影棚模式：?world=off。没有区块，只画角色和一块无限地面（合并 B） */
const STUDIO = typeof location !== 'undefined' && new URLSearchParams(location.search).get('world') === 'off';

export function useEngine({ poseRef, tickRef }) {
  /* 画布可能因为区域被拆/合而换成新 DOM 节点，这时必须重绑后端；
   * 用 callback ref 记下每次挂载，epoch 变了就重建场景（姿态和角色位置都在 state 里，不会丢）。 */
  /* 画布是「一块」的：切工作区只是把它挂到另一个容器里，GL 上下文、网格、纹理都不重建。
   * 以前的写法是每个 Viewport 自带 <canvas>，切一次工作区就要重新分块上传 65 个区块（约 4 秒）。
   * 现在 canvasRef 指向那块唯一的 canvas，hostRef 是它临时的家。 */
  const [epoch, setEpoch] = useState(0);
  const hostEl = useRef(null);
  const canvasEl = useRef(null);
  if (!canvasEl.current && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.className = 'engine-canvas';
    canvasEl.current = c;
  }
  const canvasRef = useRef(canvasEl.current);
  const hostRef = useCallback((el) => {
    hostEl.current = el;
    const c = canvasEl.current;
    if (!el || !c) return;
    if (c.parentElement !== el) el.appendChild(c);
    setEpoch((x) => x + 1);
  }, []);
  const sceneRef = useRef(null);
  const charRef = useRef({ pos: [0.5, 64, 0.5] });
  const headRef = useRef(0.08);
  const radiusRef = useRef(4);
  const playerRef = useRef('character');
  const secRef = useRef(6);
  const sizeRef = useRef(() => {});

  const [mountKey, setMountKey] = useState(0);
  const [prefer, setPreferState] = useState(wantedBackend());
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState('未载入');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [backendInfo, setBackendInfo] = useState(null);
  const [caps, setCaps] = useState(null);
  const [fps, setFps] = useState(0);
  const [perf, setPerf] = useState(null);
  /* 原始帧间隔序列：给状态栏的小曲线用，按时间顺序吐出（环形缓冲要拆成两段拼） */
  const ringRef = useRef({ buf: null, n: 0 });
  const [radius, setRadiusState] = useState(4);
  const [player, setPlayerState] = useState('character');
  const [head, setHeadState] = useState(0.08);
  const [pose, setPoseState] = useState({ pos: [0.5, 64, 0.5], yaw: 0.45 });

  const setPrefer = useCallback((v) => { setPreferState(v); rememberBackend(v); }, []);
  const setRadius = useCallback((v) => { radiusRef.current = v; setRadiusState(v); }, []);
  const setPlayer = useCallback((v) => { playerRef.current = v; setPlayerState(v); }, []);
  const setHead = useCallback((v) => { headRef.current = v; setHeadState(v); }, []);
  const setCharPos = useCallback((p) => {
    charRef.current.pos = p;
    setPoseState((s) => ({ ...s, pos: p }));
  }, []);

  useEffect(() => { probe().then(setCaps).catch(() => {}); }, []);

  const load = useCallback(async (sceneArg) => {
    const scene = sceneArg || sceneRef.current;
    if (!scene) return;
    setBusy(true); setProgress(0); setStatus('载入资源…');
    setStats(null);   // 换场景/换工作区会重建引擎，旧统计不能挂在新场景上

    try {
      const s = await scene.load({
        radius: radiusRef.current,
        regions: DEFAULT_REGIONS,
        studio: STUDIO,
        onProgress: (p, msg) => { setProgress(p); setStatus(msg); },
      });
      const skin = await loadSkin(playerRef.current);
      scene.setSkin(skin);
      const sp = scene.world
        ? (scene.world.findSpawn() || { x: 0, z: 0, y: scene.world.topSolid(0, 0) ?? 64 })
        : { x: 0, z: 0, y: 0 };
      charRef.current.pos = [sp.x + 0.5, sp.y + 1, sp.z + 0.5];
      setPoseState((p) => ({ ...p, pos: charRef.current.pos }));
      setStats(s);
      setStatus(s.studio
        ? `就绪 · ${s.backend} · 摄影棚`
        : `就绪 · ${s.backend} · ${s.chunks} 区块 / ${s.quads.toLocaleString()} 面`);
    } catch (e) {
      setStatus('失败：' + e.message);
    } finally {
      setBusy(false); setProgress(0);
    }
  }, []);

  useEffect(() => {
    const canvas = canvasEl.current;
    if (!canvas) return;
    /* 已经有一份同后端、同画布的场景就复用——切工作区不会走到重建分支 */
    const prev = sceneRef.current;
    if (prev && prev.canvas === canvas && prev.backendName === prefer) {
      sizeRef.current?.();
      return undefined;
    }
    let scene = null, raf = 0, disposed = false;
    sceneRef.current = null;

    /* 视口分辨率 = 区域实际像素，铺满不裁切 */
    const applySize = () => {
      const r = canvas.getBoundingClientRect();
      const w = Math.max(320, Math.round(r.width || W));
      const h = Math.max(240, Math.round(r.height || H));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    };
    applySize();
    const ro = new ResizeObserver(applySize);
    ro.observe(canvas);
    sizeRef.current = applySize;

    (async () => {
      try {
        scene = await WorldScene.create(canvas, { prefer });
        if (disposed) { scene.dispose(); return; }
        sceneRef.current = scene;
        setBackendInfo(scene.info());
        window.__mccam = { scene, info: scene.info() };

        let frames = 0, last = performance.now();
        /* dt 必须逐帧取「距上一帧」的时间。以前和 fps 统计共用 last（500ms 才重置），
           低帧率下 dt 会把同一段时间重复计入，播放速度随帧率变快——软件渲染时能快 30%+。 */
        let prev = performance.now();
        /* 帧时间：环形缓冲 240 帧（约 4 秒 @60fps），每 30 帧算一次分位，避免每帧 setState */
        const dtRing = new Float32Array(240);
        let dtN = 0;
        ringRef.current = { buf: dtRing, n: () => dtN };
        const loop = (now) => {
          const dt = now - prev;
          prev = now;
          if (dt > 0 && dt < 1000) {
            dtRing[dtN++ % 240] = dt;
            if (dtN % 30 === 0) {
              const n = Math.min(dtN, 240);
              const arr = Array.from(dtRing.slice(0, n)).sort((a, b) => a - b);
              setPerf({
                p50: arr[Math.floor(n * 0.5)] || 0,
                p95: arr[Math.min(n - 1, Math.floor(n * 0.95))] || 0,
                max: arr[n - 1] || 0,
                n,
              });
            }
          }
          /* 画布被摘下来（正在切工作区）时不做无用的渲染 */
          if (!canvas.isConnected) { raf = requestAnimationFrame(loop); return; }
          if (tickRef?.current) tickRef.current(dt);
          try {
            scene.render(poseRef.current(now));
          } catch (err) {
            console.error('[render]', err);
            if (scene.backendName === 'webgpu' && prefer !== 'webgl2') {
              setStatus('WebGPU 运行中断，切 WebGL2：' + err.message);
              setPrefer('webgl2');
              setMountKey((m) => m + 1);
            } else {
              setStatus('渲染中断：' + err.message);
            }
            return;
          }
          frames++;
          if (now - last > 500) { setFps((frames * 1000) / (now - last)); frames = 0; last = now; }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        await load(scene);
      } catch (e) {
        if (e.poisoned && prefer !== 'webgl2') {
          setStatus(`WebGPU 不可用，回退 WebGL2：${e.message}`);
          setPrefer('webgl2');
          setMountKey((m) => m + 1);
        } else {
          setStatus('渲染初始化失败：' + e.message);
        }
      }
    })();

    return () => {
      disposed = true;
      ro.disconnect();
      cancelAnimationFrame(raf);
      scene?.dispose();
    };
  }, [prefer, mountKey, load, poseRef, tickRef]);

  const applySkin = useCallback(async () => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setSkin(await loadSkin(playerRef.current));
    setStatus('皮肤已更新');
  }, []);

  const uploadSkin = useCallback(async (file) => {
    if (!file) return;
    const img = await blobToImage(file);
    sceneRef.current?.setSkin(decodeSkin(img));
    setStatus('载入本地皮肤');
  }, []);

  const perfSeries = useCallback(() => {
    const { buf, n } = ringRef.current;
    if (!buf) return [];
    const count = Math.min(n(), 240);
    if (count < 240) return Array.from(buf.subarray(0, count));
    const k = n() % 240;
    return [...buf.subarray(k), ...buf.subarray(0, k)];
  }, []);

  return {
    setClouds: (on) => sceneRef.current?.setClouds(on),
    canvasRef, hostRef, sceneRef, charRef, headRef, secRef, sizeRef, perf, perfSeries,
    mountKey, prefer, setPrefer, stats, status, setStatus, busy, progress,
    backendInfo, caps, fps, radius, setRadius, player, setPlayer, head, setHead,
    pose, setCharPos, load, applySkin, uploadSkin,
  };
}

function blobToImage(blob) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = URL.createObjectURL(blob);
  });
}

/* 本地皮肤表：仓库自带的角色皮肤与调试图，不用联网 */
const LOCAL_SKINS = {
  character: 'skins/character.png',
  steve: 'skins/default.png',
  default: 'skins/default.png',
};

async function loadSkin(name) {
  if (name && name.toLowerCase() === 'debug') return debugSkin();
  const key = (name || 'character').toLowerCase();
  if (LOCAL_SKINS[key]) {
    const r = await fetch(LOCAL_SKINS[key]);
    if (!r.ok) throw new Error(`皮肤 ${LOCAL_SKINS[key]} HTTP ${r.status}`);
    return decodeSkin(await blobToImage(await r.blob()));
  }
  const r = await fetch(`https://mc-heads.net/skin/${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error('皮肤 HTTP ' + r.status);
  return decodeSkin(await blobToImage(await r.blob()));
}

/* 调试用皮肤：每 8×8 一格不同颜色，用来核对 UV 是否落在该落的地方 */
function debugSkin() {
  const d = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const i = (y * 64 + x) * 4;
    const cx = (x / 8) | 0, cy = (y / 8) | 0;
    d[i] = (cx * 36) % 256; d[i + 1] = (cy * 48) % 256; d[i + 2] = ((cx + cy) * 24) % 256; d[i + 3] = 255;
  }
  return d;
}
