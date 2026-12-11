/* 结构编辑器：原版结构 NBT 的预览台
 *
 * 数据是真的：public/struct/*.nbt 从原版结构文件里拿的，走和世界同一套 blocks.json / atlas。
 * 版式按 MCCS 的区域规范来：一条 26px 区域头（样本 / 生成器 / 统计），下面左边样本轨、右边画布。
 * 拖拽旋转、滚轮缩放；生成器长出来的树和读进来的结构走同一条渲染路径。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { IconButton, NumberField } from './widgets.jsx';
import { Download, Focus, Search, TreePine } from './icons.jsx';
import { loadAssets } from '../assets/blocks.js';
import { parseStructure } from '../struct/nbtStruct.js';
import { buildStructMesh } from '../struct/mesh.js';
import { StructRenderer, boxLines } from '../struct/render.js';
import { growTree, SPECIES } from '../struct/tree.js';

const fmt = (n) => n.toLocaleString('en-US');
const GROUP_ORDER = ['建筑', '遗迹', '构件', '其他'];
/* 资源包只带结构本身，分组是编辑器语义；老样本文件也写 group，缺了就按 id 兜底 */
const GROUP_OF = {
  plains_house: '建筑', campsite: '遗迹', desert_well: '遗迹',
  end_tower: '遗迹', watchtower: '建筑', accessory: '构件',
};
/* 缩略图跨挂载缓存：切走再切回来不该重渲六张图 */
const THUMB_CACHE = new Map();

/* 一个结构 → 一张离屏图。缩略图条和批量出图共用同一条路径，免得两处画得不一样 */
function renderStructTo(canvas, st, palette, atlas, { bg = [0, 0, 0, 0], lines = false } = {}) {
  const r = new StructRenderer(canvas);
  r.setTexture(atlas);
  const m = buildStructMesh(st, palette);
  r.setMesh(m.data);
  if (lines) r.setLines(boxLines(st.size));
  const [sx, sy, sz] = st.size;
  r.draw({
    yaw: 0.72, pitch: 0.42, dist: Math.max(sx, sy, sz) * 1.9 + 4,
    target: [sx / 2, sy / 2, sz / 2], bg,
  });
  return m;
}

export default function Struct({ node, ctx }) {
  const canvasRef = useRef(null);
  const rendRef = useRef(null);
  const paletteRef = useRef(null);
  const camsRef = useRef(new Map());
  const statsRef = useRef(null);
  const camRef = useRef({ yaw: 0.72, pitch: 0.42, dist: 40, target: [8, 8, 8] });
  const assetsRef = useRef(null);
  const thumbsRef = useRef(Object.fromEntries(THUMB_CACHE));
  const sheetRef = useRef(null);

  const [samples, setSamples] = useState([]);
  const [thumbs, setThumbs] = useState(() => Object.fromEntries(THUMB_CACHE));
  const [find, setFind] = useState('');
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
    setCur(id);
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

  /* 批量出图：每个样本 384px 渲一遍，拼成 3 列的一张图（一次下载，不用打包） */
  const buildSheet = useCallback(async (cell = 384) => {
    const assets = assetsRef.current;
    if (!assets || !samples.length) return null;
    const cols = 3;
    const rows = Math.ceil(samples.length / cols);
    const pad = 26;
    const sheet = document.createElement('canvas');
    sheet.width = cols * cell;
    sheet.height = rows * (cell + pad);
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = '#191b1f';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    for (let i = 0; i < samples.length; i++) {
      const sm = samples[i];
      setStatus(`出图 ${i + 1}/${samples.length} · ${sm.id}`);
      const buf = await fetch(`struct/${sm.id}.nbt`).then((x) => x.arrayBuffer());
      const st = await parseStructure(buf);
      const c = document.createElement('canvas');
      c.width = cell; c.height = cell;
      renderStructTo(c, st, assets.palette, assets.atlas, { bg: [0.09, 0.1, 0.115, 1] });
      const x = (i % cols) * cell;
      const y = Math.floor(i / cols) * (cell + pad);
      ctx.drawImage(c, x, y);
      ctx.fillStyle = '#8a949f';
      ctx.font = '13px ui-monospace, monospace';
      ctx.fillText(`${sm.id} · ${sm.size.join('×')}`, x + 12, y + cell + 18);
      c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      await new Promise((r) => setTimeout(r, 0));
    }
    setStatus('');
    return sheet.toDataURL('image/png');
  }, [samples]);

  sheetRef.current = buildSheet;

  const exportSheet = useCallback(async () => {
    const url = await buildSheet();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mccs-struct-sheet.png';
    a.click();
  }, [buildSheet]);

  /* 缩略图：等首个样本出来后在后台排隊，一个样本一个离屏 context，用完就丢 */
  useEffect(() => {
    if (!samples.length || !assetsRef.current) return;
    let dead = false;
    (async () => {
      const { atlas, palette } = assetsRef.current;
      for (const sm of samples) {
        if (dead) return;
        if (THUMB_CACHE.has(sm.id)) continue;
        try {
          const buf = await fetch(`struct/${sm.id}.nbt`).then((x) => x.arrayBuffer());
          const st = await parseStructure(buf);
          const c = document.createElement('canvas');
          c.width = 76; c.height = 76;
          renderStructTo(c, st, palette, atlas, { bg: [0, 0, 0, 0] });
          THUMB_CACHE.set(sm.id, c.toDataURL('image/png'));
          thumbsRef.current = Object.fromEntries(THUMB_CACHE);
          setThumbs(thumbsRef.current);
          c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
        } catch (e) {
          console.warn('[struct] thumb', sm.id, e);
        }
        await new Promise((r) => setTimeout(r, 30));
      }
    })();
    return () => { dead = true; };
  }, [samples]);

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
      sheet: (cell) => sheetRef.current?.(cell),
      thumbs: () => thumbsRef.current,
      stats: () => statsRef.current,
      cur: () => cur,
    };
    (async () => {
      const { atlas, palette } = await loadAssets('world');
      paletteRef.current = palette;
      assetsRef.current = { atlas, palette };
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

  const filtered = useMemo(() => {
    const k = find.trim().toLowerCase();
    return k ? samples.filter((x) => x.id.includes(k)) : samples;
  }, [samples, find]);

  const GROUPS = useMemo(() => {
    const map = new Map(GROUP_ORDER.map((n) => [n, []]));
    for (const x of filtered) (map.get(x.group || GROUP_OF[x.id]) || map.get('其他')).push(x);
    return GROUP_ORDER.map((name) => ({ name, items: map.get(name) })).filter((g) => g.items.length);
  }, [filtered]);

  const size = stats ? stats.size.join(' × ') : '';

  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            <IconButton icon={Download} title="批量出图：每个样本一张 384px，拼成一张 PNG" onClick={exportSheet} size={14} />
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
          <div className="struct-find">
            <Search size={11} />
            <input
              placeholder="过滤样本…"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
            />
            <span className="mono">{filtered.length}</span>
          </div>
          {GROUPS.map((g) => (
            <React.Fragment key={g.name}>
              <div className="struct-group">{g.name}<span>{g.items.length}</span></div>
              {g.items.map((s) => (
                <button
                  key={s.id}
                  className={`struct-item ${s.id === cur ? 'on' : ''}`}
                  onClick={() => load(s.id)}
                  title={`${s.id} · ${s.size.join('×')}`}
                >
                  <span className="si-thumb">
                    {thumbs[s.id] ? <img src={thumbs[s.id]} alt="" /> : <span className="si-ph" />}
                  </span>
                  <span className="si-txt">
                    <span>{s.id}</span>
                    <i className="mono">{s.size.join('×')}</i>
                  </span>
                </button>
              ))}
            </React.Fragment>
          ))}
          {cur.startsWith('gen:') ? (
            <button className="struct-item on">
              <span className="si-thumb"><span className="si-ph" /></span>
              <span className="si-txt"><span>{cur.slice(4)}</span><i className="mono">生成</i></span>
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
