/* WorldHost · 旧 WorldApp 的过渡宿主
 *
 * 功能线的世界页有 2,039 行面板，先不重写引擎：用一个工作区把整页装进来，
 * iframe 隔离它自己的 CSS / WebGL 上下文。等面板逐个搬进外壳后再撤掉。
 */
//    GitHub@StarsailsClover
import React from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { Globe } from './icons.jsx';

export default function WorldHost({ node, ctx }) {
  return (
    <>
      <AreaHeader
        node={node}
        ctx={ctx}
        icon={<Globe size={13} strokeWidth={1.7} />}
        right={(
          <a
            className="tb-btn"
            href="./world.html"
            target="_blank"
            rel="noreferrer"
            title="在新窗口打开旧世界页"
            style={{ height: 20, padding: '0 6px', textDecoration: 'none' }}
          >
            新窗口打开
          </a>
        )}
      >
        <span className="ttl">世界页</span>
        <span className="divider" />
        <span className="mono" style={{ color: 'var(--tx-3)' }}>旧 WorldApp · 全部工具</span>
      </AreaHeader>
      <div className="area-body world-host">
        <iframe src="./world.html?embed=1" title="MCCamStudio 世界页" />
      </div>
    </>
  );
}
