/* 区域树渲染 + 区域头 + 分割条
 * 分割条的命中区只有 5px，但悬停会亮成一条蓝线，和 Blender 一样
 */
import React, { useRef } from 'react';
import { Box, ListTree, SlidersHorizontal, Clapperboard, Package, Activity, Boxes, Shapes, ChevronDown, Maximize2, SplitSquareHorizontal,
  SplitSquareVertical, X, PersonStanding, Globe, Plus, Grid3x3 } from './icons.jsx';
import { Popover, MenuItem, MenuSep, IconButton } from './widgets.jsx';
import { countKind } from '../state/layout.js';

export const AREA_KINDS = {
  view3d: { label: '3D 视口', icon: Box, comp: 'Viewport' },
  outliner: { label: '大纲', icon: ListTree, comp: 'Outliner' },
  properties: { label: '属性', icon: SlidersHorizontal, comp: 'Properties' },
  timeline: { label: '时间线', icon: Clapperboard, comp: 'Timeline' },
  item: { label: '物品', icon: Package, comp: 'ItemStudio' },
  graph: { label: '曲线', icon: Activity, comp: 'Graph' },
  struct: { label: '结构', icon: Boxes, comp: 'Struct' },
  model: { label: '模型', icon: Shapes, comp: 'ModelStudio' },
  entity: { label: '实体', icon: PersonStanding, comp: 'Entity' },
  world: { label: '世界', icon: Globe, comp: 'WorldHost' },
  hud: { label: '界面', icon: Grid3x3, comp: 'HudStudio' },
};

export function AreaTypeButton({ node, ctx }) {
  const K = AREA_KINDS[node.kind] || AREA_KINDS.view3d;
  /* 引擎只挂一块画布，所以 3D 视口全场只能有一个；别的区域想切成 3D 就置灰 */
  const other3d = countKind(ctx.ui.tree, 'view3d') - (node.kind === 'view3d' ? 1 : 0) > 0;
  return (
    <Popover
      button={({ toggle, open }) => (
        <button type="button" className={`area-icon ${open ? 'on' : ''}`} title="切换编辑器类型" onClick={toggle}>
          <K.icon size={14} strokeWidth={1.7} />
        </button>
      )}
    >
      {(close) => (
        <>
          {Object.entries(AREA_KINDS).map(([k, v]) => (
            <MenuItem
              key={k}
              icon={v.icon}
              label={v.label}
              active={node.kind === k}
              disabled={k === 'view3d' && other3d}
              onClick={() => { ctx.setKind(node.id, k); close(); }}
            />
          ))}
        </>
      )}
    </Popover>
  );
}

export function AreaMenu({ node, ctx }) {
  return (
    <Popover
      align="right"
      dir="down"
      button={({ toggle, open }) => (
        <button type="button" className={`area-icon ${open ? 'on' : ''}`} title="区域菜单" onClick={toggle}>
          <ChevronDown size={13} strokeWidth={2} />
        </button>
      )}
    >
      {(close) => (
        <>
          <MenuItem icon={SplitSquareHorizontal} label="垂直分割" shortcut="Ctrl+Alt+V" onClick={() => { ctx.onSplit(node.id, 'h'); close(); }} />
          <MenuItem icon={SplitSquareVertical} label="水平分割" shortcut="Ctrl+Alt+H" onClick={() => { ctx.onSplit(node.id, 'v'); close(); }} />
          <MenuSep />
          <MenuItem icon={Maximize2} label={ctx.maxId === node.id ? '还原区域' : '最大化区域'} shortcut="Ctrl+空格" onClick={() => { ctx.onMax(node.id); close(); }} />
          <MenuItem icon={X} label="合并区域" onClick={() => { ctx.onJoin(node.id); close(); }} />
        </>
      )}
    </Popover>
  );
}

export function AreaHeader({ node, ctx, icon, children, right }) {
  return (
    <header className="area-hd" onDoubleClick={() => ctx.onMax(node.id)}>
      <AreaTypeButton node={node} ctx={ctx} />
      {icon ? <span style={{ color: 'var(--tx-3)', display: 'inline-flex', marginRight: 2 }}>{icon}</span> : null}
      {children}
      <span className="grow" />
      {right}
      <AreaMenu node={node} ctx={ctx} />
    </header>
  );
}

function Handle({ dir, onDrag, hidden }) {
  const start = useRef(null);
  return (
    <div
      className={`split-handle ${dir}`}
      style={hidden ? { display: 'none' } : undefined}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.classList.add('drag');
        start.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        /* 往 a 那边推是正数：左右分看横坐标，上下分看纵坐标 */
        const d = dir === 'h' ? start.current.x - e.clientX : start.current.y - e.clientY;
        onDrag(d);
      }}
      onPointerUp={(e) => {
        start.current = null;
        e.currentTarget.classList.remove('drag');
      }}
      onPointerCancel={(e) => {
        start.current = null;
        e.currentTarget.classList.remove('drag');
      }}
    />
  );
}

const paneStyle = (node) => (node.px ? { flex: `0 0 ${node.px}px` } : { flex: '1 1 0' });

/* Blender 的区域角：从右下角往外拖就切一刀，Ctrl/⌘ 拖动改成合并。
 * 角只有悬停才亮，平时不抢视口的点击。 */
function AreaCorner({ node, ctx }) {
  const drag = useRef(null);
  return (
    <div
      className="area-corner"
      title="拖动分割区域 · Ctrl 拖动合并"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, join: e.ctrlKey || e.metaKey };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (Math.hypot(dx, dy) < 18) return;
        drag.current = null;
        if (d.join) ctx.onJoin(node.id);
        else ctx.onSplit(node.id, Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v');
      }}
      onPointerUp={(e) => {
        drag.current = null;
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onPointerCancel={(e) => {
        drag.current = null;
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      }}
    >
      <Plus size={10} strokeWidth={2} />
    </div>
  );
}

const contains = (node, id) => (node.type === 'area' ? node.id === id : contains(node.a, id) || contains(node.b, id));

export function AreaTree({ root, ctx, editors }) {
  if (root.type === 'area') {
    const Editor = editors[root.kind] || editors.view3d;
    return (
      <div className={`area ${ctx.maxId === root.id ? 'max' : ''}`} style={{ flex: '1 1 0' }}>
        <Editor node={root} ctx={ctx} />
        {ctx.maxId === root.id ? null : <AreaCorner node={root} ctx={ctx} />}
      </div>
    );
  }
  /* 最大化：把不在路径上的那一枝藏起来，路径上的容器全部摊成 1fr。
   * 只改样式不改结构，画布仍是同一个 DOM 节点，放大不会重建场景。 */
  const max = !!ctx.maxId;
  const hideA = max && !contains(root.a, ctx.maxId);
  const hideB = max && !contains(root.b, ctx.maxId);
  const style = (child, hide) => {
    if (hide) return { display: 'none' };
    return max ? { flex: '1 1 0' } : paneStyle(child);
  };
  return (
    <div className={`split ${root.dir}`}>
      <div className="pane" style={style(root.a, hideA)}>
        <AreaTree root={root.a} ctx={ctx} editors={editors} />
      </div>
      <Handle dir={root.dir} hidden={max} onDrag={(d) => ctx.onResize(root.id, d)} />
      <div className="pane" style={style(root.b, hideB)}>
        <AreaTree root={root.b} ctx={ctx} editors={editors} />
      </div>
    </div>
  );
}
