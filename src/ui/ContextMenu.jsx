/* 右键上下文菜单：视口、大纲、时间线各给一套 */
import React, { useEffect } from 'react';
import { MenuItem, MenuSep } from './widgets.jsx';

export default function ContextMenu({ menu, onClose, run }) {
  useEffect(() => {
    if (!menu) return;
    const h = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [menu, onClose]);

  if (!menu) return null;
  return (
    <>
      <div className="pop-backdrop" onPointerDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div className="ctx" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
        {menu.items.map((it, i) => (
          it.sep ? <MenuSep key={i} /> : (
            <MenuItem
              key={i}
              label={it.label}
              shortcut={it.key}
              active={it.active}
              onClick={() => { run(it.id); onClose(); }}
            />
          )
        ))}
      </div>
    </>
  );
}
