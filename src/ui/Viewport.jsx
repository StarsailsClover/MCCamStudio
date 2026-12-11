/* 3D 视口：canvas + Blender 式导航（MMB 环绕 / Shift+MMB 平移 / 滚轮缩放）
 * 叠加层全部是真家伙：统计、方位球、三分线、安全框、中心点
 */
import React, { useEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { Popover, MenuItem, MenuSep, MenuCat, NumberField, IconButton, Segmented, AxisGizmo, Panel, Toggle } from './widgets.jsx';
import { ChevronDown, Grid3x3, Magnet, Maximize2, MousePointer2, Move, RotateCw, Search, Crosshair,
  Camera, Move3d, Eye, EyeOff, CircleDot, Ruler, Hand, ZoomIn, Rotate3d, Box, Settings, PanelRight, Wrench, X,
  Layers, PersonStanding } from './icons.jsx';
import { mat } from '../world/scene.js';
import CamPath from './CamPath.jsx';

const MODES = ['物体模式', '姿态模式'];

/* N 侧栏的页签，和 Blender 一样按「活动对象 / 活动工具 / 视图」分组 */
const NP_TABS = [
  { k: 'item', label: '条目', icon: Box },
  { k: 'tool', label: '工具', icon: Wrench },
  { k: 'view', label: '视图', icon: Eye },
];

const NP_TOOLS = [
  { k: 'select', label: '选择', icon: MousePointer2, key: 'W' },
  { k: 'move', label: '移动', icon: Move3d, key: 'G' },
  { k: 'rotate', label: '旋转', icon: Rotate3d, key: 'R' },
  { k: 'zoom', label: '缩放视图', icon: ZoomIn, key: '滚轮' },
];

/* 画布铺满区域，所以投影矩形就是画布自己的外框 */
function drawRect(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

function project(pose, p, rect) {
  const view = mat.lookAt(pose.eye, pose.target, [0, 1, 0]);
  const proj = mat.perspective(pose.fov, rect.w / rect.h, 0.08, 600);
  const m = mat.mul(proj, view);
  const cx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const cy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  if (cw <= 0) return null;
  return { x: rect.x + (cx / cw * 0.5 + 0.5) * rect.w, y: rect.y + (1 - (cy / cw * 0.5 + 0.5)) * rect.h };
}

export default function Viewport({ node, ctx }) {
  const { engine, ui, patchUi } = ctx;
  const wrapRef = useRef(null);
  const drag = useRef(null);
  const [cursor, setCursor] = useState('');
  const [npTab, setNpTab] = useState('item');
  const [npW, setNpW] = useState(252);
  const npDrag = useRef(null);

  const npDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    npDrag.current = { x: e.clientX, w: npW };
  };
  const npMove = (e) => {
    const d = npDrag.current;
    if (!d) return;
    setNpW(Math.max(208, Math.min(420, d.w + d.x - e.clientX)));
  };
  const npUp = (e) => {
    npDrag.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  /* 滚轮要非 passive 才能挡住页面滚动 */
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      ctx.view.zoom(Math.exp(e.deltaY * 0.0014));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ctx.view]);

  const down = (e) => {
    const el = wrapRef.current;
    if (e.button === 1 || (e.button === 0 && (e.altKey || e.metaKey))) {
      e.preventDefault();
      drag.current = { x: e.clientX, y: e.clientY, mode: e.shiftKey || e.ctrlKey ? 'pan' : 'orbit' };
      setCursor(drag.current.mode === 'pan' ? 'grabbing' : 'grabbing');
      el.setPointerCapture(e.pointerId);
    } else if (e.button === 0) {
      const r = drawRect(el);
      const p = project(ctx.poseNow(), [engine.pose.pos[0], engine.pose.pos[1] + 0.9, engine.pose.pos[2]], r);
      const near = p && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 46;
      ctx.setSelection(near ? 'character' : 'world');
    }
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX; d.y = e.clientY;
    if (d.mode === 'orbit') ctx.view.orbit(dx, dy);
    else ctx.view.pan(dx, dy);
  };
  const up = (e) => {
    drag.current = null;
    setCursor('');
    if (wrapRef.current?.hasPointerCapture?.(e.pointerId)) wrapRef.current.releasePointerCapture(e.pointerId);
  };

  const ctxMenu = (e) => {
    e.preventDefault();
    ctx.openContext(e.clientX, e.clientY, 'view3d');
  };

  const st = engine.stats;
  const cv = engine.canvasRef.current;
  const cw = cv?.width || 0, ch = cv?.height || 0;
  const fovDeg = (2 * Math.atan(13.5 / ui.lens) * 180) / Math.PI;

  /* 遮幅（Blender 的 passepartout）：视口和成片是同一台相机、同一个竖直 FOV，
     只有宽高比不同，所以成片范围就是视口居中裁一刀，不需要再投一次矩阵 */
  const OUT_AR = 1280 / 960;
  let fw = cw, fh = ch;
  if (cw && ch) {
    fh = cw / OUT_AR;
    if (fh > ch) { fh = ch; fw = ch * OUT_AR; }
  }
  const frameBox = { x: (cw - fw) / 2, y: (ch - fh) / 2, w: fw, h: fh };

  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            <span className="mono" style={{ color: 'var(--tx-3)' }}>{fovDeg.toFixed(1)}°</span>
            <NumberField value={ui.lens} onChange={(v) => patchUi({ lens: v })} min={12} max={120} step={0.5} digits={0} unit="mm" style={{ width: 72 }} />
          </>
        }
      >
        <Popover
          button={({ toggle, open }) => (
            <button className={`tb-btn ${open ? 'open' : ''}`} onClick={toggle} style={{ height: 20, padding: '0 6px' }}>
              {ui.mode} <ChevronDown size={11} />
            </button>
          )}
        >
          {(close) => MODES.map((m) => (
            <MenuItem key={m} label={m} active={ui.mode === m} onClick={() => { patchUi({ mode: m }); close(); }} />
          ))}
        </Popover>
        <span className="divider" />
        {['视图', '选择', '添加'].map((m) => (
          <Popover
            key={m}
            button={({ toggle, open }) => (
              <button className={`tb-btn ${open ? 'open' : ''}`} onClick={toggle} style={{ height: 20, padding: '0 5px' }}>{m}</button>
            )}
          >
            {(close) => (
              <>
                {ctx.ops.filter((o) => o.menu === m).map((o) => (
                  <MenuItem key={o.id} label={o.label} shortcut={o.key} checked={o.checked} onClick={() => { ctx.runOp(o.id); close(); }} />
                ))}
              </>
            )}
          </Popover>
        ))}
        <span className="divider" />
        <button
          className="tb-btn"
          title="变换方向（全局 / 局部）"
          onClick={() => patchUi({ orient: ui.orient === '全局' ? '局部' : '全局' })}
          style={{ height: 20, padding: '0 5px', fontSize: 10.5 }}
        >
          {ui.orient}
        </button>
        <IconButton icon={Magnet} title="吸附（Shift+Tab）" on={ui.snap} onClick={() => patchUi({ snap: !ui.snap })} size={13} />
        <Popover
          button={({ toggle, open }) => (
            <button className={`area-icon ${open ? 'on' : ''}`} title="叠加层" onClick={toggle}><Eye size={14} strokeWidth={1.7} /></button>
          )}
        >
          {() => (
            <>
              <MenuCat>叠加</MenuCat>
              <MenuItem checked={ui.overlay.stats} label="统计信息" onClick={() => patchUi({ overlay: { ...ui.overlay, stats: !ui.overlay.stats } })} />
              <MenuItem checked={ui.overlay.axes} label="方位球" onClick={() => patchUi({ overlay: { ...ui.overlay, axes: !ui.overlay.axes } })} />
              <MenuItem checked={ui.overlay.third} label="三分线" onClick={() => patchUi({ overlay: { ...ui.overlay, third: !ui.overlay.third } })} />
              <MenuItem checked={ui.overlay.frame !== false} label="相机遮幅" onClick={() => patchUi({ overlay: { ...ui.overlay, frame: ui.overlay.frame === false } })} />
              <MenuItem checked={ui.overlay.safe} label="安全框 90%" onClick={() => patchUi({ overlay: { ...ui.overlay, safe: !ui.overlay.safe } })} />
              <MenuItem checked={ui.overlay.center} label="中心点" onClick={() => patchUi({ overlay: { ...ui.overlay, center: !ui.overlay.center } })} />
              <MenuSep />
              <MenuItem checked={ui.overlay.path !== false} label="相机路径" onClick={() => patchUi({ overlay: { ...ui.overlay, path: ui.overlay.path === false } })} />
              <MenuItem checked={ui.overlay.pathCone !== false} label="视野扇区" onClick={() => patchUi({ overlay: { ...ui.overlay, pathCone: ui.overlay.pathCone === false } })} />
            </>
          )}
        </Popover>
        <span className="divider" />
        <IconButton icon={Camera} title="相机视图（数字键盘 0）" on={ui.cameraView} onClick={() => ctx.runOp('view.cam')} size={14} />
        <IconButton icon={Maximize2} title="框选全部（Home）" onClick={() => ctx.runOp('view.frame')} size={14} />
        <IconButton icon={PanelRight} title="侧栏（N）" on={ui.sidebar} onClick={() => patchUi({ sidebar: !ui.sidebar })} size={14} />
      </AreaHeader>

      <div
        className={`area-body vp ${cursor}${ctx.camPreview ? ' previewing' : ''}`}
        ref={wrapRef}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onContextMenu={ctxMenu}
      >
        <div className="engine-host" ref={engine.hostRef} />

        <CamPath ctx={ctx} show={ui.overlay.path !== false} cone={ui.overlay.pathCone !== false} />

        {ctx.camPreview ? <div className="vp-pvtag">预览 · Alt 落键</div> : null}

        {ui.overlay.stats ? (
          <div className="vp-hud vp-stats">
            <span className="hd">{engine.backendInfo?.label || '初始化…'}</span>
            <span>{st ? `${st.chunks} 区块 · ${st.quads.toLocaleString()} 面` : '未载入'}</span>
            <span className="sub">{st ? `${st.mb.toFixed(1)} MB · 网格 ${st.meshMs.toFixed(0)}ms` : '　'}</span>
            <span className="sub">{engine.fps ? `${engine.fps.toFixed(0)} fps` : ''} · {cw}×{ch}</span>
          </div>
        ) : null}

        {ui.overlay.third ? <Thirds /> : null}
        {ui.overlay.frame !== false && fw > 0 ? (
          <div className="vp-frame" style={{ left: frameBox.x, top: frameBox.y, width: fw, height: fh }}>
            <span className="vp-frame-tag mono">1280 × 960</span>
          </div>
        ) : null}
        {ui.overlay.safe ? <SafeArea box={ui.overlay.frame !== false && fw > 0 ? frameBox : null} /> : null}
        {ui.overlay.center ? (
          <div className="vp-hud" style={{
            left: '50%', top: '50%', width: 7, height: 7, margin: '-4px 0 0 -4px',
            border: '1px solid #ffffff66', borderRadius: '50%',
          }} />
        ) : null}

        {ui.overlay.axes ? <div className="vp-hud" style={{ right: 12, bottom: 12 }}><AxisGizmo az={ctx.live.az} el={ctx.live.el} /></div> : null}

        <div className="vp-hud vp-cam">
          方位 {ctx.live.az.toFixed(2)} · 俯仰 {ctx.live.el.toFixed(2)} · 距离 {ctx.live.dist.toFixed(1)} · {ui.lens}mm
        </div>

        {ui.toolbar ? (
          <div className="vp-tools">
            {[
              { k: 'select', icon: MousePointer2, t: '选择（W）' },
              { k: 'move', icon: Move3d, t: '移动（G）' },
              { k: 'rotate', icon: Rotate3d, t: '旋转（R）' },
              { k: 'zoom', icon: ZoomIn, t: '缩放视图（滚轮）' },
            ].map((t) => (
              <button key={t.k} className={`area-icon ${ui.tool === t.k ? 'on' : ''}`} title={t.t} onClick={() => patchUi({ tool: t.k })}>
                <t.icon size={15} strokeWidth={1.7} />
              </button>
            ))}
          </div>
        ) : null}

        {ui.sidebar ? (
          <aside className="vp-npanel" style={{ width: npW }}>
            <div className="np-rail">
              {NP_TABS.map((t) => (
                <button
                  key={t.k}
                  type="button"
                  className={`np-tab ${npTab === t.k ? 'on' : ''}`}
                  title={t.label}
                  onClick={() => setNpTab(t.k)}
                >
                  <t.icon size={15} strokeWidth={1.7} />
                  <span>{t.label}</span>
                </button>
              ))}
              <span className="grow" />
              <button type="button" className="np-close" title="关闭侧栏（N）" onClick={() => patchUi({ sidebar: false })}>
                <X size={12} strokeWidth={2} />
              </button>
            </div>
            <div className="np-main">
              <div className="np-title">{NP_TABS.find((t) => t.k === npTab)?.label}<span>侧栏</span></div>
              <div className="np-body">
                {npTab === 'item' ? <NpItem ctx={ctx} /> : null}
                {npTab === 'tool' ? <NpTool ctx={ctx} /> : null}
                {npTab === 'view' ? <NpView ctx={ctx} /> : null}
              </div>
            </div>
            <div
              className="np-grip"
              title="拖动调侧栏宽度"
              onPointerDown={npDown}
              onPointerMove={npMove}
              onPointerUp={npUp}
              onPointerCancel={npUp}
            />
          </aside>
        ) : null}

        <div className="vp-hint">{ctx.modal ? ctx.modal.hint : (ui.mode === '姿态模式' ? '拖拽角色头部调整朝向' : '左键选择 · 中键环绕 · F3 搜索操作')}</div>
      </div>
    </>
  );
}

/* ── N 侧栏：条目 ─────────────────────────────────────────────── */
function NpItem({ ctx }) {
  const { engine, ui, live, patchUi } = ctx;
  const isWorld = ui.selection === 'world';
  const st = engine.stats;
  return (
    <>
      <Panel title="活动对象" icon={Box}>
        <div className="np-object">
          <span className="np-obj-icon">{isWorld ? <Grid3x3 size={15} /> : <PersonStandingIcon />}</span>
          <div className="np-obj-name">
            <b>{isWorld ? '世界 · v26.1 存档' : '角色 · Dissociate'}</b>
            <span>{isWorld ? '世界集合' : '网格 / 骨架'}</span>
          </div>
          {isWorld ? null : (
            <IconButton
              icon={ui.hidden.character ? EyeOff : Eye}
              title={ui.hidden.character ? '显示角色' : '隐藏角色'}
              on={!!ui.hidden.character}
              onClick={() => ctx.toggleHidden('character')}
              size={13}
            />
          )}
        </div>
        <div className="np-seg">
          <Segmented
            value={isWorld ? 'world' : 'character'}
            options={[{ value: 'character', label: '角色' }, { value: 'world', label: '世界' }]}
            onChange={(v) => ctx.setSelection(v)}
          />
        </div>
        {isWorld ? (
          <div className="kv">
            <span>区块</span><b>{st?.chunks ?? '—'}</b>
            <span>面数</span><b>{st?.quads?.toLocaleString() ?? '—'}</b>
            <span>载入</span><b>{st ? st.mb.toFixed(1) + ' MB' : '—'}</b>
          </div>
        ) : (
          <>
            <div className="row"><label>位置</label><span className="mono" style={{ color: 'var(--tx-3)' }}>米</span></div>
            <div className="row tight">
              <span className="ax x">X</span>
              <NumberField value={engine.pose.pos[0]} onChange={(v) => engine.setCharPos([v, engine.pose.pos[1], engine.pose.pos[2]])} digits={2} step={0.1} />
              <span className="ax y">Y</span>
              <NumberField value={engine.pose.pos[1]} onChange={(v) => engine.setCharPos([engine.pose.pos[0], v, engine.pose.pos[2]])} digits={2} step={0.1} />
              <span className="ax z">Z</span>
              <NumberField value={engine.pose.pos[2]} onChange={(v) => engine.setCharPos([engine.pose.pos[0], engine.pose.pos[1], v])} digits={2} step={0.1} />
            </div>
            <div className="row">
              <label>朝向</label>
              <NumberField
                value={live.yaw * 180 / Math.PI}
                onChange={(v) => ctx.setKeyAt('yaw', v * Math.PI / 180)}
                digits={1}
                step={1}
                unit="°"
              />
            </div>
            <div className="hint">拖动数字改值 · 单击输入 · 朝向改值即落当前帧</div>
          </>
        )}
      </Panel>

      <Panel title="相机" icon={Camera} defaultOpen={false}>
        <div className="row">
          <label>方位</label>
          <NumberField value={live.az} onChange={(v) => ctx.setKeyAt('az', v)} digits={2} step={0.01} />
        </div>
        <div className="row">
          <label>俯仰</label>
          <NumberField value={live.el} onChange={(v) => ctx.setKeyAt('el', v)} digits={2} step={0.01} />
        </div>
        <div className="row">
          <label>距离</label>
          <NumberField value={live.dist} onChange={(v) => ctx.setKeyAt('dist', v)} digits={1} step={0.1} min={1.5} max={60} />
        </div>
        <div className="hint">第 {Math.round(ctx.frame)} 帧 · 改值会写入关键帧</div>
      </Panel>
    </>
  );
}

/* 本地小图标：和实体工作区同一套人形，不额外引一个包 */
function PersonStandingIcon() {
  return <PersonStanding size={15} strokeWidth={1.7} />;
}

/* ── N 侧栏：工具 ─────────────────────────────────────────────── */
function NpTool({ ctx }) {
  const { ui, patchUi } = ctx;
  return (
    <>
      <Panel title="活动工具" icon={Wrench}>
        <div className="np-tool-grid">
          {NP_TOOLS.map((t) => (
            <button
              key={t.k}
              type="button"
              className={`np-tool ${ui.tool === t.k ? 'on' : ''}`}
              onClick={() => patchUi({ tool: t.k })}
              title={`${t.label}（${t.key}）`}
            >
              <t.icon size={15} strokeWidth={1.7} />
              <span>{t.label}</span>
              <kbd>{t.key}</kbd>
            </button>
          ))}
        </div>
      </Panel>

      <Panel title="选项" icon={Settings}>
        <div className="row">
          <label>方向</label>
          <Segmented
            value={ui.orient === '局部' ? 'local' : 'global'}
            options={[{ value: 'global', label: '全局' }, { value: 'local', label: '局部' }]}
            onChange={(v) => patchUi({ orient: v === 'local' ? '局部' : '全局' })}
          />
        </div>
        <Toggle value={ui.snap} onChange={(v) => patchUi({ snap: v })} label="吸附（Shift+Tab）" />
        <div className="row"><label>吸附基准</label><span className="mono" style={{ color: 'var(--tx-3)' }}>增量</span></div>
        <div className="hint">W 选择 · G 移动 · R 旋转；工具只改操作模式，不改相机关键帧。</div>
      </Panel>
    </>
  );
}

/* ── N 侧栏：视图 ─────────────────────────────────────────────── */
function NpView({ ctx }) {
  const { ui, patchUi, live } = ctx;
  const setOverlay = (k, v) => patchUi({ overlay: { ...ui.overlay, [k]: v } });
  return (
    <>
      <Panel title="视图" icon={Eye}>
        <div className="row">
          <label>焦距</label>
          <NumberField value={ui.lens} onChange={(v) => patchUi({ lens: v })} min={12} max={120} digits={0} step={0.5} unit="mm" />
        </div>
        <div className="row">
          <label>视距</label>
          <NumberField value={live.dist} onChange={(v) => ctx.view.setDist(v)} min={1.5} max={60} digits={1} step={0.2} />
        </div>
        <div className="row tight">
          <button className="btn wide" type="button" onClick={() => ctx.runOp('view.cam')}>相机视图</button>
          <button className="btn wide" type="button" onClick={() => ctx.runOp('view.frame')}>框选全部</button>
        </div>
      </Panel>

      <Panel title="叠加层" icon={Layers} defaultOpen={false}>
        <Toggle value={!!ui.overlay.stats} onChange={(v) => setOverlay('stats', v)} label="统计信息" />
        <Toggle value={!!ui.overlay.axes} onChange={(v) => setOverlay('axes', v)} label="方位球" />
        <Toggle value={!!ui.overlay.third} onChange={(v) => setOverlay('third', v)} label="三分线" />
        <Toggle value={ui.overlay.frame !== false} onChange={(v) => setOverlay('frame', v)} label="相机遮幅" />
        <Toggle value={!!ui.overlay.safe} onChange={(v) => setOverlay('safe', v)} label="安全框 90%" />
        <Toggle value={!!ui.overlay.center} onChange={(v) => setOverlay('center', v)} label="中心点" />
      </Panel>
    </>
  );
}

const Thirds = () => (
  <svg className="vp-hud" style={{ inset: 0, width: '100%', height: '100%' }} viewBox="0 0 3 3" preserveAspectRatio="none">
    <g stroke="#ffffff2e" strokeWidth="0.006">
      <line x1="1" y1="0" x2="1" y2="3" /><line x1="2" y1="0" x2="2" y2="3" />
      <line x1="0" y1="1" x2="3" y2="1" /><line x1="0" y1="2" x2="3" y2="2" />
    </g>
  </svg>
);

const SafeArea = ({ box }) => (
  <svg
    className="vp-hud"
    style={box ? { left: box.x, top: box.y, width: box.w, height: box.h } : { inset: 0, width: '100%', height: '100%' }}
    viewBox="0 0 100 100"
    preserveAspectRatio="none"
  >
    <rect x="5" y="5" width="90" height="90" fill="none" stroke="#ffffff3d" strokeWidth="0.35" strokeDasharray="1.6 1.4" />
  </svg>
);
