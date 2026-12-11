/* 状态栏：左边是操作提示，右边是场景账本 */
import React from 'react';
import { VERSION } from '../app/version.js';
import { Popover } from './widgets.jsx';
import PerfPlot from './Perf.jsx';

export default function StatusBar({ ctx }) {
  const { engine, ui, live } = ctx;
  const st = engine.stats;
  const hint = ctx.modal
    ? ctx.modal.hint
    : ui.mode === '姿态模式'
      ? '姿态模式：拖拽头部改朝向 · Tab 回到物体模式'
      : '中键环绕 · Shift+中键平移 · 滚轮缩放 · G/R 变换 · I 关键帧';

  return (
    <div className="statusbar">
      <span className="k">{ctx.selection === 'character' ? '角色 · Dissociate' : ctx.selection === 'camera' ? '相机' : '场景'}</span>
      <span className="sep" />
      <span>{hint}</span>
      <span className="sp" />
      <span>{st ? (st.studio ? '摄影棚' : `${st.chunks} 区块`) : '未载入'}</span>
      <span className="sep" />
      <span>{st ? (st.studio ? '无世界' : `${st.quads.toLocaleString()} 面`) : '—'}</span>
      <span className="sep" />
      <span>{st ? (st.studio ? '—' : `${st.mb.toFixed(1)} MB`) : '—'}</span>
      <span className="sep" />
      <span className={ctx.camPreview ? 'pv' : undefined}>
        方位 {live.az.toFixed(2)} · 俯仰 {live.el.toFixed(2)} · 距离 {live.dist.toFixed(1)}
        {ctx.camPreview ? ' · 预览（Alt 落键）' : ''}
      </span>
      <span className="sep" />
      <span>{engine.fps ? `${engine.fps.toFixed(0)} fps` : '— fps'}</span>
      {engine.perf ? (
        <>
          <span className="sep" />
          <Popover
            align="right"
            dir="up"
            width={264}
            button={({ open, toggle }) => (
              <button
                type="button"
                className={`status-perf ${open ? 'on' : ''}`}
                title="最近 240 帧的渲染间隔——点开看分布"
                onClick={toggle}
              >
                帧 {engine.perf.p50.toFixed(1)} / {engine.perf.p95.toFixed(1)} ms
              </button>
            )}
          >
            <PerfPlot engine={engine} />
          </Popover>
        </>
      ) : null}
      <span className="sep" />
      <span>MCCamStudio {VERSION}</span>
    </div>
  );
}
