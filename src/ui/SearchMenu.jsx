/* F3 搜索：按名字 / 英文 id 过滤操作，回车执行
 * 键盘流：↑↓ 选，Enter 跑，Esc 关
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, CornerDownLeft } from 'lucide-react';

export default function SearchMenu({ open, onClose, ops, run }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) { setQ(''); setIdx(0); setTimeout(() => inputRef.current?.focus(), 0); }
  }, [open]);

  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return ops.slice(0, 12);
    return ops.filter((o) => o.label.toLowerCase().includes(k) || o.id.toLowerCase().includes(k)).slice(0, 12);
  }, [q, ops]);

  useEffect(() => { setIdx(0); }, [q]);

  if (!open) return null;
  const exec = (o) => { if (o) { run(o.id); onClose(); } };

  return (
    <div className="search-layer" onPointerDown={onClose}>
      <div className="search-box" onPointerDown={(e) => e.stopPropagation()}>
        <div className="in">
          <Search size={15} color="var(--tx-3)" />
          <input
            ref={inputRef}
            value={q}
            placeholder="搜索操作…（例如 相机、导出、关键帧）"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(list.length - 1, i + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
              if (e.key === 'Enter') { e.preventDefault(); exec(list[idx]); }
            }}
          />
          <span className="mono" style={{ color: 'var(--tx-3)' }}>Esc</span>
        </div>
        <div className="search-list">
          {list.map((o, i) => (
            <div
              key={o.id}
              className={`sr ${i === idx ? 'on' : ''}`}
              onMouseEnter={() => setIdx(i)}
              onClick={() => exec(o)}
            >
              <span>{o.label}</span>
              <span className="cat">{o.menu}</span>
              {o.key ? <span className="sc">{o.key}</span> : null}
            </div>
          ))}
          {!list.length ? <div className="search-empty">没有匹配的操作</div> : null}
        </div>
      </div>
    </div>
  );
}
