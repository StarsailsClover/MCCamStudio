/* 时间线 / 摄影表：左侧通道名列 + 右侧帧尺与关键帧菱形
 * 菱形可拖；空白处按住横拖就是擦洗；播放头贯穿整个轨道
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { IconButton, NumberField } from './widgets.jsx';
import { SkipBack, ChevronsLeft, Play, Pause, ChevronsRight, SkipForward, Diamond, RefreshCw, Repeat, Undo2, Redo2, Copy, ClipboardPaste } from './icons.jsx';
import { CHANNELS, GROUPS, FPS } from '../state/shot.js';
import { channelsOf, AXIS_COLOR } from '../lib/curve.js';
import { seamTimes } from '../lib/stitch.js';

const ROW_H = 20;
const RULER_H = 18;

export default function Timeline({ node, ctx }) {
  const { shot, frame, setFrame, playing, setPlaying, ui, patchUi, anim } = ctx;
  const [start, end] = shot.range;
  const span = Math.max(1, end - start);
  const trackRef = useRef(null);
  const dragKey = useRef(null);
  const [dragging, setDragging] = useState(null);
  const [trackW, setTrackW] = useState(0);

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setTrackW(el.getBoundingClientRect().width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pct = (f) => ((f - start) / span) * 100;
  /* 首尾帧贴着边界，菱形得留出半宽，不然会被裁掉 */
  const at = (f) => `clamp(5px, ${pct(f)}%, calc(100% - 5px))`;

  const scrub = (e) => {
    const r = trackRef.current.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    setFrame(Math.round(start + t * span));
  };

  /* 帧尺上拖 = 擦洗播放头 */
  const onRulerDown = (e) => {
    if (e.button !== 0) return;
    scrub(e);
    trackRef.current.dataset.drag = '1';
  };
  const onRulerMove = (e) => {
    if (trackRef.current?.dataset.drag === '1') scrub(e);
  };
  const onRulerUp = () => { if (trackRef.current) trackRef.current.dataset.drag = '0'; };

  /* 轨道空白里拖 = 框选关键帧；点一下空白 = 清空选择 */
  const lanesRef = useRef(null);
  const laneDrag = useRef(null);
  const [marq, setMarq] = useState(null);
  const lanesRect = () => lanesRef.current?.getBoundingClientRect() || null;
  const localPt = (x, y) => { const r = lanesRect(); return r ? { x: x - r.left, y: y - r.top } : { x: 0, y: 0 }; };
  const onLanesDown = (e) => {
    if (e.button !== 0) return;
    const p0 = localPt(e.clientX, e.clientY);
    laneDrag.current = { sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, shift: e.shiftKey, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setMarq({ x0: p0.x, y0: p0.y, x1: p0.x, y1: p0.y });
    scrub(e);
  };
  const onLanesMove = (e) => {
    const d = laneDrag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 3) d.moved = true;
    d.cx = e.clientX; d.cy = e.clientY;
    const p0 = localPt(d.sx, d.sy), p1 = localPt(e.clientX, e.clientY);
    setMarq({ x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y });
  };
  const onLanesUp = () => {
    const d = laneDrag.current;
    if (!d) return;
    laneDrag.current = null;
    setMarq(null);
    if (!d.moved) { ctx.animPickKeys?.([], false); return; }
    const x0 = Math.min(d.sx, d.cx), x1 = Math.max(d.sx, d.cx);
    const y0 = Math.min(d.sy, d.cy), y1 = Math.max(d.sy, d.cy);
    const ids = [...document.querySelectorAll('.tl-lanes [data-i]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
      })
      .map((el) => Number(el.dataset.i))
      .filter((i) => Number.isInteger(i));
    ctx.animPickKeys?.([...new Set(ids)], d.shift);
  };

  /* 组行：把该组所有通道的关键帧并成一排，重帧只画一次 */
  const groupKeys = (g) => {
    const set = new Set();
    for (const c of CHANNELS.filter((x) => x.group === g)) for (const k of shot.keys[c.id]) set.add(k.f);
    return [...set].sort((a, b) => a - b);
  };

  /* 帧尺标签抽稀：每格至少 34px，不然 0–180 会挤成 170180 */
  const pxPerFrame = trackW / span;
  const step = [10, 15, 30, 60, 120].find((s0) => s0 * pxPerFrame >= 34) || 120;
  /* 角色轨道也上图：每个非零通道一行，点一行就把曲线切过去。
   * 键落在 t 秒，帧号 = t × FPS。 */
  const charCh = anim?.track ? channelsOf(anim.track) : [];
  /* 接缝：joinTracks 记下的时间点 + 它到下一帧的跨度（就是那段过渡） */
  const seamDrag = useRef(null);
  const charDrag = useRef(null);
  const charGid = useRef(0);
  const seams = (anim?.track ? seamTimes(anim.track) : []).map((t) => {
    const next = anim.track.keys.find((k) => k.t > t + 0.004);
    return { t, end: next ? next.t : t + 0.35 };
  }).filter((s0) => s0.end > s0.t + 0.004);

  const ticks = Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => start + i * step);
  const majors = Array.from({ length: Math.floor(span / (step * 3)) + 1 }, (_, i) => start + i * step * 3);

  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            <NumberField value={frame} onChange={(v) => setFrame(Math.round(v))} digits={0} step={1} min={start} max={end} style={{ width: 58 }} />
            <span className="mono" style={{ color: 'var(--tx-3)' }}>/ {end}</span>
            <IconButton icon={Diamond} title="在当前帧插入关键帧（I）" size={13} onClick={() => ctx.keyAll()} />
            <IconButton icon={RefreshCw} title="清空当前帧关键帧（Alt+I）" size={13} onClick={() => ctx.unkeyAll()} />
            <IconButton icon={Undo2} title="撤销动画编辑（Ctrl+Z）" size={13} disabled={!ctx.animCanUndo} onClick={() => ctx.animUndo?.()} />
            <IconButton icon={Redo2} title="重做动画编辑（Ctrl+Shift+Z）" size={13} disabled={!ctx.animCanRedo} onClick={() => ctx.animRedo?.()} />
            <IconButton icon={Copy} title="复制选中帧（Ctrl+C）" size={13} disabled={!anim?.track} onClick={() => ctx.animCopyKeys?.()} />
            <IconButton icon={ClipboardPaste} title="粘贴到播放头（Ctrl+V）" size={13} disabled={!anim?.track} onClick={() => ctx.animPasteKeys?.()} />
            <button className={`area-icon ${ui.autoKey ? 'accent' : ''}`} title="自动关键帧" aria-pressed={ui.autoKey} onClick={() => patchUi({ autoKey: !ui.autoKey })}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: ui.autoKey ? 'var(--red)' : 'var(--tx-3)', display: 'block' }} />
            </button>
          </>
        }
      >
        <span className="ttl">时间线</span>
        <span className="divider" />
        <IconButton icon={SkipBack} title="回到起始帧" size={13} onClick={() => setFrame(start)} />
        <IconButton icon={ChevronsLeft} title="上一帧（←）" size={13} onClick={() => setFrame(Math.max(start, frame - 1))} />
        <IconButton icon={playing ? Pause : Play} title="播放 / 暂停（空格）" size={14} onClick={() => setPlaying(!playing)} className={playing ? 'accent' : ''} />
        <IconButton icon={ChevronsRight} title="下一帧（→）" size={13} onClick={() => setFrame(Math.min(end, frame + 1))} />
        <IconButton icon={SkipForward} title="跳到末帧" size={13} onClick={() => setFrame(end)} />
        <span className="divider" />
        <NumberField value={start} onChange={(v) => ctx.setRange(Math.min(v, end - 1), end)} digits={0} step={1} min={0} max={end - 1} style={{ width: 46 }} />
        <span className="mono" style={{ color: 'var(--tx-3)' }}>–</span>
        <NumberField value={end} onChange={(v) => ctx.setRange(start, Math.max(start + 1, v))} digits={0} step={1} min={start + 1} max={9999} style={{ width: 46 }} />
        <span className="mono" style={{ color: 'var(--tx-3)' }}>· {FPS}fps</span>
        {anim?.multi?.length > 1 ? <span className="tl-multi">多选 {anim.multi.length}</span> : null}
        <IconButton icon={Repeat} title="循环播放（到末帧回到起始帧）" on={ui.loop} size={13} onClick={() => patchUi({ loop: !ui.loop })} />
      </AreaHeader>

      <div className="area-body">
        <div className="tl">
          {/* 左：通道名 */}
          <div className="tl-names">
            <div className="tl-namehd" style={{ height: RULER_H }} />
            {seams.length > 0 && (
              <div className="tl-name grp" style={{ height: ROW_H }}>接缝预演</div>
            )}
            {charCh.length > 0 && (
              <>
                <div className="tl-name grp" style={{ height: ROW_H }}>角色动作</div>
                {charCh.map((c) => (
                  <div
                    className={`tl-name anim-row ${anim.ch && anim.ch.bone === c.bone && anim.ch.axis === c.axis ? 'on' : ''}`}
                    key={c.id}
                    data-ch={c.id}
                    style={{ height: ROW_H, color: AXIS_COLOR[c.axis] || undefined }}
                    onClick={() => ctx.animPickChannel(c.bone, c.axis)}
                    title="点这行 → 曲线视图切到这个通道"
                  >{c.label}</div>
                ))}
              </>
            )}
            {GROUPS.map((g) => (
              <React.Fragment key={g}>
                <div className="tl-name grp" style={{ height: ROW_H }}>{g === 'Camera' ? '相机' : '角色'}</div>
                {CHANNELS.filter((c) => c.group === g).map((c) => (
                  <div className="tl-name" key={c.id} style={{ height: ROW_H }}>{c.label}</div>
                ))}
              </React.Fragment>
            ))}
          </div>

          {/* 右：帧尺 + 轨道 */}
          <div className="tl-track" ref={trackRef}>
            <div
              className="tl-ruler"
              style={{ height: RULER_H }}
              onPointerDown={onRulerDown}
              onPointerMove={onRulerMove}
              onPointerUp={onRulerUp}
              onPointerLeave={onRulerUp}
            >
              {ticks.map((f) => <span key={f} style={{ left: `clamp(16px, ${pct(f)}%, calc(100% - 16px))` }}>{f}</span>)}
              {majors.map((f) => <i key={f} style={{ left: `${pct(f)}%` }} />)}
            </div>

            <div
              className="tl-lanes"
              ref={lanesRef}
              onPointerDown={onLanesDown}
              onPointerMove={onLanesMove}
              onPointerUp={onLanesUp}
            >
              {seams.length > 0 && (
                <div className="tl-lane grp seam-lane" style={{ height: ROW_H }}>
                  {seams.map((s0, i) => {
                    const f0 = Math.round(s0.t * FPS);
                    const f1 = Math.round(s0.end * FPS);
                    const on = ctx.seamLoop && ctx.seamLoop.from === f0 && ctx.seamLoop.to === f1;
                    return (
                      <span
                        key={i}
                        className={`tl-seam ${on ? 'on' : ''}`}
                        data-seam={i}
                        style={{ left: `${pct(f0)}%`, width: `${Math.max(1.5, pct(f1) - pct(f0))}%` }}
                        title={`接缝 ${(s0.end - s0.t).toFixed(2)}s · 点击循环预演 · 左右拖改过渡长度`}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          /* 以「按下点对应的帧」为基准，而不是带子起点：
                            * 从带子中间抓起来时，第一下移动不该把过渡瞬间缩短。 */
                          const r = trackRef.current.getBoundingClientRect();
                          const fDown = start + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * span;
                          seamDrag.current = { x: e.clientX, fDown, gap0: s0.end - s0.t, moved: false, t: s0.t };
                        }}
                        onPointerMove={(e) => {
                          const d = seamDrag.current;
                          if (!d || !trackRef.current) return;
                          if (Math.abs(e.clientX - d.x) > 3) d.moved = true;
                          if (!d.moved) return;
                          const r = trackRef.current.getBoundingClientRect();
                          const f = start + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * span;
                          ctx.animRetimeSeam(d.t, d.gap0 + (f - d.fDown) / FPS);
                        }}
                        onPointerUp={(e) => {
                          const d = seamDrag.current;
                          seamDrag.current = null;
                          if (d?.moved) { ctx.animEndGesture?.(); return; }
                          if (!d) return;
                          e.stopPropagation();
                          if (on) ctx.stopSeam();
                          else ctx.playSeam(f0, f1);
                        }}
                      />
                    );
                  })}
                </div>
              )}
              {charCh.length > 0 && (
                <>
                  <div className="tl-lane grp" style={{ height: ROW_H }} />
                  {charCh.map((c) => (
                    <div className="tl-lane" key={c.id} data-ch={c.id} style={{ height: ROW_H }}>
                      {anim.track.keys.map((k, i) => {
                        const isDrag = !!charDrag.current?.ids?.includes(i);
                        return (
                          <span
                            key={i}
                            className={`key ${isDrag ? 'dragging' : ''} ${(anim.multi || []).includes(i) ? 'multi' : ''}`}
                            data-i={i}
                            style={{ left: at(Math.round(k.t * FPS)), background: AXIS_COLOR[c.axis] || '#c9c9c9' }}
                            title={`${c.label} @ ${k.t.toFixed(2)}s · 左右拖改时间 · Shift 多选`}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const inGroup = (anim.multi || []).includes(i) && anim.multi.length > 1;
                              /* Shift 只改选择，不开始拖动：否则想加选一帧会把它顺手挪走 */
                              if (e.shiftKey) {
                                ctx.animPickChannel(c.bone, c.axis);
                                ctx.animPickKey(i, true);
                                setFrame(Math.round(k.t * FPS));
                                return;
                              }
                              e.currentTarget.setPointerCapture(e.pointerId);
                              ctx.animPickChannel(c.bone, c.axis);
                              if (!inGroup) ctx.animPickKey(i, false);
                              setFrame(Math.round(k.t * FPS));
                              charGid.current += 1;
                              charDrag.current = { i, ids: inGroup ? anim.multi : [i], x: e.clientX, t0: k.t, moved: false };
                            }}
                            onPointerMove={(e) => {
                              const d = charDrag.current;
                              if (!d || d.i !== i || !trackRef.current) return;
                              if (Math.abs(e.clientX - d.x) > 3) d.moved = true;
                              if (!d.moved) return;
                              const r = trackRef.current.getBoundingClientRect();
                              const df = Math.round(((e.clientX - d.x) / r.width) * span);
                              if (d.ids.length > 1) ctx.animMoveKeys(d.ids, df / FPS, charGid.current);
                              else ctx.animMoveKey(i, d.t0 + df / FPS, charGid.current);
                              setFrame(Math.max(0, Math.round(d.t0 * FPS) + df));
                            }}
                            /* 不在这里清撤销组：每次按下已有独立 gid，避免 pointerup 提前断组产生空步 */
                            onPointerUp={() => { charDrag.current = null; }}
                          />
                        );
                      })}
                    </div>
                  ))}
                </>
              )}
              {GROUPS.map((g) => (
                <React.Fragment key={g}>
                  <div className="tl-lane grp" style={{ height: ROW_H }}>
                    {groupKeys(g).map((f) => (
                      <span key={f} className="key ghost" style={{ left: at(f) }} />
                    ))}
                  </div>
                  {CHANNELS.filter((c) => c.group === g).map((c) => (
                    <div className="tl-lane" key={c.id} data-ch={c.id} style={{ height: ROW_H }}>
                      {shot.keys[c.id].map((k) => {
                        const isDrag = dragging && dragging.ch === c.id && dragging.from === k.f;
                        return (
                          <span
                            key={k.f}
                            className={`key ${isDrag ? 'dragging' : ''}`}
                            style={{ left: at(k.f), background: c.color }}
                            title={`${c.label} ${k.v.toFixed(2)} @ ${k.f}`}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              e.currentTarget.setPointerCapture(e.pointerId);
                              dragKey.current = { ch: c.id, from: k.f };
                              setDragging({ ch: c.id, from: k.f });
                            }}
                            onPointerMove={(e) => {
                              const d = dragKey.current;
                              if (!d || !trackRef.current) return;
                              const r = trackRef.current.getBoundingClientRect();
                              const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
                              const f = Math.round(start + t * span);
                              if (f !== d.from) {
                                ctx.moveKeyTo(d.ch, d.from, f);
                                dragKey.current = { ch: d.ch, from: f };
                                setDragging({ ch: d.ch, from: f });
                              }
                            }}
                            onPointerUp={() => { dragKey.current = null; setDragging(null); }}
                          />
                        );
                      })}
                    </div>
                  ))}
                </React.Fragment>
              ))}
              {marq && (
                <div
                  className="tl-marq"
                  style={{
                    left: Math.min(marq.x0, marq.x1), top: Math.min(marq.y0, marq.y1),
                    width: Math.abs(marq.x1 - marq.x0), height: Math.abs(marq.y1 - marq.y0),
                  }}
                />
              )}
            </div>

            <div className="playhead" style={{ left: at(frame) }} />
          </div>
        </div>
      </div>
    </>
  );
}
