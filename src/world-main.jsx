/* 旧世界页入口：新 UI 合并后保留，路径 /world.html
 * 主要给世界侧的贴结构、60fps 导出、语音驱动等尚未搬进统一外壳的能力留后路。
 */
//    GitHub@StarsailsClover
import React from 'react';
import { createRoot } from 'react-dom/client';
import WorldApp from './WorldApp.jsx';
import './world.css';
createRoot(document.getElementById('root')).render(<WorldApp />);
