/* 结构编辑器：原版结构 NBT 的预览台
 *
 * 数据是真的：public/struct/*.nbt 从原版结构文件里拿的，走和世界同一套 blocks.json / atlas。
 * 版式按 MCCS 的区域规范来：一条 26px 区域头（样本 / 生成器 / 统计），下面左边样本轨、右边画布。
 * 拖拽旋转、滚轮缩放；生成器长出来的树和读进来的结构走同一条渲染路径。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { IconButton, NumberField } from './widgets.jsx';
import { Focus, TreePine } from './icons.jsx';
import { loadAssets } from '../assets/blocks.js';
import { parseStructure } from '../struct/nbtStruct.js';
import { buildStructMesh } from '../struct/mesh.js';
import { StructRenderer, boxLines } from '../struct/render.js';
import { growTree, SPECIES } from '../struct/tree.js';

const fmt = (n) => n.toLocaleString('en-US');

export default function Struct({ node, ctx }) {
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

  /* 一份结构 → 网格 → 统计。NBT 读出来的、树生成器长出来的都走这里 */
  const paint = useCallback((st, id, extra = {}) => {
    const r = rendRef.current;
    if (!r || !paletteRef.current) return null;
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
    frame();
    const s = {
      id, size: st.size, blocks: m.cells, quads: m.quads, missing: m.missing,
      parseMs: extra.parseMs ?? 0, meshMs: +(t1 - t0).toFixed(1), meta: st.meta || null,
    };
    setStats(s);
    statsRef.current = s;
    setStatus('');
    return s;
  }, [frame]);

  const load = useCallback(async (id) => {
    if (!rendRef.current) return null;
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

    /* 调试钩子：截图脚本要先等 ready，再切样本 */
    window.__struct = {
      ready: false, load, grow, frame,
      setCam(o) { Object.assign(camRef.current, o); frame(); },
      stats: () => statsRef.current,
      cur: () => cur,
    };
    (async () => {
      const { atlas, palette } = await loadAssets('world');
      paletteRef.current = palette;
      r.setTexture(atlas);
      const man = await fetch('struct/structures.json').then((x) => x.json());
      setSamples(man.samples);
      setStatus('');
      const first = man.samples[0]?.id;
      setCur(first);
      await load(first);
      window.__struct.ready = true;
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

  const size = stats ? stats.size.join(' × ') : '';

  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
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
          <div className="struct-railhd">样本</div>
          {samples.map((s) => (
            <button
              key={s.id}
              className={`struct-item ${s.id === cur ? 'on' : ''}`}
              onClick={() => { setCur(s.id); load(s.id); }}
              title={`${s.id} · ${s.size.join('×')}`}
            >
              <span>{s.id}</span>
              <i className="mono">{s.size.join('×')}</i>
            </button>
          ))}
          {cur.startsWith('gen:') ? (
            <button className="struct-item on">
              <span>{cur.slice(4)}</span>
              <i className="mono">生成</i>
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
          <div className="g-hint">拖拽旋转 · 滚轮缩放</div>
          <button className="struct-fit" title="回到默认机位" onClick={() => { camRef.current = { ...camRef.current, yaw: 0.72, pitch: 0.42 }; frame(); }}>
            <Focus size={13} />
          </button>
        </div>
      </div>
    </>
  );
}
