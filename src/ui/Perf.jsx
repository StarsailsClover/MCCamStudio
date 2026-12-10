/* 帧时间小曲线：状态栏「帧 P50/P95」点开的面板
 *
 * 为什么单开一张图而不是只报两个数：分位数会把卡顿藏起来。P50 很漂亮、每两秒掉一帧
 * 一次的体验照样糟，所以这里画的是最近 240 帧的原始间隔，配 16.7ms / 33.3ms 两条参考线，
 * 尖峰一眼能看见。P50/P95 仍然标成横线，方便和数字对上。
 *
 * 面板打开时每 400ms 重采样一次；关掉就停，不占渲染循环。
 */
//    GitHub@StarsailsClover
import React, { useEffect, useState } from 'react';

const W = 244;
const H = 56;

export default function PerfPlot({ engine }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((v) => v + 1), 400);
    return () => clearInterval(t);
  }, []);

  const series = engine.perfSeries ? engine.perfSeries() : [];
  const n = series.length;
  const backend = engine.backendInfo?.label || '—';

  /* 纵轴上限：至少到 33.3ms，否则 60fps 的机器上曲线会贴着底边看不出形状 */
  const peak = n ? Math.max(...series) : 16.7;
  const top = Math.max(33.3, Math.ceil(peak / 10) * 10);
  const y = (ms) => H - (ms / top) * H;
  const x = (i) => (n <= 1 ? 0 : (i / (n - 1)) * W);

  const sorted = [...series].sort((a, b) => a - b);
  const q = (p) => (n ? sorted[Math.min(n - 1, Math.floor(n * p))] : 0);
  const p50 = q(0.5);
  const p95 = q(0.95);
  const max = n ? sorted[n - 1] : 0;

  const path = n > 1 ? series.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(Math.min(v, top)).toFixed(1)}`).join(' ') : '';
  const area = path ? `${path} L${W} ${H} L0 ${H} Z` : '';

  return (
    <div className="perf-pop">
      <div className="perf-hd">
        <span className="perf-t">帧时间</span>
        <span className="perf-sub">最近 {n} 帧 · {backend}</span>
      </div>

      <svg className="perf-spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`帧时间曲线，P50 ${p50.toFixed(1)} 毫秒`}>
        {/* 参考线：60fps 与 30fps 的预算 */}
        <line className="perf-ref" x1="0" y1={y(16.7)} x2={W} y2={y(16.7)} />
        <line className="perf-ref" x1="0" y1={y(33.3)} x2={W} y2={y(33.3)} />
        <text className="perf-tick" x="2" y={y(16.7) - 2}>16.7 · 60fps</text>
        <text className="perf-tick" x="2" y={y(33.3) - 2}>33.3 · 30fps</text>
        {area ? <path className="perf-area" d={area} /> : null}
        {path ? <path className="perf-line" d={path} /> : null}
        {n ? <line className="perf-p50" x1="0" y1={y(p50)} x2={W} y2={y(p50)} /> : null}
      </svg>

      <div className="perf-meta">
        <span><b>{p50.toFixed(1)}</b> P50</span>
        <span><b>{p95.toFixed(1)}</b> P95</span>
        <span><b>{max.toFixed(0)}</b> max</span>
        <span><b>{engine.fps ? engine.fps.toFixed(0) : '—'}</b> fps</span>
      </div>
      <div className="perf-note">
        {engine.backendInfo?.backend === 'webgl2'
          ? 'WebGL2 · 软件渲染，帧时间只作相对参考'
          : '目标 16.7ms；播放推进率另由 npm run perf:check 校验'}
      </div>
    </div>
  );
}
