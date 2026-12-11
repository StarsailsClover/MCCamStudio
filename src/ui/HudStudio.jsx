/* HUDStudio · 原版 GUI 资产浏览器
 *
 * 第一条切片只做「索引 + 预览 + 组合」：资产来自 26.4 client.jar 的 gui/**，
 * 不做背包/容器玩法。左边分类与搜索，中间像素预览，右边尺寸 / 来源 / 快捷栏组合。
 */
import React, { useMemo, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { HUD_ASSETS, HUD_BY_ID, HUD_CATS } from '../hud/catalog.js';
import {
  Check, Copy, Grid3x3, Image as ImageIcon, Layers, Maximize2, Search, SlidersHorizontal, ZoomIn,
} from './icons.jsx';

const CAT_COUNT = Object.fromEntries(HUD_CATS.map((c) => [c.id, HUD_ASSETS.filter((a) => a.cat === c.id).length]));
const px = (n) => `${n}px`;

function Checker({ children, mode = 'checker' }) {
  return <div className={`hud-canvas hud-bg-${mode}`}>{children}</div>;
}

function HotbarComposite() {
  const slots = Array.from({ length: 9 });
  return (
    <div className="hud-compose">
      <div className="hud-hotbar">
        <img src="./hud/hotbar.png" alt="" draggable={false} />
        <img className="hud-hotbar-sel" src="./hud/hotbar_selection.png" alt="" draggable={false} />
      </div>
      <div className="hud-statusline">
        <span className="hud-hearts">
          {Array.from({ length: 10 }).map((_, i) => (
            <img key={i} src={i < 7 ? './hud/heart_full.png' : './hud/heart_container.png'} alt="" draggable={false} />
          ))}
        </span>
        <span className="hud-food">
          {Array.from({ length: 10 }).map((_, i) => (
            <img key={i} src={i < 8 ? './hud/food_full.png' : './hud/food_empty.png'} alt="" draggable={false} />
          ))}
        </span>
      </div>
      <div className="hud-xp">
        <img src="./hud/experience_bar_background.png" alt="" draggable={false} />
        <img src="./hud/experience_bar_progress.png" alt="" draggable={false} />
      </div>
      <div className="hud-compose-hint">
        {slots.length} 格快捷栏 · 7/10 心 · 8/10 饥饿 · 经验条
      </div>
    </div>
  );
}

export default function HudStudio({ node, ctx }) {
  const [cat, setCat] = useState('hud');
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState('hotbar');
  const [scale, setScale] = useState(2);
  const [bg, setBg] = useState('checker');
  const [copied, setCopied] = useState(false);

  const selected = HUD_BY_ID[selId] || HUD_ASSETS[0];
  const assets = useMemo(() => {
    const s = q.trim().toLowerCase();
    return HUD_ASSETS.filter((a) => a.cat === cat && (!s || `${a.name} ${a.id} ${a.source}`.toLowerCase().includes(s)));
  }, [cat, q]);

  const pick = (a) => { setSelId(a.id); setScale(a.scale); setBg('checker'); };
  const chooseCat = (id) => {
    setCat(id);
    const first = HUD_ASSETS.find((a) => a.cat === id);
    if (first) pick(first);
  };
  const copySource = async () => {
    try { await navigator.clipboard.writeText(selected.source); } catch { /* 无剪贴板权限时只提示 */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="hud-studio">
      <AreaHeader
        node={node}
        ctx={ctx}
        icon={<Grid3x3 size={12} />}
        right={(
          <>
            <span className="hud-hd-note mono">{HUD_ASSETS.length} assets · 26.4 client.jar</span>
            <button type="button" className="area-icon" title="复制 jar 内路径" onClick={copySource}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
            </button>
          </>
        )}
      >
        <span className="hud-title">界面</span>
        <span className="hud-sub">HUD / GUI</span>
      </AreaHeader>

      <div className="hud-body">
        <aside className="hud-rail">
          <div className="hud-find">
            <Search size={12} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索资产 / 路径" spellCheck={false} />
          </div>

          <div className="hud-cats">
            {HUD_CATS.map((c) => (
              <button key={c.id} type="button" className={`hud-cat ${cat === c.id ? 'on' : ''}`} onClick={() => chooseCat(c.id)} title={c.hint}>
                <Grid3x3 size={11} />
                <span>{c.name}</span>
                <b className="mono">{CAT_COUNT[c.id]}</b>
              </button>
            ))}
          </div>

          <div className="hud-listhd">
            <span>{HUD_CATS.find((c) => c.id === cat)?.name}</span>
            <span className="mono">{assets.length}</span>
          </div>
          <div className="hud-list">
            {assets.map((a) => (
              <button key={a.id} type="button" className={`hud-item ${a.id === selected.id ? 'on' : ''}`} onClick={() => pick(a)} title={a.name}>
                <span className="hud-thumb"><img src={`./${a.file}`} alt="" draggable={false} /></span>
                <span className="hud-item-txt">
                  <span>{a.name}</span>
                  <em className="mono">{a.w}×{a.h}</em>
                </span>
              </button>
            ))}
            {!assets.length ? <div className="hud-empty">没有匹配的 GUI 资产</div> : null}
          </div>
          <div className="hud-railfoot mono">textures/gui/** · 原版 PNG</div>
        </aside>

        <main className="hud-stage">
          <div className="hud-stagehd">
            <span className="hud-stage-name">{selected.name}</span>
            <span className="hud-chip">{selected.cat === 'hud' ? 'HUD' : selected.cat === 'container' ? '容器' : '控件'}</span>
            <span className="mono hud-stage-dim">{selected.w}×{selected.h}px</span>
            <span className="grow" />
            <div className="hud-zoom">
              <button type="button" title="缩小" onClick={() => setScale((s) => Math.max(1, s - 1))}>−</button>
              <span className="mono">{scale}×</span>
              <button type="button" title="放大" onClick={() => setScale((s) => Math.min(8, s + 1))}>+</button>
              <button type="button" title="适应画布" onClick={() => setScale(selected.scale)}><Maximize2 size={11} /></button>
            </div>
            <div className="hud-bgseg">
              {['checker', 'dark', 'light'].map((m) => (
                <button key={m} type="button" className={bg === m ? 'on' : ''} onClick={() => setBg(m)} title={m === 'checker' ? '透明棋盘' : m === 'dark' ? '深色底' : '浅色底'}>
                  {m === 'checker' ? '棋盘' : m === 'dark' ? '深' : '浅'}
                </button>
              ))}
            </div>
          </div>

          <Checker mode={bg}>
            <div className="hud-preview">
              <img
                src={`./${selected.file}`}
                alt={selected.name}
                draggable={false}
                style={{ width: px(selected.w * scale), height: px(selected.h * scale), imageRendering: 'pixelated' }}
              />
            </div>
            <div className="hud-axis"><span>0</span><span>{selected.w}</span></div>
          </Checker>

          <div className="hud-stagefoot">
            <ImageIcon size={11} />
            <span className="mono hud-path">{selected.source}</span>
            <span className="grow" />
            <span className="mono">{selected.scale}× 默认</span>
          </div>
        </main>

        <aside className="hud-props">
          <section className="hud-sec">
            <h4><SlidersHorizontal size={11} /> 资产属性</h4>
            <div className="hud-kv"><span>名称</span><b>{selected.name}</b></div>
            <div className="hud-kv"><span>ID</span><code>{selected.id}</code></div>
            <div className="hud-kv"><span>尺寸</span><code>{selected.w} × {selected.h} px</code></div>
            <div className="hud-kv"><span>类别</span><span>{HUD_CATS.find((c) => c.id === selected.cat)?.name}</span></div>
            <div className="hud-kv"><span>默认倍率</span><code>{selected.scale}×</code></div>
            <div className="hud-note">{selected.note}</div>
          </section>

          <section className="hud-sec">
            <h4><Layers size={11} /> 快捷栏组合</h4>
            <HotbarComposite />
          </section>

          <section className="hud-sec">
            <h4><ZoomIn size={11} /> 使用约定</h4>
            <div className="hud-hint">
              9-slice 控件按左右 4px 固定、中间拉伸；容器图先裁 176×166 再按 2× 预览。
              这里只读资产，不写玩法状态。
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
