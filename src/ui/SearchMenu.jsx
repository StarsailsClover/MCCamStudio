/* F3 搜索：按名字 / 英文 id / 菜单过滤操作，回车执行
 *
 * 键盘流：↑↓ 选，Enter 跑，Esc 关。
 * 空查询时不是干巴巴列前 12 条，而是「最近用过」+ 按菜单分组——操作表已经 40+ 项，
 * 分组比截断有用。最近使用存 localStorage，换工作区不丢。
 */
//    GitHub@StarsailsClover
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, Check, Command, FileText, Pencil, Eye, MousePointer2, Plus,
  Clapperboard, Film, Package, CircleHelp, History, ArrowUp, ArrowDown,
  CornerDownLeft, SearchX,
} from 'lucide-react';

const MENUS = ['文件', '编辑', '视图', '选择', '添加', '渲染', '动画', '物品', '帮助'];

/* 每个菜单给一个 Lucide 图标：行的类别一眼能扫出来，和 Blender 的操作搜索一致 */
const MENU_ICON = {
  文件: FileText, 编辑: Pencil, 视图: Eye, 选择: MousePointer2, 添加: Plus,
  渲染: Clapperboard, 动画: Film, 物品: Package, 帮助: CircleHelp, 最近: History,
};
const RECENT_KEY = 'mccs.recentOps';
const MAX_RECENT = 5;

function readRecent() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/* 打分：标题开头命中 > 标题中间 > id > 菜单；同分按操作表顺序 */
function score(o, k) {
  const label = o.label.toLowerCase();
  if (label.startsWith(k)) return 0;
  const at = label.indexOf(k);
  if (at >= 0) return 1 + at / 1000;
  if (o.id.toLowerCase().includes(k)) return 3;
  if (o.menu.toLowerCase().includes(k)) return 4;
  return 99;
}

function Highlight({ text, q }) {
  const k = q.trim().toLowerCase();
  const at = k ? text.toLowerCase().indexOf(k) : -1;
  if (at < 0) return <span>{text}</span>;
  return (
    <span>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + k.length)}</mark>
      {text.slice(at + k.length)}
    </span>
  );
}

export default function SearchMenu({ open, onClose, ops, run }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef(null);
  const rowRefs = useRef([]);

  useEffect(() => {
    if (open) { setQ(''); setIdx(0); setTimeout(() => inputRef.current?.focus(), 0); }
  }, [open]);

  const { groups, flat } = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (k) {
      const hits = ops
        .map((o) => ({ o, s: score(o, k) }))
        .filter((x) => x.s < 99)
        .sort((a, b) => a.s - b.s)
        .slice(0, 16)
        .map((x) => x.o);
      return { groups: [{ title: '', items: hits }], flat: hits };
    }
    /* 空查询：最近 + 分组，最近里出现过的项不再在分组里重复 */
    const recentIds = readRecent();
    const recent = recentIds.map((id) => ops.find((o) => o.id === id)).filter(Boolean);
    const seen = new Set(recent.map((o) => o.id));
    const g = [];
    if (recent.length) g.push({ title: '最近', items: recent });
    for (const m of MENUS) {
      const items = ops.filter((o) => o.menu === m && !seen.has(o.id));
      if (items.length) g.push({ title: m, items });
    }
    return { groups: g, flat: g.flatMap((x) => x.items) };
  }, [q, ops]);

  useEffect(() => { setIdx(0); }, [q]);
  useEffect(() => { rowRefs.current[idx]?.scrollIntoView({ block: 'nearest' }); }, [idx]);

  if (!open) return null;

  const exec = (o) => {
    if (!o) return;
    try {
      const next = [o.id, ...readRecent().filter((x) => x !== o.id)].slice(0, MAX_RECENT);
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch { /* 隐私模式下写不进去也不影响执行 */ }
    run(o.id);
    onClose();
  };

  let n = -1;
  return (
    <div className="search-layer" onPointerDown={onClose}>
      <div className="search-box" onPointerDown={(e) => e.stopPropagation()}>
        <div className="in">
          <Search size={15} color="var(--tx-3)" />
          <input
            ref={inputRef}
            value={q}
            placeholder="搜索操作…（例如 相机、遮幅、关键帧）"
            aria-label="搜索操作"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(flat.length - 1, i + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
              if (e.key === 'Enter') { e.preventDefault(); exec(flat[idx]); }
            }}
          />
          <span className="count mono">{flat.length} 项</span>
        </div>
        <div className="search-list" role="listbox" aria-label="操作搜索结果">
          {groups.map((g) => {
            const GIcon = MENU_ICON[g.title] || Command;
            return (
              <React.Fragment key={g.title || 'results'}>
                {g.title ? (
                  <div className="sg"><GIcon size={11} strokeWidth={1.8} /><span>{g.title}</span></div>
                ) : null}
                {g.items.map((o) => {
                  n += 1;
                  const at = n;
                  const OIcon = MENU_ICON[o.menu] || Command;
                  return (
                    <div
                      key={o.id}
                      ref={(el) => { rowRefs.current[at] = el; }}
                      className={`sr ${at === idx ? 'on' : ''}`}
                      role="option"
                      aria-selected={at === idx}
                      onMouseEnter={() => setIdx(at)}
                      onClick={() => exec(o)}
                    >
                      <span className="ico"><OIcon size={13} strokeWidth={1.7} /></span>
                      <span className="label"><Highlight text={o.label} q={q} /></span>
                      <span className="tick">{o.checked ? <Check size={11} strokeWidth={2.4} /> : null}</span>
                      {q.trim() ? <span className="cat">{o.menu}</span> : null}
                      {o.key ? <span className="sc">{o.key}</span> : null}
                    </div>
                  );
                })}
              </React.Fragment>
            );
          })}
          {!flat.length ? (
            <div className="search-empty"><SearchX size={16} /><span>没有匹配的操作</span></div>
          ) : null}
        </div>
        <div className="search-foot">
          <span><ArrowUp size={10} /><ArrowDown size={10} /> 选择</span>
          <span><CornerDownLeft size={10} /> 执行</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </div>
      </div>
    </div>
  );
}
