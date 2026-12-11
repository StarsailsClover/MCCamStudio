/* ItemStudio 入口：不套 StrictMode，一张 canvas 只绑一个 GL 上下文 */
import React from 'react';
import './item.css';
import { createRoot } from 'react-dom/client';
import ItemStudio from './ItemStudio.jsx';

/* 等字体就绪：SignText 用 measureText 量宽，字体没到会退到系统等宽字体 */
const fonts = document.fonts
  ? Promise.all(['16px "MC Bitmap"', '16px "MC Unifont"'].map((f) => document.fonts.load(f)))
  : Promise.resolve();
fonts.then(() => createRoot(document.getElementById('root')).render(<ItemStudio />));
