/* 通用控件：都按 Blender 的手感写
 *  · 数字字段按住左右拖 = 连续调值（Shift 细、Ctrl 粗），单击才进入输入
 *  · 面板标题点一下折叠，三角是转的
 *  · 弹出菜单自己带一层透明背板，点外面就收
 */
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Check } from './icons.jsx';

export function IconButton({ icon: Icon, title, on, disabled, onClick, className = '', size = 14, style }) {
  return (
    <button
      type="button"
      className={`area-icon ${on ? 'on' : ''} ${className}`}
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={style}
    >
      <Icon size={size} strokeWidth={1.6} />
    </button>
  );
}

/* ── 数字字段 ── */
export function NumberField({ value, onChange, onEnd, step = 0.05, min = -Infinity, max = Infinity, digits = 2, unit, style }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const drag = useRef(null);
  const clamp = (v) => Math.min(max, Math.max(min, v));
  const fmt = (v) => Number(v).toFixed(digits);

  const down = (e) => {
    if (editing) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, v: value, moved: false };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 2) d.moved = true;
    if (!d.moved) return;
    const k = e.shiftKey ? 0.1 : e.ctrlKey || e.metaKey ? 10 : 1;
    onChange(clamp(d.v + dx * step * k));
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) { setText(fmt(value)); setEditing(true); }
    /* 一次拖动/输入结束：调用方用这个断撤销组 */
    if (d) onEnd?.();
  };
  const commit = (ok = true) => {
    if (ok) {
      const n = parseFloat(text.replace(',', '.'));
      if (Number.isFinite(n)) onChange(clamp(n));
    }
    setEditing(false);
    onEnd?.();
  };

  return (
    <div
      className={`nf ${editing ? 'editing' : ''}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      style={style}
      title="拖动调值 · 单击输入"
    >
      {editing ? (
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => commit(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(true);
            if (e.key === 'Escape') commit(false);
            e.stopPropagation();
          }}
        />
      ) : (
        <>
          <span className="v">{fmt(value)}</span>
          {unit ? <span className="u">{unit}</span> : null}
        </>
      )}
    </div>
  );
}

/* ── 折叠面板 ── */
export function Panel({ title, icon: Icon, children, defaultOpen = true, right }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="panel">
      <header className={`panel-hd ${open ? '' : 'closed'}`} onClick={() => setOpen((o) => !o)}>
        <ChevronDown className="tw" size={12} strokeWidth={2} />
        {Icon ? <Icon size={12} strokeWidth={1.8} /> : null}
        <span>{title}</span>
        <span style={{ flex: 1 }} />
        {right ? <span onClick={(e) => e.stopPropagation()}>{right}</span> : null}
      </header>
      <div className={`panel-body ${open ? '' : 'hide'}`}>{children}</div>
    </section>
  );
}

/* ── 弹出菜单 ── */
export function Popover({ button, children, align = 'left', dir = 'down', width, onOpen }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open && onOpen) onOpen();
  }, [open]); // eslint-disable-line
  /* 菜单要能被 Esc 收掉（Blender 的肌肉记忆）；焦点还在输入框里时也一样 */
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [open]);
  return (
    <span className="pop-wrap">
      {button({ open, toggle: () => setOpen((o) => !o) })}
      {open ? (
        <>
          <div className="pop-backdrop" onPointerDown={() => setOpen(false)} />
          <div
            className={`pop ${dir} ${align === 'right' ? 'left' : ''}`}
            style={width ? { width } : undefined}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {typeof children === 'function' ? children(() => setOpen(false)) : children}
          </div>
        </>
      ) : null}
    </span>
  );
}

export function MenuItem({ icon: Icon, label, shortcut, onClick, active, checked, danger, disabled }) {
  return (
    <button
      type="button"
      className={`mi ${active ? 'on' : ''}`}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      style={danger ? { color: 'var(--red)' } : undefined}
    >
      {checked !== undefined ? <Check size={12} style={{ opacity: checked ? 1 : 0 }} /> : null}
      {Icon ? <Icon size={13} strokeWidth={1.7} /> : null}
      <span>{label}</span>
      {shortcut ? <span className="sc">{shortcut}</span> : null}
    </button>
  );
}

export const MenuSep = () => <div className="mi-sep" />;
export const MenuCat = ({ children }) => <div className="cat">{children}</div>;

export function Segmented({ value, options, onChange }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.value} type="button" className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)} title={o.title || o.label}>
          {o.icon ? <o.icon size={12} strokeWidth={1.7} /> : o.label}
        </button>
      ))}
    </div>
  );
}

export function Slider({ value, onChange, min, max, step = 1 }) {
  return <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />;
}

export function Toggle({ value, onChange, label }) {
  return (
    <label className="row" style={{ cursor: 'pointer' }}>
      <span
        onClick={(e) => { e.preventDefault(); onChange(!value); }}
        style={{
          width: 15, height: 15, borderRadius: 2, border: '1px solid var(--line)',
          background: value ? 'var(--sel)' : '#1c1c1c', display: 'inline-flex',
          alignItems: 'center', justifyContent: 'center', flex: '0 0 auto',
        }}
      >
        {value ? <Check size={11} strokeWidth={3} color="#fff" /> : null}
      </span>
      <span style={{ color: 'var(--tx-2)', fontSize: 11 }}>{label}</span>
    </label>
  );
}

/* 视口的方位球：和场景用同一组相机基向量，转的时候轴跟着倒 */
export function AxisGizmo({ az, el }) {
  const axes = [
    { k: 'X', v: [1, 0, 0], c: '#e05c5c' },
    { k: 'Y', v: [0, 1, 0], c: '#8fc47a' },
    { k: 'Z', v: [0, 0, 1], c: '#5b8ad6' },
  ];
  /* eye - target = [sin·cos, sin, cos·cos]·d，所以 forward = -那个 */
  const f = [-Math.sin(az) * Math.cos(el), -Math.sin(el), -Math.cos(az) * Math.cos(el)];
  const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const right = norm(cross(f, [0, 1, 0]));
  const up = cross(right, f);
  const proj = (v) => [37 + (v[0] * right[0] + v[1] * right[1] + v[2] * right[2]) * 26,
    37 - (v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) * 26];
  const sorted = axes
    .map((a) => ({ ...a, p: proj(a.v), d: a.v[0] * f[0] + a.v[1] * f[1] + a.v[2] * f[2] }))
    .sort((a, b) => a.d - b.d);
  return (
    <svg className="vp-axis" viewBox="0 0 74 74">
      {sorted.map((a) => (
        <g key={a.k} opacity={a.d > 0 ? 0.55 : 1}>
          <line x1="37" y1="37" x2={a.p[0]} y2={a.p[1]} stroke={a.c} strokeWidth="1.3" />
          <circle cx={a.p[0]} cy={a.p[1]} r="5" fill="#1b1b1b" stroke={a.c} strokeWidth="1.2" />
          <text x={a.p[0]} y={a.p[1] + 2.5} textAnchor="middle" fill={a.c}>{a.k}</text>
        </g>
      ))}
      <circle cx="37" cy="37" r="2" fill="#5a5a5a" />
    </svg>
  );
}
