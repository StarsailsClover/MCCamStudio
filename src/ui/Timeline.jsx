/* 时间线 / 摄影表：左侧通道名列 + 右侧帧尺与关键帧菱形
 * 菱形可拖；空白处按住横拖就是擦洗；播放头贯穿整个轨道
 */
import React, { useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { IconButton, NumberField } from './widgets.jsx';
import { SkipBack, ChevronsLeft, Play, Pause, ChevronsRight, SkipForward, Diamond, RefreshCw } from './icons.jsx';
import { CHANNELS, GROUPS } from '../state/shot.js';

const ROW_H = 20;
const RULER_H = 18;

export default function Timeline({ node, ctx }) {
  const { shot, frame, setFrame, playing, setPlaying, ui, patchUi } = ctx;
  const [start, end] = shot.range;
  const span = Math.max(1, end - start);
  const trackRef = useRef(null);
  const dragKey = useRef(null);
  const [dragging, setDragging] = useState(null);

  const pct = (f) => ((f - start) / span) * 100;
  /* 首尾帧贴着边界，菱形得留出半宽，不然会被裁掉 */
  const at = (f) => `clamp(5px, ${pct(f)}%, calc(100% - 5px))`;

  const scrub = (e) => {
    const r = trackRef.current.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    setFrame(Math.round(start + t * span));
  };

  const onLaneDown = (e) => {
    if (e.button !== 0) return;
    scrub(e);
    trackRef.current.dataset.drag = '1';
  };
  const onLaneMove = (e) => {
    if (trackRef.current?.dataset.drag === '1') scrub(e);
  };
  const onLaneUp = () => { if (trackRef.current) trackRef.current.dataset.drag = '0'; };

  /* 组行：把该组所有通道的关键帧并成一排，重帧只画一次 */
  const groupKeys = (g) => {
    const set = new Set();
    for (const c of CHANNELS.filter((x) => x.group === g)) for (const k of shot.keys[c.id]) set.add(k.f);
    return [...set].sort((a, b) => a - b);
  };

  const ticks = Array.from({ length: Math.floor(span / 10) + 1 }, (_, i) => start + i * 10);
  const majors = Array.from({ length: Math.floor(span / 30) + 1 }, (_, i) => start + i * 30);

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
            <button className={`area-icon ${ui.autoKey ? 'accent' : ''}`} title="自动关键帧" onClick={() => patchUi({ autoKey: !ui.autoKey })}>
              <span style={{ width: 8, height: 8, borderRadius: 8, background: ui.autoKey ? '#e05c5c' : '#6a6a6a', display: 'block' }} />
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
        <span className="mono" style={{ color: 'var(--tx-3)' }}>{start}–{end} · 30fps</span>
      </AreaHeader>

      <div className="area-body">
        <div className="tl">
          {/* 左：通道名 */}
          <div className="tl-names">
            <div className="tl-namehd" style={{ height: RULER_H }} />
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
          <div
            className="tl-track"
            ref={trackRef}
            onPointerDown={onLaneDown}
            onPointerMove={onLaneMove}
            onPointerUp={onLaneUp}
            onPointerLeave={onLaneUp}
          >
            <div className="tl-ruler" style={{ height: RULER_H }}>
              {ticks.map((f) => <span key={f} style={{ left: `clamp(16px, ${pct(f)}%, calc(100% - 16px))` }}>{f}</span>)}
              {majors.map((f) => <i key={f} style={{ left: `${pct(f)}%` }} />)}
            </div>

            <div className="tl-lanes">
              {GROUPS.map((g) => (
                <React.Fragment key={g}>
                  <div className="tl-lane grp" style={{ height: ROW_H }}>
                    {groupKeys(g).map((f) => (
                      <span key={f} className="key ghost" style={{ left: at(f) }} />
                    ))}
                  </div>
                  {CHANNELS.filter((c) => c.group === g).map((c) => (
                    <div className="tl-lane" key={c.id} style={{ height: ROW_H }}>
                      {shot.keys[c.id].map((k) => {
                        const isDrag = dragging && dragging.ch === c.id && dragging.from === k.f;
                        return (
                          <span
                            key={k.f}
                            className={`key ${isDrag ? 'dragging' : ''}`}
                            style={{ left: at(k.f) }}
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
            </div>

            <div className="playhead" style={{ left: at(frame) }} />
          </div>
        </div>
      </div>
    </>
  );
}
