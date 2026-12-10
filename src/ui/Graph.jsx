/* 曲线编辑器：4 条通道各一条曲线，点就是关键帧
 *
 * 各通道量纲不一样（方位 ±3.3、距离 1.5–60），所以横向共用帧轴、纵向按通道
 * 自己的范围归一化。当前通道不透明并标出量程，其余通道压成 30% 当参照——
 * 这是 Blender「只给选中曲线刻度」的做法，省得四条轴叠在一起看不清。
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { CHANNELS, evalTrack } from '../state/shot.js';

const PAD = { l: 40, r: 22, t: 10, b: 20 };

export default function Graph({ node, ctx }) {
  const { shot, frame, setFrame, ui, patchUi } = ctx;
  const wrapRef = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const drag = useRef(null);
  const [hot, setHot] = useState(null);
  const [sel, setSel] = useState(null);

  const active = CHANNELS.some((c) => c.id === ui.graphCh) ? ui.graphCh : 'az';
  const color = (id) => CHANNELS.find((c) => c.id === id).color;
  const ease = shot.easings?.[active] || 'smooth';
  const shown = ui.graphShown || { az: true, el: true, dist: true, yaw: true };

  /* 选中的点按 Delete/Backspace 删掉；Esc / 点空白取消选择 */
  useEffect(() => {
    const h = (e) => {
      if (!sel) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        ctx.removeKeyAt(sel.ch, sel.f);
        setSel(null);
      } else if (e.key === 'Escape') setSel(null);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [sel, ctx]);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setBox({ w: Math.round(r.width), h: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [start, end] = shot.range;
  const span = Math.max(1, end - start);
  const plotW = Math.max(1, box.w - PAD.l - PAD.r);
  const plotH = Math.max(1, box.h - PAD.t - PAD.b);

  const X = (f) => PAD.l + ((f - start) / span) * plotW;
  const invX = (px) => start + ((px - PAD.l) / plotW) * span;

  const meta = CHANNELS.find((c) => c.id === active);
  const Y = (v) => PAD.t + (1 - (v - meta.min) / (meta.max - meta.min)) * plotH;
  const invY = (py) => meta.min + (1 - (py - PAD.t) / plotH) * (meta.max - meta.min);

  /* 曲线按像素采样：2px 一段，够顺滑也不至于每条几千个点 */
  const curvePath = (ch) => {
    const c = CHANNELS.find((x) => x.id === ch);
    const step = 2;
    let d = '';
    for (let px = 0; px <= plotW; px += step) {
      const f = start + (px / plotW) * span;
      const v = evalTrack(shot.keys[ch], f, shot.easings?.[ch]);
      const y = PAD.t + (1 - (v - c.min) / (c.max - c.min)) * plotH;
      d += `${px === 0 ? 'M' : 'L'}${(PAD.l + px).toFixed(1)},${y.toFixed(1)}`;
    }
    return d;
  };

  const scrub = (e) => {
    const r = wrapRef.current.getBoundingClientRect();
    const f = Math.round(Math.min(end, Math.max(start, invX(e.clientX - r.left))));
    setFrame(f);
  };

  const onDown = (e) => {
    if (e.button !== 0) return;
    setSel(null);
    scrub(e);
    drag.current = { mode: 'scrub' };
    wrapRef.current.setPointerCapture(e.pointerId);
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'scrub') { scrub(e); return; }
    const r = wrapRef.current.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const f = Math.round(Math.min(end, Math.max(start, invX(px))));
    const v = Math.min(meta.max, Math.max(meta.min, invY(py)));
    if (f !== d.from || Math.abs(v - d.v) > 1e-4) {
      ctx.editKey(d.ch, d.from, f, v);
      drag.current = { ...d, from: f, v };
      setSel({ ch: d.ch, f });
      setHot({ ch: d.ch, f, v });
    }
  };
  /* 空白处双击 = 在当前通道的这一帧补一个键；Alt+点键 = 删掉 */
  const onDouble = (e) => {
    const r = wrapRef.current.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    if (px < PAD.l || px > PAD.l + plotW) return;
    const f = Math.round(Math.min(end, Math.max(start, invX(px))));
    const v = Math.min(meta.max, Math.max(meta.min, invY(py)));
    ctx.setKeyAtFrame(active, f, v);
  };

  const onUp = (e) => {
    drag.current = null;
    setHot(null);
    if (wrapRef.current?.hasPointerCapture?.(e.pointerId)) wrapRef.current.releasePointerCapture(e.pointerId);
  };

  const vTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => meta.min + t * (meta.max - meta.min));
  const fTicks = [];
  for (let f = start; f <= end; f += 30) fTicks.push(f);

  const fmt = (v) => (meta.digits === 0 ? v.toFixed(0) : v.toFixed(meta.digits));
  const readout = hot || { ch: active, f: frame, v: evalTrack(shot.keys[active], frame) };

  /* 只显示当前帧附近的读数会闪，所以固定读当前帧 + 悬停覆盖 */
  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            <span className="mono" style={{ color: 'var(--tx-3)' }}>
              {Math.round(readout.f)}f · {fmt(readout.v)}
            </span>

          </>
        }
      >
        <span className="ttl">曲线</span>
        <span className="divider" />
        {CHANNELS.map((c) => (
          <button
            key={c.id}
            className={`ch-chip ${shown[c.id] ? 'on' : ''} ${active === c.id ? 'act' : ''}`}
            title={`${c.label}：点一下设为当前通道，Alt+点 隐藏/显示`}
            onClick={(e) => {
              if (e.altKey) patchUi({ graphShown: { ...shown, [c.id]: !shown[c.id] } });
              else patchUi({ graphCh: c.id, graphShown: { ...shown, [c.id]: true } });
            }}
          >
            <i style={{ background: c.color }} />
            {c.label}
          </button>
        ))}
        <span className="divider" />
        {Object.entries({ smooth: '平滑', linear: '线性', hold: '恒定' }).map(([k, label]) => (
          <button
            key={k}
            className={`ch-chip ${ease === k ? 'act' : ''}`}
            title={`${CHANNELS.find((c) => c.id === active).label} 的插值：${label}`}
            onClick={() => ctx.setEase(active, k)}
            style={{ padding: '0 5px' }}
          >
            {label}
          </button>
        ))}
      </AreaHeader>

      <div
        className="area-body graph-body"
        ref={wrapRef}
        onPointerDown={onDown}
        onDoubleClick={onDouble}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <svg width="100%" height="100%" style={{ display: 'block', touchAction: 'none' }}>
          {/* 横向：量程刻度（当前通道） */}
          {vTicks.map((v, i) => (
            <g key={i}>
              <line x1={PAD.l} x2={PAD.l + plotW} y1={Y(v)} y2={Y(v)} stroke="#ffffff10" pointerEvents="none" />
              <text x={PAD.l - 6} y={Y(v) + 3} textAnchor="end" className="g-tick">{fmt(v)}</text>
            </g>
          ))}
          {/* 纵向：帧刻度 */}
          {fTicks.map((f) => (
            <g key={f}>
              <line x1={X(f)} x2={X(f)} y1={PAD.t} y2={PAD.t + plotH} stroke="#ffffff0c" pointerEvents="none" />
              <text x={X(f)} y={box.h - 6} textAnchor="middle" className="g-tick">{f}</text>
            </g>
          ))}
          {/* 零线（当前通道跨 0 时才有意义） */}
          {meta.min < 0 && meta.max > 0 ? (
            <line x1={PAD.l} x2={PAD.l + plotW} y1={Y(0)} y2={Y(0)} stroke="#ffffff1f" strokeDasharray="3 3" pointerEvents="none" />
          ) : null}

          {/* 其余通道：压暗当参照 */}
          {CHANNELS.filter((c) => c.id !== active && shown[c.id]).map((c) => (
            <path key={c.id} d={curvePath(c.id)} fill="none" stroke={c.color} strokeOpacity="0.26" strokeWidth="1" pointerEvents="none" />
          ))}
          {/* 当前通道 */}
          <path d={curvePath(active)} fill="none" stroke={color(active)} strokeWidth="1.6" pointerEvents="none" />

          {/* 关键帧 */}
          {CHANNELS.filter((c) => shown[c.id]).map((c) => {
            const isAct = c.id === active;
            return shot.keys[c.id].map((k) => {
              const y = Y(clampTo(c, k.v));
              return (
                <circle
                  key={`${c.id}-${k.f}`}
                  cx={X(k.f)}
                  cy={y}
                  r={sel && sel.ch === c.id && sel.f === k.f ? 4.6 : (isAct ? 3.4 : 2.2)}
                  fill={isAct ? color(active) : '#1a1a1a'}
                  stroke={c.color}
                  strokeWidth={sel && sel.ch === c.id && sel.f === k.f ? '2' : '1.2'}
                  style={{ cursor: isAct ? 'grab' : 'default' }}
                  onPointerDown={(e) => {
                    if (!isAct) return;
                    if (e.altKey) { e.stopPropagation(); ctx.removeKeyAt(c.id, k.f); return; }
                    e.stopPropagation();
                    wrapRef.current.setPointerCapture(e.pointerId);
                    setSel({ ch: c.id, f: k.f });
                    drag.current = { mode: 'key', ch: c.id, from: k.f, v: k.v };
                    setHot({ ch: c.id, f: k.f, v: k.v });
                  }}
                />
              );
            });
          })}

          {/* 播放头 */}
          <line x1={X(frame)} x2={X(frame)} y1={PAD.t - 4} y2={PAD.t + plotH} stroke="#e8e8e8" strokeOpacity="0.75" pointerEvents="none" />
          <circle cx={X(frame)} cy={PAD.t - 4} r="2.4" fill="#e8e8e8" pointerEvents="none" />
        </svg>
        <div className="g-hint">双击补键 · 拖点改帧与值 · 选中后 Delete 删 · 空白拖=擦洗</div>
      </div>
    </>
  );
}

const clampTo = (c, v) => Math.min(c.max, Math.max(c.min, v));
