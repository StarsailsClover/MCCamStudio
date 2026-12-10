/* StructureStudio：原版结构 NBT 的浏览器预览
 * S0 只做「读进来、渲出来」：样本下拉 + 轨道相机 + 统计（方块数/面数/未烘出的方块）
 */
//    GitHub@StarsailsClover
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { loadAssets } from '../assets/blocks.js';
import { parseStructure } from './nbtStruct.js';
import { buildStructMesh } from './mesh.js';
import { StructRenderer, boxLines } from './render.js';
import { growTree, SPECIES } from './tree.js';
import './struct.css';

const fmt = (n) => n.toLocaleString('en-US');

export default function StructStudio() {
  const canvasRef = useRef(null);
  const rendRef = useRef(null);
  const paletteRef = useRef(null);
  const camsRef = useRef(new Map());
  const statsRef = useRef(null);
  const camRef = useRef({ yaw: 0.72, pitch: 0.42, dist: 40, target: [8, 8, 8] });
  const [samples, setSamples] = useState([]);
  const [cur, setCur] = useState('');
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState('加载中…');
  const [species, setSpecies] = useState('oak');
  const [seed, setSeed] = useState(20261211);

  const frame = useCallback(() => {
    const r = rendRef.current;
    if (!r) return;
    r.draw({ ...camRef.current, bg: [0.078, 0.086, 0.102, 1] });
  }, []);

  /* 把一份结构网格画出来（NBT 读出来的、树生成器长出来的，都走这里） */
  const paint = useCallback((st, id, extra = {}) => {
    const r = rendRef.current;
    if (!r || !paletteRef.current) return null;
    const t0 = performance.now();
    const m = buildStructMesh(st, paletteRef.current);
    const t1 = performance.now();
    r.setMesh(m.data);
    r.setLines(boxLines(st.size));
    const [sx, sy, sz] = st.size;
    const dist = Math.max(sx, sy, sz) * 1.9 + 4;
    const keep = camsRef.current.get(id);
    camRef.current = keep || { yaw: 0.72, pitch: 0.42, dist, target: [sx / 2, sy / 2, sz / 2] };
    camsRef.current.set(id, camRef.current);
    frame();
    const s = {
      id, size: st.size, blocks: m.cells, quads: m.quads, missing: m.missing,
      parseMs: extra.parseMs ?? 0, meshMs: +(t1 - t0).toFixed(1),
      dataVersion: st.dataVersion, meta: st.meta || null,
    };
    setStats(s);
    statsRef.current = s;
    setStatus('');
    return s;
  }, [frame]);

  const load = useCallback(async (id) => {
    if (!rendRef.current) return null;
    setStatus('读取 ' + id + '.nbt …');
    const t0 = performance.now();
    const buf = await fetch(`struct/${id}.nbt`).then((x) => x.arrayBuffer());
    const st = await parseStructure(buf);
    return paint(st, id, { parseMs: +(performance.now() - t0).toFixed(1) });
  }, [paint]);

  const grow = useCallback((species, seed, height = 0) => {
    if (!rendRef.current) return null;
    const st = growTree({ species, seed: Number(seed) || 1, height: Number(height) || 0 });
    const id = `gen:${species}`;
    setCur(id);
    return paint(st, id);
  }, [paint]);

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
    const down = (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); };
    const move = (e) => {
      if (!drag) return;
      const c = camRef.current;
      c.yaw -= (e.clientX - drag.x) * 0.008;
      c.pitch = Math.max(-1.45, Math.min(1.45, c.pitch + (e.clientY - drag.y) * 0.006));
      drag = { x: e.clientX, y: e.clientY };
      frame();
    };
    const up = () => { drag = null; };
    const wheel = (e) => {
      e.preventDefault();
      const c = camRef.current;
      c.dist = Math.max(3, Math.min(400, c.dist * (1 + Math.sign(e.deltaY) * 0.12)));
      frame();
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });

    window.__struct = {
      ready: false,
      load,
      cam: camRef,
      frame,
      stats: () => statsRef.current,
      setCam(o) { Object.assign(camRef.current, o); frame(); },
      shot(o) { Object.assign(camRef.current, o || {}); frame(); return true; },
      samples: () => samples,
      grow,
    };
    (async () => {
      const { defs, atlas, palette } = await loadAssets('world');
      paletteRef.current = palette;
      r.setTexture(atlas);
      const man = await fetch('struct/structures.json').then((x) => x.json());
      setSamples(man.samples);
      setStatus('');
      const first = man.samples[0]?.id;
      setCur(first);
      await load(first);
      window.__struct.ready = true;
      window.__struct.defs = defs;
    })().catch((e) => {
      console.error(e);
      setStatus('失败：' + e.message);
    });

    return () => {
      ro.disconnect();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="st-root">
      <header className="st-bar">
        <div className="st-brand">
          <b>MCCamStudio</b><span>·</span><em>Structure</em>
        </div>
        <div className="st-samples">
          {samples.map((s) => (
            <button
              key={s.id}
              className={s.id === cur ? 'on' : ''}
              onClick={() => { setCur(s.id); load(s.id); }}
            >
              {s.id}
              <i>{s.size.join('×')}</i>
            </button>
          ))}
        </div>
        <div className="st-gen">
          <span className="st-genlabel">生成</span>
          <select value={species} onChange={(e) => setSpecies(e.target.value)}>
            {Object.entries(SPECIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <input
            type="number" value={seed} title="种子" className="st-seed"
            onChange={(e) => setSeed(e.target.value)}
          />
          <button onClick={() => grow(species, seed)}>长一棵</button>
        </div>
        <div className="st-stats">
          {status || (stats && (
            <>
              <span>{stats.blocks} 方块</span>
              <span>{fmt(stats.quads)} 面</span>
              <span>{stats.parseMs}+{stats.meshMs} ms</span>
              {stats.meta?.source === 'tree' && (
                <span className="tree">{stats.meta.species} · 干 {stats.meta.trunk} / 叶 {stats.meta.leaves}</span>
              )}
              {stats.missing.length > 0 && (
                <span className="warn" title={stats.missing.map((m) => `${m.name} ×${m.count}`).join('\n')}>
                  {stats.missing.length} 类方块无材质
                </span>
              )}
            </>
          ))}
        </div>
      </header>
      <div className="st-stage">
        <canvas ref={canvasRef} />
        <div className="st-hint">拖拽旋转 · 滚轮缩放</div>
      </div>
    </div>
  );
}
