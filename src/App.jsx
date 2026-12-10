/* MCCamStudio · World —— 浏览器里的 Minecraft 场景 / 动画工作台 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
//    GitHub@StarsailsClover
import { WorldScene } from './world/scene.js';
import { decodeSkin } from './lib/skin.js';
import { encodeCanvas } from './lib/encode.js';

const W = 1280, H = 960;
const DEFAULT_REGIONS = ['r.0.0', 'r.0.-1', 'r.-1.0'];

export default function App() {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const camRef = useRef({ az: 0.62, el: 0.24, dist: 13 });
  const charRef = useRef({ pos: [0.5, 64, 0.5], yaw: Math.PI * 0.85 });
  const secRef = useRef(6);

  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState('未载入');
  const [radius, setRadius] = useState(4);
  const [player, setPlayer] = useState('Steve');
  const [seconds, setSeconds] = useState(6);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [head, setHead] = useState(0.08);

  /* 预览循环 */
  useEffect(() => {
    const canvas = canvasRef.current;
    canvas.width = W; canvas.height = H;
    const scene = new WorldScene(canvas);
    sceneRef.current = scene;
    let raf = 0;
    const t0 = performance.now();
    const loop = () => {
      const { az, el, dist } = camRef.current;
      const { pos, yaw } = charRef.current;
      const t = (performance.now() - t0) / 1000;
      const look = [pos[0], pos[1] + 1.05, pos[2]];
      const eye = [look[0] + Math.sin(az) * Math.cos(el) * dist, look[1] + Math.sin(el) * dist, look[2] + Math.cos(az) * Math.cos(el) * dist];
      scene.render({ eye, target: look, charPos: pos, charYaw: yaw, headPitch: Math.sin(t * 0.9) * head, headYaw: Math.sin(t * 0.5) * head * 0.6, t });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [head]);

  const load = useCallback(async () => {
    const scene = sceneRef.current;
    if (!scene || busy) return;
    setBusy(true); setProgress(0); setStatus('载入资源…');
    try {
      const s = await scene.load({
        radius,
        regions: DEFAULT_REGIONS,
        onProgress: (p, msg) => { setProgress(p); setStatus(msg); },
      });
      const skin = await loadSkin(player);
      scene.setSkin(skin);
      const sp = scene.world.findSpawn() || { x: 0, z: 0, y: scene.world.topSolid(0, 0) ?? 64 };
      charRef.current.pos = [sp.x + 0.5, sp.y + 1, sp.z + 0.5];
      camRef.current.az = 1.05; camRef.current.el = 0.22; camRef.current.dist = 7;
      setStats(s);
      setStatus(`就绪 · ${s.chunks} 区块 / ${s.quads.toLocaleString()} 面`);
    } catch (e) {
      setStatus('失败：' + e.message);
    } finally {
      setBusy(false); setProgress(0);
    }
  }, [busy, radius, player]);

  useEffect(() => { load(); /* 首次自动载入 */ }, []); // eslint-disable-line

  const applySkin = async () => {
    const scene = sceneRef.current;
    scene.setSkin(await loadSkin(player));
    setStatus('皮肤已更新');
  };

  const upload = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const img = await blobToImage(f);
    sceneRef.current.setSkin(decodeSkin(img));
    setStatus('载入本地皮肤');
  };

  const renderMp4 = async () => {
    const scene = sceneRef.current;
    if (!scene || busy) return null;
    setBusy(true); setProgress(0);
    const { pos, yaw } = charRef.current;
    const look = [pos[0], pos[1] + 1.05, pos[2]];
    try {
      const secs = secRef.current;
      const { blob, ms } = await encodeCanvas(scene.canvas, {
        seconds: secs, fps: 30, bitrate: 9e6,
        onProgress: (p) => setProgress(p),
        draw: (t) => {
          const k = secs > 0 ? t / secs : 0;
          const az = 0.55 + (1.75 - 0.55) * ease(k);
          const dist = 11.5 - 4.7 * ease(k);
          const el = 0.32 - 0.16 * ease(k);
          const eye = [look[0] + Math.sin(az) * Math.cos(el) * dist, look[1] + Math.sin(el) * dist, look[2] + Math.cos(az) * Math.cos(el) * dist];
          scene.render({
            eye, target: look, charPos: pos, charYaw: yaw,
            headPitch: 0.10 + Math.sin(t * 0.8) * 0.05,
            headYaw: Math.sin(t * 0.45) * 0.05,
            t,
          });
        },
      });
      return { blob, ms };
    } catch (e) {
      setStatus('导出失败：' + e.message);
      return null;
    } finally { setBusy(false); setProgress(0); }
  };

  const exportMp4 = async () => {
    const r = await renderMp4();
    if (!r) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(r.blob);
    a.download = 'mccam_world.mp4';
    a.click();
    setStatus(`导出完成 · ${(r.blob.size / 1048576).toFixed(1)}MB · ${(r.ms / 1000).toFixed(1)}s`);
  };

  useEffect(() => {
    window.__cam = (az, el, dist) => { camRef.current.az = az; camRef.current.el = el; camRef.current.dist = dist; };
    window.__char = (x, y, z, yaw) => { charRef.current.pos = [x, y, z]; charRef.current.yaw = yaw; };
    window.__world = () => ({ stats, scene: sceneRef.current });
    window.__fog = (a, b) => { sceneRef.current.fog = [a, b]; };
    window.__sec = (v) => { secRef.current = v; setSeconds(v); };
    window.__export = () => exportMp4();
    /* 无头取片：把 mp4 以 base64 交回，绕过浏览器下载目录 */
    window.__exportB64 = async () => {
      const r = await renderMp4();
      if (!r) return null;
      const buf = new Uint8Array(await r.blob.arrayBuffer());
      let s = '';
      const CH = 0x8000;
      for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode(...buf.subarray(i, i + CH));
      return { b64: btoa(s), size: buf.length, ms: r.ms };
    };
  }, [stats]);

  const cam = camRef.current;

  return (
    <div className="app">
      <aside className="panel">
        <header>
          <h1>MCCamStudio</h1>
          <p className="sub">WebGL2 · 真实存档 · v26.1</p>
        </header>

        <section>
          <h2>世界</h2>
          <label>半径 {radius}
            <input type="range" min="2" max="6" step="1" value={radius} onChange={(e) => setRadius(+e.target.value)} />
          </label>
          <button onClick={load} disabled={busy}>载入 / 重载</button>
          <p className="status">{status}</p>
          {busy && progress > 0 && <div className="bar"><i style={{ width: `${progress * 100}%` }} /></div>}
          {stats && (
            <p className="mono">
              {stats.chunks} chunks · {stats.quads.toLocaleString()} quads<br />
              load {stats.loadMs.toFixed(0)}ms · mesh {stats.meshMs.toFixed(0)}ms<br />
              vram {stats.mb.toFixed(1)}MB
            </p>
          )}
        </section>

        <section>
          <h2>角色</h2>
          <div className="row">
            <input value={player} onChange={(e) => setPlayer(e.target.value)} placeholder="玩家名" />
            <button onClick={applySkin}>取皮肤</button>
          </div>
          <input type="file" accept="image/png" onChange={upload} />
          <label>转头幅度 {(head * 100).toFixed(0)}%
            <input type="range" min="0" max="0.3" step="0.01" value={head} onChange={(e) => setHead(+e.target.value)} />
          </label>
        </section>

        <section>
          <h2>镜头</h2>
          <label>方位 {cam.az.toFixed(2)}
            <input type="range" min="-3.14" max="3.14" step="0.01" defaultValue={cam.az} onChange={(e) => { camRef.current.az = +e.target.value; }} />
          </label>
          <label>俯仰 {cam.el.toFixed(2)}
            <input type="range" min="-0.2" max="1.2" step="0.01" defaultValue={cam.el} onChange={(e) => { camRef.current.el = +e.target.value; }} />
          </label>
          <label>距离 {cam.dist.toFixed(1)}
            <input type="range" min="3" max="60" step="0.5" defaultValue={cam.dist} onChange={(e) => { camRef.current.dist = +e.target.value; }} />
          </label>
        </section>

        <section>
          <h2>导出</h2>
          <label>时长 {seconds}s
            <input type="range" min="2" max="12" step="1" value={seconds} onChange={(e) => { secRef.current = +e.target.value; setSeconds(+e.target.value); }} />
          </label>
          <button onClick={exportMp4} disabled={busy || !stats}>导出 MP4</button>
        </section>
      </aside>

      <main>
        <canvas ref={canvasRef} className="view" />
      </main>
    </div>
  );
}

function ease(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }

function blobToImage(blob) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = URL.createObjectURL(blob);
  });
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

async function loadSkin(name) {
  if (name && name.toLowerCase() === 'debug') return debugSkin();
  if (!name || /^(steve|default)$/i.test(name)) {
    const img = await blobToImage(await (await fetch('skins/default.png')).blob());
    return decodeSkin(img);
  }
  const r = await fetch(`https://mc-heads.net/skin/${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error('皮肤 HTTP ' + r.status);
  return decodeSkin(await blobToImage(await r.blob()));
}
