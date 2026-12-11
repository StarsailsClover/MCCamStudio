/* 大纲：场景树 + 可见性开关 + 过滤
 * 世界下面挂三个 region，区块数按载入统计摊分（真实数字在视口左上角）
 */
import React, { useMemo, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { ChevronRight, ChevronDown, Eye, EyeOff, Search, SearchX, X, Box, Layers, Camera, Sun, Package, Boxes } from './icons.jsx';
import { IconButton } from './widgets.jsx';

export default function Outliner({ node, ctx }) {
  const { ui, patchUi, selection, setSelection } = ctx;
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState({});
  const searchRef = useRef(null);
  const stats = ctx.engine.stats;

  const tree = useMemo(() => {
    const per = stats ? Math.round(stats.chunks / 3) : 0;
    const studio = !!stats?.studio;
    return [
      { id: 'scene', kind: 'scene', name: 'MCCS 场景', icon: Package, depth: 0, kids: true, meta: `${stats?.quads.toLocaleString() || 0} 面` },
      { id: 'world', kind: 'world', name: studio ? '摄影棚 · 无世界' : '世界 · v26.1 存档', icon: Boxes, depth: 1, kids: !studio, meta: studio ? '无限地面' : `${stats?.chunks || 0} 区块` },
      ...(studio ? [] : [
        { id: 'r.0.0', kind: 'region', name: 'r.0.0', icon: Layers, depth: 2, parent: 'world', meta: `${per} 区块` },
        { id: 'r.0.-1', kind: 'region', name: 'r.0.-1', icon: Layers, depth: 2, parent: 'world', meta: `${per} 区块` },
        { id: 'r.-1.0', kind: 'region', name: 'r.-1.0', icon: Layers, depth: 2, parent: 'world', meta: `${stats ? stats.chunks - per * 2 : 0} 区块` },
      ]),
      { id: 'character', kind: 'character', name: '角色 · Dissociate', icon: Box, depth: 1, parent: 'scene', meta: '皮肤' },
      { id: 'camera', kind: 'camera', name: '相机', icon: Camera, depth: 1, parent: 'scene', meta: `${ui.lens}mm` },
      { id: 'sun', kind: 'sun', name: '太阳', icon: Sun, depth: 1, parent: 'scene', meta: '固定' },
    ];
  }, [stats, ui.lens]);

  /* Blender 的漏斗是真过滤，不是把行调暗：相机/物体各留自己的行和父级；
     搜索命中之后仍受漏斗约束，避免「搜到了但被隐藏」的假结果。 */
  const rows = tree.filter((r) => {
    if (ui.olFilter.cam && r.kind !== 'scene' && r.kind !== 'camera') return false;
    if (ui.olFilter.obj && (r.kind === 'region' || r.kind === 'world')) return false;
    if (!q) return true;
    return r.name.toLowerCase().includes(q.toLowerCase());
  }).filter((r) => !closed[r.id] && !(r.parent && closed[r.parent]));

  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        right={<IconButton icon={Search} title="搜索场景（/）" on={!!q} onClick={() => searchRef.current?.focus()} size={13} />}
      >
        <span className="ttl">大纲</span>
        <span className="divider" />
        <IconButton icon={Eye} title="显示可见性" size={13} on={ui.olFilter.eye} onClick={() => patchUi({ olFilter: { ...ui.olFilter, eye: !ui.olFilter.eye } })} />
        <IconButton icon={Box} title="只显示物体" size={13} on={ui.olFilter.obj} onClick={() => patchUi({ olFilter: { ...ui.olFilter, obj: !ui.olFilter.obj } })} />
        <IconButton icon={Camera} title="只显示相机" size={13} on={ui.olFilter.cam} onClick={() => patchUi({ olFilter: { ...ui.olFilter, cam: !ui.olFilter.cam } })} />
      </AreaHeader>

      <div className="area-body" style={{ flexDirection: 'column' }}>
        <div className="outliner">
          <div className="ol-search">
            <Search size={12} color="var(--tx-3)" />
            <input ref={searchRef} placeholder="搜索场景…" value={q} onChange={(e) => setQ(e.target.value)} />
            {q ? <button className="ol-clear" title="清除搜索" onClick={() => { setQ(''); searchRef.current?.focus(); }}><X size={11} /></button> : null}
          </div>
          <div className="ol-body">
            {rows.map((r) => {
              const hidden = !!ui.hidden[r.id];
              return (
                <div
                  key={r.id}
                  className={`ol-row ${selection === r.id ? 'sel' : ''}`}
                  style={{ paddingLeft: 4 + r.depth * 13 }}
                  onClick={() => setSelection(r.id)}
                  onDoubleClick={() => setClosed((c) => ({ ...c, [r.id]: !c[r.id] }))}
                >
                  <span
                    className="caret"
                    onClick={(e) => { e.stopPropagation(); setClosed((c) => ({ ...c, [r.id]: !c[r.id] })); }}
                  >
                    {r.kids ? (closed[r.id] ? <ChevronRight size={11} /> : <ChevronDown size={11} />) : null}
                  </span>
                  <span className="ico"><r.icon size={13} strokeWidth={1.7} /></span>
                  <span className="nm">{r.name}</span>
                  {r.meta ? <span className="meta">{r.meta}</span> : null}
                  {ui.olFilter.eye && r.depth > 0 ? (
                    <button
                      className={`ol-eye ${hidden ? 'off' : ''}`}
                      title={hidden ? '显示' : '隐藏'}
                      onClick={(e) => { e.stopPropagation(); ctx.toggleHidden(r.id); }}
                    >
                      {hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                  ) : null}
                </div>
              );
            })}
            {!rows.length ? <div className="hint ol-empty"><SearchX size={13} /> 没有匹配的物体</div> : null}
          </div>
        </div>
      </div>
    </>
  );
}
