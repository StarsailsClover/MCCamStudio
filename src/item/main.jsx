/* LEGACY / 已停止支持：独立 ItemStudio 入口，路径 /item.html
 * 仅保留给旧脚本当夹具；产品入口统一走 index.html 的物品工作区（内嵌完整编辑器）。
 * 不再接受新功能、样式修复或截图验收。
 */
import React from 'react';
import './item.css';
import { createRoot } from 'react-dom/client';
import ItemStudio from './ItemStudio.jsx';

/* 等字体就绪：SignText 用 measureText 量宽，字体没到会退到系统等宽字体 */
const fonts = document.fonts
  ? Promise.all(['16px "MC Bitmap"', '16px "MC Unifont"'].map((f) => document.fonts.load(f)))
  : Promise.resolve();
fonts.then(() => createRoot(document.getElementById('root')).render(<ItemStudio />));
