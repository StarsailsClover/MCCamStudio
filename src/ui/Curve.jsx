/* 曲线视图（外壳版）
 *
 * 世界的同类视图是写在 WorldApp 的 effect 里的；这里把「布局 / 命中 / 拖拽换算」
 * 放到 lib/curveView.js（有单测），组件只负责画和收指针事件。
 * 一个通道一屏：下拉里只列轨道里真正动过的通道（channelsOf）。
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { channelsOf } from '../lib/curve.js';
import { layoutChannel, hitTest, dragKeyValue, dragTangent, xToT, zoomView } from '../lib/curveView.js';
import { Spline, MousePointer2, Plus, Trash2 } from './icons.jsx';

const H = 110;

export default function Curve({ track, sel, ch: chProp, onCh, onValue, onTangent, onPick, onInsert, onDelete, onGestureStart, onGestureEnd, height = H }) {
  const gid = useRef(0);
  const cvRef = useRef(null);
  const [w, setW] = useState(280);
  const [localCh, setLocalCh] = useState(null);
  const drag = useRef(null);
  const layRef = useRef(null);
  /* null = 整条轨道；[t0,t1] = 放大到这一段（滚轮缩放、Shift 滚轮/中键平移） */
  const [view, setView] = useState(null);
  const channels = channelsOf(track);
  /* 受控：外部（时间轴/状态）选的通道优先；找不到就落回第一条 */
  const want = chProp ? channels.find((c) => c.bone === chProp.bone && c.axis === chProp.axis) : null;
  const ch = want || (localCh && channels.find((c) => c.id === localCh.id)) || channels[0] || null;

  const setCh = (c) => {
    setLocalCh(c);
    onCh?.(c ? c.bone : null, c ? c.axis : null);
  };

  /* 换轨道后本地选择可能已经不存在：清掉，交给上面的兜底 */
  useEffect(() => {
    if (localCh && !channels.some((c) => c.id === localCh.id)) setLocalCh(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, channels.length]);

  useLayoutEffect(() => {
    const el = cvRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 280));
    ro.observe(el);
    setW(el.clientWidth || 280);
    return () => ro.disconnect();
  }, []);

  /* 换通道就回到全览：上一个通道的缩放窗口对这条曲线没有意义 */
  useEffect(() => { setView(null); }, [ch && ch.id]);

  useEffect(() => {
    const el = cvRef.current;
    if (!el || !track) return undefined;
    const dur = Math.max(track.duration || 1, 1e-6);
    const onWheel = (e) => {
      const lay = layRef.current;
      e.preventDefault();
      const cur = lay ? [lay.t0, lay.t1] : [0, dur];
      if (e.shiftKey) {
        const span = cur[1] - cur[0];
        const dt = (e.deltaY / 400) * span;
        const a = Math.max(0, Math.min(dur - span, cur[0] + dt));
        setView([a, a + span]);
        return;
      }
      const r = el.getBoundingClientRect();
      const t = lay ? xToT(lay, e.clientX - r.left) : dur / 2;
      setView(zoomView(cur, dur, t, e.deltaY > 0 ? 1.25 : 0.8));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [track]);

  useEffect(() => {
    const cv = cvRef.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const h = height;
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d');
    if (!g) return;
    /* 画布颜色也走外壳 token；不要在组件里再写一套蓝灰主题 */
    const cs = getComputedStyle(cv);
    const tok = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
    const C = {
      bg: tok('--c-1', '#222222'),
      grid: tok('--line', '#333333'),
      curve: tok('--sel-hi', '#5c8ad4'),
      handle: tok('--tx-3', '#8b8b8b'),
      handleFill: tok('--c-2', '#2d2d2d'),
      pin: tok('--warn', '#e6a23c'),
      key: tok('--tx-2', '#c8c8c8'),
      keyOn: tok('--tx', '#f2f2f2'),
    };
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = C.bg;
    g.fillRect(0, 0, w, h);
    layRef.current = null;
    if (!track || !ch) return;

    const lay = layoutChannel(track, ch.bone, ch.axis, w, h, view);
    layRef.current = lay;

    /* 网格：上下界两条虚线，中间一条零位（有零就画） */
    g.strokeStyle = C.grid;
    g.lineWidth = 1;
    g.beginPath();
    for (const f of [0, 0.5, 1]) { const y = 8 + f * (h - 16); g.moveTo(7, y); g.lineTo(w - 7, y); }
    g.stroke();

    /* 曲线 */
    g.strokeStyle = C.curve;
    g.lineWidth = 1.4;
    g.beginPath();
    lay.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();

    for (const k of lay.keys) {
      if (!k.visible || k.i !== sel) continue;
      /* 手柄：两条短线 + 两个圈，钉住的实心、自动的空心 */
      if (k.hIn) {
        g.strokeStyle = C.handle;
        g.beginPath(); g.moveTo(k.x, k.y); g.lineTo(k.hIn.x, k.hIn.y); g.stroke();
        g.beginPath(); g.arc(k.hIn.x, k.hIn.y, 3.5, 0, Math.PI * 2);
        g.fillStyle = k.pinnedIn ? C.pin : C.handleFill; g.fill();
        g.strokeStyle = C.pin; g.stroke();
      }
      if (k.hOut) {
        g.strokeStyle = C.handle;
        g.beginPath(); g.moveTo(k.x, k.y); g.lineTo(k.hOut.x, k.hOut.y); g.stroke();
        g.beginPath(); g.arc(k.hOut.x, k.hOut.y, 3.5, 0, Math.PI * 2);
        g.fillStyle = k.pinnedOut ? C.pin : C.handleFill; g.fill();
        g.strokeStyle = C.pin; g.stroke();
      }
    }
    for (const k of lay.keys) {
      if (!k.visible) continue;
      const on = k.i === sel;
      g.fillStyle = on ? C.keyOn : C.key;
      g.fillRect(k.x - 3.5, k.y - 3.5, 7, 7);
      if (on) { g.strokeStyle = C.curve; g.lineWidth = 2; g.strokeRect(k.x - 5, k.y - 5, 10, 10); }
    }
  }, [track, ch, w, sel, height, view]);

  /* 无头测试要能点到某个关键帧：把画布坐标系里的落点递出去 */
  useEffect(() => {
    window.__curve = () => ({
      w, ch: ch && ch.id,
      lo: layRef.current?.lo, hi: layRef.current?.hi,
      t0: layRef.current?.t0, t1: layRef.current?.t1,
      keys: (layRef.current?.keys || []).map((k) => ({ i: k.i, x: k.x, y: k.y, t: k.t, v: k.v, hIn: k.hIn, hOut: k.hOut })),
    });
  }, [w, ch, track, sel]);

  const at = (e) => {
    const r = cvRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e) => {
    const lay = layRef.current;
    if (!lay || !ch) return;
    const { x, y } = at(e);
    /* 中键 / Alt+左键：平移视窗（不选帧、不改值） */
    if (e.button === 1 || e.altKey) {
      e.preventDefault();
      cvRef.current.setPointerCapture?.(e.pointerId);
      drag.current = { kind: 'pan', x0: x, t0: lay.t0, t1: lay.t1 };
      return;
    }
    const hit = hitTest(lay, x, y, 7, sel);
    if (!hit) return;
    cvRef.current.focus?.();
    onGestureStart?.();
    cvRef.current.setPointerCapture?.(e.pointerId);
    drag.current = { ...hit, x0: x };
    gid.current += 1;   /* 每次按下算一次手势：撤销栈按 gid 分组 */
    if (hit.kind === 'key') onPick?.(hit.i);
  };

  const move = (e) => {
    const d = drag.current, lay = layRef.current;
    if (!d || !lay || !ch) return;
    const { x, y } = at(e);
    if (d.kind === 'pan') {
      const span = d.t1 - d.t0;
      const dt = -((x - d.x0) / lay.iw) * span;
      const a = Math.max(0, Math.min(lay.dur - span, d.t0 + dt));
      setView([a, a + span]);
      return;
    }
    if (d.kind === 'key') onValue?.(ch.bone, ch.axis, d.i, dragKeyValue(lay, y), gid.current);
    else onTangent?.(ch.bone, ch.axis, d.i, dragTangent(lay, d.i, d.side, x, y), d.side, gid.current);
  };

  const up = () => { if (drag.current) onGestureEnd?.(); drag.current = null; };

  /* 双击空白：在那一刻打一帧，值取点了多高。落在已有帧/手柄上不插，
     否则双击方块会莫名其妙多出一帧贴在上面 */
  const dbl = (e) => {
    const lay = layRef.current;
    if (!lay || !ch || !onInsert) return;
    const { x, y } = at(e);
    if (hitTest(lay, x, y)) return;
    cvRef.current.focus?.();
    onInsert(ch.bone, ch.axis, xToT(lay, x), dragKeyValue(lay, y));
  };

  const key = (e) => {
    if (!ch || !onDelete) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onDelete(sel);
    }
  };

  return (
    <div className="curve-wrap">
      <div className="row tight curve-head">
        <Spline className="curve-ico" size={12} strokeWidth={1.7} />
        <select
          className="sel fill"
          value={ch ? ch.id : ''}
          onChange={(e) => setCh(channels.find((c) => c.id === e.target.value) || null)}
          title="只列轨道里真正动过的通道"
        >
          {!channels.length && <option value="">这个动作没有可看的通道</option>}
          {channels.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <span className="mono curve-count">{channels.length}</span>
      </div>
      <div className="curve-hint">
        <MousePointer2 size={9} /> 拖值
        <Spline size={9} /> 切线
        <Plus size={9} /> 双击插帧
        <Trash2 size={9} /> Del
        <span className="curve-zoom">滚轮缩放 · Shift 滚轮平移</span>
        {view && <button type="button" className="curve-fit" onClick={() => setView(null)}>全览</button>}
      </div>
      <canvas
        ref={cvRef}
        className="curve"
        style={{ height, width: '100%', display: 'block' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={dbl}
        onKeyDown={key}
        tabIndex={0}
        title="拖方块改值 · 拖两端小圆改切线 · 双击空白打一帧 · 选中后 Delete 删帧"
      />
    </div>
  );
}
