/* 曲线编辑器：4 条通道各一条曲线，点就是关键帧
 *
 * 各通道量纲不一样（方位 ±3.3、距离 1.5–60），所以横向共用帧轴、纵向按通道
 * 自己的范围归一化。当前通道不透明并标出量程，其余通道压成 30% 当参照——
 * 这是 Blender「只给选中曲线刻度」的做法，省得四条轴叠在一起看不清。
 *
 * 选择是一组 {ch, f}，不是一个点：Shift 拖空白拉框、Shift 点键加选、
 * 拖任意一个选中的键整组跟着走（纵向按各通道量程的百分比挪，屏幕上是齐的）。
 * Ctrl+C / Ctrl+V 复制到播放头，相对帧距保持不变。
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { Eye, EyeOff, ListTree } from './icons.jsx';
import { CHANNELS, evalTrack, handlesOf, autoHandle } from '../state/shot.js';

const PAD = { l: 40, r: 22, t: 10, b: 20 };

export default function Graph({ node, ctx }) {
  const { shot, frame, setFrame, ui, patchUi } = ctx;
  const wrapRef = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const drag = useRef(null);
  const clip = useRef(null);
  const [hot, setHot] = useState(null);
  const [sel, setSel] = useState([]);
  const [band, setBand] = useState(null);

  const active = CHANNELS.some((c) => c.id === ui.graphCh) ? ui.graphCh : 'az';
  const color = (id) => CHANNELS.find((c) => c.id === id).color;
  const ease = shot.easings?.[active] || 'smooth';
  const shown = ui.graphShown || { az: true, el: true, dist: true, yaw: true };
  const isSel = (ch, f) => sel.some((s) => s.ch === ch && s.f === f);
  const listOpen = ui.graphList !== false;

  /* 隐藏当前通道时自动切到下一条可见通道，避免坐标轴和读数停在一个看不见的通道上 */
  const setShown = (id, on) => {
    const next = { ...shown, [id]: on };
    if (!next[active] && on === false) {
      const pick = CHANNELS.find((c) => c.id !== active && next[c.id]);
      patchUi(pick ? { graphShown: next, graphCh: pick.id } : { graphShown: next });
    } else patchUi({ graphShown: next });
  };

  /* Delete 删掉整组选中；Ctrl+C / Ctrl+V 复制粘贴到播放头；Esc 取消选择 */
  useEffect(() => {
    const h = (e) => {
      const typing = /^(INPUT|TEXTAREA)$/.test(e.target?.tagName);
      if (typing) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
        e.preventDefault();
        for (const s of sel) ctx.removeKeyAt(s.ch, s.f);
        setSel([]);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && sel.length) {
        e.preventDefault();
        clip.current = sel.map((s) => {
          const k = shot.keys[s.ch].find((x) => Math.round(x.f) === Math.round(s.f));
          return k ? { ch: s.ch, f: k.f, v: k.v } : null;
        }).filter(Boolean);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clip.current?.length) {
        e.preventDefault();
        const base = Math.min(...clip.current.map((k) => k.f));
        const out = [];
        for (const k of clip.current) {
          const f = Math.round(frame + (k.f - base));
          if (f < shot.range[0] || f > shot.range[1]) continue;
          ctx.setKeyAtFrame(k.ch, f, k.v);
          out.push({ ch: k.ch, f });
        }
        setSel(out);
        return;
      }
      if (e.key === 'Escape') { setSel([]); return; }
      /* F = 把视图收到选中键上，Home = 收回全部键（Blender 的 Frame Selected / Frame All） */
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey && sel.length) {
        e.preventDefault();
        const fs = sel.map((x) => x.f);
        const a = Math.min(...fs), b = Math.max(...fs);
        const pad = Math.max(6, Math.round((b - a) * 0.15));
        ctx.setRange(Math.max(0, a - pad), b + pad);
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        const all = CHANNELS.flatMap((c) => shot.keys[c.id].map((k) => k.f)).concat([shot.range[1]]);
        const a = Math.min(...all), b = Math.max(...all);
        const pad = Math.max(6, Math.round((b - a) * 0.08));
        ctx.setRange(Math.max(0, a - pad), b + pad);
        return;
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [sel, ctx, shot, frame]);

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
  /* 纵向按「像素 → 各通道自己量程的比例」，整组一起拖时屏幕上是对齐的 */
  const norm = (dyPx) => -dyPx / plotH;

  /* 曲线按像素采样：2px 一段，够顺滑也不至于每条几千个点 */
  const curvePath = (ch) => {
    const c = CHANNELS.find((x) => x.id === ch);
    const step = 2;
    let d = '';
    for (let px = 0; px <= plotW; px += step) {
      const f = start + (px / plotW) * span;
      const v = evalTrack(shot.keys[ch], f, shot.easings?.[ch], shot.autoClamp !== false);
      const y = PAD.t + (1 - (v - c.min) / (c.max - c.min)) * plotH;
      d += `${px === 0 ? 'M' : 'L'}${(PAD.l + px).toFixed(1)},${y.toFixed(1)}`;
    }
    return d;
  };

  /* 预览中的「落键后会变成什么样」：只影响 az / dist，把当前帧的值换成预览值重采样一遍 */
  const ghost = (ch) => {
    if (ch !== 'az' && ch !== 'dist') return null;
    const live = ch === 'az' ? ctx.live?.az : ctx.live?.dist;
    if (live == null) return null;
    const f0 = Math.round(frame);
    const real = evalTrack(shot.keys[ch], f0, shot.easings?.[ch], shot.autoClamp !== false);
    if (Math.abs(live - real) < 1e-4) return null;
    const keys = shot.keys[ch]
      .filter((k) => Math.round(k.f) !== f0)
      .map((k) => ({ ...k }))
      .concat([{ f: f0, v: live }])
      .sort((a, b) => a.f - b.f);
    const c = CHANNELS.find((x) => x.id === ch);
    let d = '';
    for (let px = 0; px <= plotW; px += 2) {
      const f = start + (px / plotW) * span;
      const v = evalTrack(keys, f, shot.easings?.[ch], shot.autoClamp !== false);
      const y = PAD.t + (1 - (v - c.min) / (c.max - c.min)) * plotH;
      d += `${px === 0 ? 'M' : 'L'}${(PAD.l + px).toFixed(1)},${y.toFixed(1)}`;
    }
    return { d, v: live };
  };

  const local = (e) => {
    const r = wrapRef.current.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };
  const frameAt = (px) => Math.round(Math.min(end, Math.max(start, invX(px))));

  const scrub = (e) => {
    const { px } = local(e);
    setFrame(frameAt(px));
  };

  const onDown = (e) => {
    if (e.button !== 0) return;
    const { px, py } = local(e);
    wrapRef.current.setPointerCapture(e.pointerId);
    /* Shift + 拖空白 = 拉框；空手拖空白还是擦洗 */
    if (e.shiftKey) {
      drag.current = { mode: 'band', x1: px, y1: py, x2: px, y2: py, add: e.altKey };
      setBand({ x1: px, y1: py, x2: px, y2: py });
      return;
    }
    if (sel.length) setSel([]);
    drag.current = { mode: 'scrub' };
    scrub(e);
  };

  const onMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const { px, py } = local(e);
    if (d.mode === 'scrub') { scrub(e); return; }
    if (d.mode === 'band') {
      d.x2 = px; d.y2 = py;
      setBand({ x1: d.x1, y1: d.y1, x2: px, y2: py });
      return;
    }
    if (d.mode === 'handle') {
      /* 把手：帧方向 ±，值方向自由；横向夹在本段之内，不让把手翻到邻居背后 */
      const dfF = invX(px) - invX(d.x0);
      const dvF = invY(py) - invY(d.y0);
      const df = d.side === 'out'
        ? Math.min(d.gap, Math.max(0, d.baseF + dfF))
        : Math.max(-d.gap, Math.min(0, d.baseF + dfF));
      const dv = d.baseV + dvF;
      ctx.setHandle(d.ch, d.f, d.side, df, dv);
      /* 前向联动：对侧把手按同一斜率摆好，键两侧的切线连续 */
      if (shot.autoClamp !== false && df !== 0) {
        const m = dv / df;
        const otherDf = d.side === 'out' ? -d.gapIn : d.gapOut;
        if (otherDf) ctx.setHandle(d.ch, d.f, d.side === 'out' ? 'in' : 'out', otherDf / 3, (m * otherDf) / 3);
      }
      d.last = { df, dv };
      return;
    }
    /* mode === 'keys'：整组搬。df 是帧差，dv 是「量程比例」差 */
    const df = frameAt(px) - frameAt(d.x0);
    const dvn = norm(py - d.y0);
    /* 位移永远相对「按下时的位置」算：拿当前帧做基准会一步步累加，越拖越远 */
    const next = [];
    for (const s of d.keys) {
      const c = CHANNELS.find((x) => x.id === s.ch);
      const to = Math.round(Math.min(end, Math.max(start, s.f0 + df)));
      const v = clampTo(c, s.v0 + dvn * (c.max - c.min));
      next.push({ ch: s.ch, to, v, from: s.f, f0: s.f0, v0: s.v0 });
    }
    /* 落点重复（同一通道同一帧）只留一个，先到先得 */
    const seen = new Set();
    const moves = [];
    for (const m of next) {
      const key = `${m.ch}:${m.to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      moves.push(m);
    }
    if (!moves.length) return;
    ctx.moveKeys(moves);
    d.keys = moves.map((m) => ({ ch: m.ch, f: m.to, v: m.v, f0: m.f0, v0: m.v0 }));
    setSel(d.keys.map((k) => ({ ch: k.ch, f: k.f })));
    setHot({ ch: active, f: moves[0].to, v: moves[0].v });
  };

  /* 空白处双击 = 在当前通道的这一帧补一个键；Alt+点键 = 删掉 */
  const onDouble = (e) => {
    const { px, py } = local(e);
    if (px < PAD.l || px > PAD.l + plotW) return;
    const f = frameAt(px);
    const v = Math.min(meta.max, Math.max(meta.min, invY(py)));
    ctx.setKeyAtFrame(active, f, v);
    setSel([{ ch: active, f }]);
  };

  const onUp = (e) => {
    const d = drag.current;
    if (d?.mode === 'band') {
      const x1 = Math.min(d.x1, d.x2), x2 = Math.max(d.x1, d.x2);
      const y1 = Math.min(d.y1, d.y2), y2 = Math.max(d.y1, d.y2);
      const hit = [];
      for (const c of CHANNELS.filter((x) => shown[x.id])) {
        for (const k of shot.keys[c.id]) {
          const kx = X(k.f), ky = PAD.t + (1 - (clampTo(c, k.v) - c.min) / (c.max - c.min)) * plotH;
          if (kx >= x1 && kx <= x2 && ky >= y1 && ky <= y2) hit.push({ ch: c.id, f: k.f });
        }
      }
      setSel(d.add ? dedupe([...sel, ...hit]) : hit);
    }
    drag.current = null;
    setBand(null);
    setHot(null);
    if (wrapRef.current?.hasPointerCapture?.(e.pointerId)) wrapRef.current.releasePointerCapture(e.pointerId);
  };

  const vTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => meta.min + t * (meta.max - meta.min));
  const fTicks = [];
  for (let f = start; f <= end; f += 30) fTicks.push(f);

  const fmt = (v) => (meta.digits === 0 ? v.toFixed(0) : v.toFixed(meta.digits));
  const readout = hot || { ch: active, f: frame, v: evalTrack(shot.keys[active], frame, shot.easings?.[active], shot.autoClamp !== false) };

  /* 只显示当前帧附近的读数会闪，所以固定读当前帧 + 悬停覆盖 */
  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            {sel.length > 1 ? <span className="mono" style={{ color: 'var(--tx-3)' }}>{sel.length} 键 · </span> : null}
            <span className="mono" style={{ color: 'var(--tx-3)' }}>
              {Math.round(readout.f)}f · {fmt(readout.v)}
            </span>

          </>
        }
      >
        <span className="ttl">曲线</span>
        <span className="divider" />
        <button
          className={`area-icon ${listOpen ? 'on' : ''}`}
          title="通道列表（Blender 左侧通道区）"
          aria-pressed={listOpen}
          onClick={() => patchUi({ graphList: !listOpen })}
        ><ListTree size={13} strokeWidth={1.7} /></button>
        {CHANNELS.map((c) => (
          <button
            key={c.id}
            className={`ch-chip ${shown[c.id] ? 'on' : ''} ${active === c.id ? 'act' : ''}`}
            title={`${c.label}：点一下设为当前通道，Alt+点 隐藏/显示`}
            onClick={(e) => {
              if (e.altKey) setShown(c.id, !shown[c.id]);
              else patchUi({ graphCh: c.id, graphShown: { ...shown, [c.id]: true } });
            }}
          >
            <i style={{ background: c.color }} />
            {c.label}
          </button>
        ))}
        <span className="divider" />
        {Object.entries({ smooth: '平滑', linear: '线性', hold: '恒定', bezier: '贝塞尔' }).map(([k, label]) => (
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
        <span className="divider" />
        <button
          className={`ch-chip ${shot.autoClamp !== false ? 'act' : ''}`}
          title="自动切线：拖一侧把手时，对侧按切线联动（局部极值处压平，避免过冲）"
          onClick={() => ctx.setAutoClamp(!(shot.autoClamp !== false))}
          style={{ padding: '0 5px' }}
        >
          自动切线
        </button>
      </AreaHeader>

      <div className="area-body graph-shell">
        {listOpen ? (
          <aside className="graph-list" aria-label="曲线通道">
            <div className="gl-head"><ListTree size={11} strokeWidth={1.8} /><span>通道</span><span className="mono">{CHANNELS.length}</span></div>
            {CHANNELS.map((c) => {
              const on = shown[c.id] !== false;
              return (
                <div
                  key={c.id}
                  className={`gl-row ${active === c.id ? 'act' : ''} ${on ? '' : 'off'}`}
                  onClick={() => patchUi({ graphCh: c.id, graphShown: { ...shown, [c.id]: true } })}
                  title={`${c.label}：点击设为当前通道`}
                >
                  <i className="gl-color" style={{ background: c.color }} />
                  <span className="gl-name">{c.label}</span>
                  <span className="mono gl-count">{shot.keys[c.id].length}</span>
                  <button
                    type="button"
                    className="gl-eye"
                    title={on ? '隐藏通道（曲线和关键帧）' : '显示通道'}
                    aria-pressed={on}
                    onClick={(e) => { e.stopPropagation(); setShown(c.id, !on); }}
                  >{on ? <Eye size={11} /> : <EyeOff size={11} />}</button>
                </div>
              );
            })}
          </aside>
        ) : null}
        <div
          className="graph-body"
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
              <line x1={PAD.l} x2={PAD.l + plotW} y1={Y(v)} y2={Y(v)} stroke="var(--graph-grid)" pointerEvents="none" />
              <text x={PAD.l - 6} y={Y(v) + 3} textAnchor="end" className="g-tick">{fmt(v)}</text>
            </g>
          ))}
          {/* 纵向：帧刻度 */}
          {fTicks.map((f) => (
            <g key={f}>
              <line x1={X(f)} x2={X(f)} y1={PAD.t} y2={PAD.t + plotH} stroke="var(--graph-grid-2)" pointerEvents="none" />
              <text x={X(f)} y={box.h - 6} textAnchor="middle" className="g-tick">{f}</text>
            </g>
          ))}
          {/* 零线（当前通道跨 0 时才有意义） */}
          {meta.min < 0 && meta.max > 0 ? (
            <line x1={PAD.l} x2={PAD.l + plotW} y1={Y(0)} y2={Y(0)} stroke="var(--graph-zero)" strokeDasharray="3 3" pointerEvents="none" />
          ) : null}

          {/* 其余通道：压暗当参照；预览中的那条也补一根淡虚线 */}
          {CHANNELS.filter((c) => c.id !== active && shown[c.id]).map((c) => {
            const gh = ghost(c.id);
            return (
              <g key={c.id} pointerEvents="none">
                <path d={curvePath(c.id)} fill="none" stroke={c.color} strokeOpacity="0.26" strokeWidth="1" />
                {gh ? <path d={gh.d} fill="none" stroke={c.color} strokeOpacity="0.5" strokeWidth="1" strokeDasharray="3 3" /> : null}
              </g>
            );
          })}
          {/* 当前通道 */}
          {shown[active] ? <path d={curvePath(active)} fill="none" stroke={color(active)} strokeWidth="1.6" pointerEvents="none" /> : null}

          {/* 预览：虚线是「落键后的曲线」，和实线差多少一眼就看得出 */}
          {(() => {
            const gh = shown[active] ? ghost(active) : null;
            if (!gh) return null;
            return (
              <g pointerEvents="none">
                <path d={gh.d} fill="none" stroke={color(active)} strokeOpacity="0.9" strokeWidth="1.3" strokeDasharray="4 3" />
                <circle cx={X(Math.round(frame))} cy={Y(clampTo(meta, gh.v))} r="3.2" fill="none" stroke={color(active)} strokeWidth="1.2" />
                <text x={PAD.l + 6} y={PAD.t + 10} className="g-ghost">预览 · Alt 落键</text>
              </g>
            );
          })()}

          {/* 关键帧 */}
          {CHANNELS.filter((c) => shown[c.id]).map((c) => {
            const isAct = c.id === active;
            return shot.keys[c.id].map((k) => {
              const y = Y(clampTo(c, k.v));
              const on = isSel(c.id, k.f);
              return (
                <circle
                  key={`${c.id}-${k.f}`}
                  cx={X(k.f)}
                  cy={y}
                  r={on ? 4.6 : (isAct ? 3.4 : 2.2)}
                  fill={isAct ? color(active) : 'var(--graph-key-ghost)'}
                  stroke={on ? 'var(--tx)' : c.color}
                  strokeWidth={on ? '2' : '1.2'}
                  style={{ cursor: isAct ? 'grab' : 'default' }}
                  onPointerDown={(e) => {
                    if (!isAct) return;
                    if (e.altKey) {
                      e.stopPropagation();
                      ctx.removeKeyAt(c.id, k.f);
                      setSel((s) => s.filter((x) => !(x.ch === c.id && x.f === k.f)));
                      return;
                    }
                    e.stopPropagation();
                    wrapRef.current.setPointerCapture(e.pointerId);
                    /* Shift 点键 = 加选 / 减选，不起拖 */
                    if (e.shiftKey) {
                      setSel((s) => {
                        const has = s.some((x) => x.ch === c.id && x.f === k.f);
                        return has ? s.filter((x) => !(x.ch === c.id && x.f === k.f)) : [...s, { ch: c.id, f: k.f }];
                      });
                      return;
                    }
                    const group = isSel(c.id, k.f)
                      ? sel
                      : [{ ch: c.id, f: k.f }];
                    if (!isSel(c.id, k.f)) setSel(group);
                    const { px, py } = local(e);
                    drag.current = {
                      mode: 'keys',
                      x0: px, y0: py,
                      keys: group
                        .map((s) => {
                          const kk = shot.keys[s.ch].find((x) => Math.round(x.f) === Math.round(s.f));
                          return kk ? { ch: s.ch, f: kk.f, v: kk.v, f0: kk.f, v0: kk.v } : null;
                        })
                        .filter(Boolean),
                    };
                    setHot({ ch: c.id, f: k.f, v: k.v });
                  }}
                />
              );
            });
          })}

          {/* 贝塞尔把手：只在当前通道、且该键被选中时露出来 */}
          {ease === 'bezier'
            ? sel.filter((x) => x.ch === active).map((x) => {
                const list = shot.keys[active];
                const i = list.findIndex((k) => Math.round(k.f) === Math.round(x.f));
                const k = list[i];
                if (!k) return null;
                const a = list[i - 1], b = list[i + 1];
                const gapIn = a ? k.f - a.f : 30;
                const gapOut = b ? b.f - k.f : 30;
                const auto = shot.autoClamp !== false;
                const pairA = a ? handlesOf(a, k) : null;
                const pairB = handlesOf(k, b || { f: k.f + gapOut, v: k.v });
                /* 自动切线时，没拖过的那一侧画的是真值而不是 1/3 默认值 */
                if (auto) {
                  if (a && !k.hl) pairA.b = { x: k.f + autoHandle(list, i, 'in').df, y: k.v + autoHandle(list, i, 'in').dv };
                  if (b && !k.hr) pairB.a = { x: k.f + autoHandle(list, i, 'out').df, y: k.v + autoHandle(list, i, 'out').dv };
                }
                const hp = {
                  in: pairA ? pairA.b : { x: k.f - gapIn / 3, y: k.v },
                  out: pairB.a,
                };
                return ['in', 'out'].map((side) => {
                  if (side === 'in' && !a) return null;
                  if (side === 'out' && !b) return null;
                  const p = hp[side];
                  const px = X(p.x), py = Y(clampTo(meta, p.y));
                  return (
                    <g key={`${side}-${k.f}`}>
                      <line x1={X(k.f)} y1={Y(clampTo(meta, k.v))} x2={px} y2={py}
                        stroke="var(--tx)" strokeOpacity="0.62" strokeWidth="1" pointerEvents="none" />
                      <circle
                        cx={px} cy={py} r="3.4" fill="var(--graph-key-ghost)" stroke="var(--tx)" strokeWidth="1.4"
                        style={{ cursor: 'move' }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          const { px: lx, py: ly } = local(e);
                          wrapRef.current.setPointerCapture(e.pointerId);
                          const isOut = side === 'out';
                          const rel = isOut ? k.hr : k.hl;
                          const baseX = (isOut ? gapOut : -gapIn) / 3;
                          drag.current = {
                            mode: 'handle', ch: active, f: k.f, side, x0: lx, y0: ly,
                            gap: isOut ? gapOut : gapIn,
                            gapIn, gapOut,
                            baseF: rel?.df ?? baseX, baseV: rel?.dv ?? 0,
                          };
                        }}
                      />
                    </g>
                  );
                });
              })
            : null}

          {/* 框选矩形 */}
          {band ? (
            <rect
              x={Math.min(band.x1, band.x2)}
              y={Math.min(band.y1, band.y2)}
              width={Math.abs(band.x2 - band.x1)}
              height={Math.abs(band.y2 - band.y1)}
              fill="var(--sel)"
              fillOpacity="0.12"
              stroke="var(--sel-hi)"
              strokeDasharray="3 3"
              pointerEvents="none"
            />
          ) : null}

          {/* 播放头 */}
          <line x1={X(frame)} x2={X(frame)} y1={PAD.t - 4} y2={PAD.t + plotH} stroke="var(--graph-playhead)" strokeOpacity="0.75" pointerEvents="none" />
          <circle cx={X(frame)} cy={PAD.t - 4} r="2.4" fill="var(--graph-playhead)" pointerEvents="none" />
        </svg>
        <div className="g-hint">双击补键 · 拖点改帧与值 · Shift 框选 · F 聚焦 · 贝塞尔拖白点 · Ctrl+C/V</div>
        </div>
      </div>
    </>
  );
}

const clampTo = (c, v) => Math.min(c.max, Math.max(c.min, v));
const dedupe = (list) => {
  const seen = new Set();
  return list.filter((x) => {
    const k = `${x.ch}:${x.f}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};
