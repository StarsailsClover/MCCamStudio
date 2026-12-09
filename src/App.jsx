import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AtlasPicker from './components/AtlasPicker.jsx';
import { decodeSkin, autoDetect, patchSkin, shiftIris, sampleIris, sampleIrisHalves, sampleSclera, sampleLid } from './lib/skin.js';
import { uploadSkinTexture, updateSkinTexture, makeTexMesh, updateTexMesh, makeSolidTexture, setSolid, makeLashTexture, updateLashTexture } from './lib/gl.js';
import { autoLash, autoLid, lidQuads, eyesOf, lashStrip } from './lib/lid.js';
import { makeCharacter } from './lib/character.js';
import { buildEyePair } from './lib/eyescene.js';
import { drawSlide, SLIDE, env, loupeLayout } from './lib/slide.js';
import { blinkAt } from './lib/blink.js';
import { gazeAt } from './lib/gaze.js';
import { encodeCanvas } from './lib/encode.js';

const DEFAULT_PARAMS = { eye: 1, roll: 15, pitch: 10, yaw: -20, thick: 0.3 };
const SLIDERS = [
  ['eye', '眼位偏移', 0, 3, 1, (v) => `${v} px`],
  ['roll', '歪头', 0, 34, 1, (v) => `${v}°`],
  ['pitch', '收下巴', 0, 26, 1, (v) => `${v}°`],
  ['yaw', '镜头偏转', -60, 60, 1, (v) => `${v}°`],
  ['thick', '层厚', 0, 1.6, 0.1, (v) => v.toFixed(1)],
];

const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const unhex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

export default function App() {
  const [base, setBase] = useState(null);
  const [eyeRect, setEyeRect] = useState(null);
  const [irisRect, setIrisRect] = useState(null);
  const [active, setActive] = useState('iris');
//  GitHub@StarsailsClover
  const [p, setP] = useState(DEFAULT_PARAMS);
  const [name, setName] = useState('Steve');
  const [status, setStatus] = useState('');
  const [playing, setPlaying] = useState(true);
  const [tick, setTick] = useState(0);
  const [lash, setLash] = useState(null);      // { y, h, color, src }
  const [lidCol, setLidCol] = useState(null);  // [r,g,b] 0..255
  const [lashMode, setLashMode] = useState('brow'); // brow | merged

  const slideRef = useRef(null);
  const tRef = useRef(3);
  const texRef = useRef({ normal: null, patched: null });
  const texCanRef = useRef(null);
  const lidMesh = useRef(null), lashMesh = useRef(null);
  const lidTex = useRef(null), lashTex = useRef(null);
  const eyes = useMemo(() => (eyeRect && irisRect ? eyesOf(eyeRect, irisRect) : null), [eyeRect, irisRect]);

  useEffect(() => {
    if (!lidMesh.current) {
      lidMesh.current = makeTexMesh(new Float32Array(0));
      lashMesh.current = makeTexMesh(new Float32Array(0));
      lidTex.current = makeSolidTexture([232, 205, 186]);
    }
  }, []);

  /* ── 载入皮肤 */
  const loadImage = useCallback((img, label) => {
    const b = decodeSkin(img);
    const d = autoDetect(b);
    setBase(b);
    setEyeRect(d.eye);
    setIrisRect(d.iris);
    setStatus(`${label} 载入完成`);
  }, []);

  useEffect(() => {
    const img = new Image();
    img.onload = () => loadImage(img, 'default');
    img.src = 'default.png';
  }, [loadImage]);

  const fetchSkin = async () => {
    if (!name.trim()) return;
    setStatus('取皮肤中…');
    try {
      const r = await fetch(`https://mc-heads.net/skin/${encodeURIComponent(name.trim())}`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const url = URL.createObjectURL(await r.blob());
      const img = new Image();
      img.onload = () => loadImage(img, name.trim());
      img.src = url;
    } catch (e) {
      setStatus('失败：' + e.message);
    }
  };

  /* 选区一变就重新自动采样（睫毛行 / 眼皮色都依赖选区） */
  useEffect(() => {
    if (!base || !eyeRect || !irisRect) return;
    const c = autoLid(base, eyeRect);
    setLidCol(c);
    setLash(autoLash(base, eyesOf(eyeRect, irisRect), c));
  }, [base, eyeRect, irisRect]);

  /* ── 纹理 */
  useEffect(() => {
    if (!base || !eyeRect || !irisRect) return;
    const patched = patchSkin(base, eyeRect, irisRect, 0);
    if (!texRef.current.normal) texRef.current.normal = uploadSkinTexture(base);
    else updateSkinTexture(texRef.current.normal, base);
    if (!texRef.current.patched) texRef.current.patched = uploadSkinTexture(patched.tex);
    else updateSkinTexture(texRef.current.patched, patched.tex);
    if (!texCanRef.current) {
      const c = document.createElement('canvas'); c.width = 64; c.height = 64;
      texCanRef.current = c;
    }
    texCanRef.current.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(patched.tex), 64, 64), 0, 0);
    setTick((n) => n + 1);
  }, [base, eyeRect, irisRect]);

  /* ── 几何 */
  const charMesh = useMemo(() => (base ? makeCharacter(base, p.thick) : null), [base, p.thick]);
  const spec = useMemo(() => {
    if (!base || !irisRect || !eyeRect) return null;
    return {
      rgb: sampleIris(base, irisRect),
      irisHalves: sampleIrisHalves(base, irisRect),
      lid: sampleLid(base, eyeRect),
      w: irisRect.w, h: irisRect.h,
      sclera: sampleSclera(base, eyeRect, irisRect),
      scleraRGB: sampleSclera(base, eyeRect, irisRect).map((v) => Math.round(v * 255)),
    };
  }, [base, eyeRect, irisRect]);
  const eyeMeshes = useMemo(() => (spec ? buildEyePair(spec) : null), [spec]);


  const resample = () => {
    if (!base || !eyeRect || !eyes) return;
    const c = autoLid(base, eyeRect);
    setLidCol(c);
    setLash(autoLash(base, eyes, c));
  };

  const draw = useCallback((t) => {
    const cv = slideRef.current;
    if (!cv || !charMesh || !eyes || !base || !eyeRect || !irisRect || !lidMesh.current) return;
    // 双眼正常，只是眼球在动：归一化后驱动 3D 眼珠与面板虹膜
    const gaze = { L: gazeAt(t, 'L', p.eye), R: gazeAt(t, 'R', p.eye) };
    const room = Math.max(0, eyes[0].w - irisRect.w);
    const V = 0.55;                                   // 纵向可用位移（texel，允许被眼窝裁切）
    const at = (i, g) => [eyes[i].x + (i === 0 ? g.p * room : (1 - g.p) * room) + irisRect.w / 2,
                          irisRect.y + irisRect.h / 2 + (g.q - 0.5) * V];
    const aL = at(0, gaze.L), aR = at(1, gaze.R);
    const anchors = { L: aL, R: aR };
    // 角色贴图：虹膜按整数 texel 位移，保持三处同步
    const shift = (e, g, i) => {
      const off = i === 0 ? g.p * room : (1 - g.p) * room;
      const base = i === 0 ? irisRect.x - eyes[0].x : eyes[1].w - irisRect.w - (irisRect.x - eyes[0].x);
      return [Math.round(off - base), Math.round((g.q - 0.5) * V)];
    };
    const [dxL, dyL] = shift(eyes[0], gaze.L, 0);
    const [dxR, dyR] = shift(eyes[1], gaze.R, 1);
    const tex = shiftIris(base, eyes, irisRect, dxL, dyL, dxR, dyR);
    if (!texRef.current.patched) texRef.current.patched = uploadSkinTexture(tex);
    else updateSkinTexture(texRef.current.patched, tex);
    const forced = /[?&]blink=([\d.]+)(?:,([\d.]+))?/.exec(location.search);
    const blink = forced ? { L: +forced[1], R: +(forced[2] ?? forced[1]) } : blinkAt(t);
    // 睫毛整条下滑：位移在 3D 空间里做，不受 texel 量化
    if (!eyes || !lash) return;
    const q = lidQuads(eyes, blink.L, blink.R, lash, p.thick, lashMode);
    updateTexMesh(lidMesh.current, q.lid);
    updateTexMesh(lashMesh.current, q.lash);
    setSolid(lidTex.current, lidCol || [232, 205, 186]);
    // 睫毛用皮肤上真实的 2×1 像素条
    const px = lashStrip(base, eyes, lash.y);
    if (!lashTex.current) lashTex.current = makeLashTexture(px);
    else updateLashTexture(lashTex.current, px);
    drawSlide(cv.getContext('2d'), {
      t, p, anchors, blink,
      skin: texCanRef.current, face: eyeRect,
      lid: { pL: blink.L, pR: blink.R, lash, eyes, lidColor: lidCol, mode: lashMode, iris: irisRect },
      eye: spec ? { iris: spec.rgb, halves: spec.irisHalves, sclera: spec.sclera, scleraRGB: spec.scleraRGB } : null,
      meshes: { char: charMesh, lid: lidMesh.current, lash: lashMesh.current },
      texFor: () => texRef.current.patched,
      texLid: lidTex.current, texLash: lashTex.current, gaze,
    });
  }, [charMesh, eyes, p, base, eyeRect, irisRect, lash, lidCol, lashMode, spec]);

  /* ── 预览循环 */
  useEffect(() => {
    let raf, start = performance.now(), last = 0;
    const loop = (now) => {
      if (playing) tRef.current = ((now - start) / 1000) % 8;
      if (now - last > 33) { draw(tRef.current); last = now; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [draw, playing, tick]);

  useEffect(() => { document.fonts.ready.then(() => setTick((n) => n + 1)); }, []);

  /* 供无头导出脚本调用 */
  useEffect(() => {
    window.__studio = {
      draw,
      pause: () => setPlaying(false),
      setParams: (o) => setP((q) => ({ ...q, ...o })),
      dbg: () => ({ lash, eyes, eyeRect, irisRect, lidCol, L: eyeRect ? loupeLayout(eyeRect, { x: 78, y: 632, w: 394, h: 219 }) : null }),
      seek: (t) => { tRef.current = t; draw(t); },
      encode: (sec = 8) => encodeCanvas(slideRef.current, { draw, seconds: sec, fps: 30, bitrate: 6e6 }),
      setRects: (eye, iris) => { setEyeRect(eye); setIrisRect(iris); },
      loadSkin: (url, label = 'skin', eye = null, iris = null) => new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => { loadImage(img, label); setTimeout(() => { if (eye) setEyeRect(eye); if (iris) setIrisRect(iris); res(true); }, 30); };
        img.onerror = () => rej(new Error('skin load failed: ' + url));
        img.src = url;
      }),
    };
  }, [draw, loadImage]);

  const exportPNG = () => {
    const a = document.createElement('a');
    a.download = 'frame.png';
    a.href = slideRef.current.toDataURL('image/png');
    a.click();
  };

  const exportMP4 = async () => {
    setPlaying(false);
    setStatus('编码中…');
    const cv = slideRef.current;
    const { blob, ms } = await encodeCanvas(cv, {
      draw, seconds: 8, fps: 30, bitrate: 6e6,
      onProgress: (x) => setStatus(`编码中… ${Math.round(x * 100)}%`),
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'trochlear_slide.mp4';
    a.click();
    setStatus(`完成 · ${(blob.size / 1024).toFixed(0)} KB · ${(ms / 1000).toFixed(1)}s`);
  };

  return (
    <div className="app">
      <aside className="panel">
        <h1>MC Skin Studio<span>Vite + React + WebGL2 · 选区驱动</span></h1>

        <section>
          <label className="k">皮肤来源</label>
          <div className="row">
            <input value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} />
            <button onClick={fetchSkin}>载入</button>
          </div>
          <input type="file" accept="image/png" style={{ fontSize: 11 }}
            onChange={(e) => {
              const f = e.target.files[0];
              if (!f) return;
              const img = new Image();
              img.onload = () => loadImage(img, f.name);
              img.src = URL.createObjectURL(f);
            }} />
        </section>

        <section>
          <label className="k">① 两个选区</label>
          <div className="seg">
            <button className={active === 'eye' ? 'on' : ''} onClick={() => setActive('eye')}>眼睛区域</button>
            <button className={active === 'iris' ? 'on' : ''} onClick={() => setActive('iris')}>虹膜区域</button>
          </div>
          {base && (
            <AtlasPicker base={base} eyeRect={eyeRect} irisRect={irisRect} active={active}
              onChange={(kind, r) => (kind === 'eye' ? setEyeRect(r) : setIrisRect(r))} />
          )}
          <div className="hint">
            {eyeRect && irisRect
              ? `眼 ${eyeRect.w}×${eyeRect.h} · 虹膜 ${irisRect.w}×${irisRect.h}　（64×64 纹理坐标）`
              : '拖动框选；虹膜决定位移与眼球颜色'}
          </div>
        </section>

        <section>
          <label className="k">② 参数</label>
          {SLIDERS.map(([key, label, min, max, stepv, fmt]) => (
            <div className="sl" key={key}>
              <b>{label}</b>
              <input type="range" min={min} max={max} step={stepv} value={p[key]}
                onChange={(e) => setP({ ...p, [key]: parseFloat(e.target.value) })} />
              <output>{fmt(p[key])}</output>
            </div>
          ))}
          <div className="row" style={{ marginTop: 8 }}>
            <button onClick={() => setPlaying((v) => !v)} style={{ flex: 1 }}>{playing ? '暂停' : '播放'}</button>
            <button onClick={() => { setPlaying(false); tRef.current = 3; draw(3); }} style={{ flex: 1 }}>定位病灶帧</button>
          </div>
        </section>

        <section>
          <label className="k">③ 睫毛 / 眼皮</label>
          <div className="seg" style={{ marginBottom: 6 }}>
            <button className={lashMode === 'brow' ? 'on' : ''} onClick={() => setLashMode('brow')}>眉毛下滑</button>
            <button className={lashMode === 'merged' ? 'on' : ''} onClick={() => setLashMode('merged')}>睫毛合并</button>
          </div>
          <div className="row">
            <button style={{ flex: 1 }} onClick={resample}>自动采样</button>
            <b>睫毛行</b>
            <input type="number" min="8" max="15" value={lash ? lash.y : 12} style={{ width: 48 }}
              onChange={(e) => setLash({ ...lash, y: Math.max(8, Math.min(15, +e.target.value)) })} />
            <b>厚</b>
            <input type="number" min="0.5" max="3" step="0.5" value={lash ? lash.h : 1} style={{ width: 44 }}
              onChange={(e) => setLash({ ...lash, h: Math.max(0.5, +e.target.value) })} />
          </div>
          <div className="row" style={{ marginTop: 6, gap: 10, alignItems: 'center' }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11 }}>
              睫毛色
              <input type="color" value={hex(lash ? lash.color : [44, 34, 36])}
                onChange={(e) => setLash({ ...lash, color: unhex(e.target.value) })} />
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11 }}>
              眼皮色
              <input type="color" value={hex(lidCol || [232, 205, 186])}
                onChange={(e) => setLidCol(unhex(e.target.value))} />
            </label>
          </div>
          <div className="hint">{lash ? (lash.src === 'reserved' ? `睫毛行 ${lash.y}（皮肤预留）` : `睫毛行 ${lash.y}（推导色，可改）`) : ''}</div>
        </section>

        <section>
          <label className="k">④ 交付</label>
          <div className="row">
            <button onClick={exportPNG} style={{ flex: 1 }}>当前帧 PNG</button>
            <button className="primary" onClick={exportMP4} style={{ flex: 2 }}>导出 MP4 · 8s</button>
          </div>
          <div className="status">{status}</div>
        </section>
      </aside>

      <main>
        <canvas ref={slideRef} width={SLIDE.W} height={SLIDE.H} />
      </main>
    </div>
  );
}
