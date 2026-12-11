/* 快捷栏 HUD：9 格 + 选中框 + 数量。数据来自 Inventory，图标走 icons.js。
 * 只画快捷栏；物品栏界面（E）归 HUDStudio 的容器屏，等那边把背包屏接到世界页。
 */
//    GitHub@StarsailsClover
import { useEffect, useRef } from 'react';
import { paintIcon } from './icons.js';

function Slot({ id, count, index, selected, onSelect }) {
  const ref = useRef(null);
  useEffect(() => {
    paintIcon(ref.current, id, 48);
  }, [id]);
  return (
    <button
      type="button"
      className={'hb-slot' + (selected ? ' is-on' : '')}
      aria-label={`快捷栏 ${index + 1}`}
      onClick={() => onSelect(index)}
    >
      <canvas ref={ref} width="48" height="48" />
      {count > 1 && <span className="hb-count">{count}</span>}
      <span className="hb-key">{index + 1}</span>
    </button>
  );
}

export default function Hotbar({ inv, version, onSelect }) {
  const slots = inv?.slots || [];
  const selected = inv?.selected ?? 0;
  return (
    <div className="hotbar" data-version={version}>
      {Array.from({ length: 9 }, (_, i) => {
        const s = slots[i];
        return (
          <Slot
            key={i}
            index={i}
            id={s?.id || null}
            count={s?.count || 0}
            selected={i === selected}
            onSelect={onSelect}
          />
        );
      })}
    </div>
  );
}
