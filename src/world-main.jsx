/* LEGACY / 已停止支持：旧世界页入口，路径 /world.html
 * 仅保留给引擎回归脚本当夹具；产品入口统一走 index.html 的世界工作区。
 * 不再接受新功能、样式修复或截图验收。
 */
//    GitHub@StarsailsClover
import React from 'react';
import { createRoot } from 'react-dom/client';
import WorldApp from './WorldApp.jsx';
import './world.css';
createRoot(document.getElementById('root')).render(<WorldApp />);
