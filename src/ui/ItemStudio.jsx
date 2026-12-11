/* ItemStudio：物品预览 / 图标导出
 *
 * 和大纲、时间线一样是「一个区域」，可以拆、可以最大化。
 * 渲染器在 src/item/render.js，这里只管交互与面板。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import ItemEditor from './ItemEditor.jsx';
import { Popover, MenuItem, MenuCat, IconButton, NumberField, Segmented } from './widgets.jsx';
import { Package, Box, Download, ChevronDown, RotateCw, Sun, Grid3x3, Square, Check, Search } from './icons.jsx';
import { createItemView } from '../item/quadRenderer.js';
import { VoxelItemView } from '../item/voxelView.js';
import { buildPack } from '../item/pack.js';

const BASE = '/items';
const SIZES = [16, 32, 64, 128, 256];

/* 分组规则：模型的都是方块，其余按名字归类。分类不写进 items.json——
 * 那是资源清单，不该被 UI 的归类口味污染。 */
const RECENT_KEY = 'mccs.recentItems';
const MAX_RECENT = 6;
const FOOD = new Set(['apple', 'golden_apple', 'bread', 'wheat']);
const MATERIAL = new Set(['diamond', 'emerald', 'coal', 'iron_ingot', 'gold_ingot', 'netherite_ingot',
  'ender_pearl', 'blaze_rod', 'stick', 'redstone', 'paper', 'book', 'amethyst_shard', 'echo_shard',
  'slime_ball', 'gunpowder', 'totem_of_undying']);
const GROUP_ORDER = ['最近', '方块', '工具', '食物', '材料', '杂项'];

function groupOf(name, it) {
  if (it.kind === 'model') return '方块';
  if (/(_sword|_pickaxe|_axe|_shovel|_hoe|bow|arrow)$/.test(name)) return '工具';
  if (FOOD.has(name)) return '食物';
  if (MATERIAL.has(name)) return '材料';
  return '杂项';
}

function readRecentItems() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function pushRecentItem(name) {
  try {
    const next = [name, ...readRecentItems().filter((x) => x !== name)].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* 隐私模式不挡选物品 */ }
}

/* items.json 只拉一次，切区域不重下 */
let cache = null;
const loadItems = () => {
  if (!cache) cache = fetch(`${BASE}/items.json`).then((r) => r.json());
  return cache;
};

export default function ItemStudio({ node, ctx }) {
  const { ui, patchUi } = ctx;
  const st = ui.item;
  const canvasRef = useRef(null);
  const voxelCanvasRef = useRef(null);
  const viewRef = useRef(null);
  const voxelRef = useRef(null);
  const voxelActiveRef = useRef(false);
  const wrapRef = useRef(null);
  const drag = useRef(null);
  const wheelT = useRef(0);
  const lastKind = useRef('');
  const cellRefs = useRef([]);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState('');
  const [voxel, setVoxel] = useState(null);
  const [blockLink, setBlockLink] = useState('');
  const [voxelErr, setVoxelErr] = useState('');
  const [hover, setHover] = useState(null);
  const hoverT = useRef(0);
  const [cursor, setCursor] = useState(0);
  const [recents, setRecents] = useState([]);
  const [sheetMsg, setSheetMsg] = useState('');
  const [, force] = useState(0);          // 画布里拖完要让右侧的数字重算

  useEffect(() => { loadItems().then(setData).catch((e) => setErr(String(e))); }, []);

  const item = data?.items?.[st.name] || null;
  const engineOn = st.voxel !== false;
  const targetVoxel = blockLink || (item?.kind === 'model' ? `minecraft:${st.name}` : '');
  const voxelActive = !!voxel && !!targetVoxel && voxelActiveRef.current;
  const legacyHidden = voxelActive || (!!blockLink && !item);

  /* 渲染器建一次；画布随区域尺寸走 */
  useEffect(() => {
    if (!canvasRef.current) return undefined;
    const view = createItemView(canvasRef.current);
    viewRef.current = view;
    const ro = new ResizeObserver(() => {
      const el = wrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      view.resize(Math.max(1, Math.round(r.width)), Math.max(1, Math.round(r.height)));
      view.draw();
    });
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => { ro.disconnect(); view.dispose(); viewRef.current = null; };
  }, []);

  /* 体素层：方块与 ?block= 深链走新的 ItemRenderer，旧渲染器继续管 47 个手挑物品 */
  useEffect(() => {
    if (!voxelCanvasRef.current) return undefined;
    let v;
    try { v = new VoxelItemView(voxelCanvasRef.current); } catch (e) { setVoxelErr('体素引擎：' + e.message); return undefined; }
    voxelRef.current = v;
    const ro = new ResizeObserver(() => {
      const el = wrapRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      v.resize(Math.max(1, Math.round(r.width)), Math.max(1, Math.round(r.height)));
    });
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => { ro.disconnect(); v.dispose(); voxelRef.current = null; };
  }, []);

  /* 目标方块 / 深链变化：体素化、建网格，失败就退回旧渲染器 */
  useEffect(() => {
    const v = voxelRef.current;
    if (!v) return undefined;
    let alive = true;
    setHover(null);
    if (!engineOn || !targetVoxel) {
      v.clear(); setVoxel(null); setVoxelErr(''); voxelActiveRef.current = false;
      return () => { alive = false; };
    }
    v.load(targetVoxel).then((s) => {
      if (!alive) return;
      if (!s) { v.clear(); setVoxel(null); setVoxelErr('体素引擎不支持 ' + targetVoxel); voxelActiveRef.current = false; return; }
      setVoxel(s); setVoxelErr(''); voxelActiveRef.current = true;
      v.draw(st.mode || 'preview');
    }).catch((e) => {
      if (!alive) return;
      setVoxel(null); setVoxelErr('体素载入失败：' + e.message); voxelActiveRef.current = false;
    });
    return () => { alive = false; };
  }, [targetVoxel, engineOn, st.mode]);

  /* ?block=minecraft:stone：打开任意方块；本地 47 项能对上就同步选中 */
  useEffect(() => {
    if (!data) return;
    const want = new URLSearchParams(location.search).get('block');
    if (!want) return;
    const id = want.includes(':') ? want : `minecraft:${want}`;
    setBlockLink(id);
    const local = Object.keys(data.items).find((n) => `minecraft:${n}` === id);
    if (local) patchUi({ item: { ...ui.item, name: local } });
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  /* 物品 / 外观变化后重传 */
  useEffect(() => {
    const v = viewRef.current;
    if (!v || !item) return;
    v.setItem(item, `${BASE}/tex`);
    v.set({ pixelated: !!st.pixelated, mode: st.mode || 'preview' });
    /* 换了类型就给个合适的机位：方块看 3/4，平面物品正对着看 */
    if (lastKind.current !== item.kind) {
      lastKind.current = item.kind;
      v.set(item.kind === 'sprite' ? { az: 0, el: 0, zoom: 0.92 } : { az: 0.62, el: 0.42, zoom: 0.88 });
    }
    v.draw();
  }, [item, st.pixelated, st.mode]);

  const down = (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    drag.current = { x: e.clientX, y: e.clientY };
    wrapRef.current?.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    const d = drag.current;
    const v = viewRef.current;
    if (!d) {
      if (voxelActiveRef.current && voxelRef.current && wrapRef.current) {
        const now = performance.now();
        if (now - hoverT.current > 70) {
          hoverT.current = now;
          const r = wrapRef.current.getBoundingClientRect();
          setHover(voxelRef.current.pickAt(e.clientX - r.left, e.clientY - r.top));
        }
      }
      return;
    }
    if (!v) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX; d.y = e.clientY;
    if (voxelActiveRef.current && voxelRef.current) {
      voxelRef.current.orbit(dx, dy);
      voxelRef.current.draw(st.mode || 'preview');
      return;
    }
    v.set({ az: v.state.az - dx * 0.008, el: Math.max(-1.5, Math.min(1.5, v.state.el + dy * 0.008)) });
    v.draw();
  };
  const up = (e) => {
    drag.current = null;
    if (wrapRef.current?.hasPointerCapture?.(e.pointerId)) wrapRef.current.releasePointerCapture(e.pointerId);
    force((n) => n + 1);
  };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      if (voxelActiveRef.current && voxelRef.current) {
        voxelRef.current.zoomBy(e.deltaY);
        voxelRef.current.draw(st.mode || 'preview');
      } else {
        const v = viewRef.current;
        if (!v) return;
        v.set({ zoom: Math.max(0.35, Math.min(4, v.state.zoom * Math.exp(-e.deltaY * 0.0012))) });
        v.draw();
      }
      clearTimeout(wheelT.current);
      wheelT.current = setTimeout(() => force((n) => n + 1), 180);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const list = useMemo(() => Object.entries(data?.items || {}), [data]);
  const shown = useMemo(() => {
    const k = pick.trim().toLowerCase();
    if (!k) return list;
    return list.filter(([n, it]) => n.includes(k) || (it.label || '').includes(pick.trim()));
  }, [list, pick]);

  /* 搜索时平铺（结果不多），空查询时按组：最近 → 方块 → 工具 → 食物 → 材料 → 杂项 */
  const { groups, flat } = useMemo(() => {
    if (pick.trim()) return { groups: [{ title: '', items: shown }], flat: shown };
    const byName = new Map(shown);
    const buckets = new Map(GROUP_ORDER.map((g) => [g, []]));
    const used = new Set();
    for (const name of recents) {
      const it = byName.get(name);
      if (it) { buckets.get('最近').push([name, it]); used.add(name); }
    }
    for (const [name, it] of shown) {
      if (used.has(name)) continue;
      buckets.get(groupOf(name, it)).push([name, it]);
    }
    const g = GROUP_ORDER
      .map((t) => ({ title: t, items: buckets.get(t) }))
      .filter((x) => x.items.length);
    return { groups: g, flat: g.flatMap((x) => x.items) };
  }, [shown, pick, recents]);

  useEffect(() => { setCursor(0); }, [pick, flat.length]);
  useEffect(() => { cellRefs.current[cursor]?.scrollIntoView({ block: 'nearest' }); }, [cursor]);

  const exportPng = async () => {
    const url = await (voxelActiveRef.current ? voxelRef.current : viewRef.current)?.exportPng(st.size);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${st.name}_${st.size}.png`;
    a.click();
  };

  /* 批量出图：47 个物品各渲一张图标，拼成 8 列的大图（一次下载，不用逐个点） */
  const buildSheet = useCallback(async (cell = 128) => {
    const items = data?.items;
    if (!items) return null;
    const names = Object.keys(items);
    const cols = 8;
    const pad = 38;
    const rows = Math.ceil(names.length / cols);
    const sheet = document.createElement('canvas');
    sheet.width = cols * cell;
    sheet.height = rows * (cell + pad);
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.textBaseline = 'middle';

    const c = document.createElement('canvas');
    c.width = cell; c.height = cell;
    const view = createItemView(c);
    view.resize(cell, cell);
    const vc = document.createElement('canvas');
    vc.width = cell; vc.height = cell;
    const vox = new VoxelItemView(vc);
    vox.resize(cell, cell);
    try {
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const it = items[name];
        setSheetMsg(`出图 ${i + 1}/${names.length}`);
        let url = null;
        if (it.kind === 'model') {
          const s = await vox.load(`minecraft:${name}`);
          if (s) url = await vox.exportPng(cell);
        }
        if (!url) {
          await view.setItem(it, `${BASE}/tex`);   // 等贴图解码完，避免洋红占位
          view.set({ pixelated: true, mode: 'icon' });
          url = await view.exportPng(cell);
        }
        const img = new Image();
        img.src = url;
        await img.decode();
        const x = (i % cols) * cell;
        const y = Math.floor(i / cols) * (cell + pad);
        ctx.drawImage(img, x, y, cell, cell);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, cell, cell + pad);
        ctx.clip();
        ctx.fillStyle = '#b6bec8';
        ctx.font = '11px ui-monospace, monospace';
        ctx.fillText(it.label, x + 8, y + cell + 13);
        ctx.fillStyle = '#6f7a86';
        ctx.font = '9px ui-monospace, monospace';
        ctx.fillText(name, x + 8, y + cell + 27);
        ctx.restore();
        await new Promise((r) => setTimeout(r, 0));
      }
    } finally {
      view.dispose();
      vox.dispose();
      c.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      vc.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
      setSheetMsg('');
    }
    return sheet.toDataURL('image/png');
  }, [data]);

  const exportSheet = async () => {
    const url = await buildSheet(128);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mccs-item-sheet.png';
    a.click();
  };

  useEffect(() => {
    window.__itemHost = {
      names: () => Object.keys(data?.items || {}),
      show: (n) => { setBlockLink(''); patchUi({ item: { ...ui.item, name: n } }); },
      state: () => viewRef.current?.state,
      dataCount: () => (data?.items ? Object.keys(data.items).length : -1),
      dataErr: () => err,
      png: (px) => (voxelActiveRef.current ? voxelRef.current : viewRef.current)?.exportPng(px || st.size),
      sheet: (cell) => buildSheet(cell),
      voxel: () => voxelRef.current?.stats,
      block: (id) => setBlockLink(id.includes(':') ? id : `minecraft:${id}`),
      pack: async () => { const r = await buildCurrentPack(); if (!r) return null; let s = ''; for (let i = 0; i < r.zip.length; i++) s += String.fromCharCode(r.zip[i]); return { name: r.name, size: r.zip.length, b64: btoa(s) }; },
    };
  }, [data, patchUi, ui.item, st.size, buildSheet]);

  const q = voxelActive ? voxel.quads : (item?.quads?.length || 0);
  const tx = item?.texs?.length || 0;
  const cam = voxelActive && voxelRef.current ? { az: voxelRef.current.yaw, el: voxelRef.current.pitch, zoom: voxelRef.current.zoom } : null;
  const shortBlock = blockLink ? blockLink.replace(/^minecraft:/, '').replace(/_/g, ' ') : '';
  const label = item?.label || shortBlock || '载入中…';
  const camDeg = cam ? { az: cam.az * 180 / Math.PI, el: cam.el * 180 / Math.PI, zoom: cam.zoom } : null;
  const buildCurrentPack = async () => {
    const v = voxelRef.current;
    if (!voxelActiveRef.current || !v?.grid) return null;
    const id = (blockLink || `minecraft:${st.name}`).replace(/^minecraft:/, '');
    return buildPack([{ grid: v.grid, meta: { id, base: label, version: '26.4', packFormat: 104 } }]);
  };
  const exportPack = async () => {
    setSheetMsg('打包资源包…');
    try {
      const r = await buildCurrentPack();
      if (!r) { setSheetMsg('资源包：先切到体素方块'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([r.zip], { type: 'application/zip' }));
      a.download = `${r.name}-mccs.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      setSheetMsg(`${r.name} · ${(r.zip.length / 1024).toFixed(0)}KB`);
    } catch (e) {
      setSheetMsg('资源包失败：' + e.message);
    }
  };
  const setCam = (patch) => {
    if (voxelActive && voxelRef.current) {
      voxelRef.current.setCamera(patch);
      voxelRef.current.draw(st.mode || 'preview');
    } else {
      const w = viewRef.current;
      if (!w) return;
      w.set(patch);
      w.draw();
    }
    force((n) => n + 1);
  };

  if (st.editor) {
    const em = st.editor;
    const setEditor = (v) => patchUi({ item: { ...ui.item, editor: v } });
    return (
      <>
        <AreaHeader
          node={node}
          ctx={ctx}
          right={(
            <>
              <span className="mono" style={{ color: 'var(--tx-3)' }}>{em === 'cube' ? 'CubeStudio' : 'ItemStudio'} · 完整编辑器</span>
              <IconButton icon={Square} title="侧栏（N）" on={ui.itemPanel} onClick={() => patchUi({ itemPanel: !ui.itemPanel })} size={14} />
            </>
          )}
        >
          <button className={`tb-btn ${em === 'item' ? 'on' : ''}`} onClick={() => setEditor('item')} style={{ height: 20, padding: '0 6px' }}>物品编辑</button>
          <button className={`tb-btn ${em === 'cube' ? 'on' : ''}`} onClick={() => setEditor('cube')} style={{ height: 20, padding: '0 6px' }}>方块编辑</button>
          <span className="divider" />
          <button className="tb-btn" onClick={() => setEditor(null)} style={{ height: 20, padding: '0 6px' }}>返回预览</button>
        </AreaHeader>
        <div className="area-body item-editor-body">
          <ItemEditor mode={em} />
        </div>
      </>
    );
  }

  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            <span className="mono" style={{ color: 'var(--tx-3)' }}>{sheetMsg || `${st.size}px`}</span>
            <IconButton icon={Grid3x3} title="批量图标：47 个物品拼一张 PNG（8 列）" onClick={exportSheet} size={14} />
            <IconButton icon={Download} title="导出图标（PNG，透明底）" onClick={exportPng} size={14} />
            <IconButton icon={Box} title="导出资源包（.zip，原版 item_model）" onClick={exportPack} size={14} />
            <IconButton icon={Square} title="侧栏（N）" on={ui.itemPanel} onClick={() => patchUi({ itemPanel: !ui.itemPanel })} size={14} />
          </>
        }
      >
        <Popover
          width={300}
          onOpen={() => { setRecents(readRecentItems()); setPick(''); }}
          button={({ toggle, open }) => (
            <button className={`tb-btn item-pick ${open ? 'open' : ''}`} onClick={toggle} style={{ height: 20, padding: '0 6px' }}>
              <Package size={13} strokeWidth={1.7} style={{ marginRight: 4 }} />
              {item?.label || shortBlock || '物品'} <ChevronDown size={11} />
            </button>
          )}
        >
          {(close) => {
            let n = -1;
            const choose = (name) => {
              patchUi({ item: { ...ui.item, name } });
              setBlockLink('');
              pushRecentItem(name);
              setRecents(readRecentItems());
              close();
            };
            return (
              <>
                <div className="item-search">
                  <Search size={11} />
                  <input
                    autoFocus
                    placeholder="搜索物品名 / id…（↑↓ 选，Enter 开）"
                    value={pick}
                    onChange={(e) => setPick(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((i) => Math.min(flat.length - 1, i + 1)); }
                      if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((i) => Math.max(0, i - 1)); }
                      if (e.key === 'Enter') { e.preventDefault(); if (flat[cursor]) choose(flat[cursor][0]); }
                    }}
                  />
                  <span className="mono" style={{ color: 'var(--tx-3)' }}>{flat.length}</span>
                </div>
                <div className="item-grid">
                  {groups.map((g) => (
                    <React.Fragment key={g.title || 'hit'}>
                      {g.title ? (
                        <div className="item-group">{g.title}<span>{g.items.length}</span></div>
                      ) : null}
                      {g.items.map(([name, it]) => {
                        n += 1;
                        const at = n;
                        return (
                          <button
                            key={name}
                            ref={(el) => { cellRefs.current[at] = el; }}
                            title={`${it.label} · ${name}`}
                            className={`item-cell ${name === st.name ? 'on' : ''} ${at === cursor ? 'cur' : ''}`}
                            onMouseEnter={() => setCursor(at)}
                            onClick={() => choose(name)}
                          >
                            <img src={`${BASE}/tex/${it.texs[0]}.png`} alt="" />
                            <span>{it.label}</span>
                          </button>
                        );
                      })}
                    </React.Fragment>
                  ))}
                  {!flat.length ? <div className="hint" style={{ padding: 8, gridColumn: '1 / -1' }}>没有匹配的物品</div> : null}
                </div>
              </>
            );
          }}
        </Popover>
        <span className="divider" />
        {[
          { k: 'preview', label: '预览', t: '自由视角（左键旋转 · 滚轮缩放）' },
          { k: 'icon', label: '图标', t: 'MC 的 GUI 机位（rot 30/225 · scale 0.625）' },
        ].map((m) => (
          <button
            key={m.k}
            title={m.t}
            className={`tb-btn ${(st.mode || 'preview') === m.k ? 'on' : ''}`}
            onClick={() => patchUi({ item: { ...ui.item, mode: m.k } })}
            style={{ height: 20, padding: '0 6px' }}
          >
            {m.label}
          </button>
        ))}
        <button
          className={`tb-btn ${engineOn ? 'on' : ''}`}
          title="体素引擎：方块按 16³ 壳渲染，支持 ?block= 深链"
          onClick={() => patchUi({ item: { ...ui.item, voxel: !engineOn } })}
          style={{ height: 20, padding: '0 6px' }}
        >
          体素
        </button>
        <span className="divider" />
        <button
          className="tb-btn"
          title="打开完整 ItemStudio：目录 / 画笔 / 层片 / 作品库"
          onClick={() => patchUi({ item: { ...ui.item, editor: 'item' } })}
          style={{ height: 20, padding: '0 6px' }}
        >
          物品编辑
        </button>
        <button
          className="tb-btn"
          title="打开 CubeStudio：方块目录 / 方块状态 / 陶罐花纹 / 资源包"
          onClick={() => patchUi({ item: { ...ui.item, editor: 'cube' } })}
          style={{ height: 20, padding: '0 6px' }}
        >
          方块编辑
        </button>
      </AreaHeader>

      <div
        className={`area-body vp item-vp bg-${st.bg || 'checker'}`}
        ref={wrapRef}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <canvas ref={canvasRef} className="legacy-canvas" style={{ opacity: legacyHidden ? 0 : 1 }} />
        <canvas ref={voxelCanvasRef} className="voxel-canvas" />

        <div className="vp-hud vp-stats">
          <span className="hd">{label}</span>
          <span>{voxelActive ? `${voxel.size} · ${voxel.texels} 格` : q ? `${q} 面` : '　'}</span>
          <span className="sub">{voxelActive ? `体素 · ${voxel.kindLabel}${voxel.note || ''}` : tx ? `${tx} 张贴图 · ${item?.kind === 'sprite' ? '平面' : '方块模型'}` : '　'}</span>
          <span className="sub">{voxelErr || err || (voxelActive ? `${voxel.quads} 面 · AO` : item?.gui ? `GUI ${item.gui.rot.join(' / ')} · ${item.gui.scale}` : 'GUI 默认')}</span>
          <span className="sub">{voxelActive ? (hover ? `拾取 ${hover.x},${hover.y},${hover.z} · 面 ${hover.face}` : '体素拾取：悬停查看坐标') : ''}</span>
        </div>

        <div className="vp-hud vp-cam">
          {shortBlock || st.name} · {st.size}×{st.size}
        </div>

        <div className="vp-hint">
          {voxelActive ? (st.mode === 'icon' ? '体素图标：正交 · 平光 · 导出即所见' : '体素方块：左键旋转 · 滚轮缩放 · 真 16³ 壳') : st.mode === 'icon' ? '图标机位由模型自带的 display.gui 决定 · 导出即所见' : '左键旋转 · 滚轮缩放 · 图标模式对标 MC 背包'}
        </div>

      {ui.itemPanel ? (
        <div className="item-panel">
          <h4>图标</h4>
          <div className="panel-body">
            <div className="row"><label>尺寸</label>
              <div className="seg-row">
                {SIZES.map((s) => (
                  <button key={s} className={`seg-item ${st.size === s ? 'on' : ''}`} onClick={() => patchUi({ item: { ...ui.item, size: s } })}>{s}</button>
                ))}
              </div>
            </div>
            <div className="row"><label>背景</label>
              <Segmented
                value={st.bg || 'checker'}
                options={[{ value: 'checker', label: '棋盘' }, { value: 'dark', label: '深灰' }, { value: 'none', label: '纯黑' }]}
                onChange={(v) => patchUi({ item: { ...ui.item, bg: v } })}
              />
            </div>
            <div className="row"><label>像素化</label>
              <button className={`sw ${st.pixelated ? 'on' : ''}`} onClick={() => patchUi({ item: { ...ui.item, pixelated: !st.pixelated } })}>
                {st.pixelated ? <Check size={10} /> : null}
              </button>
            </div>
            <button className="btn wide" onClick={exportPng}><Download size={12} /> 导出 {st.size}px PNG</button>
          </div>

          <h4>机位</h4>
          <div className="panel-body">
            <div className="row"><label>方位</label>
              <NumberField
                value={Math.round(camDeg ? camDeg.az : (viewRef.current?.state.az || 0) * 180 / Math.PI)}
                onChange={(v) => setCam(voxelActive ? { yaw: v * Math.PI / 180 } : { az: v * Math.PI / 180 })}
                digits={0} step={5} unit="°"
              />
            </div>
            <div className="row"><label>俯仰</label>
              <NumberField
                value={Math.round(camDeg ? camDeg.el : (viewRef.current?.state.el || 0) * 180 / Math.PI)}
                onChange={(v) => setCam(voxelActive ? { pitch: v * Math.PI / 180 } : { el: v * Math.PI / 180 })}
                digits={0} step={5} unit="°" min={-80} max={80}
              />
            </div>
            <div className="row"><label>缩放</label>
              <NumberField
                value={+(camDeg ? camDeg.zoom : (viewRef.current?.state.zoom || 1)).toFixed(2)}
                onChange={(v) => setCam({ zoom: v })}
                digits={2} step={0.1} min={0.35} max={4}
              />
            </div>
            <div className="hint">{voxelActive ? '体素方块按 16³ 网格建壳，草方块顶面吃草色；?block= 可开任意方块。' : '物品在 1×1×1 的格子里居中；平面物品朝 +Z。'}</div>
          </div>

          <h4>模型</h4>
          <div className="panel-body">
            <div className="row"><label>标识</label><span className="mono">{blockLink || st.name}</span></div>
            <div className="row"><label>类型</label><span className="mono">{voxelActive ? `体素 · ${voxel.kindLabel}` : item?.kind || '—'}</span></div>
            <div className="row"><label>引擎</label><span className="mono">{voxelActive ? `16³ · ${voxel.texels} 格` : '旧四边形'}</span></div>
            <div className="row"><label>贴图</label><span className="mono">{voxelActive ? '顶点色' : `${tx} 张`}</span></div>
            <div className="hint">资产由 scripts/items-build.mjs 从 client.jar 烘出。</div>
          </div>
        </div>
      ) : null}
      </div>

    </>
  );
}
