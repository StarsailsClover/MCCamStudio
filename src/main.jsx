import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

/* 不套 StrictMode：它会在开发期把 effect 跑两遍，而 WebGL2 / WebGPU 的上下文是
 * 「一张 canvas 一个」，双挂载会互相把对方的上下文弄丢 */
createRoot(document.getElementById('root')).render(<App />);
