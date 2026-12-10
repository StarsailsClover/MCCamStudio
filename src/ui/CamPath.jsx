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

export default function CamPath({ ctx, show }) {
  const ref = useRef(null);
  const cvRef = useRef(null);
  const [size] = useState(SIZE);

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

    /* 轨迹 */
    g.strokeStyle = 'rgba(127,168,232,0.9)';
    g.lineWidth = 1.5;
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
    const now = at(ctx.frame);
    const ex = sx(now.eye[0]), ey = sy(now.eye[2]);
    const lx = sx(now.look[0]), ly = sy(now.look[2]);
    g.strokeStyle = 'rgba(224,178,95,0.8)';
    g.beginPath(); g.moveTo(ex, ey); g.lineTo(lx, ly); g.stroke();
    g.fillStyle = '#e0b25f';
    g.beginPath(); g.arc(ex, ey, 3.4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#141414'; g.lineWidth = 1; g.stroke();
  }, [ctx.shot, ctx.frame, ctx.engine.pose.pos, show, size]);

  if (!show) return null;
  return (
    <div className="vp-path" ref={ref} title="相机路径（俯视）· 白菱形=关键帧，橙点=当前帧">
      <canvas ref={cvRef} style={{ width: size, height: size }} />
      <span className="vp-path-tag">路径</span>
    </div>
  );
}
