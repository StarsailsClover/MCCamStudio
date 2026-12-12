/* 世界工作区 · 原生舞台
 *
 * 不再用 iframe 装旧 WorldApp：舞台直接持有 WorldScene，相机/时刻/传送/皮肤都在外壳里。
 * 视频追踪、语音驱动、BVH、曲线/轨道与 60fps 导出都在右栏/底部；旧 world.html 已停止支持。
 */
//    GitHub@StarsailsClover
import React, { useEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { WorldScene } from '../world/scene.js';
import { decodeSkin } from '../lib/skin.js';
import { idlePose } from '../lib/pose.js';
import { applyTrack } from '../lib/timeline.js';
import { parseBVH, retarget } from '../lib/bvh.js';
import { trackVideo } from '../lib/videoTrack.js';
import { TRACK_TIERS } from '../lib/trackTiers.js';
import { findOnsets, speakFromOnsets } from '../lib/voice.js';
import { encodeCanvas } from '../lib/encode.js';
import { attachPlayerController } from '../world/controller.js';
import { defaultInventory } from '../world/inventory.js';
import Hotbar from '../world/Hotbar.jsx';
import InventoryScreen from '../world/InventoryScreen.jsx';
import WorldTrack from './WorldTrack.jsx';
import { Globe, Sun, Crosshair, Camera, Image as ImageIcon, RefreshCw, RotateCw, Gauge, Layers, Package, PersonStanding, Upload, AudioLines, Clapperboard } from './icons.jsx';

const W = 1280, H = 960;
const REGIONS = ['r.0.0', 'r.0.-1', 'r.-1.0'];
const LOCAL_SKINS = { character: 'skins/character.png', steve: 'skins/default.png', default: 'skins/default.png' };
const STRUCTS = [
  { id: 'plains_house', name: '平原小屋' },
  { id: 'campsite', name: '营地' },
  { id: 'desert_well', name: '沙漠水井' },
  { id: 'end_tower', name: '末地塔' },
  { id: 'watchtower', name: '瞭望塔' },
  { id: 'accessory', name: '构件' },
];

function blobToImage(blob) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = URL.createObjectURL(blob);
  });
}

async function fetchSkin(name) {
  const key = (name || 'character').toLowerCase();
  const url = LOCAL_SKINS[key] || `https://mc-heads.net/skin/${encodeURIComponent(name)}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`皮肤 ${url} HTTP ${r.status}`);
  return decodeSkin(await blobToImage(await r.blob()));
}

const fmt = (n, d = 0) => Number(n || 0).toFixed(d);

export default function WorldNative({ node, ctx }) {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const camRef = useRef({ az: 0.75, el: 0.14, dist: 5.6 });
  const charRef = useRef({ pos: [0.5, 64, 0.5], yaw: 0.45 });
  const clockRef = useRef({ t: 0 });
  const hourRef = useRef(9.5);
  const radiusRef = useRef(4);
  const dragRef = useRef(null);
  const exportAbortRef = useRef(null);
  const exportingRef = useRef(false);
  const trackRef = useRef(null);
  const voiceRef = useRef(null);
  const vidAbortRef = useRef(null);
  const bvhRef = useRef(null);
  const speakingRef = useRef(false);
  const playRef = useRef(false);
  const padRef = useRef(null);
  const invRef = useRef(null);
  const skinPixelsRef = useRef(null);
  if (!invRef.current) invRef.current = defaultInventory();

  const [prefer, setPrefer] = useState('auto');
  const [mount, setMount] = useState(0);
  const [status, setStatus] = useState('初始化渲染器…');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [fps, setFps] = useState(0);
  const [stats, setStats] = useState(null);
  const [backend, setBackend] = useState('…');
  const [radius, setRadius] = useState(4);
  const [hour, setHour] = useState(9.5);
  const [dayCycle, setDayCycle] = useState(false);
  const [cam, setCam] = useState({ ...camRef.current });
  const [tp, setTp] = useState({ x: 0, y: 64, z: 0 });
  const [skin, setSkin] = useState('character');
  const [paste, setPaste] = useState('plains_house');
  const [pasteYaw, setPasteYaw] = useState(0);
  const [pasteBusy, setPasteBusy] = useState(false);
  const [expSec, setExpSec] = useState(4);
  const [expFps, setExpFps] = useState(30);
  const [exporting, setExporting] = useState(false);
  const [expProgress, setExpProgress] = useState(0);
  const [track, setTrack] = useState(null);
  const [trackData, setTrackData] = useState(null);
  const [trackOpen, setTrackOpen] = useState(false);
  const [trackTier, setTrackTier] = useState('lite');
  const [trackBusy, setTrackBusy] = useState(null);
  const [trackErr, setTrackErr] = useState('');
  const [voice, setVoice] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const [playMode, setPlayMode] = useState(false);
  const [hbVersion, setHbVersion] = useState(0);
  const [digPct, setDigPct] = useState(0);
  const [invOpen, setInvOpen] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [stageTime, setStageTime] = useState(0);
  const playingRef = useRef(true);

  useEffect(() => { radiusRef.current = radius; }, [radius]);
  useEffect(() => { hourRef.current = hour; }, [hour]);
  useEffect(() => { speakingRef.current = speaking; }, [speaking]);
  useEffect(() => { playingRef.current = playing; }, [playing]);
  useEffect(() => { playRef.current = playMode; }, [playMode]);
  useEffect(() => {
    if (!trackData) return undefined;
    const h = (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); setPlaying((p) => !p); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [trackData]);

  /* 原生舞台的姿势：有自建轨道就按循环取帧，否则待机呼吸。
   * 语音不烘轨，直接叠加头部点头，换轨道/换视频都不会丢。 */
  const poseAt = (t) => {
    const tr = trackRef.current;
    const tt = tr && tr.duration > 0 ? t % tr.duration : t;
    let pose = idlePose(t);
    let face = null;
    if (tr) {
      const r = applyTrack(pose, tr, tt);
      pose = r.pose;
      face = r.face;
    }
    const v = voiceRef.current;
    if (speakingRef.current && v?.onsets?.length && pose.head) {
      pose.head.rx += speakFromOnsets(tt, v.onsets, { amount: 0.35 });
    }
    return { pose, face };
  };

  /* 舞台生命周期：换后端就换一张 canvas 重建，避免 WebGPU 初始化失败把旧 canvas 绑死 */
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return undefined;
    let disposed = false, raf = 0, scene = null, ro = null;
    sceneRef.current = null;
    setReady(false);
    setStatus('初始化渲染器…');

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round((cv.clientWidth || W) * dpr));
      const h = Math.max(1, Math.round((cv.clientHeight || H) * dpr));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    };
    resize();
    if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(resize); ro.observe(cv); }

    const onDown = (e) => {
      if (playRef.current) return;
      dragRef.current = { x: e.clientX, y: e.clientY, az: camRef.current.az, el: camRef.current.el };
      cv.setPointerCapture?.(e.pointerId);
      cv.style.cursor = 'grabbing';
    };
    const onMove = (e) => {
      if (playRef.current) return;
      const d = dragRef.current;
      if (!d) return;
      camRef.current.az = d.az - (e.clientX - d.x) * 0.008;
      camRef.current.el = Math.max(-0.2, Math.min(1.25, d.el + (e.clientY - d.y) * 0.006));
    };
    const onUp = (e) => {
      if (playRef.current) return;
      if (!dragRef.current) return;
      dragRef.current = null;
      cv.style.cursor = 'grab';
      setCam({ ...camRef.current });
      try { cv.releasePointerCapture?.(e.pointerId); } catch { /* 已释放 */ }
    };
    const onWheel = (e) => {
      if (playRef.current) return;
      e.preventDefault();
      camRef.current.dist = Math.max(2, Math.min(40, camRef.current.dist * (1 + Math.sign(e.deltaY) * 0.12)));
      setCam({ ...camRef.current });
    };
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('wheel', onWheel, { passive: false });

    (async () => {
      try {
        scene = await WorldScene.create(cv, { prefer });
        if (disposed) { scene.dispose(); return; }
        sceneRef.current = scene;
        scene.hour = hourRef.current;
        setBackend(scene.backendName);
        setReady(true);
        setStatus('渲染就绪 · 点「载入世界」拉取存档');
        try { scene.setSkin(await fetchSkin('character')); } catch (e) { console.warn('[world] 皮肤加载失败：', e.message); }

        let last = performance.now(), frames = 0, mark = last, uiMark = last;
        const tick = () => {
          if (disposed) return;
          resize();
          const now = performance.now();
          if (playingRef.current) clockRef.current.t += Math.min(0.05, (now - last) / 1000);
          last = now;
          const t = clockRef.current.t;
          const { az, el, dist } = camRef.current;
          const { pos, yaw } = charRef.current;
          const look = [pos[0], pos[1] + 0.72, pos[2]];
          const eye = [look[0] + Math.sin(az) * Math.cos(el) * dist, look[1] + Math.sin(el) * dist, look[2] + Math.cos(az) * Math.cos(el) * dist];
          try {
            if (!exportingRef.current) {
              const { pose, face } = poseAt(t);
              const poseRig = playRef.current && padRef.current?.walkPose ? padRef.current.walkPose(pose) : pose;
              const ce = Math.cos(camRef.current.el);
              const lookRay = playRef.current ? {
                origin: [pos[0], pos[1] + (charRef.current.eye ?? 1.62), pos[2]],
                dir: [-Math.sin(camRef.current.az) * ce, -Math.sin(camRef.current.el), -Math.cos(camRef.current.az) * ce],
              } : null;
              scene.render({ eye, target: look, charPos: pos, charYaw: yaw, pose: poseRig, face, t, look: lookRay });
            }
          } catch (e) {
            console.error('[world]', e);
            /* WebGPU 在部分机器/远程桌面会被系统回收；换 WebGL2 重开一张 canvas */
            if (scene.backendName === 'webgpu' && prefer !== 'webgl2') {
              setStatus('WebGPU 中断，回退 WebGL2');
              setPrefer('webgl2');
              setMount((m) => m + 1);
            } else {
              setStatus('渲染中断：' + e.message);
            }
            return;
          }
          frames++;
          if (now - mark > 500) { setFps((frames * 1000) / (now - mark)); frames = 0; mark = now; }
          if (now - uiMark > 100) {
            if (trackRef.current && playingRef.current) setStageTime(t);
            const dg = scene.dig;
            setDigPct(dg ? Math.min(1, dg.progress) : 0);
            uiMark = now;
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        if (!disposed) {
          if (e && e.poisoned && prefer !== 'webgl2') {
            setStatus('WebGPU 不可用，回退 WebGL2：' + e.message);
            setPrefer('webgl2');
            setMount((m) => m + 1);
          } else {
            setStatus('渲染初始化失败：' + e.message);
          }
        }
      }
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      cv.removeEventListener('wheel', onWheel);
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [prefer, mount]);

  const load = async () => {
    const scene = sceneRef.current;
    if (!scene || busy) return;
    setBusy(true); setProgress(0); setStatus('载入资源…');
    try {
      const s = await scene.load({ radius: radiusRef.current, regions: REGIONS, onProgress: (p, msg) => { setProgress(p); setStatus(msg); } });
      scene.hour = hourRef.current;
      const sp = scene.world.findSpawn() || { x: 0, z: 0, y: scene.world.topSolid(0, 0) ?? 64 };
      charRef.current.pos = [sp.x + 0.5, sp.y + 1, sp.z + 0.5];
      setTp({ x: Math.round(sp.x), y: Math.round(sp.y + 1), z: Math.round(sp.z) });
      setStats(s);
      setStatus(`就绪 · ${s.backend} · ${s.chunks} 区块 / ${s.quads.toLocaleString()} 面`);
    } catch (e) {
      setStatus('载入失败：' + e.message);
    } finally {
      setBusy(false); setProgress(0);
    }
  };

  const setTime = (v) => {
    setHour(v);
    const scene = sceneRef.current;
    if (scene) { scene.hour = v; scene.hourBase = v; }
  };
  const toggleCycle = (on) => {
    setDayCycle(on);
    const scene = sceneRef.current;
    if (scene) { scene.dayRate = on ? 1.5 : 0; scene.hourBase = hourRef.current; }
  };
  const setCamera = (patch) => {
    camRef.current = { ...camRef.current, ...patch };
    setCam({ ...camRef.current });
  };
  const teleport = () => {
    charRef.current.pos = [Number(tp.x) || 0, Number(tp.y) || 0, Number(tp.z) || 0];
    setStatus(`传送到 ${fmt(tp.x)} / ${fmt(tp.y)} / ${fmt(tp.z)}`);
  };

  const pasteStructure = async (nameArg = paste, degArg = pasteYaw) => {
    const scene = sceneRef.current;
    if (!scene || !stats || pasteBusy) return null;
    setPasteBusy(true);
    const id = STRUCTS.some((x) => x.id === nameArg) ? nameArg : paste;
    const name = STRUCTS.find((x) => x.id === id)?.name || id;
    setStatus(`粘贴结构 · ${name}…`);
    try {
      const [x, y, z] = charRef.current.pos;
      const r = await scene.paste(id, Math.round(x) + 4, Math.round(y), Math.round(z) + 4, Number(degArg) / 90);
      setStats({ ...scene.stats });
      setStatus(`已贴 ${name} · ${r.blocks} 方块 / ${r.touched} 区块`);
      return r;
    } catch (e) {
      setStatus(`贴结构失败：${e.message}`);
      return null;
    } finally {
      setPasteBusy(false);
    }
  };
  const applySkin = async () => {
    const scene = sceneRef.current;
    if (!scene) return;
    try { const pixels = await fetchSkin(skin); scene.setSkin(pixels); skinPixelsRef.current = pixels; setStatus('皮肤已更新 · ' + skin); }
    catch (e) { setStatus('皮肤失败：' + e.message); }
  };
  const uploadSkin = async (e) => {
    const f = e.target.files?.[0];
    if (!f || !sceneRef.current) return;
    try { sceneRef.current.setSkin(decodeSkin(await blobToImage(f))); setStatus('已载入本地皮肤'); }
    catch (e) { setStatus('皮肤失败：' + e.message); }
  };
  /* 视频 → 33 点 → 角色轨道。模型按需加载，首次会拉几秒。 */
  const uploadVideo = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const ac = new AbortController();
    vidAbortRef.current = ac;
    setTrackErr('');
    setTrackBusy('准备追踪…');
    try {
      const { track: tr, report } = await trackVideo(f, {
        maxSeconds: 20,
        tier: trackTier,
        signal: ac.signal,
        onStatus: (m) => setTrackBusy(m),
        onProgress: (p) => setTrackBusy(`推理 ${Math.round(p * 100)}%`),
      });
      if (!tr) throw new Error(report?.error || '没生成轨道');
      trackRef.current = tr;
      setTrack({ name: f.name, frames: tr.keys.length, duration: tr.duration });
      setTrackData(tr);
      setTrackOpen(true);
      setPlaying(true);
      clockRef.current.t = 0;
      setStageTime(0);
      setTrackBusy(`完成 · ${tr.keys.length} 帧 / ${tr.duration.toFixed(2)}s`);
      setStatus(`动作：${f.name} · ${tr.keys.length} 帧`);
      setTimeout(() => setTrackBusy(null), 2600);
    } catch (err) {
      setTrackBusy(null);
      setTrackErr(err?.name === 'AbortError' ? '追踪已取消' : String(err?.message || err).slice(0, 96));
    } finally {
      if (vidAbortRef.current === ac) vidAbortRef.current = null;
    }
  };

  const cancelTrack = () => {
    vidAbortRef.current?.abort();
    setTrackBusy('取消中…');
  };

  const loadVoice = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const raw = await f.arrayBuffer();
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { setTrackErr('这个浏览器没有 WebAudio，读不了音频'); return; }
      const ac = new AC();
      const ab = await ac.decodeAudioData(raw);
      try { await ac.close(); } catch { /* 有些实现关不掉 */ }
      const mono = new Float32Array(ab.length);
      for (let c = 0; c < ab.numberOfChannels; c++) {
        const d = ab.getChannelData(c);
        for (let i = 0; i < ab.length; i++) mono[i] += d[i] / ab.numberOfChannels;
      }
      const onsets = findOnsets(mono, ab.sampleRate);
      voiceRef.current = { name: f.name, onsets, dur: ab.duration };
      setVoice({ name: f.name, n: onsets.length, dur: ab.duration });
      setStatus(`语音：${f.name} · ${onsets.length} 个音节`);
    } catch (err) {
      voiceRef.current = null; setVoice(null);
      setTrackErr('这段音频解不开：' + (err?.message || err).slice(0, 80));
    }
  };

  const clearTrack = () => {
    trackRef.current = null;
    setTrack(null); setTrackData(null); setTrackOpen(false); setTrackBusy(null); setTrackErr('');
    setStatus('动作已清除，回到待机');
  };
  const applyTrackData = (next) => {
    if (!next || !Array.isArray(next.keys) || !next.keys.length) return;
    trackRef.current = next;
    setTrackData(next);
    setTrack({ name: next.name || '自建轨道', frames: next.keys.length, duration: next.duration });
  };
  const clearVoice = () => {
    voiceRef.current = null;
    setVoice(null); setSpeaking(false);
    setStatus('语音已清除');
  };

  /* BVH：和世界页同一套 parse + six-bone retarget，导入后直接进可编辑轨道 */
  const loadBVH = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const { track: tr, report } = retarget(parseBVH(await f.text()), {
        fps: 15, maxSeconds: 8, name: f.name.replace(/\.bvh$/i, ''),
      });
      if (!tr) { setStatus(`BVH 导入失败：${report.error}`); return; }
      applyTrackData(tr);
      setTrackOpen(true);
      setPlaying(false);
      clockRef.current.t = 0;
      setStageTime(0);
      setStatus(`BVH 导入 ${report.frames} 帧 / ${report.fps}fps`
        + (report.missing.length ? ` · 缺关节：${report.missing.join(' ')}` : ''));
    } catch (err) {
      setStatus(`BVH 导入失败：${err.message}`);
    }
  };

  const snapshot = () => {
    const scene = sceneRef.current;
    if (!scene) return;
    try {
      const a = document.createElement('a');
      a.href = scene.canvas.toDataURL('image/png');
      a.download = `mccam_world_${clockRef.current.t.toFixed(2)}s.png`;
      a.click();
      setStatus('已保存当前帧 PNG');
    } catch (e) { setStatus('截图失败：' + e.message); }
  };

  const exportMp4 = async () => {
    const scene = sceneRef.current;
    if (!scene || !stats || exporting) return;
    const ac = new AbortController();
    exportAbortRef.current = ac;
    exportingRef.current = true;
    setExporting(true); setExpProgress(0);
    setStatus(`导出 ${expSec}s @ ${expFps}fps…`);
    const { pos, yaw } = charRef.current;
    const camAt = { ...camRef.current };
    const look = [pos[0], pos[1] + 0.72, pos[2]];
    try {
      const { blob } = await encodeCanvas(scene.canvas, {
        seconds: expSec, fps: expFps, bitrate: expFps >= 60 ? 14e6 : 9e6,
        blit: scene.backendName === 'webgpu', signal: ac.signal,
        onProgress: (v) => setExpProgress(v),
        draw: (t) => {
          const eye = [
            look[0] + Math.sin(camAt.az) * Math.cos(camAt.el) * camAt.dist,
            look[1] + Math.sin(camAt.el) * camAt.dist,
            look[2] + Math.cos(camAt.az) * Math.cos(camAt.el) * camAt.dist,
          ];
          const { pose, face } = poseAt(t);
          scene.render({ eye, target: look, charPos: pos, charYaw: yaw, pose, face, t });
        },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mccam_world_${expSec}s_${expFps}fps.mp4`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setStatus(`MP4 已导出 · ${expSec}s / ${expFps}fps`);
    } catch (e) {
      setStatus(e?.name === 'AbortError' ? '导出已取消' : '导出失败：' + e.message);
    } finally {
      exportingRef.current = false;
      exportAbortRef.current = null;
      setExporting(false); setExpProgress(0);
    }
  };
  const cancelExport = () => exportAbortRef.current?.abort();

  const backendLabel = backend === 'webgpu' ? 'WebGPU' : backend === 'webgl2' ? 'WebGL2' : '…';

  /* 操控模式：只在世界载入后挂控制器；退出/切后端时 dispose，避免旧 scene 的监听残留。 */
  useEffect(() => {
    if (!playMode || !ready || !stats) return undefined;
    const scene = sceneRef.current;
    if (!scene || padRef.current) return undefined;
    const pad = attachPlayerController({
      scene, charRef, camRef, inv: invRef.current, window, canvas: canvasRef.current,
      onChange: (inv) => { setHbVersion((v) => v + 1); },
    });
    padRef.current = pad;
    /* 原生舞台比旧世界页更宽：拉开一点机位，别让角色挡住整块屏幕 */
    if (camRef.current) camRef.current.dist = Math.max(camRef.current.dist || 0, 6.2);
    window.__wnPad = pad;
    setHbVersion((v) => v + 1);
    return () => {
      pad.dispose();
      if (window.__wnPad === pad) delete window.__wnPad;
      if (padRef.current === pad) padRef.current = null;
    };
  }, [playMode, ready, stats, mount]);

  const togglePlay = () => {
    if (!stats) return;
    if (playMode) {
      padRef.current?.dispose();
      padRef.current = null;
      sceneRef.current?.digCancel?.();
      setDigPct(0);
      document.exitPointerLock?.();
      setInvOpen(false);
      setPlayMode(false);
      delete window.__wnPad;
      return;
    }
    setPlayMode(true);
    setTimeout(() => canvasRef.current?.requestPointerLock?.(), 0);
  };

  /* 背包开合与旧世界页同口径：E 开、E/Esc 关；打开时暂停操控并放开指针锁。 */
  useEffect(() => {
    if (!playMode) { setInvOpen(false); return undefined; }
    const onKey = (e) => {
      if (e.code === 'KeyE' && !e.repeat) {
        e.preventDefault();
        setInvOpen((v) => !v);
      } else if (e.code === 'Escape') {
        setInvOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playMode]);

  /* 背包屏的正面小人要同一张皮肤；世界首帧不一定经过「取皮肤」按钮，先取默认角色。 */
  useEffect(() => {
    let alive = true;
    fetchSkin('character').then((pixels) => {
      if (!alive) return;
      skinPixelsRef.current = pixels;
      setHbVersion((v) => v + 1);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!playMode || !padRef.current) return;
    padRef.current.setPaused(invOpen);
    if (invOpen) {
      document.exitPointerLock?.();
      setHbVersion((v) => v + 1);
    }
  }, [invOpen, playMode]);

  /* 无头钩子：断言/截图只读这里，不靠翻 DOM 猜状态 */
  useEffect(() => {
    window.__worldNative = () => ({ ready, backend, stats, scene: sceneRef.current, paste: pasteStructure,
      track: track && { name: track.name, frames: track.frames, duration: track.duration },
      trackOpen, playing, time: stageTime, trackData,
      setTrack: (tr) => { applyTrackData(tr); setTrackOpen(true); setPlaying(false); clockRef.current.t = 0; setStageTime(0); },
      voice: voice && { name: voice.name, n: voice.n, dur: voice.dur }, speaking,
      play: playMode, invOpen, pad: !!padRef.current, hotbar: invRef.current.slots.slice(0, 9).map((s) => s && { id: s.id, count: s.count }) });
    return () => { delete window.__worldNative; };
  }, [ready, backend, stats, track, voice, speaking, trackOpen, playing, stageTime, trackData, playMode, invOpen, hbVersion]);
  return (
    <div className="world-panel">
      <AreaHeader
        node={node}
        ctx={ctx}
        icon={<Globe size={13} strokeWidth={1.7} />}
        right={(
          <>
            <span className="mono" style={{ color: 'var(--tx-3)' }}>{backendLabel} · {fps ? `${fps.toFixed(0)} fps` : '—'}</span>
            <button
              className={`tb-btn world-track-btn ${trackOpen ? 'on' : ''}`}
              type="button"
              disabled={!trackData}
              title={trackData ? '打开动作轨道（曲线 / 关键帧）' : '先载入一段视频动作'}
              onClick={() => setTrackOpen((v) => !v)}
            >
              <Clapperboard size={11} /> 轨道
            </button>
          </>
        )}
      >
        <span className="ttl">世界</span>
        <span className="divider" />
        <span className="mono" style={{ color: 'var(--tx-3)' }}>原生舞台 · 存档 / 相机 / 时刻 / 动作</span>
      </AreaHeader>

      <div className="area-body world-native">
        <div className={`wn-stage${playMode ? ' is-play' : ''}`}>
          <canvas key={mount} ref={canvasRef} />
          <div className="wn-ovl">
            <span className="mono">{backendLabel} · {stats ? `${stats.chunks} 区块 / ${stats.quads.toLocaleString()} 面` : '未载入世界'}</span>
            <span className="mono dim">相机 {fmt(cam.az, 2)} / {fmt(cam.el, 2)} / {fmt(cam.dist, 1)}</span>
          </div>
          {!playMode ? <div className="wn-help">拖动旋转 · 滚轮缩放</div> : null}
          {playMode ? <div className="wn-crosshair" aria-hidden="true" /> : null}
          {playMode && digPct > 0 ? (
            <div className="wn-dig" aria-label="挖掘进度"><i style={{ width: `${Math.round(digPct * 100)}%` }} /></div>
          ) : null}
          {playMode ? (
            <div className="wn-play-hud">
              <Hotbar
                inv={invRef.current}
                version={hbVersion}
                onSelect={(i) => { padRef.current?.select(i); setHbVersion((v) => v + 1); }}
              />
              <div className="wn-play-hint">点击画面锁定鼠标 · WASD / Shift / Ctrl · 左键挖打 · 右键放置 · 1–9 / 滚轮换格 · Esc 释放</div>
            </div>
          ) : null}
          {playMode && invOpen ? (
            <InventoryScreen
              inv={invRef.current}
              skinPixels={skinPixelsRef.current}
              version={hbVersion}
              onChange={() => setHbVersion((v) => v + 1)}
              onClose={() => setInvOpen(false)}
            />
          ) : null}
          {!ready && status ? <div className="wn-empty">{status}</div> : null}
          {busy ? (
            <div className="wn-busy">
              <span>{status} {progress ? `${Math.round(progress * 100)}%` : ''}</span>
              <i><b style={{ width: `${Math.round(progress * 100)}%` }} /></i>
            </div>
          ) : null}
        </div>

        <aside className="wn-rail">
          <section className="wn-sec">
            <h4><Gauge size={12} /> 渲染</h4>
            <label className="wn-field"><span>后端</span>
              <select className="sel" value={prefer} onChange={(e) => { setPrefer(e.target.value); setMount((m) => m + 1); }}>
                <option value="auto">自动</option>
                <option value="webgpu">WebGPU</option>
                <option value="webgl2">WebGL2</option>
              </select>
            </label>
            <label className="wn-field"><span>半径</span>
              <input className="wn-num" type="number" min={2} max={6} value={radius} onChange={(e) => setRadius(Math.max(2, Math.min(6, +e.target.value || 4)))} />
            </label>
            <button className="wn-btn" type="button" onClick={load} disabled={busy || !ready}>
              <RefreshCw size={12} /> {busy ? '载入中…' : '载入世界'}
            </button>
            <button className={`wn-btn wn-play-btn${playMode ? ' on' : ''}`} type="button" onClick={togglePlay} disabled={!stats}>
              <Crosshair size={12} /> {playMode ? '退出操控' : '进入操控'}
            </button>
            <p className="wn-status">{!stats ? '先载入世界，再进入操控' : (playMode ? '操控中 · 点击画面锁定鼠标' : '进入操控后可挖掘 / 放置 / 攻击')}</p>
            {stats ? (
              <p className="wn-mono">
                {stats.chunks} 区块 · {stats.quads.toLocaleString()} 面<br />
                载入 {fmt(stats.loadMs)}ms · 网格 {fmt(stats.meshMs)}ms<br />
                VRAM {fmt(stats.mb, 1)}MB
              </p>
            ) : <p className="wn-mono dim">未载入 · 天空与角色可先预览</p>}
          </section>

          <section className="wn-sec">
            <h4><PersonStanding size={12} /> 动作</h4>
            <label className="wn-field"><span>追踪精度</span>
              <select className="sel" value={trackTier} onChange={(e) => setTrackTier(e.target.value)} disabled={!!trackBusy}>
                {TRACK_TIERS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            <div className="wn-row">
              <label className="wn-file"><Upload size={11} /> 视频
                <input type="file" accept="video/*" onChange={uploadVideo} disabled={!!trackBusy} />
              </label>
              <label className="wn-file"><AudioLines size={11} /> 语音
                <input type="file" accept="audio/*" onChange={loadVoice} />
              </label>
            </div>
            <div className="wn-row">
              <button className="wn-btn" type="button" onClick={() => bvhRef.current?.click()}>
                <Upload size={12} /> 导入 BVH
              </button>
              <input ref={bvhRef} type="file" accept=".bvh,text/plain" hidden onChange={loadBVH} />
            </div>
            {trackBusy ? (
              <p className="wn-status">{trackBusy}
                {vidAbortRef.current ? <button className="wn-link" type="button" onClick={cancelTrack} style={{ marginLeft: 6 }}>取消</button> : null}
              </p>
            ) : null}
            {trackErr ? <p className="wn-status" style={{ color: 'var(--warn)' }}>{trackErr}</p> : null}
            {track ? (
              <div className="wn-mono">
                {track.name.slice(0, 18)} · {track.frames} 帧 / {track.duration.toFixed(1)}s
                <button className="wn-link" type="button" onClick={clearTrack} style={{ marginLeft: 6 }}>清除</button>
              </div>
            ) : <p className="wn-hint">20s 内视频 → 33 点动作轨道，循环驱动舞台与 MP4</p>}
            {voice ? (
              <div className="wn-mono">
                {voice.name.slice(0, 16)} · {voice.n} 音节 / {voice.dur.toFixed(1)}s
                <button className="wn-link" type="button" onClick={clearVoice} style={{ marginLeft: 6 }}>清除</button>
              </div>
            ) : null}
            <label className="wn-check">
              <input type="checkbox" checked={speaking} disabled={!voice?.n} onChange={(e) => setSpeaking(e.target.checked)} />
              说话（语音驱动头部）
            </label>
          </section>

          <section className="wn-sec">
            <h4><Sun size={12} /> 时刻</h4>
            <div className="wn-scrub">
              <input type="range" min={0} max={24} step={0.1} value={hour} onChange={(e) => setTime(+e.target.value)} />
              <span className="mono">{fmt(hour, 1)}h</span>
            </div>
            <label className="wn-check"><input type="checkbox" checked={dayCycle} onChange={(e) => toggleCycle(e.target.checked)} /> 日夜循环</label>
            <p className="wn-hint">6 日出 · 12 正午 · 18 日落</p>
          </section>

          <section className="wn-sec">
            <h4><Crosshair size={12} /> 传送</h4>
            <div className="wn-tp">
              {['x', 'y', 'z'].map((k) => (
                <label key={k}><span>{k.toUpperCase()}</span><input className="wn-num" type="number" value={tp[k]} onChange={(e) => setTp((v) => ({ ...v, [k]: +e.target.value }))} /></label>
              ))}
            </div>
            <button className="wn-btn" type="button" onClick={teleport}>传送角色</button>
            <p className="wn-hint">左侧世界坐标，脚底为 Y；载入后自动落到出生点</p>
          </section>

          <section className="wn-sec">
            <h4><Package size={12} /> 结构</h4>
            <div className="wn-two">
              <select className="sel" value={paste} onChange={(e) => setPaste(e.target.value)} title="结构样本">
                {STRUCTS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <select className="sel" value={pasteYaw} onChange={(e) => setPasteYaw(+e.target.value)} title="贴入方向">
                {[0, 90, 180, 270].map((d) => <option key={d} value={d}>{d}°</option>)}
              </select>
            </div>
            <button className="wn-btn" type="button" onClick={() => pasteStructure()} disabled={!stats || pasteBusy}>
              <Package size={12} /> {pasteBusy ? '贴入中…' : '贴到面前'}
            </button>
            <p className="wn-hint">在角色面前 +4 格贴入 NBT 结构，重烘光照与网格；大结构会占用几秒</p>
          </section>

          <section className="wn-sec">
            <h4><ImageIcon size={12} /> 角色</h4>
            <label className="wn-field"><span>皮肤</span>
              <input className="wn-text" value={skin} onChange={(e) => setSkin(e.target.value)} placeholder="character / Steve" />
            </label>
            <div className="wn-row">
              <button className="wn-btn" type="button" onClick={applySkin}>取皮肤</button>
              <label className="wn-file">上传
                <input type="file" accept="image/png" onChange={uploadSkin} />
              </label>
            </div>
            <p className="wn-hint">public/skins/character.png · 无网络时用本地皮肤</p>
          </section>

          <section className="wn-sec">
            <h4><Camera size={12} /> 相机</h4>
            <label className="wn-field"><span>方位</span><input type="range" min={-3.2} max={3.2} step={0.01} value={cam.az} onChange={(e) => setCamera({ az: +e.target.value })} /></label>
            <label className="wn-field"><span>俯仰</span><input type="range" min={-0.2} max={1.25} step={0.01} value={cam.el} onChange={(e) => setCamera({ el: +e.target.value })} /></label>
            <label className="wn-field"><span>距离</span><input type="range" min={2} max={40} step={0.1} value={cam.dist} onChange={(e) => setCamera({ dist: +e.target.value })} /></label>
            <button className="wn-btn" type="button" onClick={() => setCamera({ az: 0.75, el: 0.14, dist: 5.6 })}>
              <RotateCw size={12} /> 复位机位
            </button>
          </section>

          <section className="wn-sec">
            <h4><Layers size={12} /> 输出</h4>
            <div className="wn-two">
              <label className="wn-field"><span>时长</span><input className="wn-num" type="number" min={1} max={30} value={expSec} onChange={(e) => setExpSec(Math.max(1, Math.min(30, +e.target.value || 4)))} /></label>
              <div className="wn-seg">
                {[30, 60].map((f) => (
                  <button key={f} type="button" className={expFps === f ? 'on' : ''} onClick={() => setExpFps(f)} disabled={exporting}>{f}</button>
                ))}
              </div>
            </div>
            <div className="wn-row">
              <button className="wn-btn" type="button" onClick={snapshot} disabled={!ready || exporting}>当前帧 PNG</button>
              <button className="wn-btn" type="button" onClick={exportMp4} disabled={!stats || exporting}>
                <Layers size={12} /> {exporting ? '导出中…' : '导出 MP4'}
              </button>
            </div>
            {exporting ? (
              <div className="wn-progress">
                <i><b style={{ width: `${Math.round(expProgress * 100)}%` }} /></i>
                <button className="wn-link" type="button" onClick={cancelExport}>取消</button>
              </div>
            ) : null}
            <p className="wn-hint">MP4 用当前机位固定拍摄，动作轨道和语音点头一并写入</p>
          </section>
        </aside>
      </div>

      {trackOpen && trackData ? (
        <WorldTrack
          track={trackData}
          time={trackData.duration > 0 ? stageTime % trackData.duration : stageTime}
          playing={playing}
          onToggle={() => setPlaying((p) => !p)}
          onSeek={(t) => { clockRef.current.t = t; setStageTime(t); }}
          onChange={applyTrackData}
          onClose={() => setTrackOpen(false)}
        />
      ) : null}
    </div>
  );
}
