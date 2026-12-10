/* 视口里的相机路径：俯视小地图
 *
 * 为什么不在场景里画：视口本身就是动画相机，路径和视线几乎重合，投到屏幕上全在画外。
 * 所以改成左下角的俯视图（x–z 平面）：角色在中心，机位点连成线，当前帧是橙点，
 * 关键帧是空心菱形，从机位到注视点拉一条短线表示朝向。看运镜的重心有没有偏，一眼就够。
 */
import React, { useEffect, useRef, useState } from 'react';
import { CHANNELS, evalShot } from '../state/shot.js';
import { camPose } from '../lib/camPath.js';

const SIZE = 142;

export default function CamPath({ ctx, show, cone = true }) {
  const ref = useRef(null);
  const cvRef = useRef(null);
  const [size] = useState(SIZE);
  const [out, setOut] = useState(false);
  /* 屏幕 ↔ 世界 的换算参数，画的时候存下来，指针事件直接用 */
  const mapRef = useRef(null);
  const dragRef = useRef(false);
  const commitRef = useRef(false);
  const [pv, setPv] = useState(false);

  useEffect(() => {
    if (!show) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cv = cvRef.current;
    if (!cv) return;
    cv.width = Math.round(size * dpr);
    cv.height = Math.round(size * dpr);
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);

    const shot = ctx.shot;
    const pos = ctx.engine.pose.pos;
    const [a, b] = shot.range;
    const step = Math.max(1, Math.ceil((b - a) / 90));
    const at = (f) => camPose(evalShot(shot, f), { pan: [0, 0], az: 0, el: 0, zoom: 1, yawAdd: 0 }, pos);

    const samples = [];
    for (let f = a; f <= b; f += step) samples.push({ f, ...at(f) });
    if (samples[samples.length - 1]?.f !== b) samples.push({ f: b, ...at(b) });

    /* 以角色为原点，按最远的机位定比例；四周留 14px */
    const cx = pos[0], cz = pos[2];
    let reach = 2;
    for (const s of samples) reach = Math.max(reach, Math.hypot(s.eye[0] - cx, s.eye[2] - cz));
    const k = (size / 2 - 14) / reach;
    mapRef.current = { cx, cz, k, el: evalShot(shot, ctx.frame).el };
    const sx = (x) => size / 2 + (x - cx) * k;
    const sy = (z) => size / 2 + (z - cz) * k;

    /* 底盘：同心圈 + 十字 */
    g.strokeStyle = 'rgba(255,255,255,0.09)';
    g.lineWidth = 1;
    for (const t of [0.55, 1]) {
      g.beginPath(); g.arc(size / 2, size / 2, (size / 2 - 14) * t, 0, Math.PI * 2); g.stroke();
    }
    g.beginPath();
    g.moveTo(10, size / 2); g.lineTo(size - 10, size / 2);
    g.moveTo(size / 2, 10); g.lineTo(size / 2, size - 10);
    g.stroke();

    /* 焦距 → 视场角（传感器竖半高 13.5mm，与 App 的 fovFromLens 一致） */
    const lens = ctx.ui?.lens || 28;
    const vfov = 2 * Math.atan(13.5 / lens);
    const cvEl = ctx.engine?.canvasRef?.current;
    const aspect = cvEl && cvEl.height ? cvEl.width / cvEl.height : 4 / 3;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);

    /* 轨迹 */
    g.strokeStyle = 'rgba(127,168,232,1)';
    g.lineWidth = 1.7;
    g.beginPath();
    samples.forEach((s, i) => {
      const x = sx(s.eye[0]), y = sy(s.eye[2]);
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    });
    g.stroke();

    /* 方向箭头 */
    g.fillStyle = 'rgba(127,168,232,0.95)';
    for (let i = 4; i < samples.length - 1; i += 10) {
      const p0 = samples[i], p1 = samples[i + 1];
      const x0 = sx(p0.eye[0]), y0 = sy(p0.eye[2]);
      const x1 = sx(p1.eye[0]), y1 = sy(p1.eye[2]);
      const ang = Math.atan2(y1 - y0, x1 - x0);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x1 - 5 * Math.cos(ang - 0.45), y1 - 5 * Math.sin(ang - 0.45));
      g.lineTo(x1 - 5 * Math.cos(ang + 0.45), y1 - 5 * Math.sin(ang + 0.45));
      g.closePath(); g.fill();
    }

    /* 关键帧 */
    const keyFrames = new Set();
    for (const c of CHANNELS) for (const kk of shot.keys[c.id]) keyFrames.add(Math.round(kk.f));
    g.strokeStyle = 'rgba(232,232,232,0.85)';
    g.lineWidth = 1.1;
    for (const f of keyFrames) {
      const s = at(f);
      const x = sx(s.eye[0]), y = sy(s.eye[2]);
      g.beginPath();
      g.moveTo(x, y - 3.6); g.lineTo(x + 3.6, y); g.lineTo(x, y + 3.6); g.lineTo(x - 3.6, y);
      g.closePath(); g.stroke();
    }

    /* 角色 */
    g.fillStyle = 'rgba(160,200,120,0.9)';
    g.beginPath(); g.arc(size / 2, size / 2, 3, 0, Math.PI * 2); g.fill();

    /* 当前帧：机位点 + 朝向短线 */
    const anim = at(ctx.frame);
    const live = ctx.live || { az: shot.keys.az?.[0]?.v ?? 0, el: 0.3, dist: 10 };
    const now = camPose({ az: live.az, el: live.el, dist: live.dist }, { pan: [0, 0], az: 0, el: 0, zoom: 1, yawAdd: 0 }, pos);
    const ex = sx(now.eye[0]), ey = sy(now.eye[2]);
    const lx = sx(now.look[0]), ly = sy(now.look[2]);
    g.strokeStyle = 'rgba(224,178,95,0.8)';
    g.beginPath(); g.moveTo(ex, ey); g.lineTo(lx, ly); g.stroke();
    if (pv || Math.hypot(anim.eye[0] - now.eye[0], anim.eye[2] - now.eye[2]) > 0.01) {
      g.strokeStyle = 'rgba(200,200,200,0.55)';
      g.lineWidth = 1;
      g.beginPath(); g.arc(sx(anim.eye[0]), sy(anim.eye[2]), 3.2, 0, Math.PI * 2); g.stroke();
    }
    g.fillStyle = '#e0b25f';
    g.beginPath(); g.arc(ex, ey, 3.4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#141414'; g.lineWidth = 1; g.stroke();

    /* 当前帧的视野扇区：只画这一张，撒一堆会把轨迹糊掉 */
    if (cone) {
      const dx = now.look[0] - now.eye[0], dz = now.look[2] - now.eye[2];
      const len = Math.hypot(dx, dz) || 1;
      const base = Math.atan2(dz, dx);
      /* 扇区按屏幕尺寸给，别按世界距离——按距离铺开会把角色整个盖住 */
      const r = 34;
      g.save();
      g.beginPath(); g.arc(size / 2, size / 2, size / 2 - 14, 0, Math.PI * 2); g.clip();
      g.fillStyle = 'rgba(127,168,232,0.16)';
      g.beginPath();
      g.moveTo(ex, ey);
      g.arc(ex, ey, r, base - hfov / 2, base + hfov / 2);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(127,168,232,0.55)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(ex, ey, r, base - hfov / 2, base + hfov / 2);
      g.stroke();
      g.restore();
      g.strokeStyle = 'rgba(224,178,95,0.42)';
      g.lineWidth = 1;
      for (const sgn of [-1, 1]) {
        g.beginPath();
        g.moveTo(ex, ey);
        g.lineTo(ex + r * Math.cos(base + (sgn * hfov) / 2), ey + r * Math.sin(base + (sgn * hfov) / 2));
        g.stroke();
      }
    }

    /* 机位离地过低：az/el/dist 永远对准角色，所以「出画」不会发生；
       真正会翻车的是机位压到地表以下，撞进地形里。机位低于角色脚底就是钻进地里了（el 可以为负）。 */
    setOut(now.eye[1] - pos[1] < 0.15);
  }, [ctx.shot, ctx.frame, ctx.engine.pose.pos, show, size, cone, ctx.ui?.lens, ctx.live, pv]);

  /* 点/拖小地图 = 把机位挪到那个方向：反解出方位与距离，写成当前帧的键
     只动 az 和 dist，俯仰保持原值，这样拖出来的是绕角色的圆弧，不会莫名其妙改高度 */
  const place = (e) => {
    const m = mapRef.current;
    const cv = cvRef.current;
    if (!m || !cv) return;
    const r = cv.getBoundingClientRect();
    let mx = e.clientX - r.left - size / 2;
    let my = e.clientY - r.top - size / 2;
    const lim = size / 2 - 14;
    const d = Math.hypot(mx, my);
    if (d > lim) { mx = (mx / d) * lim; my = (my / d) * lim; }
    const wx = m.cx + mx / m.k;
    const wz = m.cz + my / m.k;
    const dist = Math.max(1.2, Math.min(80, Math.hypot(wx - m.cx, wz - m.cz) / Math.max(0.2, Math.cos(m.el))));
    const az = Math.atan2(wx - m.cx, wz - m.cz);
    if (commitRef.current) {
      ctx.setKeyAtFrame('az', ctx.frame, az);
      ctx.setKeyAtFrame('dist', ctx.frame, dist);
      ctx.clearCamPreview?.();
      setPv(false);
    } else {
      ctx.previewCam?.({ az, dist });
      setPv(true);
    }
  };

  /* 换帧就退出预览：预览是「这一帧的临时机位」，跟着播放头跑会让人以为键被改了 */
  const pvFrame = useRef(ctx.frame);
  useEffect(() => {
    if (!pv) { pvFrame.current = ctx.frame; return; }
    if (pvFrame.current !== ctx.frame) { ctx.clearCamPreview?.(); setPv(false); }
    pvFrame.current = ctx.frame;
  }, [ctx.frame, pv, ctx]);

  useEffect(() => {
    if (!pv) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { ctx.clearCamPreview?.(); setPv(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pv, ctx]);

  if (!show) return null;
  return (
    <div className="vp-path" ref={ref} title="相机路径（俯视）· 白菱形=关键帧，橙点=当前机位，灰圈=动画机位；拖动是预览，按住 Alt 拖动才落键，Esc 退出预览">
      <canvas
        ref={cvRef}
        style={{ width: size, height: size }}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = true;
          commitRef.current = !!(e.altKey || e.shiftKey);
          if (ctx.playing) ctx.setPlaying(false);
          place(e);
        }}
        onPointerMove={(e) => { if (dragRef.current) place(e); }}
        onPointerUp={(e) => { dragRef.current = false; e.currentTarget.releasePointerCapture?.(e.pointerId); }}
        onPointerCancel={() => { dragRef.current = false; }}
      />
      <span className={'vp-path-tag' + (out || pv ? ' warn' : '')}>
        {out ? '路径 · 入地' : pv ? '预览 · Alt 落键' : '路径'}
      </span>
    </div>
  );
}
