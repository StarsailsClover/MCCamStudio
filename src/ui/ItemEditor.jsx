/* ItemEditor · 把其他线的 ItemStudio / CubeStudio 完整编辑器接进统一外壳
 * 只做宿主与样式隔离：目录、画笔、层片、方块状态、花纹、作品库都沿用原组件。
 */
//    GitHub@StarsailsClover
import React from 'react';
import FullStudio from '../item/ItemStudio.jsx';
import '../item/item-embed.css';

export default function ItemEditor({ mode = 'item' }) {
  return (
    <div className="mccs-studio item-editor-embed">
      <FullStudio mode={mode} />
    </div>
  );
}
