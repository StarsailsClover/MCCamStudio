/* CubeStudio 入口：和 ItemStudio 共用编辑内核，只把目录与标题换成方块视角 */
//    GitHub@StarsailsClover
import React from 'react';
import '../item/item.css';
import { createRoot } from 'react-dom/client';
import ItemStudio from '../item/ItemStudio.jsx';

createRoot(document.getElementById('root')).render(<ItemStudio mode="cube" />);
