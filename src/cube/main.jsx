/* CubeStudio 入口：和 ItemStudio 共用编辑内核，只把目录与标题换成方块视角 */
//    GitHub@StarsailsClover
import React from 'react';
import '../item/item.css';
import { createRoot } from 'react-dom/client';
import ItemStudio from '../item/ItemStudio.jsx';

/* 等字体就绪：SignText 用 measureText 量宽，字体没到会退到系统等宽字体 */
const fonts = document.fonts
  ? Promise.all(['16px "MC Bitmap"', '16px "MC Unifont"'].map((f) => document.fonts.load(f)))
  : Promise.resolve();
fonts.then(() => createRoot(document.getElementById('root')).render(<ItemStudio mode="cube" />));
