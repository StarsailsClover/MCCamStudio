import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AtlasPicker from './components/AtlasPicker.jsx';
import { decodeSkin, autoDetect, patchSkin, sampleIris, sampleSclera, sampleLid } from './lib/skin.js';
import { uploadSkinTexture, updateSkinTexture } from './lib/gl.js';
import { makeCharacter } from './lib/character.js';
import { buildAnatomy } from './lib/anatomy.js';
import { buildEyePair } from './lib/eyescene.js';
import { drawSlide, SLIDE, env } from './lib/slide.js';
import { blinkAt, applyBlink } from './lib/blink.js';
import { encodeCanvas } from './lib/encode.js';

const DEFAULT_PARAMS = { eye: 1, roll: 15, pitch: 10, yaw: -20, thick: 0.3 };
const SLIDERS = [
  ['eye', '眼位偏移', 0, 3, 1, (v) => `${v} px`],
  ['roll', '歪头', 0, 34, 1, (v) => `${v}°`],
  ['pitch', '收下巴', 0, 26, 1, (v) => `${v}°`],
  ['yaw', '镜头偏转', -60, 60, 1, (v) => `${v}°`],
  ['thick', '层厚', 0, 1.6, 0.1, (v) => v.toFixed(1)],
];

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

  const slideRef = useRef(null);
  const tRef = useRef(3);
  const texRef = useRef({ normal: null, patched: null });
  const texCanRef = useRef(null);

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

  /* ── 纹理 */
  useEffect(() => {
    if (!base || !eyeRect || !irisRect) return;
    const patched = patchSkin(base, eyeRect, irisRect, p.eye);
    if (!texRef.current.normal) texRef.current.normal = uploadSkinTexture(base);
    else updateSkinTexture(texRef.current.normal, base);
    if (!texRef.current.patched) texRef.current.patched = uploadSkinTexture(patched.tex);
    else updateSkinTexture(texRef.current.patched, patched.tex);
    setTick((n) => n + 1);
  }, [base, eyeRect, irisRect, p.eye]);

  /* ── 几何 */
  const charMesh = useMemo(() => (base ? makeCharacter(base, p.thick) : null), [base, p.thick]);
  const spec = useMemo(() => {
    if (!base || !irisRect || !eyeRect) return null;
    return {
      rgb: sampleIris(base, irisRect),
      lid: sampleLid(base, eyeRect),
      w: irisRect.w, h: irisRect.h,
      sclera: sampleSclera(base, eyeRect, irisRect),
    };
  }, [base, eyeRect, irisRect]);
  const anatomyMesh = useMemo(() => (spec ? buildAnatomy(spec) : null), [spec]);
  const eyeMeshes = useMemo(() => (spec ? buildEyePair(spec) : null), [spec]);
  const anchors = useMemo(
    () => (base && eyeRect && irisRect ? patchSkin(base, eyeRect, irisRect, p.eye).anchors : null),
    [base, eyeRect, irisRect, p.eye],
  );

  const draw = useCallback((t) => {
    const cv = slideRef.current;
    if (!cv || !charMesh || !anatomyMesh || !eyeMeshes || !anchors || !base || !eyeRect || !irisRect) return;
    // 每帧重建贴图：眼位偏移 + 眨眼闭眼（闭眼要盖住已搬走的虹膜）
    const step = env(t) > 0.4 ? p.eye : 0;
    const { tex } = patchSkin(base, eyeRect, irisRect, step);
    const forced = /[?&]blink=([\d.]+)(?:,([\d.]+))?/.exec(location.search);
    const blink = forced ? { L: +forced[1], R: +(forced[2] ?? forced[1]) } : blinkAt(t);
    applyBlink(tex, eyeRect, blink);
    if (!texRef.current.patched) texRef.current.patched = uploadSkinTexture(tex);
    else updateSkinTexture(texRef.current.patched, tex);
    // 同一份像素给左下角的纹理放大面板用
    if (!texCanRef.current) {
      const c = document.createElement('canvas'); c.width = 64; c.height = 64;
      texCanRef.current = c;
    }
    texCanRef.current.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(tex), 64, 64), 0, 0);
    drawSlide(cv.getContext('2d'), {
      t, p, anchors, blink,
      skin: texCanRef.current, face: eyeRect,
      meshes: { char: charMesh, anatomy: anatomyMesh, eyes: eyeMeshes },
      texFor: () => texRef.current.patched,
    });
  }, [charMesh, anatomyMesh, eyeMeshes, anchors, p, base, eyeRect, irisRect]);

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
      seek: (t) => { tRef.current = t; draw(t); },
      encode: (sec = 8) => encodeCanvas(slideRef.current, { draw, seconds: sec, fps: 30, bitrate: 6e6 }),
      loadSkin: (url, label = 'skin', eye = null, iris = null) => new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => { loadImage(img, label); if (eye) setEyeRect(eye); if (iris) setIrisRect(iris); res(true); };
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
          <label className="k">③ 交付</label>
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
