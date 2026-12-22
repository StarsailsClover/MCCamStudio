/* 顶栏：品牌 + 菜单 + 工作区页签 + 状态胶囊
 * 工作区页签换的是整棵区域树（版式和编辑器内容一起换），和 Blender 一样
 */
import React from 'react';
import BrandMark from '../brand/BrandMark.jsx';
import { Popover, MenuItem, MenuSep, MenuCat } from './widgets.jsx';
import { ChevronDown, Search, Command, CircleHelp } from './icons.jsx';
import { VERSION } from '../app/version.js';

const WORKSPACES = ['布局', '动画', '渲染', '物品', '结构', '模型', '实体', '世界', '界面'];

export default function TopBar({ ctx }) {
  const { ui, patchUi, engine } = ctx;
  const menus = ['文件', '编辑', '视图', '渲染', '动画', '物品', '帮助'];

  return (
    <div className="topbar">
      <div className="tb-brand">
        <BrandMark size={17} />
        <b>MCCamStudio</b>
        <span>{VERSION}</span>
      </div>

      {menus.map((m) => (
        <Popover
          key={m}
          button={({ toggle, open }) => (
            <button className={`tb-btn ${open ? 'open' : ''}`} data-menu={m} onClick={toggle}>{m}</button>
          )}
        >
          {(close) => {
            const items = ctx.ops.filter((o) => o.menu === m);
            if (!items.length) return <div className="hint" style={{ padding: 8 }}>暂无操作</div>;
            return (
              <>
                {items.map((o, i) => (
                  <React.Fragment key={o.id}>
                    {o.cat ? <MenuCat>{o.cat}</MenuCat> : null}
                    <MenuItem
                      label={o.label}
                      shortcut={o.key}
                      checked={o.checked}
                      disabled={o.disabled}
                      onClick={() => { ctx.runOp(o.id); close(); }}
                    />
                  </React.Fragment>
                ))}
              </>
            );
          }}
        </Popover>
      ))}

      <span className="tb-sep" />
      <div className="tb-ws">
        {WORKSPACES.map((w) => (
          <button key={w} className={`ws-tab ${ui.workspace === w ? 'on' : ''}`} onClick={() => ctx.setWorkspace(w)}>{w}</button>
        ))}
      </div>

      <div className="tb-right">
        <button className="tb-btn" onClick={ctx.openSearch} title="搜索操作（F3）">
          <Search size={13} /> <span style={{ color: 'var(--tx-3)' }}>搜索</span>
        </button>
        <span className={`chip ${engine.backendInfo?.label ? 'ok' : 'warn'}`}>
          <i className={`dot ${engine.backendInfo?.label ? '' : 'warn'}`} />
          {engine.backendInfo?.label || '初始化'}
        </span>
        <span className="chip opt">{engine.fps ? `${engine.fps.toFixed(0)} fps` : '— fps'}</span>
        <button className="chip chip-btn opt" title="搜索操作（F3）" onClick={ctx.openSearch}><Command size={11} /> F3</button>
      </div>
    </div>
  );
}
