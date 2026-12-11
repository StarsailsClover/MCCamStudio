import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

/* 不套 StrictMode：它会在开发期把 effect 跑两遍，而 WebGL2 / WebGPU 的上下文是
 * 「一张 canvas 一个」，双挂载会互相把对方的上下文弄丢 */
/* 画布（告示牌的 SignText）要用 measureText 量字宽，字体没加载完会退到系统等宽字体，
 * 宽度全错、排版溢出。先等两个字体就绪再挂载。 */
const fonts = document.fonts
  ? Promise.all(['16px "MC Bitmap"', '16px "MC Unifont"'].map((f) => document.fonts.load(f)))
  : Promise.resolve();
fonts.then(() => createRoot(document.getElementById('root')).render(<App />));
