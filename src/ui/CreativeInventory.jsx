/* CreativeInventory · 统一外壳里的创造模式物品栏
 *
 * 版式和槽位坐标全部来自 src/hud/layout.js 的 creativeLayout()：320×240 Screen 层、
 * 195×136 物品栏背景、5×9 物品格、9 格快捷栏、14 个 tab、滚动条与搜索框。
 * 图标复用 ItemStudio 的 itemIcon（sprite / 等轴测方块），不在 HUD 里另画一遍。
 * 拖放是真交互：物品格 → 快捷栏，快捷栏内互换；不写玩法物品栏，只改预览样例。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CREATIVE_TABS, creativeLayout } from '../hud/layout.js';
import { HUD_ASSETS } from '../hud/catalog.js';
import { loadItemManifest, paintIcon } from '../world/icons.js';
import { decodeSkin } from '../lib/skin.js';
import { skinDoll } from '../world/skinDoll.js';
import { X, RotateCw, Search, GripVertical } from './icons.jsx';

const DEFAULT_HOTBAR = [
  'diamond_sword', 'diamond_pickaxe', 'oak_planks', 'crafting_table', 'torch',
  'furnace', 'diamond', 'golden_apple', 'bread',
];
const DEFAULT_MAIN = [
  'grass_block', 'stone', 'dirt', 'oak_log', 'glass', 'bricks', 'sandstone', 'obsidian', 'tnt',
  'diamond', 'emerald', 'coal', 'iron_ingot', 'gold_ingot', 'netherite_ingot', 'ender_pearl', 'blaze_rod', 'stick',
  'apple', 'golden_apple', 'bread', 'wheat', 'paper', 'book', 'totem_of_undying', 'amethyst_shard', 'echo_shard',
];

/* 样例清单只有 47 个 id；tab 池按原版分类语义挑，空位保留空槽，不拿重复物品凑满。 */
const BLOCKS = ['grass_block', 'stone', 'dirt', 'oak_log', 'oak_planks', 'crafting_table', 'furnace', 'tnt', 'glass', 'bricks', 'sandstone', 'obsidian'];
const TAB_POOL = {
  building_blocks: BLOCKS,
  colored_blocks: BLOCKS,
  natural_blocks: ['grass_block', 'stone', 'dirt', 'oak_log', 'sandstone', 'obsidian'],
  functional_blocks: ['crafting_table', 'furnace', 'torch', 'lantern', 'glass', 'bricks', 'oak_planks'],
  redstone_blocks: ['redstone', 'tnt', 'torch', 'lantern', 'crafting_table', 'furnace'],
  hotbar: ['diamond_sword', 'diamond_pickaxe', 'oak_planks', 'crafting_table', 'torch', 'furnace', 'diamond', 'golden_apple', 'bread'],
  tools_and_utilities: ['diamond_pickaxe', 'diamond_axe', 'diamond_shovel', 'diamond_hoe', 'torch', 'crafting_table', 'furnace', 'lantern', 'paper', 'book'],
  combat: ['diamond_sword', 'iron_sword', 'golden_sword', 'wooden_sword', 'stone_sword', 'netherite_sword', 'bow', 'arrow', 'totem_of_undying'],
  food_and_drinks: ['apple', 'golden_apple', 'bread', 'wheat'],
  ingredients: ['diamond', 'emerald', 'coal', 'iron_ingot', 'gold_ingot', 'netherite_ingot', 'ender_pearl', 'blaze_rod', 'stick', 'redstone', 'paper', 'book', 'amethyst_shard', 'echo_shard', 'slime_ball', 'gunpowder'],
  spawn_eggs: [],
  op_blocks: ['tnt', 'obsidian', 'glass', 'ender_pearl', 'totem_of_undying', 'diamond', 'emerald', 'netherite_ingot'],
};
const TAB_ICON = {
  building_blocks: 'grass_block', colored_blocks: 'glass', natural_blocks: 'oak_log',
  functional_blocks: 'crafting_table', redstone_blocks: 'redstone', hotbar: 'diamond_sword',
  search: 'book', tools_and_utilities: 'diamond_pickaxe', combat: 'diamond_sword',
  food_and_drinks: 'apple', ingredients: 'diamond', spawn_eggs: 'totem_of_undying',
  op_blocks: 'tnt', inventory: 'book',
};


/* Inventory tab 的 50×72 玩家预览：和世界背包屏共用 decodeSkin + skinDoll，
 * 不另画一个 Steve；原版这里是 3D 实体，先用同一张皮肤的正面拼装占位。 */
function SkinPreview() {
  const ref = useRef(null);
  useEffect(() => {
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      const doll = skinDoll(decodeSkin(img), 50, 72);
      const cv = ref.current;
      if (cv) cv.getContext('2d').drawImage(doll, 0, 0);
    };
    img.src = 'skins/character.png';
    return () => { alive = false; };
  }, []);
  return <canvas ref={ref} className="hud-creative-skin" width={50} height={72} aria-hidden="true" />;
}

function ItemIcon({ id, size = 16 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!id) return undefined;
    paintIcon(ref.current, id, size).catch(() => {});
    return undefined;
  }, [id, size]);
  if (!id) return null;
  return <canvas ref={ref} className="hud-creative-icon" width={size} height={size} title={id} />;
}

function pathMap(manifest) {
  const map = new Map((manifest?.assets || []).map((a) => [a.id, a.path]));
  for (const a of HUD_ASSETS) if (!map.has(a.id)) map.set(a.id, a.path);
  return map;
}

export default function CreativeInventory({ manifest, onClose }) {
  const [tabId, setTabId] = useState('search');
  const [scroll, setScroll] = useState(0);
  const [hotbar, setHotbar] = useState(DEFAULT_HOTBAR.slice());
  const [main, setMain] = useState(DEFAULT_MAIN.slice());
  const [drag, setDrag] = useState(null);
  const [q, setQ] = useState('');
  const [manifestItems, setManifestItems] = useState(null);
  const [toast, setToast] = useState('');
  const paths = useMemo(() => pathMap(manifest), [manifest]);

  useEffect(() => {
    let alive = true;
    loadItemManifest().then((m) => { if (alive) setManifestItems(m); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const allIds = useMemo(() => Object.keys(manifestItems?.items || {}), [manifestItems]);
  const selectedIndex = Math.max(0, CREATIVE_TABS.findIndex((t) => t.id === tabId));
  const L = creativeLayout(320, 240, { selectedTab: selectedIndex, scroll });
  const isInventory = L.selectedTab.id === 'inventory';
  const pool = useMemo(() => {
    if (!allIds.length) return [];
    if (tabId === 'search') {
      const needle = q.trim().toLowerCase();
      return allIds.filter((id) => !needle || id.includes(needle) || (manifestItems?.items?.[id]?.label || '').toLowerCase().includes(needle));
    }
    const base = TAB_POOL[tabId] || allIds;
    return base.filter((id) => manifestItems?.items?.[id]);
  }, [allIds, tabId, q, manifestItems]);
  const gridIds = useMemo(() => {
    if (isInventory) return [];
    return Array.from({ length: 45 }, (_, i) => pool[i] || null);
  }, [isInventory, pool]);
  const inventoryIds = useMemo(() => {
    if (!isInventory) return [];
    return Array.from({ length: 27 }, (_, i) => main[i] || null);
  }, [isInventory, main]);

  const pathOf = (id) => paths.get(id) || '';
  const tabIndex = (id) => CREATIVE_TABS.findIndex((t) => t.id === id);
  const pickTab = (id) => { setTabId(id); setScroll(0); setQ(''); };
  const flash = (msg) => {
    setToast(msg);
    window.clearTimeout(flash.t);
    flash.t = window.setTimeout(() => setToast(''), 1300);
  };

  useEffect(() => {
    window.__hudCreative = { tab: tabId, scroll, hotbar: hotbar.slice(), grid: gridIds.filter(Boolean).length, main: main.slice() };
    return () => { delete window.__hudCreative; };
  }, [tabId, scroll, hotbar, gridIds, main]);

  const dropHotbar = (index) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!drag) return;
    const next = hotbar.slice();
    if (drag.from === 'grid') {
      next[index] = drag.id;
      flash(`已放入快捷栏 ${index + 1}`);
    } else if (drag.from === 'hotbar' && drag.index !== index) {
      [next[index], next[drag.index]] = [next[drag.index], next[index]];
      flash(`快捷栏 ${drag.index + 1} ↔ ${index + 1}`);
    }
    setHotbar(next);
    setDrag(null);
  };
  const dropMain = (index) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!drag) return;
    if (drag.from === 'main') {
      const next = main.slice();
      [next[index], next[drag.index]] = [next[drag.index], next[index]];
      setMain(next);
    } else if (drag.from === 'grid') {
      const next = main.slice();
      next[index] = drag.id;
      setMain(next);
      flash(`已放入背包 ${index + 1}`);
    }
    setDrag(null);
  };
  const slot = (id, index, kind, map) => {
    const item = kind === 'grid' ? gridIds[index] : kind === 'hotbar' ? hotbar[index] : inventoryIds[index];
    return (
      <div
        key={id}
        className={`hud-creative-slot ${item ? 'filled' : ''}`}
        data-slot={id}
        style={{ left: map.x - 1, top: map.y - 1 }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={kind === 'hotbar' ? dropHotbar(index) : dropMain(index)}
        title={item ? (manifestItems?.items?.[item]?.label || item) : id}
      >
        {item ? (
          <span
            className="hud-creative-drag"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              setDrag({ from: kind, index, id: item });
            }}
            onDragEnd={() => setDrag(null)}
          >
            <ItemIcon id={item} />
          </span>
        ) : null}
      </div>
    );
  };

  const visibleTabs = L.tabs.all;

  return (
    <div className="hud-creative-modal" role="dialog" aria-label="创造模式物品栏">
      <div className="hud-creative-card">
        <header className="hud-creative-hd">
          <span className="hud-creative-kicker mono">H3.8 · CreativeModeInventoryScreen</span>
          <b>创造模式物品栏</b>
          <span className="hud-creative-note">拖物品格到快捷栏 · 快捷栏内互换 · 只改预览样例</span>
          <span className="grow" />
          <button type="button" className="hud-creative-x" onClick={onClose} title="关闭"><X size={14} /></button>
        </header>

        <div className="hud-creative-body">
          <div className="hud-creative-frame">
            <div className="hud-creative-screen">
              <div className="hud-creative-bg" style={{ left: L.x, top: L.y, width: L.w, height: L.h }}>
                <img src={`./${pathOf(L.texture)}`} alt="" draggable={false} />
              </div>
              {visibleTabs.map((t) => (
                <img
                  key={t.id}
                  className={`hud-creative-tab ${t.selected ? 'on' : ''}`}
                  src={`./${pathOf(t.sprite)}`}
                  alt={t.title}
                  title={t.title}
                  draggable={false}
                  onClick={() => pickTab(t.id)}
                  style={{ left: t.button.x, top: t.button.y, width: t.button.w, height: t.button.h, zIndex: t.selected ? 3 : 0 }}
                />
              ))}
              {visibleTabs.map((t) => TAB_ICON[t.id] ? (
                <span key={`icon-${t.id}`} className="hud-creative-tabicon" style={{ left: t.button.x + 5, top: t.button.y + (t.row === 'top' ? 9 : 7) }} title={t.title}>
                  <ItemIcon id={TAB_ICON[t.id]} />
                </span>
              ) : null)}
              {L.title ? <span className="hud-creative-title" style={{ left: L.title[0], top: L.title[1] }}>{L.selectedTab.title}</span> : null}
              {isInventory ? <span className="hud-creative-skinwrap" style={{ left: L.x + 74, top: L.y + 6 }}><SkinPreview /></span> : null}
              {L.searchBox.visible ? (
                <label className="hud-creative-search" style={{ left: L.searchBox.x, top: L.searchBox.y, width: L.searchBox.w, height: L.searchBox.h }}>
                  <Search size={8} />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索物品" spellCheck={false} />
                </label>
              ) : null}
              {L.selectedTab.scrollable ? (
                <img className="hud-creative-scroll" src={`./${pathOf(L.scrollbar.enabled ? 'minecraft:container/creative_inventory/scroller' : 'minecraft:container/creative_inventory/scroller_disabled')}`} alt="" draggable={false} style={{ left: L.scrollbar.x, top: L.scrollbar.thumbY, width: L.scrollbar.w, height: L.scrollbar.h }} />
              ) : null}
              {isInventory
                ? L.all.filter((s) => !s.id.startsWith('hotbar.')).map((s) => {
                  if (!s.id.startsWith('main.')) return <div key={s.id} className="hud-creative-slot" style={{ left: s.x - 1, top: s.y - 1 }} title={s.id} />;
                  const index = Number(s.id.split('.')[1]) * 9 + Number(s.id.split('.')[2]);
                  return slot(s.id, index, 'main', s);
                })
                : L.grid.map((s, i) => slot(s.id, i, 'grid', s))}
              {L.hotbar.map((s, i) => slot(s.id, i, 'hotbar', s))}
              {toast ? <span className="hud-creative-toast">{toast}</span> : null}
            </div>
          </div>

          <aside className="hud-creative-side">
            <div className="hud-creative-field">
              <span>标签页</span>
              <select value={tabId} onChange={(e) => pickTab(e.target.value)}>
                {CREATIVE_TABS.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </div>
            <label className="hud-creative-field">
              <span>滚动 <b className="mono">{scroll.toFixed(2)}</b></span>
              <input type="range" min={0} max={1} step={0.01} value={scroll} onChange={(e) => setScroll(+e.target.value)} />
            </label>
            <div className="hud-creative-kv"><span>布局</span><code>{L.w}×{L.h} @ {L.x},{L.y}</code></div>
            <div className="hud-creative-kv"><span>槽位</span><code>{isInventory ? `${L.all.length} 个（背包）` : `${L.grid.length}+${L.hotbar.length}`}</code></div>
            <div className="hud-creative-kv"><span>当前 tab</span><code>{L.selectedTab.title}</code></div>
            <div className="hud-creative-hotlist">
              <span className="hud-creative-sidehd"><GripVertical size={10} /> 快捷栏</span>
              {hotbar.map((id, i) => (
                <span key={i} className="hud-creative-hotrow" onDragOver={(e) => e.preventDefault()} onDrop={dropHotbar(i)}>
                  <b className="mono">{i + 1}</b><ItemIcon id={id} /><em>{manifestItems?.items?.[id]?.label || id}</em>
                </span>
              ))}
            </div>
            <button type="button" className="hud-creative-reset" onClick={() => { setHotbar(DEFAULT_HOTBAR.slice()); setMain(DEFAULT_MAIN.slice()); setTabId('search'); setScroll(0); }}>
              <RotateCw size={11} /> 复位样例
            </button>
            <p className="hud-hint">背景、tab、滚动条和槽位都用 26.4 sprite；拖放只改这份预览，不写玩家存档。</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
